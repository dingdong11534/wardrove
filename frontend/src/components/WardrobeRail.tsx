import React, { useRef } from "react";
import { motion, useMotionValue, useSpring, useVelocity } from "motion/react";
import type { Garment } from "../types";
import { formatLabel } from "../constants";
import { BASE_SPRINGS, scaleSpring, useMotionScale, useReducedMotionPref } from "../motion";
import { LiquidHeartButton } from "./ActionControls";

interface Props {
  garments: Garment[];
  favourites: Record<string, boolean>;
  onOpenItem: (g: Garment) => void;
  onToggleFavourite: (id: string) => void;
}

/**
 * Wardrobe as a clothing rail: garments hang from a thin horizontal bar,
 * slide sideways inside their own container, and sway with drag speed.
 */
export const WardrobeRail: React.FC<Props> = ({
  garments,
  favourites,
  onOpenItem,
  onToggleFavourite,
}) => {
  const scale = useMotionScale();
  const reduced = useReducedMotionPref();
  const trackRef = useRef<HTMLDivElement>(null);
  const scrollX = useMotionValue(0);
  const rawVelocity = useVelocity(scrollX);
  const smoothRotate = useSpring(0, scaleSpring(BASE_SPRINGS.sway, scale));

  // Sync horizontal scroll speed into gentle garment hanger sway (max +/- 6 degrees)
  const handleScroll = () => {
    if (!trackRef.current || reduced) return;
    scrollX.set(trackRef.current.scrollLeft);
    const v = rawVelocity.get();
    const clamped = Math.max(-6, Math.min(6, -v / 260));
    smoothRotate.set(clamped);
    window.clearTimeout((handleScroll as unknown as { t?: number }).t);
    (handleScroll as unknown as { t?: number }).t = window.setTimeout(() => {
      smoothRotate.set(0);
    }, 90);
  };

  const handleDrag = (dx: number) => {
    if (!trackRef.current) return;
    trackRef.current.scrollLeft -= dx;
    if (!reduced) {
      smoothRotate.set(Math.max(-6, Math.min(6, dx * 0.45)));
    }
  };

  const dragState = useRef<{ active: boolean; lastX: number; moved: number }>({
    active: false,
    lastX: 0,
    moved: 0,
  });

  return (
    <div className="rail-stage" aria-label="Clothing rail view">
      <div className="rail-bar" aria-hidden="true" />
      <div
        ref={trackRef}
        className="rail-track"
        onScroll={handleScroll}
        onPointerDown={(e) => {
          dragState.current = { active: true, lastX: e.clientX, moved: 0 };
        }}
        onPointerMove={(e) => {
          if (!dragState.current.active) return;
          const dx = e.clientX - dragState.current.lastX;
          dragState.current.lastX = e.clientX;
          dragState.current.moved += Math.abs(dx);
          handleDrag(dx);
        }}
        onPointerUp={() => {
          dragState.current.active = false;
          smoothRotate.set(0);
        }}
        onPointerLeave={() => {
          dragState.current.active = false;
          smoothRotate.set(0);
        }}
      >
        {garments.map((g, idx) => {
          const imgUrl = g.image_thumb_url || g.image_processed_url || g.image_original_url;
          const isReady = g.current_state === "ready";
          return (
            <motion.article
              key={g.id}
              className="rail-hanger"
              style={reduced ? undefined : { rotate: smoothRotate, transformOrigin: "50% 0%" }}
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{
                duration: 0.24 * scale,
                delay: Math.min(idx * 0.03, 0.24) * scale,
              }}
            >
              <div className="rail-hook" aria-hidden="true" />
              <div className="rail-card">
                <button
                  type="button"
                  className="garment-photo-frame"
                  onClick={() => {
                    if (dragState.current.moved < 8) onOpenItem(g);
                  }}
                  aria-label={`Open ${g.name}`}
                >
                  {imgUrl ? (
                    <motion.img
                      layoutId={`garment-photo-${g.id}`}
                      src={imgUrl}
                      alt={`${formatLabel(g.color_main)} ${formatLabel(g.category)}`}
                      width={320}
                      height={400}
                      draggable={false}
                    />
                  ) : (
                    <span className="garment-placeholder">{g.name}</span>
                  )}
                </button>
                <div className="rail-caption">
                  <div className="garment-meta-row">
                    <button
                      type="button"
                      className="garment-name-btn two-line"
                      onClick={() => onOpenItem(g)}
                    >
                      {g.name}
                    </button>
                    <LiquidHeartButton
                      compact
                      active={Boolean(favourites[g.id])}
                      label=""
                      onToggle={() => onToggleFavourite(g.id)}
                    />
                  </div>
                  {!isReady && (
                    <span className="text-small text-accent">{formatLabel(g.current_state)}</span>
                  )}
                </div>
              </div>
            </motion.article>
          );
        })}
      </div>
    </div>
  );
};
