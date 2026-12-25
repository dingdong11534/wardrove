import React, { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { X } from "lucide-react";
import { api } from "../api";
import type { OutfitRatingResponse } from "../types";
import { formatLabel } from "../constants";
import type { DialSide } from "./DialNav";
import { useHand } from "../context/HandContext";
import { useLivingTheme } from "../theme/ThemeContext";
import {
  BASE_DURATIONS,
  BASE_SPRINGS,
  ENTER_EASE,
  scaleDuration,
  scaleSpring,
  useMotionScale,
  useReducedMotionPref,
} from "../motion";
import { CheckmarkDraw } from "./Shared";

interface Props {
  dialSide: DialSide;
  onOutfitChanged: () => void;
  notify: (text: string) => void;
}

const FLATLAY_POS = [
  { left: "12%", top: "10%", width: "44%", rotate: -7 },
  { left: "44%", top: "16%", width: "44%", rotate: 6 },
  { left: "26%", top: "48%", width: "40%", rotate: -4 },
  { left: "8%", top: "52%", width: "30%", rotate: 9 },
  { left: "60%", top: "48%", width: "30%", rotate: -9 },
];

/**
 * Curved-arc flying cutouts from garment tile -> hand tray (and tray -> tile on swap/remove).
 * Uses only transform & opacity (GPU composited).
 */
export const FlyingGarmentLayer: React.FC = () => {
  const { flights } = useHand();
  const scale = useMotionScale();
  const dur = scaleDuration(BASE_DURATIONS.flyArc, scale);

  return (
    <div className="flying-layer" aria-hidden="true">
      <AnimatePresence>
        {flights.map((f) => {
          const imgUrl =
            f.garment.image_thumb_url ||
            f.garment.image_processed_url ||
            f.garment.image_original_url;
          const dx = f.to.x - f.from.x;
          const dy = f.to.y - f.from.y;
          // Arc peak bends upward so the cutout visibly lifts off the grid like fabric lifted by hand
          const midX = dx * 0.45;
          const midY = Math.min(0, dy) * 0.55 - 84;

          return (
            <motion.div
              key={f.id}
              className="flying-cutout"
              style={{
                left: f.from.x,
                top: f.from.y,
                width: Math.max(64, f.from.w),
                height: Math.max(80, f.from.h),
              }}
              initial={{ x: 0, y: 0, scale: 1, opacity: 1, rotate: 0 }}
              animate={{
                x: [0, midX, dx],
                y: [0, midY, dy],
                scale:
                  f.kind === "pickup"
                    ? [1, 1.12, Math.max(0.45, f.to.w / Math.max(64, f.from.w))]
                    : [1, 1.05, 0.9],
                rotate: f.kind === "pickup" ? [0, -6, 4] : [0, 6, -3],
                opacity: [1, 1, 0.15],
              }}
              exit={{ opacity: 0 }}
              transition={{ duration: dur, ease: ENTER_EASE }}
            >
              {imgUrl ? (
                <img src={imgUrl} alt="" />
              ) : (
                <span className="garment-placeholder">{f.garment.name}</span>
              )}
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
};

/**
 * Hand tray: holds picked clothes fanned like hangers held together.
 * - Sits on the OPPOSITE horizontal edge from the dial on desktop so it never overlaps the dial.
 * - When a full set (top+bottom or one-piece, plus footwear) is picked, expands into a flat lay
 *   with Save outfit and Wear this buttons.
 * - Tap a piece (or press Enter, or drag it outward > 56px) to remove it.
 */
export const HandTray: React.FC<Props> = ({ dialSide, onOutfitChanged, notify }) => {
  const { items, isSetComplete, trayRef, pickItem, removeItem, clearHand } = useHand();
  const { triggerSavedTheme } = useLivingTheme();
  const scale = useMotionScale();
  const reduced = useReducedMotionPref();
  const [expanded, setExpanded] = useState(false);
  const [saving, setSaving] = useState<"idle" | "saving" | "saved" | "worn">("idle");
  const [rating, setRating] = useState<OutfitRatingResponse | null>(null);

  const idsKey = items.map((g) => g.id).sort().join("|");
  useEffect(() => {
    if (!isSetComplete || items.length < 2) {
      setRating(null);
      return;
    }
    let cancelled = false;
    api
      .rateOutfit(items.map((g) => g.id), { occasion: "casual", weather: "clear" })
      .then((res) => {
        if (!cancelled) setRating(res);
      })
      .catch(() => {
        if (!cancelled) setRating(null);
      });
    return () => {
      cancelled = true;
    };
  }, [isSetComplete, idsKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Desktop: always park tray opposite the dial edge so they NEVER overlap
  const traySideClass = dialSide === "right" ? "tray-left" : "tray-right";

  const handleSaveSet = async (status: "saved" | "worn", e: React.MouseEvent<HTMLButtonElement>) => {
    if (items.length === 0 || saving === "saving") return;
    const r = e.currentTarget.getBoundingClientRect();
    setSaving("saving");
    try {
      const title = items.map((g) => g.name).slice(0, 3).join(" + ");
      const hasKurta = items.some((g) => g.category === "kurta");
      const hasOnePiece = items.some((g) => g.role === "one_piece");
      const template = hasKurta ? "kurta_set" : hasOnePiece ? "one_piece" : "separates";
      await api.saveOutfit({
        title,
        template,
        garment_ids: items.map((g) => g.id),
        context: { occasion: "casual" },
        is_favourite: false,
        status,
      });
      triggerSavedTheme(items, { x: r.left + r.width / 2, y: r.top + r.height / 2 }, title);
      onOutfitChanged();
      setSaving(status);
      notify(status === "worn" ? "Set logged as worn today" : "Outfit saved from hand");
      window.setTimeout(() => setSaving("idle"), 1800);
    } catch (err) {
      setSaving("idle");
      notify(err instanceof Error ? err.message : "Could not save outfit from hand.");
    }
  };

  if (items.length === 0) return null;

  const showFlatLay = isSetComplete && expanded;

  return (
    <motion.aside
      ref={trayRef}
      className={`hand-tray ${traySideClass} ${isSetComplete ? "is-complete" : ""} ${
        showFlatLay ? "is-flatlay" : ""
      }`}
      aria-label={`Clothes in hand (${items.length})`}
      initial={reduced ? { opacity: 0 } : { opacity: 0, y: 24, scale: 0.94 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={reduced ? { opacity: 0 } : { opacity: 0, y: 24, scale: 0.94 }}
      transition={scaleSpring(BASE_SPRINGS.tray, scale)}
    >
      <div className="hand-tray-header">
        <span className="text-small" style={{ fontWeight: 500 }}>
          {isSetComplete ? "Set ready" : `In hand (${items.length})`}
        </span>
        <div className="row-8" style={{ gap: 4 }}>
          {isSetComplete && (
            <button
              type="button"
              className="btn btn-ghost hand-tray-mini-btn"
              onClick={() => setExpanded((v) => !v)}
            >
              {expanded ? "Fold" : "Flat lay"}
            </button>
          )}
          <button
            type="button"
            className="btn btn-ghost hand-tray-mini-btn"
            onClick={() => {
              setExpanded(false);
              clearHand();
            }}
          >
            Put all back
          </button>
        </div>
      </div>

      {/* Spread flat lay when full set is complete & expanded, else fanned hangers */}
      {showFlatLay ? (
        <div className="hand-flatlay-stage">
          {items.map((g, idx) => {
            const img = g.image_thumb_url || g.image_processed_url || g.image_original_url;
            const slot = FLATLAY_POS[idx % FLATLAY_POS.length];
            return (
              <motion.button
                key={g.id}
                type="button"
                className="hand-flatlay-piece"
                style={{ left: slot.left, top: slot.top, width: slot.width }}
                initial={reduced ? { opacity: 0 } : { scale: 0.85, rotate: 0, opacity: 0 }}
                animate={{ scale: 1, rotate: slot.rotate, opacity: 1 }}
                transition={scaleSpring(BASE_SPRINGS.flatLay, scale)}
                onClick={() => removeItem(g.id)}
                title={`Tap to remove ${g.name}`}
                aria-label={`Remove ${g.name} from hand`}
              >
                {img ? (
                  <img src={img} alt={`${formatLabel(g.color_main)} ${formatLabel(g.category)}`} />
                ) : (
                  <span className="garment-placeholder">{g.name}</span>
                )}
              </motion.button>
            );
          })}
        </div>
      ) : (
        <div className="hand-fan" role="list">
          <AnimatePresence initial={false}>
            {items.map((g, idx) => {
              const img = g.image_thumb_url || g.image_processed_url || g.image_original_url;
              const spread = (idx - (items.length - 1) / 2);
              const rotate = reduced ? 0 : spread * 8;
              const shiftX = spread * 34;

              return (
                <motion.button
                  key={g.id}
                  type="button"
                  role="listitem"
                  className="hand-fan-card"
                  drag={!reduced}
                  dragConstraints={{ top: 0, bottom: 0, left: 0, right: 0 }}
                  dragElastic={0.45}
                  onDragEnd={(_e, info) => {
                    if (Math.hypot(info.offset.x, info.offset.y) > 56) {
                      removeItem(g.id);
                    }
                  }}
                  initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.72, y: -18 }}
                  animate={{ opacity: 1, scale: 1, x: shiftX, y: Math.abs(spread) * 4, rotate }}
                  exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.72, y: -22 }}
                  transition={scaleSpring(BASE_SPRINGS.tray, scale)}
                  onClick={() => removeItem(g.id)}
                  title={`${g.name} — tap or drag out to remove`}
                  aria-label={`Remove ${g.name} from hand`}
                >
                  <span className="hand-hanger-hook" aria-hidden="true" />
                  {img ? (
                    <img
                      src={img}
                      alt={`${formatLabel(g.color_main)} ${formatLabel(g.category)}`}
                      draggable={false}
                    />
                  ) : (
                    <span className="garment-placeholder">{g.name}</span>
                  )}
                  <span className="hand-remove-dot" aria-hidden="true">
                    <X size={11} />
                  </span>
                </motion.button>
              );
            })}
          </AnimatePresence>
        </div>
      )}

      {isSetComplete && rating && (
        <div className="hand-rating-strip">
          <div className="row-between">
            <span className="text-small" style={{ fontWeight: 500 }}>Engine rating</span>
            <span className="text-small tabular-num" style={{ fontWeight: 700 }}>{rating.score_total.toFixed(0)} / 100</span>
          </div>
          {rating.reasons[0] && <p className="text-small text-muted">{rating.reasons[2] || rating.reasons[0]}</p>}
          {rating.compromises[0] && <p className="text-small text-accent">{rating.compromises[0]}</p>}
          {rating.swaps[0] && (
            <button
              type="button"
              className="btn btn-ghost hand-tray-mini-btn"
              onClick={() => {
                const sw = rating.swaps[0];
                void api.getGarment(sw.with_id).then((g) => {
                  pickItem(g);
                  notify(`Swapped ${sw.replace_name} for ${sw.with_name}`);
                });
              }}
            >
              Swap {rating.swaps[0].replace_name} for {rating.swaps[0].with_name} (+{rating.swaps[0].score_delta.toFixed(0)})
            </button>
          )}
        </div>
      )}

      {isSetComplete && (
        <div className="hand-tray-actions">
          <button
            type="button"
            className="btn btn-primary hand-set-btn"
            disabled={saving === "saving"}
            onClick={(e) => void handleSaveSet("worn", e)}
          >
            {saving === "worn" && <CheckmarkDraw size={18} />}
            <span>{saving === "worn" ? "Worn" : "Wear this"}</span>
          </button>
          <button
            type="button"
            className="btn hand-set-btn"
            disabled={saving === "saving"}
            onClick={(e) => void handleSaveSet("saved", e)}
          >
            {saving === "saved" && <CheckmarkDraw size={18} />}
            <span>{saving === "saved" ? "Saved" : "Save outfit"}</span>
          </button>
        </div>
      )}
    </motion.aside>
  );
};
