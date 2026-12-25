import React, { useState } from "react";
import { motion } from "motion/react";
import type { Garment } from "../types";
import { formatLabel } from "../constants";
import { BASE_SPRINGS, scaleSpring, useMotionScale, useReducedMotionPref } from "../motion";
import { BottomSheet } from "./ActionControls";

interface Props {
  outfitKey: string;
  garments: Garment[];
  allGarments: Garment[];
  onSwapPiece?: (oldId: string, replacement: Garment) => void;
  onInspectItem: (g: Garment) => void;
}

// Balanced flat-lay composition positions (% coordinates + gentle angles)
const LAYOUT_SLOTS = [
  { left: "5%", top: "4%", width: "50%", rotate: -5, z: 3 },
  { left: "44%", top: "12%", width: "50%", rotate: 4, z: 2 },
  { left: "20%", top: "49%", width: "42%", rotate: -3, z: 4 },
  { left: "54%", top: "54%", width: "38%", rotate: 5, z: 5 },
];

/**
 * Today hero flat lay: real transparent garment cutouts land one after another,
 * overlap at gentle angles, can be nudged and spring back, and tap to swap.
 */
export const FlatLayHero: React.FC<Props> = ({
  outfitKey,
  garments,
  allGarments,
  onSwapPiece,
  onInspectItem,
}) => {
  const scale = useMotionScale();
  const reduced = useReducedMotionPref();
  const [swapTarget, setSwapTarget] = useState<Garment | null>(null);
  const movedRef = React.useRef(false);

  const pieces = garments.slice(0, 4);
  const swapOptions = swapTarget
    ? allGarments.filter((g) => g.role === swapTarget.role && g.id !== swapTarget.id && g.current_state === "ready")
    : [];

  return (
    <>
      <div className="flatlay-stage" aria-label="Outfit flat lay composition">
        {pieces.map((g, idx) => {
          const slot = LAYOUT_SLOTS[idx] || LAYOUT_SLOTS[0];
          const img = g.image_processed_url || g.image_thumb_url || g.image_original_url;
          return (
            <motion.button
              key={`${outfitKey}-${g.id}`}
              type="button"
              className="flatlay-piece"
              style={{
                left: slot.left,
                top: slot.top,
                width: slot.width,
                zIndex: slot.z,
              }}
              aria-label={`Swap or inspect ${g.name}`}
              drag
              dragSnapToOrigin
              dragElastic={0.35}
              whileDrag={{ scale: 1.08, zIndex: 20, boxShadow: "var(--shadow-float)" }}
              onDragStart={() => {
                movedRef.current = true;
              }}
              onDragEnd={() => {
                window.setTimeout(() => {
                  movedRef.current = false;
                }, 40);
              }}
              initial={
                reduced
                  ? { opacity: 0 }
                  : { opacity: 0, y: -26, scale: 0.92, rotate: slot.rotate * 1.4 }
              }
              animate={{ opacity: 1, y: 0, scale: 1, rotate: slot.rotate }}
              transition={{
                ...scaleSpring(BASE_SPRINGS.flatLay, scale),
                delay: reduced ? 0 : idx * 0.08 * scale,
              }}
              onClick={() => {
                if (movedRef.current) return;
                if (onSwapPiece) setSwapTarget(g);
                else onInspectItem(g);
              }}
            >
              {img ? (
                <motion.img
                  layoutId={`garment-photo-${g.id}`}
                  src={img}
                  alt={`${formatLabel(g.color_main)} ${formatLabel(g.category)}`}
                  width={420}
                  height={525}
                  draggable={false}
                />
              ) : (
                <span className="garment-placeholder">{g.name}</span>
              )}
            </motion.button>
          );
        })}
      </div>

      <BottomSheet
        open={Boolean(swapTarget)}
        label="Swap garment piece"
        onClose={() => setSwapTarget(null)}
      >
        {swapTarget && (
          <>
            <div className="row-between">
              <h2 className="h-section">Swap {swapTarget.name}</h2>
              <button type="button" className="btn btn-ghost" onClick={() => setSwapTarget(null)}>
                Close
              </button>
            </div>
            <div className="row-12">
              <button
                type="button"
                className="btn"
                onClick={() => {
                  const g = swapTarget;
                  setSwapTarget(null);
                  onInspectItem(g);
                }}
              >
                Open item detail
              </button>
            </div>
            {swapOptions.length === 0 ? (
              <p className="text-body text-muted">
                No other clean {formatLabel(swapTarget.role).toLowerCase()} pieces are available to swap in.
              </p>
            ) : (
              <div className="swap-grid">
                {swapOptions.map((alt) => {
                  const img = alt.image_thumb_url || alt.image_processed_url || alt.image_original_url;
                  return (
                    <button
                      key={alt.id}
                      type="button"
                      className="swap-option"
                      onClick={() => {
                        onSwapPiece?.(swapTarget.id, alt);
                        setSwapTarget(null);
                      }}
                    >
                      <div className="garment-photo-frame">
                        {img ? (
                          <img src={img} alt={alt.name} width={160} height={200} />
                        ) : (
                          <span className="garment-placeholder">{alt.name}</span>
                        )}
                      </div>
                      <span className="text-small">{alt.name}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </>
        )}
      </BottomSheet>
    </>
  );
};
