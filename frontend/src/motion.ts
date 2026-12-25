import React, { createContext, useContext } from "react";

/**
 * Single source of truth for all durations, easings, and springs across Wardrobe.
 * Respects `slow4x` inside #motion-lab by scaling durations and softening springs.
 * Only transform, opacity, clip-path, and registered @property colors are animated.
 */

export const ENTER_EASE: [number, number, number, number] = [0.23, 1, 0.32, 1];
export const MOVE_EASE: [number, number, number, number] = [0.77, 0, 0.175, 1];

export const BASE_DURATIONS = {
  press: 0.14,
  screen: 0.22,
  menu: 0.2,
  pill: 0.24,
  search: 0.26,
  delete: 0.28,
  check: 0.4,
  dialUnroll: 0.45,
  dialStagger: 0.05,
  dialCloseDelayMs: 260,
  dialHoverOpenMs: 120,
  odometer: 0.5,
  decode: 0.6,
  wipe: 0.7,
  themeBlend: 0.8,
  shapeMove: 0.8,
  flyArc: 0.52,
  hold: 1.1,
  drain: 0.28,
  toast: 0.28,
  skeleton: 0.24,
  sway: 0.72,
} as const;

export const BASE_SPRINGS = {
  press: { type: "spring" as const, stiffness: 520, damping: 28, mass: 0.7 },
  dial: { type: "spring" as const, stiffness: 250, damping: 24, mass: 0.92 },
  dialSnap: { type: "spring" as const, stiffness: 320, damping: 28, mass: 0.85 },
  sheet: { type: "spring" as const, stiffness: 320, damping: 32, mass: 0.9 },
  drag: { type: "spring" as const, stiffness: 360, damping: 28, mass: 0.85 },
  sway: { type: "spring" as const, stiffness: 190, damping: 14, mass: 0.8 },
  heart: { type: "spring" as const, stiffness: 420, damping: 18, mass: 0.65 },
  carousel: { type: "spring" as const, stiffness: 260, damping: 28, mass: 0.9 },
  toggle: { type: "spring" as const, stiffness: 480, damping: 28, mass: 0.7 },
  flatLay: { type: "spring" as const, stiffness: 270, damping: 22, mass: 0.85 },
  tray: { type: "spring" as const, stiffness: 310, damping: 26, mass: 0.82 },
  mixer: { type: "spring" as const, stiffness: 300, damping: 28, mass: 0.85 },
  pill: { type: "spring" as const, stiffness: 380, damping: 32, mass: 0.7 },
};

const MotionSpeedContext = createContext<number>(1);

export const MotionSpeedProvider: React.FC<{
  scale: number;
  children: React.ReactNode;
}> = ({ scale, children }) =>
  React.createElement(MotionSpeedContext.Provider, { value: scale }, children);

export function useMotionScale(): number {
  return useContext(MotionSpeedContext);
}

export function scaleDuration(seconds: number, scale: number): number {
  return seconds * scale;
}

export function scaleSpring(
  spring: { type: "spring"; stiffness: number; damping: number; mass: number },
  scale: number
) {
  if (scale === 1) return spring;
  return {
    type: "spring" as const,
    stiffness: spring.stiffness / (scale * scale),
    damping: spring.damping / scale,
    mass: spring.mass,
  };
}

export function useReducedMotionPref(): boolean {
  if (typeof window === "undefined") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
