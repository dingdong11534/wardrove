import React, { useEffect, useRef, useState } from "react";
import { SlidersHorizontal } from "lucide-react";
import { useMotionLevel } from "../context/MotionContext";

interface Props {
  onPersist?: (level: number) => void;
}

const TIER_LABELS: Record<string, string> = {
  off: "Static (no motion or color shift)",
  fade: "Short fades only",
  interactive: "Interactions and color theme",
  full: "Full motion, textures, and blur",
};

export const MotionQuickControl: React.FC<Props> = ({ onPersist }) => {
  const { motionLevel, effectiveLevel, tier, autoDegraded, degradeReason, setMotionLevel, restoreEffects } = useMotionLevel();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onDown);
    };
  }, [open]);

  const handleChange = (val: number) => {
    setMotionLevel(val);
    onPersist?.(val);
  };

  return (
    <div ref={rootRef} className="motion-quick-anchor">
      <button
        type="button"
        className="motion-quick-trigger"
        aria-expanded={open}
        aria-label={`Motion and color level: ${effectiveLevel}`}
        title={`Motion and color: ${effectiveLevel}`}
        onClick={() => setOpen((v) => !v)}
      >
        <SlidersHorizontal size={16} aria-hidden="true" />
        <span className="tabular-num">{effectiveLevel}</span>
      </button>

      {open && (
        <div className="motion-quick-popover glass-surface" role="dialog" aria-label="Motion and color control">
          <div className="row-between">
            <span className="text-small" style={{ fontWeight: 500 }}>Motion and color</span>
            <span className="text-small tabular-num text-muted">{motionLevel} / 100</span>
          </div>
          <input
            type="range"
            min={0}
            max={100}
            step={1}
            value={motionLevel}
            aria-label="Motion and color intensity"
            onChange={(e) => handleChange(Number(e.target.value))}
          />
          <p className="text-small text-muted">{TIER_LABELS[tier]}</p>
          <div className="row-8">
            <button type="button" className="btn btn-ghost" style={{ minHeight: 34, padding: "0 8px", fontSize: 13 }} onClick={() => handleChange(0)}>Off</button>
            <button type="button" className="btn btn-ghost" style={{ minHeight: 34, padding: "0 8px", fontSize: 13 }} onClick={() => handleChange(25)}>Fades</button>
            <button type="button" className="btn btn-ghost" style={{ minHeight: 34, padding: "0 8px", fontSize: 13 }} onClick={() => handleChange(50)}>Calm</button>
            <button type="button" className="btn btn-ghost" style={{ minHeight: 34, padding: "0 8px", fontSize: 13 }} onClick={() => handleChange(100)}>Full</button>
          </div>
          {autoDegraded && (
            <div className="stack-4" style={{ paddingTop: 6, borderTop: "1px solid var(--line)" }}>
              <p className="text-small text-accent">{degradeReason}</p>
              <button type="button" className="btn" style={{ minHeight: 36 }} onClick={restoreEffects}>
                Restore full effects
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
