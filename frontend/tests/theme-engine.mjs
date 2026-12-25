/**
 * Automated OKLCH theme engine verification:
 * - Parses EVERY key/hex in backend/app/services/colour_engine.py's FASHION_COLOR_HEX
 * - Runs each through Light, Dark, and Night modes (at strength 0.75 & 1.0)
 * - Asserts WCAG contrast >= 4.5:1 for text (ink, muted, accent, accentInk)
 *   and >= 3.0:1 for control edges against BOTH --bg and --surface
 * - Asserts Doc 05 acceptance checks: hue wraparound, neutral lightness-only,
 *   beige calm (no cream background), black vs navy separation, tiny accent preservation.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execSync } from "node:child_process";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const frontendDir = path.resolve(__dirname, "..");
const outFile = path.join(__dirname, ".theme-engine.bundle.mjs");

// Bundle TS engine via Vite's installed esbuild
execSync(
  `npx esbuild src/theme/engine.ts --bundle --format=esm --platform=node --outfile="${outFile}"`,
  { cwd: frontendDir, stdio: "inherit" }
);

const engine = await import(`file://${outFile}`);
const { deriveThemeFromColors, hexToOklch, hueDistanceDeg } = engine;

// Extract FASHION_COLOR_HEX directly from backend/app/services/colour_engine.py
const pyPath = path.resolve(frontendDir, "..", "backend", "app", "services", "colour_engine.py");
const pySource = fs.readFileSync(pyPath, "utf8");
const dictMatch = pySource.match(/FASHION_COLOR_HEX:\s*dict\[str,\s*str\]\s*=\s*\{([\s\S]*?)\}/);
if (!dictMatch) throw new Error("Could not locate FASHION_COLOR_HEX in colour_engine.py");

const entries = [...dictMatch[1].matchAll(/"([^"]+)":\s*"(#[0-9A-Fa-f]{6})"/g)].map((m) => ({
  name: m[1],
  hex: m[2],
}));

if (entries.length < 50) {
  throw new Error(`Expected ~58 FASHION_COLOR_HEX entries, parsed ${entries.length}`);
}

const failures = [];
const modes = ["light", "dark", "night"];
const strengths = [0.75, 1.0];

for (const { name, hex } of entries) {
  for (const mode of modes) {
    for (const s of strengths) {
      const t = deriveThemeFromColors([{ hex, share: 1 }], mode, s);
      const c = t.contrasts;
      const check = (label, val, min) => {
        if (val < min) {
          failures.push(`${name} (${hex}) [${mode} s=${s}] ${label}=${val} < ${min}`);
        }
      };
      check("inkOnBg", c.inkOnBg, 4.5);
      check("inkOnSurface", c.inkOnSurface, 4.5);
      check("mutedOnBg", c.mutedOnBg, 4.5);
      check("mutedOnSurface", c.mutedOnSurface, 4.5);
      check("accentOnBg", c.accentOnBg, 4.5);
      check("accentOnSurface", c.accentOnSurface, 4.5);
      check("accentInkOnAccent", c.accentInkOnAccent, 4.5);
      check("controlOnBg", c.controlOnBg, 3.0);
      check("controlOnSurface", c.controlOnSurface, 3.0);
    }
  }
}

// Doc 05 acceptance checks
const wrap = hueDistanceDeg(358, 2);
if (Math.abs(wrap - 4) > 0.001) failures.push(`Hue wraparound expected 4, got ${wrap}`);

for (const neutralName of ["black", "white", "grey", "light grey", "charcoal"]) {
  const entry = entries.find((e) => e.name === neutralName);
  const t = deriveThemeFromColors([{ hex: entry.hex, share: 1 }], "light", 1.0);
  if (!t.isAchromatic) failures.push(`Neutral ${neutralName} should be achromatic`);
  const bgOk = hexToOklch(t.bg);
  if (bgOk.C > 0.005) failures.push(`Neutral ${neutralName} introduced chroma ${bgOk.C} into --bg`);
}

// Beige must NEVER turn the page cream
const beige = entries.find((e) => e.name === "beige");
const beigeLight = deriveThemeFromColors([{ hex: beige.hex, share: 1 }], "light", 1.0);
const beigeBgOk = hexToOklch(beigeLight.bg);
if (beigeBgOk.C > 0.006 || beigeBgOk.L < 0.985) {
  failures.push(`Beige background too creamy: L=${beigeBgOk.L.toFixed(3)}, C=${beigeBgOk.C.toFixed(4)}`);
}

// Black vs navy separation (Doc 05 acceptance case)
const black = entries.find((e) => e.name === "black");
const navy = entries.find((e) => e.name === "navy");
const tBlack = deriveThemeFromColors([{ hex: black.hex, share: 1 }], "light", 1.0);
const tNavy = deriveThemeFromColors([{ hex: navy.hex, share: 1 }], "light", 1.0);
if (!tBlack.isAchromatic || tNavy.isAchromatic) {
  failures.push("Expected black achromatic and navy chromatic");
}

// Tiny high-chroma focal accent (rust 12% + ivory 88%) still preserves chromatic rust accent
const ivory = entries.find((e) => e.name === "ivory");
const rust = entries.find((e) => e.name === "rust");
const tMixed = deriveThemeFromColors(
  [
    { hex: ivory.hex, share: 0.88 },
    { hex: rust.hex, share: 0.12 },
  ],
  "light",
  0.85
);
if (tMixed.isAchromatic) failures.push("Expected ivory + 12% rust to preserve rust focal accent");

// Remove temporary bundle
fs.unlinkSync(outFile);

if (failures.length > 0) {
  console.error(`FAIL (${failures.length}):\n` + failures.slice(0, 30).join("\n"));
  process.exit(1);
}

console.log(
  `PASS: ${entries.length} FASHION_COLOR_HEX colors × ${modes.length} modes × ${strengths.length} strengths ` +
    `(${entries.length * modes.length * strengths.length} themes) + Doc 05 acceptance checks.`
);
console.log(
  `Sample Night (default): bg=${deriveThemeFromColors([], "night", 0).bg}, ` +
    `surface=${deriveThemeFromColors([], "night", 0).surface}, ` +
    `accent=${deriveThemeFromColors([], "night", 0).accent}`
);
console.log(
  `Sample Beige (light, s=1.0): bg=${beigeLight.bg} (L=${beigeBgOk.L.toFixed(3)}, C=${beigeBgOk.C.toFixed(4)}), ` +
    `accent=${beigeLight.accent}, tone="${beigeLight.toneLabel}"`
);

