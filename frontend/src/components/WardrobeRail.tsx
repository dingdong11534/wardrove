import React, { useRef } from "react";
import { motion, useMotionValue, useSpring, useVelocity } from "motion/react";
import type { Garment } from "../types";
import { formatLabel } from "../constants";
import { BASE_SPRINGS, scaleSpring, useMotionScale, useReducedMotionPref } from "../motion";
import { LiquidHeartButton } from "./ActionControls";

interface Props {
  garments: Garment[];
  favourites: Record<string, boolean>;
  pickedIds: Set<string>;
  onPickItem: (g: Garment, fromEl?: HTMLElement | null) => void;
  onOpenDetails: (g: Garment, origin?: { x: number; y: number }) => void;
  onToggleFavourite: (id: string) => void;
}

/**
 * Wardrobe as a clothing rail:
 * - Garments hang from a thin horizontal bar and sway with drag speed.
 * - Clicking/tapping or pressing Enter picks the garment into the hand tray.
 * - Separate "Details" button opens the item detail page.
 */
export const WardrobeRail: React.FC<Props> = ({
  garments,
  favourites,
  pickedIds,
  onPickItem,
  onOpenDetails,
  onToggleFavourite,
}) => {
  const scale = useMotionScale();
  const reduced = useReducedMotionPref();
  const trackRef = useRef<HTMLDivElement>(null);
  const scrollX = useMotionValue(0);
  const rawVelocity = useVelocity(scrollX);
  const smoothRotate = useSpring(0, scaleSpring(BASE_SPRINGS.sway, scale));
  const timerRef = useRef<number | null>(null);

  const handleScroll = () => {
    if (!trackRef.current || reduced) return;
    scrollX.set(trackRef.current.scrollLeft);
    const v = rawVelocity.get();
    smoothRotate.set(Math.max(-6, Math.min(6, -v / 260)));
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => smoothRotate.set(0), 90);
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
          if (!dragState.current.active || !trackRef.current) return;
          const dx = e.clientX - dragState.current.lastX;
          dragState.current.lastX = e.clientX;
          dragState.current.moved += Math.abs(dx);
          trackRef.current.scrollLeft -= dx;
          if (!reduced) smoothRotate.set(Math.max(-6, Math.min(6, dx * 0.45)));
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
          const inHand = pickedIds.has(g.id);
          return (
            <motion.article
              key={g.id}
              className={`rail-hanger ${inHand ? "is-picked" : ""}`}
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
                  data-garment-id={g.id}
                  aria-pressed={inHand}
                  className={`garment-photo-frame garment-tile-frame-tinted ${inHand ? "is-in-hand" : ""}`}
                  onClick={(e) => {
                    if (dragState.current.moved < 8) onPickItem(g, e.currentTarget);
                  }}
                  aria-label={inHand ? `Remove ${g.name} from hand` : `Pick up ${g.name}`}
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
                    <span className="garment-name-btn two-line">{g.name}</span>
                    <LiquidHeartButton
                      compact
                      active={Boolean(favourites[g.id])}
                      label=""
                      onToggle={() => onToggleFavourite(g.id)}
                    />
                  </div>
                  <div className="row-between" style={{ gap: 6 }}>
                    <button
                      type="button"
                      className="tile-details-link"
                      onClick={(e) => {
                        const r = e.currentTarget.getBoundingClientRect();
                        onOpenDetails(g, { x: r.left + r.width / 2, y: r.top + r.height / 2 });
                      }}
                    >
                      Details
                    </button>
                    {inHand ? (
                      <span className="text-small text-accent">In hand</span>
                    ) : !isReady ? (
                      <span className="text-small text-accent">{formatLabel(g.current_state)}</span>
                    ) : null}
                  </div>
                </div>
              </div>
            </motion.article>
          );
        })}
      </div>
    </div>
  );
};
