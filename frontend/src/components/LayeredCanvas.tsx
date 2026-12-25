import React, { useEffect, useMemo, useState } from "react";
import { motion } from "motion/react";
import type { CanvasComposition } from "../theme/engine";
import { useLivingTheme } from "../theme/ThemeContext";
import { useMotionLevel } from "../context/MotionContext";
import { BASE_DURATIONS, ENTER_EASE } from "../motion";

interface ShapePose {
  x: number;
  y: number;
  rotate: number;
  scale: number;
}

type TextureName = "linen" | "paper" | "seigaiha" | "asanoha";
const TEXTURES: TextureName[] = ["linen", "paper", "seigaiha", "asanoha"];

function hashShift(key: string, idx: number): number {
  let h = 2166136261 ^ idx;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((Math.abs(h) % 1000) / 1000) - 0.5;
}

/** Tiny inline SVG tile patterns for subtle textile texture (no external requests, crisp at any DPR). */
const TextureTileDefs: React.FC = () => (
  <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden="true">
    <defs>
      <pattern id="tex-linen" width="16" height="16" patternUnits="userSpaceOnUse">
        <path d="M0 4h16M0 12h16M4 0v16M12 0v16" stroke="currentColor" strokeWidth="0.7" opacity="0.22" />
      </pattern>
      <pattern id="tex-paper" width="24" height="24" patternUnits="userSpaceOnUse">
        <circle cx="4" cy="6" r="0.8" fill="currentColor" opacity="0.16" />
        <circle cx="15" cy="3" r="0.6" fill="currentColor" opacity="0.14" />
        <circle cx="10" cy="14" r="0.9" fill="currentColor" opacity="0.14" />
        <circle cx="20" cy="19" r="0.7" fill="currentColor" opacity="0.18" />
        <path d="M2 20c3-1 5 1 8 0M14 9c2 1 5-1 8 0" stroke="currentColor" strokeWidth="0.45" fill="none" opacity="0.12" />
      </pattern>
      <pattern id="tex-seigaiha" width="32" height="16" patternUnits="userSpaceOnUse">
        <path d="M0 16a16 16 0 0 1 32 0M4 16a12 12 0 0 1 24 0M8 16a8 8 0 0 1 16 0M12 16a4 4 0 0 1 8 0" fill="none" stroke="currentColor" strokeWidth="0.75" opacity="0.22" />
        <path d="M-16 8a16 16 0 0 1 32 0M16 8a16 16 0 0 1 32 0" fill="none" stroke="currentColor" strokeWidth="0.75" opacity="0.16" />
      </pattern>
      <pattern id="tex-asanoha" width="28" height="28" patternUnits="userSpaceOnUse">
        <path d="M14 0L28 14L14 28L0 14Z M14 0V28 M0 14H28 M7 7L21 21 M21 7L7 21" fill="none" stroke="currentColor" strokeWidth="0.55" opacity="0.2" />
      </pattern>
    </defs>
  </svg>
);

/**
 * Fixed layered canvas behind all screens:
 * - 6 flat cut-paper shapes toward edges/corners so center text & garment photos remain crisp.
 * - 4 subtle SVG textile textures (linen, paper, seigaiha, asanoha) crossfading every ~60s.
 * - Completely static when motionLevel < 67 (or at 0, or tab hidden).
 */
export const LayeredCanvas: React.FC = () => {
  const { tokens, composition } = useLivingTheme();
  const { allowLivingBg, effectiveLevel } = useMotionLevel();
  const [hidden, setHidden] = useState(
    () => typeof document !== "undefined" && document.hidden
  );
  const [texIndex, setTexIndex] = useState(0);

  useEffect(() => {
    const onVis = () => setHidden(document.hidden);
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  // Rotate textile pattern every 60 seconds ONLY when slider > 66 and tab is visible
  useEffect(() => {
    if (!allowLivingBg || hidden) return;
    const id = window.setInterval(() => {
      setTexIndex((i) => (i + 1) % TEXTURES.length);
    }, 60_000);
    return () => window.clearInterval(id);
  }, [allowLivingBg, hidden]);

  const poses = useMemo<ShapePose[]>(() => {
    const seed = `${composition}:${tokens.paletteKey}`;
    const intensity = allowLivingBg ? (effectiveLevel - 66) / 34 : 0;
    return Array.from({ length: 6 }, (_, i) => {
      const n = hashShift(seed, i * 3 + 1);
      const m = hashShift(seed, i * 3 + 2);
      const r = hashShift(seed, i * 3 + 3);
      return {
        x: Math.round(n * 38 * intensity),
        y: Math.round(m * 32 * intensity),
        rotate: Math.round(r * 14 * intensity),
        scale: Number((0.94 + Math.abs(n) * 0.14 * intensity).toFixed(3)),
      };
    });
  }, [composition, tokens.paletteKey, allowLivingBg, effectiveLevel]);

  const shapeTransition = allowLivingBg
    ? { duration: BASE_DURATIONS.shapeMove, ease: ENTER_EASE }
    : { duration: 0 };

  const shouldBreathe = allowLivingBg && !hidden;

  const renderShapes = (comp: CanvasComposition) => {
    if (comp === "stacked") {
      return (
        <>
          <motion.rect x="-90" y="-60" width="440" height="520" rx="28" fill="var(--shape-1)" style={{ transformOrigin: "130px 200px" }} initial={false} animate={{ x: poses[0].x, y: poses[0].y, rotate: -14 + poses[0].rotate, scale: poses[0].scale }} transition={shapeTransition} />
          <motion.rect x="1040" y="-80" width="460" height="390" rx="24" fill="var(--shape-2)" style={{ transformOrigin: "1260px 120px" }} initial={false} animate={{ x: poses[1].x, y: poses[1].y, rotate: 16 + poses[1].rotate, scale: poses[1].scale }} transition={shapeTransition} />
          <motion.rect x="-120" y="590" width="540" height="360" rx="24" fill="var(--shape-3)" style={{ transformOrigin: "140px 760px" }} initial={false} animate={{ x: poses[2].x, y: poses[2].y, rotate: 11 + poses[2].rotate, scale: poses[2].scale }} transition={shapeTransition} />
          <motion.rect x="1090" y="520" width="420" height="440" rx="28" fill="var(--shape-4)" style={{ transformOrigin: "1300px 740px" }} initial={false} animate={{ x: poses[3].x, y: poses[3].y, rotate: -18 + poses[3].rotate, scale: poses[3].scale }} transition={shapeTransition} />
          <motion.rect x="1200" y="190" width="220" height="280" rx="18" fill="var(--shape-5)" style={{ transformOrigin: "1310px 330px" }} initial={false} animate={{ x: poses[4].x, y: poses[4].y, rotate: 24 + poses[4].rotate, scale: poses[4].scale }} transition={shapeTransition} />
          <motion.rect x="90" y="720" width="260" height="190" rx="16" fill="var(--shape-2)" style={{ transformOrigin: "220px 815px" }} initial={false} animate={{ x: poses[5].x, y: poses[5].y, rotate: -8 + poses[5].rotate, scale: poses[5].scale }} transition={shapeTransition} />
        </>
      );
    }

    if (comp === "arches") {
      return (
        <>
          <motion.path d="M -60,540 L -60,160 A 210,210 0 0 1 360,160 L 360,540 Z" fill="var(--shape-1)" style={{ transformOrigin: "150px 260px" }} initial={false} animate={{ x: poses[0].x, y: poses[0].y, rotate: -18 + poses[0].rotate, scale: poses[0].scale }} transition={shapeTransition} />
          <motion.path d="M 1080,-80 A 260,260 0 0 0 1560,260 L 1560,-80 Z" fill="var(--shape-2)" style={{ transformOrigin: "1320px 120px" }} initial={false} animate={{ x: poses[1].x, y: poses[1].y, rotate: 8 + poses[1].rotate, scale: poses[1].scale }} transition={shapeTransition} />
          <motion.path d="M 1020,940 L 1020,660 A 230,230 0 0 1 1480,660 L 1480,940 Z" fill="var(--shape-3)" style={{ transformOrigin: "1250px 780px" }} initial={false} animate={{ x: poses[2].x, y: poses[2].y, rotate: 14 + poses[2].rotate, scale: poses[2].scale }} transition={shapeTransition} />
          <motion.circle cx="120" cy="830" r="240" fill="var(--shape-4)" style={{ transformOrigin: "120px 830px" }} initial={false} animate={{ x: poses[3].x, y: poses[3].y, rotate: poses[3].rotate, scale: poses[3].scale }} transition={shapeTransition} />
          <motion.path d="M 1220,250 A 140,140 0 0 1 1500,250 Z" fill="var(--shape-5)" style={{ transformOrigin: "1360px 250px" }} initial={false} animate={{ x: poses[4].x, y: poses[4].y, rotate: -26 + poses[4].rotate, scale: poses[4].scale }} transition={shapeTransition} />
          <motion.circle cx="320" cy="60" r="110" fill="var(--shape-3)" style={{ transformOrigin: "320px 60px" }} initial={false} animate={{ x: poses[5].x, y: poses[5].y, rotate: poses[5].rotate, scale: poses[5].scale }} transition={shapeTransition} />
        </>
      );
    }

    return (
      <>
        <motion.path d="M -100,480 L -100,150 A 190,190 0 0 1 280,150 L 280,480 Z" fill="var(--shape-1)" style={{ transformOrigin: "90px 240px" }} initial={false} animate={{ x: poses[0].x, y: poses[0].y, rotate: -16 + poses[0].rotate, scale: poses[0].scale }} transition={shapeTransition} />
        <motion.circle cx="1320" cy="90" r="245" fill="var(--shape-2)" style={{ transformOrigin: "1320px 90px" }} initial={false} animate={{ x: poses[1].x, y: poses[1].y, rotate: poses[1].rotate, scale: poses[1].scale }} transition={shapeTransition} />
        <motion.rect x="1050" y="540" width="440" height="420" rx="32" fill="var(--shape-3)" style={{ transformOrigin: "1270px 750px" }} initial={false} animate={{ x: poses[2].x, y: poses[2].y, rotate: -14 + poses[2].rotate, scale: poses[2].scale }} transition={shapeTransition} />
        <motion.path d="M -110,920 A 290,290 0 0 1 470,920 Z" fill="var(--shape-4)" style={{ transformOrigin: "180px 920px" }} initial={false} animate={{ x: poses[3].x, y: poses[3].y, rotate: 9 + poses[3].rotate, scale: poses[3].scale }} transition={shapeTransition} />
        <motion.rect x="1180" y="210" width="210" height="250" rx="20" fill="var(--shape-5)" style={{ transformOrigin: "1285px 335px" }} initial={false} animate={{ x: poses[4].x, y: poses[4].y, rotate: 19 + poses[4].rotate, scale: poses[4].scale }} transition={shapeTransition} />
        <motion.circle cx="310" cy="24" r="105" fill="var(--shape-2)" style={{ transformOrigin: "310px 24px" }} initial={false} animate={{ x: poses[5].x, y: poses[5].y, rotate: poses[5].rotate, scale: poses[5].scale }} transition={shapeTransition} />
      </>
    );
  };

  return (
    <div
      className={`layered-canvas ${shouldBreathe ? "is-breathing" : "is-paused"}`}
      aria-hidden="true"
    >
      <TextureTileDefs />
      <svg
        className="layered-canvas-svg"
        viewBox="0 0 1440 900"
        preserveAspectRatio="xMidYMid slice"
      >
        {renderShapes(composition)}
      </svg>

      {/* Subtle crossfading SVG textile texture layers (linen, paper, seigaiha, asanoha) */}
      <div className="canvas-texture-stack">
        {TEXTURES.map((tex, i) => (
          <svg
            key={tex}
            className="canvas-texture-layer"
            width="100%"
            height="100%"
            style={{
              opacity: i === texIndex ? (effectiveLevel >= 34 ? 0.36 : 0.16) : 0,
              transition: allowLivingBg ? "opacity 2.4s ease" : "none",
            }}
          >
            <rect width="100%" height="100%" fill={`url(#tex-${tex})`} />
          </svg>
        ))}
      </div>
    </div>
  );
};
