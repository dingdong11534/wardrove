import React, { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { X } from "lucide-react";
import { useMotionLevel } from "../context/MotionContext";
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
  variant?: "info" | "error";
  undoLabel?: string;
  onUndo?: () => void;
}

const ToastCard: React.FC<{
  toast: ToastMessage;
  depth: number;
  index: number;
  onDismiss: (id: string) => void;
}> = ({ toast, depth, index, onDismiss }) => {
  const scale = useMotionScale();
  const { tier } = useMotionLevel();
  const [paused, setPaused] = useState(false);
  const timerRef = useRef<number | null>(null);
  const isError = toast.variant === "error";
  const autoMs = toast.onUndo ? 6500 : 4000;

  useEffect(() => {
    if (isError || paused || depth !== 0) return;
    timerRef.current = window.setTimeout(() => {
      onDismiss(toast.id);
    }, autoMs);
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, [isError, paused, depth, autoMs, toast.id, onDismiss]);

  const isOff = tier === "off";

  return (
    <motion.div
      layout={!isOff}
      initial={isOff ? { opacity: 1 } : { opacity: 0, y: 24, scale: 0.96 }}
      animate={{
        opacity: Math.max(0.55, 1 - depth * 0.2),
        y: -depth * 10,
        scale: 1 - depth * 0.055,
      }}
      exit={isOff ? { opacity: 0 } : { opacity: 0, x: 110, scale: 0.92 }}
      transition={
        isOff
          ? { duration: 0 }
          : { duration: scaleDuration(BASE_DURATIONS.toast, scale), ease: ENTER_EASE }
      }
      drag={depth === 0 ? "x" : false}
      dragConstraints={{ left: 0, right: 0 }}
      dragElastic={0.45}
      onDragStart={() => setPaused(true)}
      onDragEnd={(_e, info) => {
        setPaused(false);
        if (Math.abs(info.offset.x) > 72 || Math.abs(info.velocity.x) > 360) {
          onDismiss(toast.id);
        }
      }}
      onPointerEnter={() => setPaused(true)}
      onPointerLeave={() => setPaused(false)}
      onTouchStart={() => setPaused(true)}
      onTouchEnd={() => setPaused(false)}
      style={{
        zIndex: 10 + index,
        position: depth === 0 ? "relative" : "absolute",
        bottom: 0,
        transformOrigin: "bottom center",
        pointerEvents: depth === 0 ? "auto" : "none",
      }}
      className={`toast-item ${isError ? "toast-error" : ""}`}
      role={isError ? "alert" : "status"}
    >
      <span>{toast.text}</span>
      <div className="row-8" style={{ flexWrap: "nowrap", gap: 6 }}>
        {toast.onUndo && (
          <button
            type="button"
            className="toast-undo-btn"
            onClick={() => {
              toast.onUndo?.();
              onDismiss(toast.id);
            }}
          >
            {toast.undoLabel || "Undo"}
          </button>
        )}
        <button
          type="button"
          className="toast-dismiss-btn"
          aria-label="Dismiss notification"
          onClick={() => onDismiss(toast.id)}
        >
          <X size={14} aria-hidden="true" />
        </button>
      </div>
    </motion.div>
  );
};

/**
 * Stacked toast deck: max 3 visible, newest in front, older peeking behind & smaller.
 * - Oldest exits cleanly when a new toast pushes past 3.
 * - Auto-closes after ~4s (6.5s with Undo); errors stay until dismissed.
 * - Pauses countdown on hover/touch; swipe left/right to dismiss.
 * - Obeys MotionContext slider (tier === "off" disables movement).
 */
export const ToastStack: React.FC<{
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}> = ({ toasts, onDismiss }) => {
  const visible = toasts.slice(-3);
  const count = visible.length;

  return (
    <div className="toast-stack" aria-live="polite">
      <AnimatePresence initial={false}>
        {visible.map((t, idx) => (
          <ToastCard
            key={t.id}
            toast={t}
            depth={count - 1 - idx}
            index={idx}
            onDismiss={onDismiss}
          />
        ))}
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
