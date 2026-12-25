import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";

export type MotionTier = "off" | "fade" | "interactive" | "full";

export function tierFromLevel(level: number): MotionTier {
  if (level <= 0) return "off";
  if (level <= 33) return "fade";
  if (level <= 66) return "interactive";
  return "full";
}

interface MotionContextValue {
  motionLevel: number;
  effectiveLevel: number;
  tier: MotionTier;
  allowColorChanges: boolean;
  allowLivingBg: boolean;
  allowBlur: boolean;
  autoDegraded: boolean;
  degradeReason: string;
  setMotionLevel: (level: number) => void;
  restoreEffects: () => void;
}

const MotionContext = createContext<MotionContextValue | null>(null);
const LS_MOTION_LEVEL = "wardrobe-motion-level";

function initialMotionLevel(): number {
  try {
    const raw = window.localStorage.getItem(LS_MOTION_LEVEL);
    if (raw !== null) {
      const n = Number(raw);
      if (!Number.isNaN(n) && n >= 0 && n <= 100) return Math.round(n);
    }
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return 0;
    }
  } catch {
    // ignore
  }
  return 50;
}

export const MotionLevelProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [motionLevel, setMotionLevelState] = useState<number>(initialMotionLevel);
  const [autoDegraded, setAutoDegraded] = useState(false);
  const [degradeReason, setDegradeReason] = useState("");
  const slowFramesRef = useRef(0);
  const lastTsRef = useRef(0);

  const effectiveLevel = autoDegraded ? Math.min(motionLevel, 50) : motionLevel;
  const tier = tierFromLevel(effectiveLevel);
  const allowColorChanges = effectiveLevel >= 34;
  const allowLivingBg = effectiveLevel >= 67;
  const allowBlur = effectiveLevel > 66 && !autoDegraded;

  const setMotionLevel = useCallback((next: number) => {
    const clamped = Math.max(0, Math.min(100, Math.round(next)));
    setMotionLevelState(clamped);
    setAutoDegraded(false);
    setDegradeReason("");
    slowFramesRef.current = 0;
    try {
      window.localStorage.setItem(LS_MOTION_LEVEL, String(clamped));
    } catch {
      // ignore
    }
  }, []);

  const restoreEffects = useCallback(() => {
    setAutoDegraded(false);
    setDegradeReason("");
    slowFramesRef.current = 0;
  }, []);

  // Apply DOM attributes for CSS-gated transitions & blur strictly > 66
  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute("data-motion-tier", tier);
    root.setAttribute("data-motion-level", String(effectiveLevel));
    root.setAttribute("data-blur-enabled", allowBlur ? "true" : "false");
  }, [tier, effectiveLevel, allowBlur]);

  // Lightweight rAF frame-drop watchdog ONLY when running full tier (> 66) and tab is visible.
  // Stops completely when motionLevel <= 66, at 0, or when tab is hidden.
  useEffect(() => {
    if (!allowLivingBg || autoDegraded || typeof window === "undefined") return;
    let rafId = 0;
    let active = true;
    let hidden = document.hidden;

    const onVis = () => {
      hidden = document.hidden;
      lastTsRef.current = 0;
      slowFramesRef.current = 0;
    };
    document.addEventListener("visibilitychange", onVis);

    const tick = (ts: number) => {
      if (!active) return;
      if (!hidden && lastTsRef.current > 0) {
        const dt = ts - lastTsRef.current;
        // Consider > 55ms (< ~18fps) sustained slow frames, ignoring tab switch spikes > 250ms
        if (dt > 55 && dt < 250) {
          slowFramesRef.current += 1;
          if (slowFramesRef.current >= 14) {
            setAutoDegraded(true);
            setDegradeReason("Frames dropped below target, so background motion and blur were lowered automatically to keep the app smooth.");
            return;
          }
        } else if (dt <= 32 && slowFramesRef.current > 0) {
          slowFramesRef.current -= 1;
        }
      }
      lastTsRef.current = ts;
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);

    return () => {
      active = false;
      window.cancelAnimationFrame(rafId);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [allowLivingBg, autoDegraded]);

  const value = useMemo<MotionContextValue>(
    () => ({
      motionLevel,
      effectiveLevel,
      tier,
      allowColorChanges,
      allowLivingBg,
      allowBlur,
      autoDegraded,
      degradeReason,
      setMotionLevel,
      restoreEffects,
    }),
    [motionLevel, effectiveLevel, tier, allowColorChanges, allowLivingBg, allowBlur, autoDegraded, degradeReason, setMotionLevel, restoreEffects]
  );

  return <MotionContext.Provider value={value}>{children}</MotionContext.Provider>;
};

export function useMotionLevel(): MotionContextValue {
  const ctx = useContext(MotionContext);
  if (!ctx) {
    throw new Error("useMotionLevel must be used inside MotionLevelProvider");
  }
  return ctx;
}
