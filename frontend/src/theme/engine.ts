import type { Garment, PaletteSwatch } from "../types";

export type AppThemeMode = "light" | "dark" | "night";
export type CanvasComposition = "mixed" | "stacked" | "arches";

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
  // Five flat cut-paper / folded-fabric shape colors for the layered background canvas
  shape1: string;
  shape2: string;
  shape3: string;
  shape4: string;
  shape5: string;
  mode: AppThemeMode;
  isAchromatic: boolean;
  toneLabel: string; // Always labelled "PCCS-inspired" approximation, never official JCRI
  sourceHue: number | null;
  sourceHex: string | null;
  paletteKey: string; // Drives smooth shape rearrangement when outfit/garment changes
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

// Default look (nothing picked): clean and soft with pale indigo, dusty rose, and sage shapes.
export const DEFAULT_HEX_TOKENS: Record<
  AppThemeMode,
  {
    bg: string;
    surface: string;
    line: string;
    control: string;
    muted: string;
    ink: string;
    accent: string;
    accentInk: string;
    shape1: string;
    shape2: string;
    shape3: string;
    shape4: string;
    shape5: string;
  }
> = {
  light: {
    bg: "#FAFAFB",
    surface: "#F2F1F3",
    line: "#DEDCE1",
    control: "#7D767B",
    muted: "#5B545A",
    ink: "#1B171A",
    accent: "#8A2432",
    accentInk: "#FFFFFF",
    shape1: "#DCE3EE", // pale indigo
    shape2: "#EBDADD", // dusty rose
    shape3: "#D9E3DA", // sage
    shape4: "#E4E8F0", // softer indigo slip
    shape5: "#E7CDD1", // sparing accent-rose echo
  },
  dark: {
    bg: "#141418",
    surface: "#201F25",
    line: "#34323C",
    control: "#7B7682",
    muted: "#AFA9B5",
    ink: "#F3F1F5",
    accent: "#EE929E",
    accentInk: "#1B0F12",
    shape1: "#252D40", // deep slate indigo
    shape2: "#39262E", // muted dusty rose
    shape3: "#233228", // dark sage
    shape4: "#1E2432", // deeper indigo backing
    shape5: "#4A2A34", // sparing accent-rose echo
  },
  night: {
    // Deep, dim dark-room ink informed qualitatively by Doc 05's ai/indigo & colour_engine.py navy #1E2A44
    bg: "#070A12",
    surface: "#101522",
    line: "#222A3F",
    control: "#62708F",
    muted: "#95A2BE",
    ink: "#CBD6EC",
    accent: "#8DAAE7",
    accentInk: "#070C17",
    shape1: "#141D33", // midnight indigo
    shape2: "#211924", // dim plum rose
    shape3: "#12201D", // dim pine sage
    shape4: "#0D1424", // deep ink slip
    shape5: "#1E2E52", // sparing ai accent echo
  },
};

// Matches backend/app/services/colour_engine.py role weighting (top & bottom most, accessories small)
export const ROLE_AREA_WEIGHTS: Record<string, number> = {
  one_piece: 0.68,
  top: 0.44,
  bottom: 0.38,
  layer: 0.28,
  dupatta: 0.16,
  footwear: 0.12,
  accessory: 0.06,
};

// Low-chroma threshold in OKLCH (distinct from CIELAB C* < 10.0 per Doc 05)
const OKLCH_NEUTRAL_CHROMA = 0.032;
const NIGHT_AI_REFERENCE_HEX = "#1E2A44";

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
    if (L <= 0.04 || L >= 0.985) C = Math.max(0, C * 0.85);
    hex = oklchToHex(L, C, h);
    if ((L === 0 && direction === "darker") || (L === 1 && direction === "lighter")) break;
  }
  return minContrast(hex, bgs) >= minRatio
    ? hex
    : direction === "darker"
      ? "#0B0A0B"
      : "#F8F7F8";
}

export function pccsInspiredTone(oklch: OklchColor): string {
  const { L, C, h } = oklch;
  if (C < OKLCH_NEUTRAL_CHROMA || h === null) {
    if (L >= 0.86) return "PCCS-inspired pale neutral";
    if (L >= 0.62) return "PCCS-inspired light grey";
    if (L >= 0.36) return "PCCS-inspired mid-dark grey";
    return "PCCS-inspired dark neutral";
  }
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

export function garmentToColorInputs(garments: Garment[]): ColorInput[] {
  const inputs: ColorInput[] = [];
  for (const g of garments) {
    const area = ROLE_AREA_WEIGHTS[g.role] ?? 0.14;
    const dom: PaletteSwatch[] = Array.isArray(g.dominant_palette) ? g.dominant_palette : [];
    const mainHex = g.color_main_hex && hexToRgb(g.color_main_hex) ? g.color_main_hex : "";

    if (dom.length > 0) {
      if (mainHex) {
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
  secondaryHue: number | null;
  secondaryChroma: number;
  tertiaryHue: number | null;
  accentHue: number | null;
  accentChroma: number;
  accentHex: string | null;
  isAchromatic: boolean;
  toneLabel: string;
}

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

  const chromatic = parsed.filter((p) => p.ok.h !== null && p.ok.C >= OKLCH_NEUTRAL_CHROMA);
  if (chromatic.length === 0) {
    const rep = [...parsed].sort((a, b) => b.share - a.share)[0];
    return {
      dominantL,
      dominantHue: null,
      dominantChroma: rep.ok.C,
      dominantHex: rep.hex,
      secondaryHue: null,
      secondaryChroma: 0,
      tertiaryHue: null,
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
  const sec = byWeight[1] ?? null;
  const ter = byWeight[2] ?? null;
  const acc = byFocal[0];

  const totalChromaticShare = chromatic.reduce((s, p) => s + p.share / totalShare, 0);
  const isAchromatic = totalChromaticShare < 0.08 && acc.bestOk.C < 0.07;

  return {
    dominantL,
    dominantHue: isAchromatic ? null : dom.anchorHue,
    dominantChroma: isAchromatic ? 0 : dom.chromaWeighted / Math.max(0.01, dom.weight),
    dominantHex: dom.bestHex,
    secondaryHue: sec ? sec.anchorHue : null,
    secondaryChroma: sec ? sec.chromaWeighted / Math.max(0.01, sec.weight) : 0,
    tertiaryHue: ter ? ter.anchorHue : null,
    accentHue: isAchromatic ? null : acc.anchorHue,
    accentChroma: isAchromatic ? 0 : acc.bestOk.C,
    accentHex: acc.bestHex,
    isAchromatic,
    toneLabel: pccsInspiredTone(acc.bestOk),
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

function defaultTokensForMode(mode: AppThemeMode): DerivedThemeTokens {
  const d = DEFAULT_HEX_TOKENS[mode];
  return {
    bg: d.bg,
    surface: d.surface,
    line: d.line,
    control: d.control,
    muted: d.muted,
    ink: d.ink,
    accent: d.accent,
    accentInk: d.accentInk,
    washA: d.shape1,
    washB: d.shape2,
    shape1: d.shape1,
    shape2: d.shape2,
    shape3: d.shape3,
    shape4: d.shape4,
    shape5: d.shape5,
    mode,
    isAchromatic: false,
    toneLabel: `PCCS-inspired default ${mode}`,
    sourceHue: mode === "night" ? Math.round(NIGHT_AI_HUE) : null,
    sourceHex: null,
    paletteKey: `default-${mode}`,
    contrasts: buildContrasts(d.ink, d.muted, d.accent, d.accentInk, d.control, d.bg, d.surface),
  };
}

/**
 * Derive a clearly visible, still-readable OKLCH theme & layered shape palette from garments:
 * - Page background chroma up to 0.035 (clearly visible tint, beige stays calm & readable).
 * - Canvas shape chroma up to 0.14 (real cut-paper color drawn straight from garments).
 * - Black, white, and grey garments shift lightness only.
 * - Text/accent strictly >= 4.5:1 and controls >= 3.0:1 against BOTH --bg and --surface.
 */
export function deriveThemeFromColors(
  inputs: ColorInput[],
  mode: AppThemeMode,
  strength = 0.85
): DerivedThemeTokens {
  const s = clamp01(strength);
  if (s <= 0.001 || inputs.length === 0) {
    return defaultTokensForMode(mode);
  }

  const analysis = analyzeInputs(inputs);
  if (!analysis) return defaultTokensForMode(mode);

  const {
    dominantL,
    dominantHue,
    dominantChroma,
    secondaryHue,
    secondaryChroma,
    tertiaryHue,
    accentHue,
    accentChroma,
    isAchromatic,
  } = analysis;

  // Deterministic key so layered shapes smoothly slide/rotate when palette changes
  const paletteKey = inputs
    .slice(0, 4)
    .map((x) => x.hex.toUpperCase())
    .sort()
    .join("|");

  // Achromatic garments (black, white, grey) shift lightness only — zero hue tinting.
  if (isAchromatic || dominantHue === null) {
    const lShift = (dominantL - 0.5) * 0.05 * s;
    const baseHue = mode === "night" ? NIGHT_AI_HUE : 260;
    const baseC = mode === "night" ? 0.015 : 0.004;

    if (mode === "light") {
      const bg = oklchToHex(Math.min(0.992, Math.max(0.945, 0.976 + lShift * 0.5)), baseC, baseHue);
      const surface = oklchToHex(Math.min(0.96, Math.max(0.90, 0.935 + lShift * 0.6)), baseC, baseHue);
      const line = oklchToHex(0.86 + lShift * 0.4, baseC, baseHue);
      const control = clampForContrast({ L: 0.56, C: baseC, h: baseHue }, [bg, surface], 3.1, "darker");
      const muted = clampForContrast({ L: 0.44, C: baseC, h: baseHue }, [bg, surface], 4.6, "darker");
      const ink = clampForContrast({ L: 0.2, C: baseC, h: baseHue }, [bg, surface], 4.6, "darker");
      const accent = clampForContrast({ L: 0.28, C: 0.008, h: baseHue }, [bg, surface], 4.6, "darker");
      const accentInk = clampForContrast({ L: 0.98, C: 0.002, h: baseHue }, [accent], 4.6, "lighter");
      const shape1 = oklchToHex(0.88 + lShift * 0.8, baseC * 1.4, baseHue);
      const shape2 = oklchToHex(0.83 + lShift * 0.7, baseC * 1.4, baseHue);
      const shape3 = oklchToHex(0.91 + lShift * 0.6, baseC * 1.1, baseHue);
      const shape4 = oklchToHex(0.86 + lShift * 0.7, baseC * 1.2, baseHue);
      const shape5 = oklchToHex(0.79 + lShift * 0.8, baseC * 1.5, baseHue);
      return {
        bg, surface, line, control, muted, ink, accent, accentInk,
        washA: shape1, washB: shape2,
        shape1, shape2, shape3, shape4, shape5,
        mode, isAchromatic: true, toneLabel: analysis.toneLabel,
        sourceHue: null, sourceHex: analysis.dominantHex, paletteKey,
        contrasts: buildContrasts(ink, muted, accent, accentInk, control, bg, surface),
      };
    }

    const darkBgL = mode === "night" ? 0.145 : 0.185;
    const bg = oklchToHex(Math.min(0.22, Math.max(0.115, darkBgL + lShift * 0.7)), baseC, baseHue);
    const surface = oklchToHex(Math.min(0.27, Math.max(0.16, darkBgL + 0.05 + lShift * 0.8)), baseC, baseHue);
    const line = oklchToHex(darkBgL + 0.13 + lShift * 0.7, baseC, baseHue);
    const control = clampForContrast({ L: 0.56, C: baseC, h: baseHue }, [bg, surface], 3.1, "lighter");
    const muted = clampForContrast({ L: 0.72, C: baseC, h: baseHue }, [bg, surface], 4.6, "lighter");
    const ink = clampForContrast({ L: mode === "night" ? 0.86 : 0.94, C: baseC * 0.6, h: baseHue }, [bg, surface], 4.6, "lighter");
    const accent = clampForContrast({ L: mode === "night" ? 0.78 : 0.84, C: mode === "night" ? 0.025 : 0.008, h: baseHue }, [bg, surface], 4.6, "lighter");
    const accentInk = clampForContrast({ L: 0.14, C: 0.005, h: baseHue }, [accent], 4.6, "darker");
    const shape1 = oklchToHex(darkBgL + 0.09 + lShift * 0.6, baseC * 1.4, baseHue);
    const shape2 = oklchToHex(darkBgL + 0.14 + lShift * 0.6, baseC * 1.4, baseHue);
    const shape3 = oklchToHex(darkBgL + 0.06 + lShift * 0.5, baseC * 1.2, baseHue);
    const shape4 = oklchToHex(darkBgL + 0.11 + lShift * 0.6, baseC * 1.2, baseHue);
    const shape5 = oklchToHex(darkBgL + 0.18 + lShift * 0.6, baseC * 1.5, baseHue);
    return {
      bg, surface, line, control, muted, ink, accent, accentInk,
      washA: shape1, washB: shape2,
      shape1, shape2, shape3, shape4, shape5,
      mode, isAchromatic: true, toneLabel: analysis.toneLabel,
      sourceHue: null, sourceHex: analysis.dominantHex, paletteKey,
      contrasts: buildContrasts(ink, muted, accent, accentInk, control, bg, surface),
    };
  }

  // Chromatic garment(s): page bg up to 0.035 chroma, layered shapes up to 0.14 chroma!
  const h1 = dominantHue;
  const h2 = secondaryHue ?? (h1 + 36) % 360;
  const h3 = tertiaryHue ?? (h1 + 324) % 360;
  const hAcc = accentHue ?? h1;

  const chromaNorm = Math.min(1, Math.max(0.32, dominantChroma / 0.12));
  const secNorm = Math.min(1, Math.max(0.35, (secondaryChroma || dominantChroma) / 0.12));
  const shapeChromaBase = Math.min(0.14, (0.048 + 0.092 * chromaNorm) * s);
  const shapeChromaSec = Math.min(0.135, (0.042 + 0.088 * secNorm) * s);
  const shapeChromaTer = Math.min(0.115, (0.038 + 0.072 * chromaNorm) * s);
  const shapeChromaAcc = Math.min(0.14, (0.065 + 0.075 * Math.min(1, accentChroma / 0.14)) * s);

  if (mode === "light") {
    // Up to 0.035 background chroma at L=0.952 so blue/indigo/rose stay in sRGB gamut and visibly tinted
    const warmBeige = hueDistanceDeg(h1, 82) < 28;
    const bgC = Math.min(0.035, (warmBeige ? 0.017 : 0.034) * s * (0.62 + 0.38 * chromaNorm));
    const bg = oklchToHex(0.952, bgC, h1);
    const surface = oklchToHex(0.985, Math.min(0.018, bgC * 0.55), h1);
    const line = oklchToHex(0.855, Math.min(0.048, bgC * 1.4), h1);
    const control = clampForContrast({ L: 0.52, C: Math.min(0.045, bgC * 1.3), h: h1 }, [bg, surface], 3.1, "darker");
    const muted = clampForContrast({ L: 0.41, C: Math.min(0.048, bgC * 1.4), h: h1 }, [bg, surface], 4.6, "darker");
    const ink = clampForContrast({ L: 0.19, C: Math.min(0.035, bgC), h: h1 }, [bg, surface], 4.6, "darker");

    const accTargetL = hueDistanceDeg(hAcc, 95) < 28 ? 0.46 : 0.43;
    const accBaseC = Math.max(0.075, Math.min(0.17, accentChroma * 0.96 + 0.035)) * (0.4 + 0.6 * s);
    const accent = clampForContrast({ L: accTargetL, C: accBaseC, h: hAcc }, [bg, surface], 4.6, "darker");
    const accentInk = clampForContrast({ L: 0.985, C: 0.004, h: hAcc }, [accent], 4.6, "lighter");

    // Clearly visible cut-paper shape colors (chroma up to 0.14, L tuned to hold blue/indigo/emerald cleanly in gamut!)
    const shape1 = oklchToHex(0.79, shapeChromaBase, h1);
    const shape2 = oklchToHex(0.83, shapeChromaSec, h2);
    const shape3 = oklchToHex(0.85, shapeChromaTer, h3);
    const shape4 = oklchToHex(0.88, Math.min(0.10, shapeChromaBase * 0.72), (h1 + 14) % 360);
    const shape5 = oklchToHex(0.76, shapeChromaAcc, hAcc);

    return {
      bg, surface, line, control, muted, ink, accent, accentInk,
      washA: shape1, washB: shape2,
      shape1, shape2, shape3, shape4, shape5,
      mode, isAchromatic: false, toneLabel: analysis.toneLabel,
      sourceHue: Math.round(hAcc), sourceHex: analysis.accentHex, paletteKey,
      contrasts: buildContrasts(ink, muted, accent, accentInk, control, bg, surface),
    };
  }

  // Dark and Night modes
  const isNight = mode === "night";
  const bgL = isNight ? 0.142 : 0.184;
  const surfL = isNight ? 0.192 : 0.232;
  const lineL = isNight ? 0.285 : 0.328;

  const mixNightHue = (h: number) => {
    const diff = ((h - NIGHT_AI_HUE + 540) % 360) - 180;
    return (NIGHT_AI_HUE + diff * 0.55 * s + 360) % 360;
  };
  const effH1 = isNight ? mixNightHue(h1) : h1;
  const effH2 = isNight ? mixNightHue(h2) : h2;
  const effH3 = isNight ? mixNightHue(h3) : h3;

  const bgC = Math.min(0.035, (isNight ? 0.032 : 0.028) * s * (0.55 + 0.45 * chromaNorm));
  const bg = oklchToHex(bgL, bgC, effH1);
  const surface = oklchToHex(surfL, Math.min(0.042, bgC * 1.25), effH1);
  const line = oklchToHex(lineL, Math.min(0.048, bgC * 1.4), effH1);
  const control = clampForContrast({ L: 0.56, C: Math.min(0.045, bgC * 1.3), h: effH1 }, [bg, surface], 3.1, "lighter");
  const muted = clampForContrast({ L: isNight ? 0.71 : 0.74, C: Math.min(0.04, bgC * 1.1), h: effH1 }, [bg, surface], 4.6, "lighter");
  const ink = clampForContrast({ L: isNight ? 0.86 : 0.945, C: Math.min(0.022, bgC * 0.7), h: effH1 }, [bg, surface], 4.6, "lighter");

  const accBaseC = Math.max(0.065, Math.min(isNight ? 0.13 : 0.15, accentChroma * 0.85 + 0.03)) * (0.4 + 0.6 * s);
  const accent = clampForContrast({ L: isNight ? 0.73 : 0.77, C: accBaseC, h: hAcc }, [bg, surface], 4.6, "lighter");
  const accentInk = clampForContrast({ L: 0.135, C: 0.015, h: hAcc }, [accent], 4.6, "darker");

  // Visible dark cut-paper shapes (rich chroma up to 0.14 without reducing readability)
  const sBaseL = isNight ? 0.25 : 0.30;
  const shape1 = oklchToHex(sBaseL, Math.min(0.14, shapeChromaBase * 0.92), effH1);
  const shape2 = oklchToHex(sBaseL + 0.04, Math.min(0.13, shapeChromaSec * 0.88), effH2);
  const shape3 = oklchToHex(sBaseL - 0.02, Math.min(0.11, shapeChromaTer * 0.85), effH3);
  const shape4 = oklchToHex(sBaseL + 0.02, Math.min(0.095, shapeChromaBase * 0.7), (effH1 + 18) % 360);
  const shape5 = oklchToHex(sBaseL + 0.07, Math.min(0.14, shapeChromaAcc * 0.95), hAcc);

  return {
    bg, surface, line, control, muted, ink, accent, accentInk,
    washA: shape1, washB: shape2,
    shape1, shape2, shape3, shape4, shape5,
    mode, isAchromatic: false, toneLabel: analysis.toneLabel,
    sourceHue: Math.round(hAcc), sourceHex: analysis.accentHex, paletteKey,
    contrasts: buildContrasts(ink, muted, accent, accentInk, control, bg, surface),
  };
}
