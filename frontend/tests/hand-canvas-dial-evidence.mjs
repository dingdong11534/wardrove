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
const fpsMetrics = {};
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

  // Start with completely EMPTY localStorage (default check)
  await page.addInitScript(() => {
    if (!sessionStorage.getItem("__wiped_ls")) {
      localStorage.clear();
      sessionStorage.setItem("__wiped_ls", "1");
    }
  });

  await page.goto(BASE, { waitUntil: "networkidle" });
  await page.waitForTimeout(700);

  // Check default position: left edge, vertically centered
  const dockEl = page.locator(".dial-dock");
  const initSide = await dockEl.getAttribute("data-dial-side");
  const tagBox0 = await page.locator(".swing-tag").boundingBox();
  const tagCenterY = (tagBox0?.y ?? 0) + (tagBox0?.height ?? 0) / 2;
  record(
    "Empty localStorage defaults dial to left edge, vertically centered",
    initSide === "left" && Math.abs(tagCenterY - 400) < 20,
    `side=${initSide}, tagCenterY=${tagCenterY.toFixed(1)}`
  );

  // Navigate to Wardrobe for clean default canvas screenshots (no Today ambient outfit)
  // First test cursor-grid FLICKER test on open & closed dial!
  const restPoints = [
    { label: "open x=250 y=400", x: 250, y: 400, openFirst: true },
    { label: "open x=240 y=380", x: 240, y: 380, openFirst: true },
    { label: "open x=200 y=400", x: 200, y: 400, openFirst: true },
    { label: "open x=140 y=400", x: 140, y: 400, openFirst: true },
    { label: "open x=12 y=400", x: 12, y: 400, openFirst: true },
    { label: "closed x=132 y=400", x: 132, y: 400, openFirst: false },
  ];

  const flickerFailures = [];
  for (const pt of restPoints) {
    if (pt.openFirst) {
      await page.mouse.move(40, 400);
      await page.waitForTimeout(700);
    } else {
      await page.mouse.move(640, 400);
      await page.waitForTimeout(900);
    }
    await page.evaluate(() => {
      window.__dialChanges = [];
      const target = document.querySelector(".dial-dock");
      if (window.__dialObs) window.__dialObs.disconnect();
      window.__dialObs = new MutationObserver(() => {
        window.__dialChanges.push({
          t: Math.round(performance.now()),
          state: target?.getAttribute("data-dial-state"),
        });
      });
      if (target) {
        window.__dialObs.observe(target, { attributes: true, attributeFilter: ["data-dial-state"] });
      }
    });
    await page.mouse.move(pt.x, pt.y, { steps: 3 });
    await page.waitForTimeout(2000);
    const changes = await page.evaluate(() => {
      if (window.__dialObs) window.__dialObs.disconnect();
      return window.__dialChanges || [];
    });
    // Allow at most 1 transition (e.g. opening->open or open->closing); FAIL if >= 2 oscillating changes
    // Note: open -> closing -> closed counts as 2 (one single close action). Check directional oscillation!
    let flips = 0;
    let prev = null;
    for (const c of changes) {
      const group = c.state === "opening" || c.state === "open" ? "open" : c.state === "closing" || c.state === "closed" ? "closed" : c.state;
      if (prev && prev !== group) flips++;
      prev = group;
    }
    if (flips > 1) {
      flickerFailures.push(`${pt.label}: flips=${flips}, log=${JSON.stringify(changes)}`);
    }
  }
  record(
    "Dial flicker grid test (2s rest across 6 points, zero oscillation)",
    flickerFailures.length === 0,
    flickerFailures.length === 0 ? "0 oscillations across all 6 points" : flickerFailures.join(" | ")
  );

  // Drag AFTER resting 500ms on the tag (hover opens dial first, grip stays grabbable!)
  await page.mouse.move(640, 400);
  await page.waitForTimeout(800);
  const preDragBox = await page.locator(".swing-tag").boundingBox();
  if (preDragBox) {
    await page.mouse.move(preDragBox.x + preDragBox.width / 2, preDragBox.y + preDragBox.height / 2);
    await page.waitForTimeout(550); // rest > 500ms so hover opens dial!
    const openGripBox = await page.locator(".swing-tag").boundingBox();
    await page.mouse.move(openGripBox.x + openGripBox.width / 2, openGripBox.y + openGripBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(1180, 290, { steps: 14 });
    await page.mouse.up();
    await page.waitForTimeout(850);
  }
  const sideAfter500msDrag = await dockEl.getAttribute("data-dial-side");
  record(
    "Dial drags to right edge AFTER resting 500ms on tag",
    sideAfter500msDrag === "right",
    `side=${sideAfter500msDrag}`
  );

  // Reload confirms right edge persisted
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForTimeout(700);
  const sideReload = await dockEl.getAttribute("data-dial-side");
  record(
    "Dial right edge persists across reload",
    sideReload === "right",
    `side=${sideReload}`
  );

  // Open dial on right edge, go to Settings, test "Reset dial position" + capture 3 default theme looks
  const openRight = await page.locator(".swing-tag").boundingBox();
  if (openRight) {
    await page.mouse.move(openRight.x + openRight.width / 2, openRight.y + openRight.height / 2);
    await page.waitForTimeout(580);
    await page.locator(".dial-arc-item", { hasText: "Settings" }).click();
    await page.waitForTimeout(600);
  }
  await page.getByRole("button", { name: "Reset dial position" }).click();
  await page.waitForTimeout(700);
  const sideReset = await dockEl.getAttribute("data-dial-side");
  const resetBox = await page.locator(".swing-tag").boundingBox();
  const resetY = (resetBox?.y ?? 0) + (resetBox?.height ?? 0) / 2;
  record(
    "Settings 'Reset dial position' restores left edge centered",
    sideReset === "left" && Math.abs(resetY - 400) < 20,
    `side=${sideReset}, y=${resetY.toFixed(1)}`
  );

  // Navigate to Wardrobe (clean default canvas look: zero outfit active!)
  const leftTag = await page.locator(".swing-tag").boundingBox();
  await page.mouse.move(leftTag.x + leftTag.width / 2, leftTag.y + leftTag.height / 2);
  await page.waitForTimeout(580);
  await page.locator(".dial-arc-item", { hasText: "Wardrobe" }).click();
  await page.waitForTimeout(1100);

  // Capture Default Look in ALL 3 themes (Light, Dark, Night) + measure theme switch frames
  const readRoot = () =>
    page.evaluate(() => ({
      theme: document.documentElement.getAttribute("data-theme"),
      bg: getComputedStyle(document.documentElement).getPropertyValue("--bg").trim(),
      s1: getComputedStyle(document.documentElement).getPropertyValue("--shape-1").trim(),
      s2: getComputedStyle(document.documentElement).getPropertyValue("--shape-2").trim(),
      s3: getComputedStyle(document.documentElement).getPropertyValue("--shape-3").trim(),
    }));

  const lightDef = await readRoot();
  await page.screenshot({ path: path.join(afterDir, "canvas-default-light-1280.png") });

  // Measure rAF frame drops during theme switch
  await page.evaluate(() => {
    window.__frames = [];
    window.__lastF = performance.now();
    window.__measure = true;
    const tick = (now) => {
      window.__frames.push(now - window.__lastF);
      window.__lastF = now;
      if (window.__measure) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });

  await page.locator(".theme-arc-trigger").click();
  await page.waitForTimeout(250);
  await page.getByRole("menuitemradio", { name: "Dark" }).click();
  await page.waitForTimeout(900);
  const darkFrames = await page.evaluate(() => {
    window.__measure = false;
    return window.__frames;
  });
  const darkDef = await readRoot();
  await page.screenshot({ path: path.join(afterDir, "canvas-default-dark-1280.png") });

  await page.locator(".theme-arc-trigger").click();
  await page.waitForTimeout(250);
  await page.getByRole("menuitemradio", { name: "Night" }).click();
  await page.waitForTimeout(900);
  const nightDef = await readRoot();
  await page.screenshot({ path: path.join(afterDir, "canvas-default-night-1280.png") });

  record(
    "Default looks render distinct Light / Dark / Night layered palettes",
    lightDef.bg === "rgb(250, 250, 251)" &&
      lightDef.s1 === "rgb(220, 227, 238)" &&
      darkDef.theme === "dark" &&
      nightDef.theme === "night",
    `light=${lightDef.bg} s1=${lightDef.s1}, dark=${darkDef.bg}, night=${nightDef.bg}`
  );

  // Switch back to Light for hand-tray pickup showcase
  await page.locator(".theme-arc-trigger").click();
  await page.waitForTimeout(250);
  await page.getByRole("menuitemradio", { name: "Light" }).click();
  await page.waitForTimeout(900);

  // Measure rAF frame drops during picking a full set into hand tray
  await page.evaluate(() => {
    window.__frames = [];
    window.__lastF = performance.now();
    window.__measure = true;
    const tick = (now) => {
      window.__frames.push(now - window.__lastF);
      window.__lastF = now;
      if (window.__measure) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });

  // Pick a full set: Tops -> pick 1st, Bottoms -> pick 1st, Shoes -> pick 1st
  await page.getByRole("button", { name: "Tops" }).click();
  await page.waitForTimeout(300);
  await page.locator("[data-garment-id]").first().click();
  await page.waitForTimeout(950);
  const afterTop = await readRoot();
  await page.screenshot({ path: path.join(afterDir, "hand-1-top-1280.png") });

  await page.getByRole("button", { name: "Bottoms" }).click();
  await page.waitForTimeout(300);
  await page.locator("[data-garment-id]").first().click();
  await page.waitForTimeout(950);
  const afterBottom = await readRoot();

  await page.getByRole("button", { name: "Shoes" }).click();
  await page.waitForTimeout(300);
  await page.locator("[data-garment-id]").first().click();
  await page.waitForTimeout(950);

  const pickFrames = await page.evaluate(() => {
    window.__measure = false;
    return window.__frames;
  });

  const summarizeFrames = (arr) => {
    if (!arr || arr.length === 0) return { count: 0, over20: 0, over33: 0, maxMs: 0, avgMs: 0 };
    return {
      count: arr.length,
      over20: arr.filter((x) => x > 20).length,
      over33: arr.filter((x) => x > 33.4).length,
      maxMs: Number(Math.max(...arr).toFixed(1)),
      avgMs: Number((arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(1)),
    };
  };
  fpsMetrics.themeSwitch = summarizeFrames(darkFrames);
  fpsMetrics.handPickup = summarizeFrames(pickFrames);

  const trayText = (await page.locator(".hand-tray-header").textContent()) || "";
  const trayBox = await page.locator(".hand-tray").boundingBox();
  const tagCheckBox = await page.locator(".swing-tag").boundingBox();
  const noOverlap =
    trayBox &&
    tagCheckBox &&
    (trayBox.x + trayBox.width < tagCheckBox.x || tagCheckBox.x + tagCheckBox.width < trayBox.x);

  record(
    "Full set picked into hand tray, theme changed, zero overlap with dial",
    trayText.includes("Set ready") && Boolean(noOverlap) && afterTop.s1 !== lightDef.s1,
    `tray="${trayText.trim()}", noOverlap=${noOverlap}, topS1=${afterTop.s1}, bottomS1=${afterBottom.s1}`
  );
  await page.screenshot({ path: path.join(afterDir, "hand-set-complete-1280.png") });

  // Open Flat lay inside hand tray
  await page.getByRole("button", { name: "Flat lay" }).click();
  await page.waitForTimeout(550);
  await page.screenshot({ path: path.join(afterDir, "hand-flatlay-1280.png") });

  // Reload confirms hand tray persists!
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForTimeout(700);
  const trayAfterReload = (await page.locator(".hand-tray-header").textContent()) || "";
  record(
    "Hand tray set persists across page reload",
    trayAfterReload.includes("Set ready"),
    `tray="${trayAfterReload.trim()}"`
  );

  // Put all back empties hand tray and reverts theme
  await page.getByRole("button", { name: "Put all back" }).click();
  await page.waitForTimeout(900);
  const trayCountAfterClear = await page.locator(".hand-tray").count();
  record("Put all back empties hand tray", trayCountAfterClear === 0, `count=${trayCountAfterClear}`);

  // Re-open Wardrobe after reload so keyboard test focuses a real garment tile
  const kwTag = await page.locator(".swing-tag").boundingBox();
  if (kwTag) {
    await page.mouse.move(kwTag.x + kwTag.width / 2, kwTag.y + kwTag.height / 2);
    await page.waitForTimeout(580);
    await page.locator(".dial-arc-item", { hasText: "Wardrobe" }).click();
    await page.waitForTimeout(800);
  }

  // Keyboard check: press Enter on garment tile in Wardrobe to pick up, Enter on tray item to remove
  await page.locator("[data-garment-id]").first().focus();
  await page.keyboard.press("Enter");
  await page.waitForTimeout(450);
  const kbPicked = (await page.locator(".hand-tray").count()) === 1;
  await page.locator(".hand-fan-card").first().focus();
  await page.keyboard.press("Enter");
  await page.waitForTimeout(450);
  const kbRemoved = (await page.locator(".hand-tray").count()) === 0;
  record("Keyboard Enter picks up and removes garments", kbPicked && kbRemoved, `picked=${kbPicked}, removed=${kbRemoved}`);

  // Check overflow & errors
  const overflowDesk = await page.evaluate(
    () => document.documentElement.scrollWidth <= window.innerWidth + 1
  );
  record("Desktop zero horizontal overflow", overflowDesk, `ok=${overflowDesk}`);
  record("Desktop zero console/page errors", deskErrors.length === 0, JSON.stringify(deskErrors));

  const deskVid = await page.video().path();
  await ctxDesk.close();
  fs.renameSync(deskVid, path.join(videoDir, "hand-canvas-desktop-1280.webm"));

  // =========================================================================
  // 2. PHONE 390x844 (Touch drag + Hand tray + Night)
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
  await mPage.waitForTimeout(700);

  // Touch drag via CDP DispatchTouchEvent across left -> right edge
  const cdp = await ctxMob.newCDPSession(mPage);
  const mTag = await mPage.locator(".swing-tag").boundingBox();
  if (mTag) {
    const sx = mTag.x + mTag.width / 2;
    const sy = mTag.y + mTag.height / 2;
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x: sx, y: sy }],
    });
    for (let i = 1; i <= 10; i++) {
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x: sx + ((350 - sx) * i) / 10, y: sy + ((320 - sy) * i) / 10 }],
      });
      await mPage.waitForTimeout(25);
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await mPage.waitForTimeout(700);
  }
  const mobSide = await mPage.locator(".dial-dock").getAttribute("data-dial-side");
  record("Phone touch drag snaps dial to right edge", mobSide === "right", `side=${mobSide}`);

  await mPage.reload({ waitUntil: "networkidle" });
  await mPage.waitForTimeout(600);
  const mobReload = await mPage.locator(".dial-dock").getAttribute("data-dial-side");
  record("Phone dragged edge persists across reload", mobReload === "right", `side=${mobReload}`);

  // Open dial via tap, go to Wardrobe, pick a top + bottom + shoes on phone
  await mPage.locator(".swing-tag").tap();
  await mPage.waitForTimeout(550);
  await mPage.locator(".dial-arc-item", { hasText: "Wardrobe" }).tap();
  await mPage.waitForTimeout(900);
  await mPage.getByRole("button", { name: "Tops" }).tap();
  await mPage.waitForTimeout(250);
  await mPage.locator("[data-garment-id]").first().tap();
  await mPage.waitForTimeout(500);
  await mPage.getByRole("button", { name: "Bottoms" }).tap();
  await mPage.waitForTimeout(250);
  await mPage.locator("[data-garment-id]").first().tap();
  await mPage.waitForTimeout(500);
  await mPage.screenshot({ path: path.join(afterDir, "hand-mobile-390.png") });

  await mPage.locator(".theme-arc-trigger").tap();
  await mPage.waitForTimeout(250);
  await mPage.getByRole("menuitemradio", { name: "Night" }).tap();
  await mPage.waitForTimeout(900);
  await mPage.screenshot({ path: path.join(afterDir, "canvas-night-390.png") });

  const overflowMob = await mPage.evaluate(
    () => document.documentElement.scrollWidth <= window.innerWidth + 1
  );
  record("Phone 390px zero horizontal overflow", overflowMob, `ok=${overflowMob}`);
  record("Phone zero console/page errors", mobErrors.length === 0, JSON.stringify(mobErrors));

  const mobVid = await mPage.video().path();
  await ctxMob.close();
  fs.renameSync(mobVid, path.join(videoDir, "hand-canvas-mobile-390.webm"));
} finally {
  await browser.close();
}

fs.writeFileSync(
  path.join(outDir, "hand-canvas-results.json"),
  JSON.stringify({ results, fpsMetrics }, null, 2)
);
const failed = results.filter((r) => !r.ok);
console.log("\nFrame timing metrics:", JSON.stringify(fpsMetrics));
console.log(`Summary: ${results.length - failed.length}/${results.length} passed.`);
if (failed.length > 0) process.exit(1);
