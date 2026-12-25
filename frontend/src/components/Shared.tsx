import React, { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  BASE_DURATIONS,
  ENTER_EASE,
  MOVE_EASE,
  scaleDuration,
  useMotionScale,
  useReducedMotionPref,
} from "../motion";

export { ENTER_EASE, MOVE_EASE };

export interface ToastMessage {
  id: string;
  text: string;
  undoLabel?: string;
  onUndo?: () => void;
}

/**
 * Stacked toast deck: newest toast slides up 24px, older toasts shrink and peek behind.
 * Max 3 visible.
 */
export const ToastStack: React.FC<{
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}> = ({ toasts, onDismiss }) => {
  const scale = useMotionScale();
  const visible = toasts.slice(-3);
  const count = visible.length;

  return (
    <div className="toast-stack" role="status" aria-live="polite">
      <AnimatePresence initial={false}>
        {visible.map((t, idx) => {
          const depth = count - 1 - idx; // 0 = newest (front), 1 = behind, 2 = furthest back
          return (
            <motion.div
              key={t.id}
              initial={{ opacity: 0, y: 24, scale: 0.96 }}
              animate={{
                opacity: Math.max(0.55, 1 - depth * 0.2),
                y: -depth * 10,
                scale: 1 - depth * 0.055,
              }}
              exit={{ opacity: 0, y: 24, scale: 0.94 }}
              transition={{
                duration: scaleDuration(BASE_DURATIONS.toast, scale),
                ease: ENTER_EASE,
              }}
              style={{
                zIndex: 10 + idx,
                position: depth === 0 ? "relative" : "absolute",
                bottom: 0,
                transformOrigin: "bottom center",
                pointerEvents: depth === 0 ? "auto" : "none",
              }}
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
          );
        })}
      </AnimatePresence>
    </div>
  );
};

/** 24px SVG checkmark stroke draw animation over 400ms. */
export const CheckmarkDraw: React.FC<{ size?: number; strokeWidth?: number }> = ({
  size = 24,
  strokeWidth = 2.4,
}) => {
  const scale = useMotionScale();
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <motion.path
        d="M4.5 12.5l5 5L19.5 7"
        initial={{ pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{
          duration: scaleDuration(BASE_DURATIONS.check, scale),
          ease: ENTER_EASE,
        }}
      />
    </svg>
  );
};

const DECODE_CHARS = "abcdefghijklmnopqrstuvwxyz";

/**
 * Text decode effect strictly for detected tag fields: resolves left to right over 600ms.
 * Never used on headings. Skips scrambling under prefers-reduced-motion.
 */
export const TextDecodeValue: React.FC<{ value: string; active: boolean }> = ({
  value,
  active,
}) => {
  const scale = useMotionScale();
  const [display, setDisplay] = useState(value);

  useEffect(() => {
    if (!active || !value) {
      setDisplay(value);
      return;
    }
    if (useReducedMotionPref()) {
      setDisplay(value);
      return;
    }
    const totalMs = BASE_DURATIONS.decode * 1000 * scale;
    const totalFrames = 15;
    const stepMs = Math.max(16, totalMs / totalFrames);
    let frame = 0;

    setDisplay(
      value
        .split("")
        .map((ch, i) => (ch === " " || ch === "-" ? ch : DECODE_CHARS[(i * 7) % DECODE_CHARS.length]))
        .join("")
    );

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
          return DECODE_CHARS[(frame * 3 + idx * 7) % DECODE_CHARS.length];
        })
        .join("");
      setDisplay(next);
    }, stepMs);

    return () => window.clearInterval(interval);
  }, [value, active, scale]);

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

/** Crossfades skeleton cleanly into final content with zero layout jump. */
export const SkeletonCrossfade: React.FC<{
  loading: boolean;
  skeleton: React.ReactNode;
  children: React.ReactNode;
}> = ({ loading, skeleton, children }) => {
  const scale = useMotionScale();
  return (
    <div className="skeleton-stage">
      <AnimatePresence mode="sync" initial={false}>
        {loading ? (
          <motion.div
            key="skeleton"
            className="skeleton-layer"
            initial={{ opacity: 1 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{
              duration: scaleDuration(BASE_DURATIONS.skeleton, scale),
              ease: ENTER_EASE,
            }}
          >
            {skeleton}
          </motion.div>
        ) : (
          <motion.div
            key="content"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{
              duration: scaleDuration(BASE_DURATIONS.skeleton, scale),
              ease: ENTER_EASE,
            }}
          >
            {children}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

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
