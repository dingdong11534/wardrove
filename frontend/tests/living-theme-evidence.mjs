import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..", "..");
const outDir = path.join(repoRoot, "docs", "motion-evidence");
const afterDir = path.join(outDir, "after");
const videoDir = path.join(outDir, "videos");

fs.mkdirSync(afterDir, { recursive: true });
fs.mkdirSync(videoDir, { recursive: true });

const BASE = "http://127.0.0.1:5173";
const results = [];
function record(name, ok, detail = "") {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} | ${name}${detail ? ` — ${detail}` : ""}`);
}

const browser = await chromium.launch({
  executablePath: "/usr/bin/google-chrome",
  headless: true,
  args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage"],
});

try {
  // =========================================================================
  // 1. DESKTOP 1280x800
  // =========================================================================
  const ctxDesk = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    recordVideo: { dir: videoDir, size: { width: 1280, height: 800 } },
    reducedMotion: "no-preference",
  });
  const page = await ctxDesk.newPage();
  const deskErrors = [];
  page.on("pageerror", (e) => deskErrors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") deskErrors.push(m.text());
  });

  // Seed legacy "right" setting to prove one-time migration resets it to "left"
  await page.addInitScript(() => {
    if (!sessionStorage.getItem("__seeded_legacy")) {
      localStorage.setItem("wardrobe-dial-side", "right");
      localStorage.removeItem("wardrobe-dial-migrated-v2");
      localStorage.removeItem("wardrobe-dial-pos");
      localStorage.setItem("wardrobe-theme", "light");
      sessionStorage.setItem("__seeded_legacy", "1");
    }
  });

  await page.goto(BASE, { waitUntil: "networkidle" });
  await page.waitForTimeout(800);

  // Verify default migrated to left edge and swing tag rendered
  const dockClasses = await page.locator(".dial-dock").getAttribute("class");
  const tagVisible = await page.locator(".swing-tag").isVisible();
  const tagText = (await page.locator(".swing-tag-text").textContent())?.trim();
  record(
    "Migration resets legacy 'right' to 'left' default",
    Boolean(dockClasses?.includes("dial-side-left")) && tagVisible,
    `classes="${dockClasses}", tagText="${tagText}"`
  );
  const todayAccent = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--accent").trim());
  record(
    "Today outfit rethemes page accent away from default #8A2432",
    todayAccent !== "rgb(138, 36, 50)",
    `todayAccent=${todayAccent}`
  );
  await page.screenshot({ path: path.join(afterDir, "living-today-1280.png") });

  // Verify Magnetic primary button leans toward cursor while hit box stays stationary
  const magOuter = page.locator(".magnetic-outer").first();
  const magBtn = magOuter.locator("button").first();
  const outerBoxBefore = await magOuter.boundingBox();
  const btnTBefore = await magBtn.evaluate((el) => getComputedStyle(el).transform);
  if (outerBoxBefore) {
    await page.mouse.move(outerBoxBefore.x + outerBoxBefore.width + 20, outerBoxBefore.y + outerBoxBefore.height / 2, { steps: 6 });
    await page.waitForTimeout(260);
    const outerBoxAfter = await magOuter.boundingBox();
    const btnTAfter = await magBtn.evaluate((el) => getComputedStyle(el).transform);
    const hitStationary =
      Math.abs((outerBoxAfter?.x ?? 0) - outerBoxBefore.x) < 0.5 &&
      Math.abs((outerBoxAfter?.y ?? 0) - outerBoxBefore.y) < 0.5;
    record(
      "Magnetic primary button leans while hit box stays still",
      hitStationary && btnTAfter !== btnTBefore,
      `before=${btnTBefore}, after=${btnTAfter}, hitStationary=${hitStationary}`
    );
    await page.mouse.move(640, 400);
    await page.waitForTimeout(200);
  }

  // Hover swing tag -> flips & unfolds inward on left edge
  const tagBox = await page.locator(".swing-tag").boundingBox();
  if (tagBox) {
    await page.mouse.move(tagBox.x + tagBox.width / 2, tagBox.y + tagBox.height / 2);
    await page.waitForTimeout(550);
  }
  const arcOpenOnHover = await page.locator(".dial-arc-panel").isVisible();
  record("Swing tag unfolds into half-circle arc on hover", arcOpenOnHover, `open=${arcOpenOnHover}`);
  await page.screenshot({ path: path.join(afterDir, "swing-tag-open-1280.png") });

  // Leave -> folds back after 300ms delay (+ crisp 220ms exit animation)
  await page.mouse.move(640, 400);
  await page.waitForTimeout(760);
  const arcClosedAfterLeave = !(await page.locator(".dial-arc-panel").isVisible());
  record("Dial folds back after 300ms pointer leave", arcClosedAfterLeave, `closed=${arcClosedAfterLeave}`);

  // Drag swing tag from LEFT edge to RIGHT edge at a new height (~260px) and reload
  const dragStart = await page.locator(".swing-tag").boundingBox();
  if (dragStart) {
    const sx = dragStart.x + dragStart.width / 2;
    const sy = dragStart.y + dragStart.height / 2;
    await page.mouse.move(sx, sy);
    await page.mouse.down();
    await page.mouse.move(1180, 260, { steps: 14 });
    await page.mouse.up();
    await page.waitForTimeout(850);
  }
  const dockAfterDrag = await page.locator(".dial-dock").getAttribute("class");
  record(
    "Dial dragged to right edge and snapped",
    Boolean(dockAfterDrag?.includes("dial-side-right")),
    `classes="${dockAfterDrag}"`
  );
  await page.screenshot({ path: path.join(afterDir, "swing-tag-right-1280.png") });

  await page.reload({ waitUntil: "networkidle" });
  await page.waitForTimeout(600);
  const dockAfterReload = await page.locator(".dial-dock").getAttribute("class");
  record(
    "Dial edge position persisted after reload (desktop)",
    Boolean(dockAfterReload?.includes("dial-side-right")),
    `classes="${dockAfterReload}"`
  );

  // Drag back to LEFT edge so subsequent views test left default nicely
  const rightBox = await page.locator(".swing-tag").boundingBox();
  if (rightBox) {
    await page.mouse.move(rightBox.x + rightBox.width / 2, rightBox.y + rightBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(60, 400, { steps: 14 });
    await page.mouse.up();
    await page.waitForTimeout(800);
  }

  // Test ThemeArcButton: Light -> Dark -> Night -> Reload -> Light
  const getRootTheme = () =>
    page.evaluate(() => ({
      theme: document.documentElement.getAttribute("data-theme"),
      bg: getComputedStyle(document.documentElement).getPropertyValue("--bg").trim(),
      accent: getComputedStyle(document.documentElement).getPropertyValue("--accent").trim(),
    }));

  const lightSnap = await getRootTheme();
  await page.locator(".theme-arc-trigger").click();
  await page.waitForTimeout(350);
  await page.getByRole("menuitemradio", { name: "Dark" }).click();
  await page.waitForTimeout(850);
  const darkSnap = await getRootTheme();
  await page.screenshot({ path: path.join(afterDir, "theme-dark-1280.png") });

  await page.locator(".theme-arc-trigger").click();
  await page.waitForTimeout(350);
  await page.getByRole("menuitemradio", { name: "Night" }).click();
  await page.waitForTimeout(850);
  const nightSnap = await getRootTheme();
  await page.screenshot({ path: path.join(afterDir, "theme-night-1280.png") });

  record(
    "Theme arc switches Light -> Dark -> Night",
    lightSnap.theme === "light" && darkSnap.theme === "dark" && nightSnap.theme === "night" && darkSnap.bg !== nightSnap.bg,
    `light=${lightSnap.bg}, dark=${darkSnap.bg}, night=${nightSnap.bg}`
  );

  // Reload confirms Night persisted in localStorage even with backend schema untouched
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForTimeout(600);
  const nightReload = await getRootTheme();
  record(
    "Night theme persisted after reload",
    nightReload.theme === "night",
    `theme=${nightReload.theme}, bg=${nightReload.bg}`
  );

  // Switch back to Light
  await page.locator(".theme-arc-trigger").click();
  await page.waitForTimeout(350);
  await page.getByRole("menuitemradio", { name: "Light" }).click();
  await page.waitForTimeout(850);

  // Hovering a tile in Wardrobe must NOT retheme page --bg / --accent
  await page.locator(".swing-tag").hover();
  await page.waitForTimeout(450);
  await page.locator(".dial-arc-item", { hasText: "Wardrobe" }).click();
  // Wait for 150ms ambient clear debounce + 600ms @property revert transition to settle
  await page.waitForTimeout(1050);
  const beforeTileHover = await getRootTheme();
  const firstTile = page.locator(".garment-tile").first();
  if ((await firstTile.count()) > 0) {
    await firstTile.hover();
    await page.waitForTimeout(350);
  }
  const afterTileHover = await getRootTheme();
  record(
    "Hovering a wardrobe tile does not retheme page",
    beforeTileHover.bg === afterTileHover.bg && beforeTileHover.accent === afterTileHover.accent,
    `before=${beforeTileHover.accent}, after=${afterTileHover.accent}`
  );

  // #motion-lab Theme Engine panel: apply color -> verify change -> revert -> verify restore
  await page.goto(`${BASE}/#motion-lab`, { waitUntil: "networkidle" });
  await page.waitForTimeout(800);
  const baseAccent = (await getRootTheme()).accent;
  await page.locator("#lab-color-input").fill("#9F4726");
  await page.waitForTimeout(250);
  await page.getByRole("button", { name: "Apply to page" }).click();
  await page.waitForTimeout(900);
  const appliedAccent = (await getRootTheme()).accent;
  await page.screenshot({ path: path.join(afterDir, "lab-theme-1280.png") });
  await page.getByRole("button", { name: "Revert page" }).click();
  await page.waitForTimeout(900);
  const revertedAccent = (await getRootTheme()).accent;
  record(
    "Living theme applies garment/hex color and reverts smoothly",
    appliedAccent !== baseAccent && revertedAccent === baseAccent,
    `base=${baseAccent}, applied=${appliedAccent}, reverted=${revertedAccent}`
  );

  const overflowDesk = await page.evaluate(
    () => document.documentElement.scrollWidth <= window.innerWidth + 1
  );
  record("Desktop zero horizontal overflow", overflowDesk, `ok=${overflowDesk}`);
  record("Desktop zero console/page errors", deskErrors.length === 0, JSON.stringify(deskErrors));

  const deskVid = await page.video().path();
  await ctxDesk.close();
  fs.renameSync(deskVid, path.join(videoDir, "living-desktop-1280.webm"));

  // =========================================================================
  // 2. PHONE 390x844
  // =========================================================================
  const ctxMob = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    recordVideo: { dir: videoDir, size: { width: 390, height: 844 } },
    reducedMotion: "no-preference",
  });
  const mPage = await ctxMob.newPage();
  const mobErrors = [];
  mPage.on("pageerror", (e) => mobErrors.push(e.message));
  mPage.on("console", (m) => {
    if (m.type() === "error") mobErrors.push(m.text());
  });

  await mPage.goto(BASE, { waitUntil: "networkidle" });
  await mPage.waitForTimeout(800);

  const mobDockInit = await mPage.locator(".dial-dock").getAttribute("class");
  record(
    "Phone default dial is left-edge swing tag",
    Boolean(mobDockInit?.includes("dial-side-left")),
    `classes="${mobDockInit}"`
  );
  await mPage.screenshot({ path: path.join(afterDir, "swing-tag-390.png") });

  // Tap to open on phone
  await mPage.locator(".swing-tag").tap();
  await mPage.waitForTimeout(450);
  const mobArcOpen = await mPage.locator(".dial-arc-panel").isVisible();
  record("Phone tap opens inward half-circle arc", mobArcOpen, `open=${mobArcOpen}`);
  await mPage.screenshot({ path: path.join(afterDir, "swing-tag-open-390.png") });

  // Tap outside to close
  await mPage.mouse.click(340, 140);
  await mPage.waitForTimeout(350);

  // Drag tag across phone screen from left to right edge
  const mBox = await mPage.locator(".swing-tag").boundingBox();
  if (mBox) {
    await mPage.mouse.move(mBox.x + mBox.width / 2, mBox.y + mBox.height / 2);
    await mPage.mouse.down();
    await mPage.mouse.move(340, 620, { steps: 14 });
    await mPage.mouse.up();
    await mPage.waitForTimeout(800);
  }
  await mPage.reload({ waitUntil: "networkidle" });
  await mPage.waitForTimeout(600);
  const mobDockReload = await mPage.locator(".dial-dock").getAttribute("class");
  record(
    "Phone dragged dial persisted on right edge after reload",
    Boolean(mobDockReload?.includes("dial-side-right")),
    `classes="${mobDockReload}"`
  );
  await mPage.screenshot({ path: path.join(afterDir, "swing-tag-right-390.png") });

  // Switch to Night via ThemeArcButton on phone
  await mPage.locator(".theme-arc-trigger").click();
  await mPage.waitForTimeout(350);
  await mPage.getByRole("menuitemradio", { name: "Night" }).click();
  await mPage.waitForTimeout(850);
  await mPage.screenshot({ path: path.join(afterDir, "night-390.png") });

  const overflowMob = await mPage.evaluate(
    () => document.documentElement.scrollWidth <= window.innerWidth + 1
  );
  record("Phone 390px zero horizontal overflow", overflowMob, `ok=${overflowMob}`);
  record("Phone zero console/page errors", mobErrors.length === 0, JSON.stringify(mobErrors));

  const mobVid = await mPage.video().path();
  await ctxMob.close();
  fs.renameSync(mobVid, path.join(videoDir, "living-mobile-390.webm"));
} finally {
  await browser.close();
}

fs.writeFileSync(path.join(outDir, "living-theme-results.json"), JSON.stringify(results, null, 2));
const failed = results.filter((r) => !r.ok);
console.log(`\nSummary: ${results.length - failed.length}/${results.length} passed.`);
if (failed.length > 0) process.exit(1);
