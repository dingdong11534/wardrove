import React, { useMemo, useState } from "react";
import { motion } from "motion/react";
import { Lock, Shuffle, Unlock } from "lucide-react";
import type { Garment } from "../types";
import { formatLabel } from "../constants";
import { BASE_SPRINGS, scaleSpring, useMotionScale } from "../motion";

interface Props {
  garments: Garment[];
  onApplyCombination: (items: Garment[]) => void;
}

interface StripSpec {
  id: "top" | "bottom" | "footwear" | "layer" | "accessory";
  label: string;
  roles: string[];
  extra?: boolean;
}

const STRIPS: StripSpec[] = [
  { id: "top", label: "Top", roles: ["top", "one_piece"] },
  { id: "bottom", label: "Bottom", roles: ["bottom"] },
  { id: "footwear", label: "Shoes", roles: ["footwear"] },
  { id: "layer", label: "Layers", roles: ["layer"], extra: true },
  { id: "accessory", label: "Accessories", roles: ["dupatta", "accessory"], extra: true },
];

/**
 * Outfit mixer: stacked horizontal strips that swipe independently and snap.
 * "Keep" locks a strip; "Shuffle" spins unlocked strips to a new combination.
 */
export const OutfitMixer: React.FC<Props> = ({ garments, onApplyCombination }) => {
  const scale = useMotionScale();
  const [showExtras, setShowExtras] = useState(false);
  const [locked, setLocked] = useState<Record<string, boolean>>({});
  const [indices, setIndices] = useState<Record<string, number>>({
    top: 0,
    bottom: 0,
    footwear: 0,
    layer: 0,
    accessory: 0,
  });

  const pools = useMemo(() => {
    const out: Record<string, Garment[]> = {};
    for (const s of STRIPS) {
      out[s.id] = garments.filter((g) => s.roles.includes(g.role));
    }
    return out;
  }, [garments]);

  const visibleStrips = STRIPS.filter((s) => (!s.extra || showExtras) && (pools[s.id]?.length || 0) > 0);

  const emitSelection = (nextIdx: Record<string, number>) => {
    const chosen: Garment[] = [];
    for (const s of visibleStrips) {
      const list = pools[s.id] || [];
      if (list.length === 0) continue;
      const item = list[Math.abs(nextIdx[s.id] || 0) % list.length];
      if (item) chosen.push(item);
    }
    onApplyCombination(chosen);
  };

  const handleShuffle = () => {
    const next = { ...indices };
    for (const s of visibleStrips) {
      const len = pools[s.id]?.length || 0;
      if (locked[s.id] || len <= 1) continue;
      const cur = indices[s.id] || 0;
      next[s.id] = (cur + 1 + Math.floor(Math.random() * (len - 1))) % len;
    }
    setIndices(next);
    emitSelection(next);
  };

  const shiftStrip = (id: string, delta: number) => {
    const len = pools[id]?.length || 0;
    if (len === 0) return;
    const nextVal = ((indices[id] || 0) + delta + len) % len;
    const next = { ...indices, [id]: nextVal };
    setIndices(next);
    emitSelection(next);
  };

  const spring = scaleSpring(BASE_SPRINGS.mixer, scale);

  return (
    <div className="mixer-wrap stack-16" aria-label="Outfit mixer">
      <div className="row-between">
        <div className="stack-4">
          <h2 className="h-section">Mixer</h2>
          <p className="text-small text-muted">
            Swipe each strip, keep the pieces you want, and shuffle the rest.
          </p>
        </div>
        <div className="row-8">
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => setShowExtras((v) => !v)}
          >
            {showExtras ? "Hide extras" : "Layers and extras"}
          </button>
          <motion.button
            type="button"
            className="btn btn-primary"
            whileTap={{ scale: 0.96 }}
            onClick={handleShuffle}
          >
            <Shuffle size={16} aria-hidden="true" />
            <span>Shuffle</span>
          </motion.button>
        </div>
      </div>

      <div className="mixer-strips">
        {visibleStrips.map((s) => {
          const list = pools[s.id] || [];
          const activeIdx = (indices[s.id] || 0) % list.length;
          const isLocked = Boolean(locked[s.id]);
          const current = list[activeIdx];

          return (
            <div key={s.id} className={`mixer-strip ${isLocked ? "is-locked" : ""}`}>
              <div className="mixer-strip-meta">
                <span className="h-sub">{s.label}</span>
                <button
                  type="button"
                  className={isLocked ? "btn btn-primary" : "btn"}
                  style={{ minHeight: 36, padding: "0 10px", fontSize: 13 }}
                  aria-pressed={isLocked}
                  onClick={() => setLocked((p) => ({ ...p, [s.id]: !p[s.id] }))}
                >
                  {isLocked ? <Lock size={14} aria-hidden="true" /> : <Unlock size={14} aria-hidden="true" />}
                  <span>{isLocked ? "Kept" : "Keep"}</span>
                </button>
              </div>

              <div className="mixer-viewport">
                <motion.div
                  className="mixer-track"
                  animate={{ x: `-${activeIdx * 100}%` }}
                  transition={spring}
                  drag={isLocked || list.length <= 1 ? false : "x"}
                  dragConstraints={{ left: 0, right: 0 }}
                  dragElastic={0.22}
                  onDragEnd={(_e, info) => {
                    if (info.offset.x < -36 || info.velocity.x < -280) shiftStrip(s.id, 1);
                    else if (info.offset.x > 36 || info.velocity.x > 280) shiftStrip(s.id, -1);
                  }}
                >
                  {list.map((g) => {
                    const img = g.image_thumb_url || g.image_processed_url || g.image_original_url;
                    return (
                      <div key={g.id} className="mixer-slide">
                        <div className="mixer-thumb">
                          {img ? (
                            <img
                              src={img}
                              alt={`${formatLabel(g.color_main)} ${formatLabel(g.category)}`}
                              width={120}
                              height={150}
                              draggable={false}
                            />
                          ) : (
                            <span className="text-small text-muted">{formatLabel(g.category)}</span>
                          )}
                        </div>
                        <div className="stack-4" style={{ minWidth: 0 }}>
                          <span className="text-body" style={{ fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {g.name}
                          </span>
                          <span className="text-small text-muted">
                            {formatLabel(g.color_main || g.category)}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </motion.div>
              </div>

              <div className="mixer-step-controls">
                <button
                  type="button"
                  className="btn btn-ghost"
                  aria-label={`Previous ${s.label.toLowerCase()}`}
                  disabled={list.length <= 1 || isLocked}
                  onClick={() => shiftStrip(s.id, -1)}
                >
                  Prev
                </button>
                <span className="text-small text-muted tabular-num">
                  {activeIdx + 1} / {list.length}
                </span>
                <button
                  type="button"
                  className="btn btn-ghost"
                  aria-label={`Next ${s.label.toLowerCase()}`}
                  disabled={list.length <= 1 || isLocked}
                  onClick={() => shiftStrip(s.id, 1)}
                >
                  Next
                </button>
                <span className="sr-only">{current?.name}</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
