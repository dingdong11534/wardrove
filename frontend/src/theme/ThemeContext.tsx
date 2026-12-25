import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { Garment } from "../types";
import { useMotionLevel } from "../context/MotionContext";
import {
  deriveThemeFromColors,
  garmentToColorInputs,
  type AppThemeMode,
  type CanvasComposition,
  type ColorInput,
  type DerivedThemeTokens,
} from "./engine";

interface ThemePriorityEntry {
  inputs: ColorInput[];
  label: string;
}

interface RippleEvent {
  id: number;
  x: number;
  y: number;
  color: string;
}

interface ThemeContextValue {
  mode: AppThemeMode;
  colorFollows: boolean;
  strength: number;
  composition: CanvasComposition;
  tokens: DerivedThemeTokens;
  activeLabel: string;
  setColorFollows: (v: boolean) => void;
  setStrength: (v: number) => void;
  setComposition: (c: CanvasComposition) => void;
  // Exact priority order:
  // 1. dragGarment (being dragged)
  // 2. handItems (clothes picked into hand tray)
  // 3. activeGarment / savedLayer (opened or just-saved)
  // 4. ambientOutfit (outfit showing on Today / carousel / mixer)
  // 5. default tokens (#FAFAFB + pale indigo, dusty rose, sage)
  setDragGarment: (g: Garment | null) => void;
  setHandGarments: (garments: Garment[]) => void;
  setActiveGarment: (g: Garment | null, spreadOrigin?: { x: number; y: number }) => void;
  setActiveColors: (inputs: ColorInput[] | null, label?: string) => void;
  triggerSavedTheme: (garments: Garment[], origin?: { x: number; y: number }, label?: string) => void;
  setAmbientGarments: (garments: Garment[] | null, label?: string) => void;
  triggerColorSpread: (hex: string, origin: { x: number; y: number }) => void;
  ripple: RippleEvent | null;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

const LS_FOLLOW = "wardrobe-color-follows";
const LS_STRENGTH = "wardrobe-color-strength";
const LS_COMP = "wardrobe-canvas-composition";

function applyTokensToRoot(tokens: DerivedThemeTokens) {
  const root = document.documentElement;
  root.style.setProperty("--bg", tokens.bg);
  root.style.setProperty("--surface", tokens.surface);
  root.style.setProperty("--line", tokens.line);
  root.style.setProperty("--control", tokens.control);
  root.style.setProperty("--muted", tokens.muted);
  root.style.setProperty("--ink", tokens.ink);
  root.style.setProperty("--accent", tokens.accent);
  root.style.setProperty("--accent-ink", tokens.accentInk);
  root.style.setProperty("--wash-a", tokens.washA);
  root.style.setProperty("--wash-b", tokens.washB);
  root.style.setProperty("--shape-1", tokens.shape1);
  root.style.setProperty("--shape-2", tokens.shape2);
  root.style.setProperty("--shape-3", tokens.shape3);
  root.style.setProperty("--shape-4", tokens.shape4);
  root.style.setProperty("--shape-5", tokens.shape5);
}

export const LivingThemeProvider: React.FC<{
  mode: AppThemeMode;
  children: React.ReactNode;
}> = ({ mode, children }) => {
  const { allowColorChanges } = useMotionLevel();
  const [colorFollows, setColorFollowsState] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem(LS_FOLLOW);
      return saved === null ? true : saved === "true";
    } catch {
      return true;
    }
  });

  const [strength, setStrengthState] = useState<number>(() => {
    try {
      const raw = window.localStorage.getItem(LS_STRENGTH);
      if (raw !== null) {
        const saved = Number(raw);
        if (!Number.isNaN(saved) && saved >= 0 && saved <= 1) return saved;
      }
    } catch {
      // ignore
    }
    return 0.85;
  });

  const [composition, setCompositionState] = useState<CanvasComposition>(() => {
    try {
      const saved = window.localStorage.getItem(LS_COMP);
      if (saved === "stacked" || saved === "arches" || saved === "mixed") return saved;
    } catch {
      // ignore
    }
    return "mixed";
  });

  const [dragLayer, setDragLayer] = useState<ThemePriorityEntry | null>(null);
  const [handLayer, setHandLayer] = useState<ThemePriorityEntry | null>(null);
  const [activeLayer, setActiveLayer] = useState<ThemePriorityEntry | null>(null);
  const [savedLayer, setSavedLayer] = useState<ThemePriorityEntry | null>(null);
  const [ambientLayer, setAmbientLayer] = useState<ThemePriorityEntry | null>(null);
  const [debouncedAmbient, setDebouncedAmbient] = useState<ThemePriorityEntry | null>(null);
  const [ripple, setRipple] = useState<RippleEvent | null>(null);

  const savedTimerRef = useRef<number | null>(null);
  const rippleTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const id = window.setTimeout(() => {
      setDebouncedAmbient(ambientLayer);
    }, 150);
    return () => window.clearTimeout(id);
  }, [ambientLayer]);

  const setColorFollows = useCallback((v: boolean) => {
    setColorFollowsState(v);
    try {
      window.localStorage.setItem(LS_FOLLOW, String(v));
    } catch {
      // ignore
    }
  }, []);

  const setStrength = useCallback((v: number) => {
    const clamped = Math.max(0, Math.min(1, v));
    setStrengthState(clamped);
    try {
      window.localStorage.setItem(LS_STRENGTH, String(clamped));
    } catch {
      // ignore
    }
  }, []);

  const setComposition = useCallback((c: CanvasComposition) => {
    setCompositionState(c);
    try {
      window.localStorage.setItem(LS_COMP, c);
    } catch {
      // ignore
    }
  }, []);

  const triggerColorSpread = useCallback((hex: string, origin: { x: number; y: number }) => {
    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced || !hex) return;
    const id = Date.now() + Math.random();
    setRipple({ id, x: origin.x, y: origin.y, color: hex });
    if (rippleTimerRef.current) window.clearTimeout(rippleTimerRef.current);
    rippleTimerRef.current = window.setTimeout(() => setRipple(null), 780);
  }, []);

  const setDragGarment = useCallback((g: Garment | null) => {
    if (!g) {
      setDragLayer(null);
      return;
    }
    const inputs = garmentToColorInputs([g]);
    setDragLayer(inputs.length > 0 ? { inputs, label: `Dragging ${g.name}` } : null);
  }, []);

  const setHandGarments = useCallback((garments: Garment[]) => {
    if (garments.length === 0) {
      setHandLayer(null);
      return;
    }
    const inputs = garmentToColorInputs(garments);
    const label =
      garments.length === 1 ? `In hand: ${garments[0].name}` : `In hand: ${garments.length} pieces`;
    setHandLayer(inputs.length > 0 ? { inputs, label } : null);
  }, []);

  const setActiveGarment = useCallback(
    (g: Garment | null, spreadOrigin?: { x: number; y: number }) => {
      if (!g) {
        setActiveLayer(null);
        return;
      }
      const inputs = garmentToColorInputs([g]);
      setActiveLayer({ inputs, label: g.name });
      if (spreadOrigin && colorFollows && inputs[0]?.hex) {
        triggerColorSpread(inputs[0].hex, spreadOrigin);
      }
    },
    [colorFollows, triggerColorSpread]
  );

  const setActiveColors = useCallback((inputs: ColorInput[] | null, label = "Selection") => {
    if (!inputs || inputs.length === 0) {
      setActiveLayer(null);
      return;
    }
    setActiveLayer({ inputs, label });
  }, []);

  const triggerSavedTheme = useCallback(
    (garments: Garment[], origin?: { x: number; y: number }, label = "Saved") => {
      const inputs = garmentToColorInputs(garments);
      if (inputs.length === 0) return;
      setSavedLayer({ inputs, label });
      if (savedTimerRef.current) window.clearTimeout(savedTimerRef.current);
      savedTimerRef.current = window.setTimeout(() => {
        setSavedLayer(null);
      }, 4200);
      if (origin && colorFollows && inputs[0]?.hex) {
        triggerColorSpread(inputs[0].hex, origin);
      }
    },
    [colorFollows, triggerColorSpread]
  );

  const setAmbientGarments = useCallback((garments: Garment[] | null, label = "Today") => {
    if (!garments || garments.length === 0) {
      setAmbientLayer(null);
      return;
    }
    const inputs = garmentToColorInputs(garments);
    setAmbientLayer(inputs.length > 0 ? { inputs, label } : null);
  }, []);

  // Priority: drag -> hand tray -> opened/saved -> outfit on screen -> default
  const winning = dragLayer ?? handLayer ?? activeLayer ?? savedLayer ?? debouncedAmbient;

  const tokens = useMemo(() => {
    const effectiveStrength = colorFollows && allowColorChanges && winning ? strength : 0;
    return deriveThemeFromColors(winning?.inputs ?? [], mode, effectiveStrength);
  }, [colorFollows, allowColorChanges, winning, mode, strength]);

  useEffect(() => {
    applyTokensToRoot(tokens);
  }, [tokens]);

  useEffect(() => {
    return () => {
      if (savedTimerRef.current) window.clearTimeout(savedTimerRef.current);
      if (rippleTimerRef.current) window.clearTimeout(rippleTimerRef.current);
    };
  }, []);

  const value = useMemo<ThemeContextValue>(
    () => ({
      mode,
      colorFollows,
      strength,
      composition,
      tokens,
      activeLabel: colorFollows && winning ? winning.label : "Default",
      setColorFollows,
      setStrength,
      setComposition,
      setDragGarment,
      setHandGarments,
      setActiveGarment,
      setActiveColors,
      triggerSavedTheme,
      setAmbientGarments,
      triggerColorSpread,
      ripple,
    }),
    [
      mode,
      colorFollows,
      strength,
      composition,
      tokens,
      winning,
      setColorFollows,
      setStrength,
      setComposition,
      setDragGarment,
      setHandGarments,
      setActiveGarment,
      setActiveColors,
      triggerSavedTheme,
      setAmbientGarments,
      triggerColorSpread,
      ripple,
    ]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
};

export function useLivingTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error("useLivingTheme must be used inside LivingThemeProvider");
  }
  return ctx;
}
