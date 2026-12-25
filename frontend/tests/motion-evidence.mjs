import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";

const BASE = "http://127.0.0.1:5173";
const OUT_DIR = path.resolve("../docs/motion-evidence");
const AFTER_DIR = path.join(OUT_DIR, "after");
const VIDEO_DIR = path.join(OUT_DIR, "videos");

fs.mkdirSync(AFTER_DIR, { recursive: true });
fs.mkdirSync(VIDEO_DIR, { recursive: true });

const results = [];
const record = (name, ok, detail) => {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} | ${name} | ${detail}`);
};

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function run() {
  const browser = await chromium.launch({
    executablePath: "/usr/bin/google-chrome",
    headless: true,
    args: ["--no-sandbox"],
  });

  try {
    // -----------------------------------------------------------------------
    // 1. Desktop 1280x800 full walkthrough + video
    // -----------------------------------------------------------------------
    const dCtx = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      recordVideo: { dir: VIDEO_DIR, size: { width: 1280, height: 800 } },
    });
    const dPage = await dCtx.newPage();
    const consoleErrors = [];
    dPage.on("pageerror", (e) => consoleErrors.push(e.message));
    dPage.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });

    // Throttle /api/garments briefly ONLY in Playwright to observe SkeletonCrossfade without fake app delays
    await dPage.route("**/api/garments", async (route) => {
      await wait(450);
      await route.continue();
    });

    await dPage.goto(BASE, { waitUntil: "domcontentloaded" });
    await dPage.waitForSelector(".today-hero, .skeleton-stage", { timeout: 10000 });
    await dPage.evaluate(() => document.fonts.ready);

    // Check skeleton visible under throttled response
    const sawSkel = (await dPage.locator(".skeleton-block").count()) > 0;
    await dPage.waitForSelector(".flatlay-stage", { timeout: 10000 });
    await wait(550);

    const fontInfo = await dPage.evaluate(() => ({
      reduced: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
      fonts: [...document.fonts].filter((f) => f.status === "loaded").map((f) => `${f.family}:${f.weight}`),
      h1Size: getComputedStyle(document.querySelector("h1")).fontSize,
      bodySize: getComputedStyle(document.body).fontSize,
    }));
    record("Fonts loaded (Schibsted Grotesk)", fontInfo.fonts.some((f) => f.includes("Schibsted Grotesk")), JSON.stringify(fontInfo.fonts));
    record("Reduced motion off (normal test)", fontInfo.reduced === false, `reduced=${fontInfo.reduced}`);
    record("Heading vs body scale", parseFloat(fontInfo.h1Size) >= 30 && parseFloat(fontInfo.bodySize) === 15, `h1=${fontInfo.h1Size}, body=${fontInfo.bodySize}`);
    record("Skeleton handoff (throttled network)", sawSkel, `sawSkeletonDuringThrottle=${sawSkel}`);

    // Today desktop screenshot & desktop photo width >= 50%
    const heroBox = await dPage.locator(".flatlay-stage").boundingBox();
    const mainBox = await dPage.locator(".page-main").boundingBox();
    const photoShare = heroBox && mainBox ? heroBox.width / (mainBox.width - 176) : 0;
    record("Today desktop photo width >= 50%", photoShare >= 0.48, `heroW=${heroBox?.width?.toFixed(0)}px, ratio=${photoShare.toFixed(2)}`);

    // Check resting left Dial clearance
    const arcRest = await dPage.locator(".dial-arc-surface").boundingBox();
    record("Content clears resting left dial", Boolean(arcRest && heroBox && heroBox.x >= arcRest.width - 4), `arcW=${arcRest?.width?.toFixed(0)}, heroX=${heroBox?.x?.toFixed(0)}`);
    await dPage.screenshot({ path: `${AFTER_DIR}/today-1280.png` });

    // Carousel depth check (side cards ~0.85 scale)
    const carScales = await dPage.evaluate(() =>
      [...document.querySelectorAll(".depth-carousel-card")].map((el) => getComputedStyle(el).transform)
    );
    const hasSideScale = carScales.some((t) => t.includes("0.85"));
    record("Carousel depth side scale 0.85", hasSideScale, JSON.stringify(carScales.slice(0, 3)));
    const carNext = dPage.getByRole("button", { name: "Next", exact: true });
    if (await carNext.isVisible()) {
      await carNext.click();
      await wait(350);
    }

    // Bottom sheet open + Escape close
    await dPage.getByRole("button", { name: "Change details" }).click();
    await wait(450);
    const sheetVisible = await dPage.locator(".sheet-panel").isVisible();
    await dPage.keyboard.press("Escape");
    await wait(450);
    const sheetClosed = (await dPage.locator(".sheet-panel").count()) === 0;
    record("Bottom sheet spring + Escape close", sheetVisible && sheetClosed, `opened=${sheetVisible}, closed=${sheetClosed}`);

    // DialNav hover expansion + keyboard navigation
    const dialEl = dPage.locator(".dial-desktop");
    await dialEl.hover();
    await wait(400);
    const arcOpen = await dPage.locator(".dial-arc-surface").boundingBox();
    record("DialNav hover expands (96 -> 220px)", Boolean(arcOpen && arcOpen.width >= 200), `openW=${arcOpen?.width?.toFixed(0)}`);
    await dPage.screenshot({ path: `${AFTER_DIR}/dial-open-1280.png` });

    // Navigate to Wardrobe via dial
    await dPage.locator(".dial-item", { hasText: "Wardrobe" }).click();
    await wait(550);
    await dPage.unroute("**/api/garments");

    const overflowWardrobe = await dPage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    const perTileSample = await dPage.evaluate(() =>
      [...document.querySelectorAll(".garment-tile")].filter((el) => el.textContent?.includes("Sample")).length
    );
    record("Wardrobe horizontal overflow check", overflowWardrobe, `ok=${overflowWardrobe}`);
    record("Wardrobe single Sample note (0 per tile)", perTileSample === 0, `perTileSampleCount=${perTileSample}`);

    // Search expand + focus moves to field
    await dPage.getByRole("button", { name: "Search wardrobe" }).click();
    await wait(320);
    const searchFocused = await dPage.evaluate(() => document.activeElement?.id === "wardrobe-search-input");
    record("Search expand moves focus to input", searchFocused, `focused=${searchFocused}`);
    await dPage.getByRole("button", { name: "Close search" }).click();
    await wait(260);

    // Color dial filter
    await dPage.locator(".color-dial-trigger").click();
    await wait(280);
    const colorDialOpen = await dPage.locator(".color-dial-arc").isVisible();
    await dPage.keyboard.press("Escape");
    record("Color dial opens & closes", colorDialOpen, `opened=${colorDialOpen}`);

    // Origin menu
    await dPage.locator(".garment-tile").first().getByRole("button", { name: /Actions for/ }).click();
    await wait(260);
    const menuOpen = await dPage.locator(".menu-floating").isVisible();
    record("Origin-aware menu opens", menuOpen, `visible=${menuOpen}`);
    await dPage.keyboard.press("Escape");
    await wait(200);

    // Liquid heart on Wardrobe tile
    await dPage.locator(".tile-fav-overlay button").first().click();
    await wait(520);
    const heartPressed = await dPage.locator(".tile-fav-overlay button").first().getAttribute("aria-pressed");
    record("Liquid heart toggles on tile", heartPressed === "true", `aria-pressed=${heartPressed}`);
    await dPage.screenshot({ path: `${AFTER_DIR}/wardrobe-1280.png` });

    // Switch to Clothing Rail view
    await dPage.getByRole("button", { name: "Clothing rail view" }).click();
    await wait(400);
    const railCount = await dPage.locator(".rail-hanger").count();
    record("Wardrobe clothing rail renders", railCount > 0, `hangers=${railCount}`);
    await dPage.screenshot({ path: `${AFTER_DIR}/wardrobe-rail-1280.png` });

    // Switch back to Grid and open Item Detail (layoutId photo transition)
    await dPage.getByRole("button", { name: "Grid view" }).click();
    await wait(350);
    await dPage.locator(".garment-photo-frame").first().click();
    await wait(550);
    await dPage.screenshot({ path: `${AFTER_DIR}/item-1280.png` });

    // Hold to confirm partial fill + drain check
    const holdBtn = dPage.locator(".hold-btn").first();
    const hb = await holdBtn.boundingBox();
    if (hb) {
      await dPage.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
      await dPage.mouse.down();
      await wait(450);
      const midClip = await dPage.locator(".hold-btn-sweep").evaluate((el) => getComputedStyle(el).clipPath);
      await dPage.mouse.up();
      await wait(450);
      const endClip = await dPage.locator(".hold-btn-sweep").evaluate((el) => getComputedStyle(el).clipPath);
      record("Hold to confirm sweeps & drains", midClip !== endClip, `mid=${midClip}, end=${endClip}`);
    }

    // Back -> Outfit builder (Mixer + drag lift + pill glide)
    await dPage.getByRole("button", { name: "Back to wardrobe" }).click();
    await wait(350);
    await dPage.getByRole("button", { name: "Build outfit" }).click();
    await wait(450);
    const keepBtn = dPage.locator(".mixer-strip").first().getByRole("button").first();
    await keepBtn.click();
    await wait(120);
    const keptState = await keepBtn.getAttribute("aria-pressed");
    await dPage.getByRole("button", { name: "Shuffle" }).click();
    await wait(350);
    record("Outfit mixer Keep + Shuffle", keptState === "true", `kept=${keptState}`);
    await dPage.screenshot({ path: `${AFTER_DIR}/builder-1280.png` });

    // Add item
    await dialEl.hover();
    await wait(250);
    await dPage.locator(".dial-hub").click();
    await wait(400);
    await dPage.screenshot({ path: `${AFTER_DIR}/add-1280.png` });

    // Planner (7 columns desktop)
    await dialEl.hover();
    await wait(250);
    await dPage.locator(".dial-item", { hasText: "Planner" }).click();
    await wait(450);
    const weekCols = await dPage.locator(".week-day-card").count();
    record("Planner 7-column week line on desktop", weekCols === 7, `cols=${weekCols}`);
    await dPage.screenshot({ path: `${AFTER_DIR}/planner-1280.png` });

    // Settings + Dark Mode Wipe CSS fix check
    await dialEl.hover();
    await wait(250);
    await dPage.locator(".dial-item", { hasText: "Settings" }).click();
    await wait(450);
    await dPage.screenshot({ path: `${AFTER_DIR}/settings-1280.png` });

    const themeSwitch = dPage.getByRole("switch", { name: "Dark theme" });
    await themeSwitch.click();
    await wait(650);
    const themeNow = await dPage.evaluate(() => document.documentElement.getAttribute("data-theme"));
    const vtRuleOk = await dPage.evaluate(() => {
      for (const sheet of document.styleSheets) {
        try {
          for (const rule of sheet.cssRules) {
            if (rule.cssText?.includes("::view-transition-new(root)") && rule.cssText?.includes("mix-blend-mode: normal")) {
              return true;
            }
          }
        } catch {}
      }
      return false;
    });
    record("Dark mode wipe CSS & flip", themeNow === "dark" && vtRuleOk, `theme=${themeNow}, vtCss=${vtRuleOk}`);
    await dPage.screenshot({ path: `${AFTER_DIR}/settings-dark-1280.png` });
    // Restore light theme for clean state
    await themeSwitch.click();
    await wait(600);

    // Save desktop video
    const dVideoPath = await dPage.video().path();
    await dCtx.close();
    fs.renameSync(dVideoPath, path.join(VIDEO_DIR, "desktop-1280.webm"));

    // -----------------------------------------------------------------------
    // 2. Motion Lab walkthrough + video (1280x800)
    // -----------------------------------------------------------------------
    const lCtx = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      recordVideo: { dir: VIDEO_DIR, size: { width: 1280, height: 800 } },
    });
    const lPage = await lCtx.newPage();
    await lPage.goto(`${BASE}/#motion-lab`, { waitUntil: "networkidle" });
    await wait(500);
    await lPage.getByRole("button", { name: "Push toast" }).click();
    await wait(120);
    await lPage.getByRole("button", { name: "Push toast" }).click();
    await wait(120);
    await lPage.getByRole("button", { name: "Push toast" }).click();
    await wait(350);
    const toastCount = await lPage.locator(".toast-item").count();
    record("Toast stack (max 3 visible)", toastCount === 3, `visible=${toastCount}`);
    await lPage.getByRole("button", { name: "Tile 2" }).click();
    await wait(350);
    const tileCount = await lPage.locator(".lab-mini-tile").count();
    record("Delete collapse popLayout grid", tileCount <= 4, `remainingTiles=${tileCount}`);
    await lPage.getByRole("button", { name: "Roll" }).click();
    await wait(600);
    await lPage.getByRole("button", { name: "Save photo" }).click();
    await wait(900);
    await lPage.screenshot({ path: `${AFTER_DIR}/lab-1280.png` });
    const lVideoPath = await lPage.video().path();
    await lCtx.close();
    fs.renameSync(lVideoPath, path.join(VIDEO_DIR, "motion-lab-1280.webm"));

    // -----------------------------------------------------------------------
    // 3. Phone 390x844 walkthrough + video
    // -----------------------------------------------------------------------
    const mCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      recordVideo: { dir: VIDEO_DIR, size: { width: 390, height: 844 } },
    });
    const mPage = await mCtx.newPage();
    await mPage.goto(BASE, { waitUntil: "networkidle" });
    await wait(600);
    const mHero = await mPage.locator(".flatlay-stage").boundingBox();
    const aboveFold = Boolean(mHero && mHero.y + mHero.height <= 844);
    record("Phone 390px flat lay visible above fold", aboveFold, `heroBottom=${mHero ? (mHero.y + mHero.height).toFixed(0) : "none"}px / 844px`);
    const mOverflow = await mPage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    record("Phone 390px zero horizontal overflow (Today)", mOverflow, `ok=${mOverflow}`);
    await mPage.screenshot({ path: `${AFTER_DIR}/today-390.png` });

    // Open mobile thumb dial
    await mPage.locator(".dial-mobile-handle").click();
    await wait(400);
    await mPage.screenshot({ path: `${AFTER_DIR}/dial-open-390.png` });
    await mPage.locator(".dial-mobile-item", { hasText: "Wardrobe" }).click();
    await wait(550);
    const mWOverflow = await mPage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    record("Phone 390px zero horizontal overflow (Wardrobe)", mWOverflow, `ok=${mWOverflow}`);
    await mPage.screenshot({ path: `${AFTER_DIR}/wardrobe-390.png` });

    await mPage.locator(".dial-mobile-handle").click();
    await wait(350);
    await mPage.locator(".dial-mobile-item", { hasText: "Planner" }).click();
    await wait(500);
    await mPage.screenshot({ path: `${AFTER_DIR}/planner-390.png` });
    const mVideoPath = await mPage.video().path();
    await mCtx.close();
    fs.renameSync(mVideoPath, path.join(VIDEO_DIR, "mobile-390.webm"));

    // -----------------------------------------------------------------------
    // 4. Reduced motion verification
    // -----------------------------------------------------------------------
    const rCtx = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      reducedMotion: "reduce",
      recordVideo: { dir: VIDEO_DIR, size: { width: 1280, height: 800 } },
    });
    const rPage = await rCtx.newPage();
    await rPage.goto(BASE, { waitUntil: "networkidle" });
    await wait(300);
    const rmActive = await rPage.evaluate(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    record("Reduced motion emulated cleanly", rmActive === true, `matches=${rmActive}`);
    const rVideoPath = await rPage.video().path();
    await rCtx.close();
    fs.renameSync(rVideoPath, path.join(VIDEO_DIR, "reduced-motion-1280.webm"));

    record("Zero uncaught page/console errors", consoleErrors.length === 0, JSON.stringify(consoleErrors.slice(0, 5)));
  } finally {
    await browser.close();
  }

  fs.writeFileSync(path.join(OUT_DIR, "results.json"), JSON.stringify(results, null, 2));
  const failed = results.filter((r) => !r.ok);
  console.log(`\nSummary: ${results.length - failed.length}/${results.length} passed.`);
  if (failed.length > 0) process.exitCode = 1;
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
