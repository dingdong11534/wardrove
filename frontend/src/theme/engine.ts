import type { Garment, PaletteSwatch } from "../types";

export type AppThemeMode = "light" | "dark" | "night";

export interface OklchColor {
  L: number;
  C: number;
  h: number | null; // null near neutral axis (unstable hue)
}

export interface DerivedThemeTokens {
  bg: string;
  surface: string;
  line: string;
  control: string;
  muted: string;
  ink: string;
  accent: string;
  accentInk: string;
  washA: string;
  washB: string;
  mode: AppThemeMode;
  isAchromatic: boolean;
  toneLabel: string; // Always labelled "PCCS-inspired" approximation, never official JCRI
  sourceHue: number | null;
  sourceHex: string | null;
  contrasts: {
    inkOnBg: number;
    inkOnSurface: number;
    mutedOnBg: number;
    mutedOnSurface: number;
    accentOnBg: number;
    accentOnSurface: number;
    accentInkOnAccent: number;
    controlOnBg: number;
    controlOnSurface: number;
  };
}

export interface ColorInput {
  hex: string;
  share?: number;
  role?: string;
}

// Existing 7-token defaults from frontend/src/styles/tokens.css
export const DEFAULT_HEX_TOKENS: Record<"light" | "dark", {
  bg: string;
  surface: string;
  line: string;
  control: string;
  muted: string;
  ink: string;
  accent: string;
}> = {
  light: {
    bg: "#FFFFFF",
    surface: "#F5F3F4",
    line: "#E3DFE1",
    control: "#8A8285",
    muted: "#665E62",
    ink: "#1C181A",
    accent: "#8A2432",
  },
  dark: {
    bg: "#151214",
    surface: "#211D1F",
    line: "#383235",
    control: "#7A7276",
    muted: "#ADA4A8",
    ink: "#F3F0F1",
    accent: "#EE929E",
  },
};

// Matches backend/app/services/colour_engine.py role weighting
export const ROLE_AREA_WEIGHTS: Record<string, number> = {
  one_piece: 0.68,
  top: 0.42,
  bottom: 0.36,
  layer: 0.34,
  dupatta: 0.16,
  footwear: 0.09,
  accessory: 0.05,
};

// Low-chroma threshold in OKLCH (distinct from CIELAB C* < 10.0 per Doc 05)
const OKLCH_NEUTRAL_CHROMA = 0.032;

// Hue reference for Night's deep ai/indigo character, computed strictly from the existing
// navy/indigo hex values already present in backend/app/services/colour_engine.py
// (Doc 05 names ai/aizome qualitatively without numeric hex values).
const NIGHT_AI_REFERENCE_HEX = "#1E2A44"; // colour_engine.py FASHION_COLOR_HEX["navy"]

export function hexToRgb(hex: string): [number, number, number] | null {
  if (!hex) return null;
  const clean = hex.trim().replace(/^#/, "");
  const full =
    clean.length === 3
      ? clean
          .split("")
          .map((c) => c + c)
          .join("")
      : clean;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return null;
  return [
    parseInt(full.slice(0, 2), 16),
    parseInt(full.slice(2, 4), 16),
    parseInt(full.slice(4, 6), 16),
  ];
}

function clamp01(x: number): number {
  return Math.max(0, Math.min(1, x));
}

function srgbToLinear(c: number): number {
  const v = clamp01(c);
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

function linearToSrgb(c: number): number {
  const v = clamp01(c);
  return v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
}

export function rgbToHex(r: number, g: number, b: number): string {
  const toByte = (x: number) =>
    Math.round(clamp01(x) * 255)
      .toString(16)
      .padStart(2, "0");
  return `#${toByte(r)}${toByte(g)}${toByte(b)}`.toUpperCase();
}

export function hexToOklab(hex: string): [number, number, number] | null {
  const rgb = hexToRgb(hex);
  if (!rgb) return null;
  const r = srgbToLinear(rgb[0] / 255);
  const g = srgbToLinear(rgb[1] / 255);
  const b = srgbToLinear(rgb[2] / 255);

  const l = 0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b;
  const m = 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b;
  const s = 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b;

  const l_ = Math.cbrt(l);
  const m_ = Math.cbrt(m);
  const s_ = Math.cbrt(s);

  return [
    0.2104542553 * l_ + 0.793617785 * m_ - 0.0040720468 * s_,
    1.9779984951 * l_ - 2.428592205 * m_ + 0.4505937099 * s_,
    0.0259040371 * l_ + 0.7827717662 * m_ - 0.808675766 * s_,
  ];
}

function oklabToLinearSrgb(L: number, a: number, b: number): [number, number, number] {
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;

  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;

  return [
    +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

function inSrgbGamut(rgb: [number, number, number]): boolean {
  const eps = 0.0005;
  return (
    rgb[0] >= -eps &&
    rgb[0] <= 1 + eps &&
    rgb[1] >= -eps &&
    rgb[1] <= 1 + eps &&
    rgb[2] >= -eps &&
    rgb[2] <= 1 + eps
  );
}

export function hexToOklch(hex: string): OklchColor | null {
  const lab = hexToOklab(hex);
  if (!lab) return null;
  const [L, a, b] = lab;
  const C = Math.hypot(a, b);
  if (C < 0.004) return { L, C, h: null };
  const h = ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
  return { L, C, h };
}

/**
 * Convert OKLCH to gamut-mapped sRGB hex by binary-searching chroma down while holding L and h.
 */
export function oklchToHex(L: number, C: number, h: number | null): string {
  const lClamped = clamp01(L);
  if (h === null || C <= 0.0001) {
    const lin = oklabToLinearSrgb(lClamped, 0, 0);
    return rgbToHex(linearToSrgb(lin[0]), linearToSrgb(lin[1]), linearToSrgb(lin[2]));
  }
  const rad = (h * Math.PI) / 180;
  const tryChroma = (c: number) =>
    oklabToLinearSrgb(lClamped, Math.cos(rad) * c, Math.sin(rad) * c);

  let rgb = tryChroma(C);
  if (!inSrgbGamut(rgb)) {
    let lo = 0;
    let hi = C;
    for (let i = 0; i < 16; i++) {
      const mid = (lo + hi) / 2;
      if (inSrgbGamut(tryChroma(mid))) lo = mid;
      else hi = mid;
    }
    rgb = tryChroma(lo);
  }
  return rgbToHex(linearToSrgb(rgb[0]), linearToSrgb(rgb[1]), linearToSrgb(rgb[2]));
}

export function hueDistanceDeg(h1: number, h2: number): number {
  const d = Math.abs((((h1 % 360) + 360) % 360) - (((h2 % 360) + 360) % 360));
  return Math.min(d, 360 - d);
}

export function relativeLuminance(hex: string): number {
  const rgb = hexToRgb(hex);
  if (!rgb) return 0;
  const r = srgbToLinear(rgb[0] / 255);
  const g = srgbToLinear(rgb[1] / 255);
  const b = srgbToLinear(rgb[2] / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(hexA: string, hexB: string): number {
  const l1 = relativeLuminance(hexA);
  const l2 = relativeLuminance(hexB);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return Number(((lighter + 0.05) / (darker + 0.05)).toFixed(2));
}

function minContrast(fg: string, bgs: string[]): number {
  return Math.min(...bgs.map((b) => contrastRatio(fg, b)));
}

/**
 * Clamp OKLCH lightness (and trim chroma slightly at extreme ends if needed) until
 * fg meets minRatio contrast against every background in bgs.
 */
function clampForContrast(
  base: OklchColor,
  bgs: string[],
  minRatio: number,
  direction: "darker" | "lighter"
): string {
  let L = clamp01(base.L);
  let C = Math.max(0, base.C);
  const h = base.h;
  const step = direction === "darker" ? -0.015 : 0.015;

  let hex = oklchToHex(L, C, h);
  for (let i = 0; i < 80; i++) {
    if (minContrast(hex, bgs) >= minRatio) return hex;
    L = clamp01(L + step);
    if (L <= 0.04 || L >= 0.985) {
      C = Math.max(0, C * 0.85);
    }
    hex = oklchToHex(L, C, h);
    if ((L === 0 && direction === "darker") || (L === 1 && direction === "lighter")) break;
  }
  // Absolute monochrome fallback only if a saturated hue couldn't hit ratio at the boundary
  return minContrast(hex, bgs) >= minRatio
    ? hex
    : direction === "darker"
      ? "#0B0A0B"
      : "#F8F7F8";
}

/**
 * PCCS-inspired tone approximation label (explicitly NOT an official JCRI chip code).
 * Lightness thresholds vary gently by hue region rather than assuming a flat grid.
 */
export function pccsInspiredTone(oklch: OklchColor): string {
  const { L, C, h } = oklch;
  if (C < OKLCH_NEUTRAL_CHROMA || h === null) {
    if (L >= 0.86) return "PCCS-inspired pale neutral";
    if (L >= 0.62) return "PCCS-inspired light grey";
    if (L >= 0.36) return "PCCS-inspired mid-dark grey";
    return "PCCS-inspired dark neutral";
  }
  // Yellow hues sit naturally lighter in perceptual lightness
  const isYellow = hueDistanceDeg(h, 95) < 28;
  const hiCut = isYellow ? 0.86 : 0.78;
  const midCut = isYellow ? 0.68 : 0.56;

  if (L >= hiCut) return C < 0.07 ? "PCCS-inspired pale" : "PCCS-inspired light";
  if (L >= midCut) {
    if (C >= 0.14) return "PCCS-inspired bright";
    if (C >= 0.075) return "PCCS-inspired soft";
    return "PCCS-inspired light greyish";
  }
  if (L >= 0.38) {
    if (C >= 0.15) return "PCCS-inspired vivid";
    if (C >= 0.08) return "PCCS-inspired dull";
    return "PCCS-inspired greyish";
  }
  if (C >= 0.11) return "PCCS-inspired deep";
  if (C >= 0.055) return "PCCS-inspired dark";
  return "PCCS-inspired dark greyish";
}

const NIGHT_AI_HUE = hexToOklch(NIGHT_AI_REFERENCE_HEX)?.h ?? 263;
const DEFAULT_LIGHT_BG = hexToOklch(DEFAULT_HEX_TOKENS.light.bg)!;
const DEFAULT_DARK_BG = hexToOklch(DEFAULT_HEX_TOKENS.dark.bg)!;
const DEFAULT_LIGHT_ACCENT = hexToOklch(DEFAULT_HEX_TOKENS.light.accent)!;
const DEFAULT_DARK_ACCENT = hexToOklch(DEFAULT_HEX_TOKENS.dark.accent)!;

/**
 * Convert garment API object(s) into weighted color swatches following Doc 05's
 * A_i * p_ij / sum(A_i) formulation. Uses color_main_hex when present and blends
 * dominant_palette shares so patterned / multi-color garments preserve focal accents.
 */
export function garmentToColorInputs(garments: Garment[]): ColorInput[] {
  const inputs: ColorInput[] = [];
  for (const g of garments) {
    const area = ROLE_AREA_WEIGHTS[g.role] ?? 0.14;
    const dom: PaletteSwatch[] = Array.isArray(g.dominant_palette) ? g.dominant_palette : [];
    const mainHex = g.color_main_hex && hexToRgb(g.color_main_hex) ? g.color_main_hex : "";

    if (dom.length > 0) {
      if (mainHex) {
        // User-confirmed / main color keeps majority weight; dominant_palette supplies accents
        inputs.push({ hex: mainHex, share: area * 0.62, role: g.role });
        const domTotal = dom.reduce((s, sw) => s + Math.max(0.05, sw.share || 0.25), 0);
        for (const sw of dom.slice(0, 4)) {
          if (sw.hex && hexToRgb(sw.hex)) {
            inputs.push({
              hex: sw.hex,
              share: area * 0.38 * (Math.max(0.05, sw.share || 0.25) / domTotal),
              role: g.role,
            });
          }
        }
      } else {
        const domTotal = dom.reduce((s, sw) => s + Math.max(0.05, sw.share || 0.25), 0);
        for (const sw of dom.slice(0, 4)) {
          if (sw.hex && hexToRgb(sw.hex)) {
            inputs.push({
              hex: sw.hex,
              share: area * (Math.max(0.05, sw.share || 0.25) / domTotal),
              role: g.role,
            });
          }
        }
      }
    } else if (mainHex) {
      inputs.push({ hex: mainHex, share: area, role: g.role });
    }
  }
  return inputs;
}

interface AnalyzedPalette {
  dominantL: number;
  dominantHue: number | null;
  dominantChroma: number;
  dominantHex: string | null;
  accentHue: number | null;
  accentChroma: number;
  accentHex: string | null;
  isAchromatic: boolean;
  toneLabel: string;
}

/**
 * Circular-histogram swatch analysis (never averages opposing hues into muddy grey).
 * Preserves small high-chroma focal accents separately from the main surface family.
 */
function analyzeInputs(inputs: ColorInput[]): AnalyzedPalette | null {
  const parsed = inputs
    .map((inp) => {
      const ok = hexToOklch(inp.hex);
      if (!ok) return null;
      return { hex: inp.hex, ok, share: Math.max(0.01, inp.share ?? 1) };
    })
    .filter((x): x is { hex: string; ok: OklchColor; share: number } => x !== null);

  if (parsed.length === 0) return null;

  const totalShare = parsed.reduce((s, p) => s + p.share, 0);
  const dominantL = parsed.reduce((s, p) => s + p.ok.L * (p.share / totalShare), 0);

  // Cluster chromatic swatches into 24-degree circular hue buckets (no circular mean cancellation)
  const chromatic = parsed.filter((p) => p.ok.h !== null && p.ok.C >= OKLCH_NEUTRAL_CHROMA);
  if (chromatic.length === 0) {
    const rep = [...parsed].sort((a, b) => b.share - a.share)[0];
    return {
      dominantL,
      dominantHue: null,
      dominantChroma: rep.ok.C,
      dominantHex: rep.hex,
      accentHue: null,
      accentChroma: 0,
      accentHex: null,
      isAchromatic: true,
      toneLabel: pccsInspiredTone(rep.ok),
    };
  }

  interface Bucket {
    anchorHue: number;
    weight: number;
    chromaWeighted: number;
    focalScore: number;
    bestHex: string;
    bestOk: OklchColor;
    bestScore: number;
  }

  const buckets: Bucket[] = [];
  for (const item of chromatic) {
    const h = item.ok.h!;
    const w = item.share / totalShare;
    const match = buckets.find((b) => hueDistanceDeg(b.anchorHue, h) <= 24);
    // Small vivid accents (e.g. rust scarf border or gold trim) keep presence via sqrt(w)*C
    const focalBoost = Math.pow(w, 0.55) * (0.4 + item.ok.C * 3.4);
    if (match) {
      match.weight += w;
      match.chromaWeighted += item.ok.C * w;
      match.focalScore += focalBoost;
      if (item.ok.C > match.bestOk.C) {
        match.bestHex = item.hex;
        match.bestOk = item.ok;
      }
      if (w > match.bestScore) {
        match.anchorHue = h;
        match.bestScore = w;
      }
    } else {
      buckets.push({
        anchorHue: h,
        weight: w,
        chromaWeighted: item.ok.C * w,
        focalScore: focalBoost,
        bestHex: item.hex,
        bestOk: item.ok,
        bestScore: w,
      });
    }
  }

  const byWeight = [...buckets].sort((a, b) => b.weight - a.weight);
  const byFocal = [...buckets].sort((a, b) => b.focalScore - a.focalScore);
  const dom = byWeight[0];
  const acc = byFocal[0];

  const totalChromaticShare = chromatic.reduce((s, p) => s + p.share / totalShare, 0);
  // If >88% of mass is neutral and focal chroma is very soft, stay achromatic
  const isAchromatic = totalChromaticShare < 0.08 && acc.bestOk.C < 0.07;

  return {
    dominantL,
    dominantHue: isAchromatic ? null : dom.anchorHue,
    dominantChroma: isAchromatic ? 0 : dom.chromaWeighted / Math.max(0.01, dom.weight),
    dominantHex: dom.bestHex,
    accentHue: isAchromatic ? null : acc.anchorHue,
    accentChroma: isAchromatic ? 0 : acc.bestOk.C,
    accentHex: acc.bestHex,
    isAchromatic,
    toneLabel: pccsInspiredTone(acc.bestOk),
  };
}

function defaultTokensForMode(mode: AppThemeMode): DerivedThemeTokens {
  if (mode === "light") {
    const d = DEFAULT_HEX_TOKENS.light;
    const washA = oklchToHex(0.975, 0.008, DEFAULT_LIGHT_ACCENT.h);
    const washB = oklchToHex(0.945, 0.016, DEFAULT_LIGHT_ACCENT.h);
    return {
      bg: d.bg,
      surface: d.surface,
      line: d.line,
      control: d.control,
      muted: d.muted,
      ink: d.ink,
      accent: d.accent,
      accentInk: "#FFFFFF",
      washA,
      washB,
      mode,
      isAchromatic: false,
      toneLabel: "PCCS-inspired default light",
      sourceHue: DEFAULT_LIGHT_ACCENT.h,
      sourceHex: null,
      contrasts: buildContrasts(d.ink, d.muted, d.accent, "#FFFFFF", d.control, d.bg, d.surface),
    };
  }
  if (mode === "dark") {
    const d = DEFAULT_HEX_TOKENS.dark;
    const washA = oklchToHex(0.21, 0.012, DEFAULT_DARK_ACCENT.h);
    const washB = oklchToHex(0.26, 0.022, DEFAULT_DARK_ACCENT.h);
    const accentInk = clampForContrast({ L: 0.14, C: 0.01, h: DEFAULT_DARK_ACCENT.h }, [d.accent], 4.5, "darker");
    return {
      bg: d.bg,
      surface: d.surface,
      line: d.line,
      control: d.control,
      muted: d.muted,
      ink: d.ink,
      accent: d.accent,
      accentInk,
      washA,
      washB,
      mode,
      isAchromatic: false,
      toneLabel: "PCCS-inspired default dark",
      sourceHue: DEFAULT_DARK_ACCENT.h,
      sourceHex: null,
      contrasts: buildContrasts(d.ink, d.muted, d.accent, accentInk, d.control, d.bg, d.surface),
    };
  }
  // Night: deeper and dimmer dark-room theme anchored to colour_engine.py's ai/indigo hue (~263 deg)
  const bg = oklchToHex(0.14, 0.015, NIGHT_AI_HUE);
  const surface = oklchToHex(0.188, 0.021, NIGHT_AI_HUE);
  const line = oklchToHex(0.275, 0.024, NIGHT_AI_HUE);
  const control = clampForContrast({ L: 0.56, C: 0.026, h: NIGHT_AI_HUE }, [bg, surface], 3.1, "lighter");
  const muted = clampForContrast({ L: 0.71, C: 0.022, h: NIGHT_AI_HUE }, [bg, surface], 4.6, "lighter");
  const ink = clampForContrast({ L: 0.86, C: 0.014, h: NIGHT_AI_HUE }, [bg, surface], 4.6, "lighter");
  const accent = clampForContrast({ L: 0.74, C: 0.095, h: NIGHT_AI_HUE }, [bg, surface], 4.6, "lighter");
  const accentInk = clampForContrast({ L: 0.14, C: 0.02, h: NIGHT_AI_HUE }, [accent], 4.6, "darker");
  const washA = oklchToHex(0.165, 0.028, NIGHT_AI_HUE);
  const washB = oklchToHex(0.225, 0.044, (NIGHT_AI_HUE + 18) % 360);
  return {
    bg,
    surface,
    line,
    control,
    muted,
    ink,
    accent,
    accentInk,
    washA,
    washB,
    mode,
    isAchromatic: false,
    toneLabel: "PCCS-inspired night ink",
    sourceHue: NIGHT_AI_HUE,
    sourceHex: NIGHT_AI_REFERENCE_HEX,
    contrasts: buildContrasts(ink, muted, accent, accentInk, control, bg, surface),
  };
}

function buildContrasts(
  ink: string,
  muted: string,
  accent: string,
  accentInk: string,
  control: string,
  bg: string,
  surface: string
) {
  return {
    inkOnBg: contrastRatio(ink, bg),
    inkOnSurface: contrastRatio(ink, surface),
    mutedOnBg: contrastRatio(muted, bg),
    mutedOnSurface: contrastRatio(muted, surface),
    accentOnBg: contrastRatio(accent, bg),
    accentOnSurface: contrastRatio(accent, surface),
    accentInkOnAccent: contrastRatio(accentInk, accent),
    controlOnBg: contrastRatio(control, bg),
    controlOnSurface: contrastRatio(control, surface),
  };
}

/**
 * Derive a calm, accessible OKLCH theme from garment color inputs.
 * - strength: 0..1 (0 returns exact default tokens)
 * - Background chroma stays very low (and even lower for yellow/beige hues so beige never makes cream).
 * - Black, white, and grey garments shift lightness only.
 * - All text passes >= 4.5:1 and control edges pass >= 3:1 against both --bg and --surface.
 */
export function deriveThemeFromColors(
  inputs: ColorInput[],
  mode: AppThemeMode,
  strength = 0.75
): DerivedThemeTokens {
  const s = clamp01(strength);
  if (s <= 0.001 || inputs.length === 0) {
    return defaultTokensForMode(mode);
  }

  const analysis = analyzeInputs(inputs);
  if (!analysis) return defaultTokensForMode(mode);

  const defaults = defaultTokensForMode(mode);
  const { dominantL, dominantHue, dominantChroma, accentHue, accentChroma, isAchromatic } = analysis;

  // Achromatic garments (black, white, grey) shift lightness only — zero hue tinting.
  if (isAchromatic || dominantHue === null) {
    const lShift = (dominantL - 0.5) * 0.024 * s;
    const baseHue = mode === "night" ? NIGHT_AI_HUE : mode === "light" ? DEFAULT_LIGHT_BG.h : DEFAULT_DARK_BG.h;
    const baseC = mode === "night" ? 0.015 : 0.004;

    if (mode === "light") {
      const bg = oklchToHex(Math.min(1, Math.max(0.968, 0.992 + lShift * 0.5)), baseC * 0.4, baseHue);
      const surface = oklchToHex(Math.min(0.975, Math.max(0.935, 0.962 + lShift)), baseC, baseHue);
      const line = oklchToHex(Math.min(0.92, Math.max(0.86, 0.90 + lShift * 0.7)), baseC * 1.2, baseHue);
      const control = clampForContrast({ L: 0.58 + lShift * 0.2, C: baseC * 1.5, h: baseHue }, [bg, surface], 3.1, "darker");
      const muted = clampForContrast({ L: 0.46 + lShift * 0.2, C: baseC * 1.5, h: baseHue }, [bg, surface], 4.6, "darker");
      const ink = clampForContrast({ L: 0.20, C: baseC, h: baseHue }, [bg, surface], 4.6, "darker");
      // Keep neutral anchor accent calm (charcoal-ink for true monochrome garments)
      const accent = clampForContrast({ L: 0.28 + Math.max(0, lShift) * 0.5, C: 0.008, h: baseHue }, [bg, surface], 4.6, "darker");
      const accentInk = clampForContrast({ L: 0.98, C: 0.002, h: baseHue }, [accent], 4.6, "lighter");
      return {
        bg,
        surface,
        line,
        control,
        muted,
        ink,
        accent,
        accentInk,
        washA: oklchToHex(0.972 + lShift * 0.4, 0.002, baseHue),
        washB: oklchToHex(0.938 + lShift * 0.6, 0.004, baseHue),
        mode,
        isAchromatic: true,
        toneLabel: analysis.toneLabel,
        sourceHue: null,
        sourceHex: analysis.dominantHex,
        contrasts: buildContrasts(ink, muted, accent, accentInk, control, bg, surface),
      };
    }

    const darkBgL = mode === "night" ? 0.14 : 0.185;
    const bg = oklchToHex(Math.min(0.21, Math.max(0.115, darkBgL + lShift * 0.8)), baseC, baseHue);
    const surface = oklchToHex(Math.min(0.255, Math.max(0.16, darkBgL + 0.048 + lShift * 0.9)), baseC * 1.25, baseHue);
    const line = oklchToHex(Math.min(0.34, Math.max(0.24, darkBgL + 0.135 + lShift * 0.8)), baseC * 1.4, baseHue);
    const control = clampForContrast({ L: 0.56, C: baseC * 1.3, h: baseHue }, [bg, surface], 3.1, "lighter");
    const muted = clampForContrast({ L: 0.72, C: baseC * 1.1, h: baseHue }, [bg, surface], 4.6, "lighter");
    const ink = clampForContrast({ L: mode === "night" ? 0.86 : 0.94, C: baseC * 0.7, h: baseHue }, [bg, surface], 4.6, "lighter");
    const accent = clampForContrast({ L: mode === "night" ? 0.78 : 0.84, C: mode === "night" ? 0.025 : 0.008, h: baseHue }, [bg, surface], 4.6, "lighter");
    const accentInk = clampForContrast({ L: 0.14, C: 0.005, h: baseHue }, [accent], 4.6, "darker");
    return {
      bg,
      surface,
      line,
      control,
      muted,
      ink,
      accent,
      accentInk,
      washA: oklchToHex(darkBgL + 0.028 + lShift * 0.5, baseC * 1.1, baseHue),
      washB: oklchToHex(darkBgL + 0.075 + lShift * 0.6, baseC * 1.4, baseHue),
      mode,
      isAchromatic: true,
      toneLabel: analysis.toneLabel,
      sourceHue: null,
      sourceHex: analysis.dominantHex,
      contrasts: buildContrasts(ink, muted, accent, accentInk, control, bg, surface),
    };
  }

  // Chromatic garment(s): calm hue-aligned background/surface, stronger focal accent.
  const hBg = dominantHue;
  const hAcc = accentHue ?? dominantHue;
  // Suppress cream/yellow-cast risk on page background (beige/khaki/ivory/yellow 45..118 deg)
  const warmBeigeZone = hueDistanceDeg(hBg, 82) < 38;
  const chromaScale = Math.min(1, dominantChroma / 0.14);

  if (mode === "light") {
    const bgC = (warmBeigeZone ? 0.004 : 0.008) * s * (0.45 + 0.55 * chromaScale);
    const surfC = (warmBeigeZone ? 0.011 : 0.019) * s * (0.5 + 0.5 * chromaScale);
    const lineC = (warmBeigeZone ? 0.012 : 0.021) * s * (0.5 + 0.5 * chromaScale);

    const bg = oklchToHex(0.992, bgC, hBg);
    const surface = oklchToHex(0.958, surfC, hBg);
    const line = oklchToHex(0.896, lineC, hBg);
    const control = clampForContrast({ L: 0.57, C: Math.min(0.028, lineC * 1.25), h: hBg }, [bg, surface], 3.1, "darker");
    const muted = clampForContrast({ L: 0.45, C: Math.min(0.032, surfC * 1.6), h: hBg }, [bg, surface], 4.6, "darker");
    const ink = clampForContrast({ L: 0.21, C: Math.min(0.024, surfC * 1.2), h: hBg }, [bg, surface], 4.6, "darker");

    // Yellow/mustard accents need darker L to hold 4.5:1 on white without turning olive mud
    const accTargetL = hueDistanceDeg(hAcc, 95) < 28 ? 0.47 : 0.44;
    const accBaseC = Math.max(0.06, Math.min(0.155, accentChroma * 0.92 + 0.03)) * (0.35 + 0.65 * s);
    const accent = clampForContrast({ L: accTargetL, C: accBaseC, h: hAcc }, [bg, surface], 4.6, "darker");
    const accentInk = clampForContrast({ L: 0.985, C: 0.004, h: hAcc }, [accent], 4.6, "lighter");

    // Layered silk gradation (kobai no nioi inspiration): translucent soft sheen, never flat cream
    const washA = oklchToHex(0.976, (warmBeigeZone ? 0.008 : 0.017) * s, hBg);
    const washB = oklchToHex(0.944, (warmBeigeZone ? 0.016 : 0.036) * s, hAcc);

    return {
      bg,
      surface,
      line,
      control,
      muted,
      ink,
      accent,
      accentInk,
      washA,
      washB,
      mode,
      isAchromatic: false,
      toneLabel: analysis.toneLabel,
      sourceHue: Math.round(hAcc),
      sourceHex: analysis.accentHex ?? defaults.sourceHex,
      contrasts: buildContrasts(ink, muted, accent, accentInk, control, bg, surface),
    };
  }

  // Dark and Night share calm dark-ground structure; Night is deeper, dimmer, and pulled toward ai/indigo
  const isNight = mode === "night";
  const bgL = isNight ? 0.14 : 0.184;
  const surfL = isNight ? 0.188 : 0.232;
  const lineL = isNight ? 0.278 : 0.322;

  // For Night, gently steer background hue partway toward ai/indigo while still reflecting the garment
  const mixNightHue = (h: number) => {
    const diff = (((h - NIGHT_AI_HUE + 540) % 360) - 180);
    return (NIGHT_AI_HUE + diff * 0.42 * s + 360) % 360;
  };
  const effBgHue = isNight ? mixNightHue(hBg) : hBg;
  const bgC = (isNight ? 0.017 : 0.011) * s * (0.55 + 0.45 * chromaScale);
  const surfC = (isNight ? 0.024 : 0.020) * s * (0.55 + 0.45 * chromaScale);
  const lineC = (isNight ? 0.026 : 0.024) * s * (0.55 + 0.45 * chromaScale);

  const bg = oklchToHex(bgL, bgC, effBgHue);
  const surface = oklchToHex(surfL, surfC, effBgHue);
  const line = oklchToHex(lineL, lineC, effBgHue);
  const control = clampForContrast({ L: 0.56, C: Math.min(0.032, lineC * 1.2), h: effBgHue }, [bg, surface], 3.1, "lighter");
  const muted = clampForContrast({ L: isNight ? 0.70 : 0.73, C: Math.min(0.028, surfC * 1.2), h: effBgHue }, [bg, surface], 4.6, "lighter");
  const ink = clampForContrast({ L: isNight ? 0.86 : 0.945, C: Math.min(0.016, bgC), h: effBgHue }, [bg, surface], 4.6, "lighter");

  const accBaseC = Math.max(0.055, Math.min(isNight ? 0.115 : 0.135, accentChroma * 0.78 + 0.025)) * (0.35 + 0.65 * s);
  const accL = isNight ? 0.72 : 0.76;
  const accent = clampForContrast({ L: accL, C: accBaseC, h: hAcc }, [bg, surface], 4.6, "lighter");
  const accentInk = clampForContrast({ L: 0.135, C: 0.015, h: hAcc }, [accent], 4.6, "darker");

  const washA = oklchToHex(bgL + 0.028, (isNight ? 0.030 : 0.022) * s, effBgHue);
  const washB = oklchToHex(bgL + 0.082, (isNight ? 0.048 : 0.042) * s, hAcc);

  return {
    bg,
    surface,
    line,
    control,
    muted,
    ink,
    accent,
    accentInk,
    washA,
    washB,
    mode,
    isAchromatic: false,
    toneLabel: analysis.toneLabel,
    sourceHue: Math.round(hAcc),
    sourceHex: analysis.accentHex ?? defaults.sourceHex,
    contrasts: buildContrasts(ink, muted, accent, accentInk, control, bg, surface),
  };
}

