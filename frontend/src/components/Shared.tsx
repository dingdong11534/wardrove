import React, { useEffect, useState } from "react";
import { motion, AnimatePresence } from "motion/react";

export const ENTER_EASE: [number, number, number, number] = [0.23, 1, 0.32, 1];
export const MOVE_EASE: [number, number, number, number] = [0.77, 0, 0.175, 1];

export interface ToastMessage {
  id: string;
  text: string;
  undoLabel?: string;
  onUndo?: () => void;
}

/** Max 3 visible toasts stacked cleanly, floating shadow only. */
export const ToastStack: React.FC<{
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}> = ({ toasts, onDismiss }) => {
  const visible = toasts.slice(-3);
  return (
    <div className="toast-stack" role="status" aria-live="polite">
      <AnimatePresence initial={false}>
        {visible.map((t) => (
          <motion.div
            key={t.id}
            layout
            initial={{ opacity: 0, y: 12, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.95 }}
            transition={{ duration: 0.2, ease: ENTER_EASE }}
            className="toast-item"
          >
            <span>{t.text}</span>
            {t.onUndo && (
              <button
                type="button"
                className="toast-undo-btn"
                onClick={() => {
                  t.onUndo?.();
                  onDismiss(t.id);
                }}
              >
                {t.undoLabel || "Undo"}
              </button>
            )}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
};

/** SVG checkmark draw animation used strictly when an item or outfit is saved. */
export const CheckmarkDraw: React.FC<{ size?: number }> = ({ size = 18 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2.2}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <motion.path
      d="M5 12.5l4.5 4.5L19 7.5"
      initial={{ pathLength: 0 }}
      animate={{ pathLength: 1 }}
      transition={{ duration: 0.28, ease: ENTER_EASE }}
    />
  </svg>
);

const DECODE_CHARS = "abcdefghijklmnopqrstuvwxyz";

/**
 * Text decode effect strictly for AI-detected tag fields while processing settles.
 * Runs once, under 600ms, never on headings.
 */
export const TextDecodeValue: React.FC<{ value: string; active: boolean }> = ({
  value,
  active,
}) => {
  const [display, setDisplay] = useState(value);

  useEffect(() => {
    if (!active || !value) {
      setDisplay(value);
      return;
    }
    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) {
      setDisplay(value);
      return;
    }
    let frame = 0;
    const totalFrames = 10;
    const interval = window.setInterval(() => {
      frame += 1;
      if (frame >= totalFrames) {
        setDisplay(value);
        window.clearInterval(interval);
        return;
      }
      const revealCount = Math.floor((frame / totalFrames) * value.length);
      const next = value
        .split("")
        .map((ch, idx) => {
          if (idx < revealCount || ch === " " || ch === "-") return ch;
          return DECODE_CHARS[(frame + idx * 7) % DECODE_CHARS.length];
        })
        .join("");
      setDisplay(next);
    }, 45);
    return () => window.clearInterval(interval);
  }, [value, active]);

  return <>{display}</>;
};

/** Exact 4:5 skeleton matching the final Wardrobe grid layout. */
export const WardrobeSkeleton: React.FC<{ count?: number }> = ({ count = 10 }) => (
  <div className="garment-grid" aria-busy="true" aria-label="Loading wardrobe">
    {Array.from({ length: count }).map((_, i) => (
      <div key={i} className="garment-tile">
        <div className="garment-photo-frame skeleton-block" />
        <div className="skeleton-line" style={{ width: "74%" }} />
        <div className="skeleton-line" style={{ width: "48%" }} />
      </div>
    ))}
  </div>
);

/** Reusable empty / error / offline message block with zero box-card clutter. */
export const StateNotice: React.FC<{
  title: string;
  body: string;
  actionLabel?: string;
  onAction?: () => void;
  secondaryLabel?: string;
  onSecondary?: () => void;
}> = ({ title, body, actionLabel, onAction, secondaryLabel, onSecondary }) => (
  <div className="state-block" role="status">
    <h2 className="h-section">{title}</h2>
    <p className="text-body text-muted" style={{ maxWidth: 520 }}>
      {body}
    </p>
    {(actionLabel || secondaryLabel) && (
      <div className="row-12" style={{ marginTop: 8 }}>
        {actionLabel && onAction && (
          <button type="button" className="btn btn-primary" onClick={onAction}>
            {actionLabel}
          </button>
        )}
        {secondaryLabel && onSecondary && (
          <button type="button" className="btn" onClick={onSecondary}>
            {secondaryLabel}
          </button>
        )}
      </div>
    )}
  </div>
);
