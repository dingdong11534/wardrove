import React, { useEffect, useId, useRef, useState } from "react";
import { AnimatePresence, motion, type PanInfo } from "motion/react";
import {
  BASE_DURATIONS,
  BASE_SPRINGS,
  ENTER_EASE,
  scaleDuration,
  scaleSpring,
  useMotionScale,
} from "../motion";
import { CheckmarkDraw } from "./Shared";
import { useMagnetic } from "./Magnetic";

/**
 * Pressable button with spring scale to 0.96 on every tap/click.
 * Primary buttons also carry subtle magnetic lean on desktop fine pointers (hit box stays stationary).
 */
export const PressButton: React.FC<
  React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "default" | "primary" | "ghost" | "surface" | "destructive" }
> = ({ className = "", variant = "default", children, disabled, ...rest }) => {
  const scale = useMotionScale();
  const isPrimary = variant === "primary";
  const mag = useMagnetic(disabled || !isPrimary);
  const variantCls =
    variant === "primary"
      ? "btn-primary"
      : variant === "ghost"
      ? "btn-ghost"
      : variant === "surface"
      ? "btn-surface"
      : variant === "destructive"
      ? "btn-destructive"
      : "";
  if (isPrimary) {
    return (
      <div ref={mag.ref} className="magnetic-outer">
        <motion.button
          style={{ x: mag.x, y: mag.y }}
          whileTap={disabled ? undefined : { scale: 0.96 }}
          transition={scaleSpring(BASE_SPRINGS.press, scale)}
          className={`btn ${variantCls} ${className}`.trim()}
          disabled={disabled}
          {...(rest as Record<string, unknown>)}
        >
          <motion.span className="magnetic-label" style={{ x: mag.labelX, y: mag.labelY }}>
            {children}
          </motion.span>
        </motion.button>
      </div>
    );
  }
  return (
    <motion.button
      whileTap={disabled ? undefined : { scale: 0.96 }}
      transition={scaleSpring(BASE_SPRINGS.press, scale)}
      className={`btn ${variantCls} ${className}`.trim()}
      disabled={disabled}
      {...(rest as Record<string, unknown>)}
    >
      {children}
    </motion.button>
  );
};

/**
 * Button to progress: the button itself morphs into a progress bar fill, then shows a 24px drawn checkmark.
 */
export const ProgressButton: React.FC<{
  phase: "idle" | "progress" | "done";
  progress: number; // 0..1
  idleLabel: string;
  progressLabel?: string;
  doneLabel?: string;
  variant?: "primary" | "default";
  disabled?: boolean;
  type?: "button" | "submit";
  onClick?: () => void;
}> = ({
  phase,
  progress,
  idleLabel,
  progressLabel,
  doneLabel = "Saved",
  variant = "primary",
  disabled = false,
  type = "button",
  onClick,
}) => {
  const scale = useMotionScale();
  const isPrimary = variant === "primary";
  const mag = useMagnetic(disabled || phase === "progress" || !isPrimary);
  const clamped = Math.max(0, Math.min(1, progress));
  const pct = Math.round(clamped * 100);
  const labelText =
    phase === "progress"
      ? progressLabel || `${pct}%`
      : phase === "done"
      ? doneLabel
      : idleLabel;

  const btnEl = (
    <motion.button
      type={type}
      style={isPrimary ? { x: mag.x, y: mag.y } : undefined}
      whileTap={disabled || phase === "progress" ? undefined : { scale: 0.96 }}
      transition={scaleSpring(BASE_SPRINGS.press, scale)}
      className={`btn progress-morph-btn ${isPrimary ? "btn-primary" : ""}`}
      disabled={disabled || phase === "progress"}
      onClick={onClick}
      aria-live="polite"
    >
      <motion.span
        className="progress-morph-fill"
        initial={false}
        animate={{
          scaleX: phase === "idle" ? 0 : phase === "done" ? 1 : clamped,
          opacity: phase === "idle" ? 0 : 1,
        }}
        transition={{
          duration: scaleDuration(0.16, scale),
          ease: ENTER_EASE,
        }}
        aria-hidden="true"
      />
      <motion.span className="progress-morph-label" style={isPrimary ? { x: mag.labelX, y: mag.labelY } : undefined}>
        {phase === "done" && <CheckmarkDraw size={24} strokeWidth={2.5} />}
        <span>{labelText}</span>
      </motion.span>
    </motion.button>
  );

  if (isPrimary) {
    return (
      <div ref={mag.ref} className="magnetic-outer">
        {btnEl}
      </div>
    );
  }
  return btnEl;
};

/**
 * Per-digit vertical rolling column odometer (500ms per transition).
 * Strictly for user-data numbers (wear count, cost per wear).
 */
const DIGITS = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"];

export const NumberOdometer: React.FC<{ value: string | number; className?: string }> = ({
  value,
  className = "",
}) => {
  const scale = useMotionScale();
  const text = String(value);

  return (
    <span className={`odometer-num ${className}`.trim()} aria-label={text}>
      {text.split("").map((ch, idx) => {
        const digit = ch >= "0" && ch <= "9" ? Number(ch) : null;
        if (digit === null) {
          return (
            <span key={`sep-${idx}`} className="odometer-sep" aria-hidden="true">
              {ch === " " ? "\u00A0" : ch}
            </span>
          );
        }
        return (
          <span key={`col-${idx}`} className="odometer-col" aria-hidden="true">
            <motion.span
              className="odometer-strip"
              initial={false}
              animate={{ y: `-${digit * 10}%` }}
              transition={{
                duration: scaleDuration(BASE_DURATIONS.odometer, scale),
                ease: ENTER_EASE,
                delay: idx * 0.03 * scale,
              }}
            >
              {DIGITS.map((d) => (
                <span key={d} className="odometer-digit">
                  {d}
                </span>
              ))}
            </motion.span>
          </span>
        );
      })}
    </span>
  );
};

/**
 * Liquid heart button: SVG fill rises inside the heart outline with a waving top edge,
 * then settles with a small spring overshoot. Usable on Today, Planner, and Wardrobe tiles.
 */
export const LiquidHeartButton: React.FC<{
  active: boolean;
  label?: string;
  compact?: boolean;
  onToggle: () => void;
}> = ({ active, label, compact = false, onToggle }) => {
  const scale = useMotionScale();
  const clipId = useId().replace(/:/g, "");

  return (
    <motion.button
      type="button"
      whileTap={{ scale: 0.92 }}
      animate={active ? { scale: [1, 1.18, 0.95, 1] } : { scale: 1 }}
      transition={scaleSpring(BASE_SPRINGS.heart, scale)}
      className={compact ? "heart-tile-btn" : "btn heart-btn"}
      aria-pressed={active}
      aria-label={label || (active ? "Remove from favourites" : "Favourite")}
      onClick={(e) => {
        e.stopPropagation();
        onToggle();
      }}
    >
      <svg width={compact ? 20 : 22} height={compact ? 20 : 22} viewBox="0 0 24 24" aria-hidden="true">
        <defs>
          <clipPath id={`heart-clip-${clipId}`}>
            <path d="M12 20.5s-7.2-4.6-9-9.1A5.1 5.1 0 0 1 12 6.8a5.1 5.1 0 0 1 9 4.6c-1.8 4.5-9 9.1-9 9.1z" />
          </clipPath>
        </defs>
        <g clipPath={`url(#heart-clip-${clipId})`}>
          <motion.g
            initial={false}
            animate={{
              y: active ? 0 : 22,
              x: active ? [0, -6, 0, -4, 0] : 0,
            }}
            transition={{
              y: { duration: scaleDuration(0.46, scale), ease: ENTER_EASE },
              x: { duration: scaleDuration(0.56, scale), ease: ENTER_EASE },
            }}
          >
            <path
              d="M-4 7 Q 2 3.5, 8 7 T 20 7 T 32 7 L 32 28 L -4 28 Z"
              fill="var(--accent)"
            />
          </motion.g>
        </g>
        <path
          d="M12 20.5s-7.2-4.6-9-9.1A5.1 5.1 0 0 1 12 6.8a5.1 5.1 0 0 1 9 4.6c-1.8 4.5-9 9.1-9 9.1z"
          fill="none"
          stroke={active ? "var(--accent)" : "currentColor"}
          strokeWidth={1.9}
          strokeLinejoin="round"
        />
      </svg>
      {label && <span>{label}</span>}
    </motion.button>
  );
};

/**
 * Hold-to-confirm button with high-contrast clip-path dual-layer sweep over 1.1s.
 * Drains smoothly on release before completion. Keyboard Enter/Space opens dialog.
 */
export const HoldToConfirmButton: React.FC<{
  label: string;
  holdDurationMs?: number;
  disabled?: boolean;
  onConfirmed: () => void;
  onKeyboardOpenDialog: () => void;
}> = ({
  label,
  holdDurationMs = BASE_DURATIONS.hold * 1000,
  disabled = false,
  onConfirmed,
  onKeyboardOpenDialog,
}) => {
  const scale = useMotionScale();
  const [holding, setHolding] = useState(false);
  const [progress, setProgress] = useState(0);
  const rafRef = useRef<number | null>(null);
  const lastTsRef = useRef<number>(0);
  const progRef = useRef<number>(0);
  const holdingRef = useRef<boolean>(false);

  const stopRaf = () => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  };

  useEffect(() => stopRaf, []);

  const step = (ts: number) => {
    const dt = Math.max(0, ts - lastTsRef.current);
    lastTsRef.current = ts;
    const fillMs = holdDurationMs * scale;
    const drainMs = BASE_DURATIONS.drain * 1000 * scale;

    if (holdingRef.current) {
      progRef.current = Math.min(1, progRef.current + dt / fillMs);
      setProgress(progRef.current);
      if (progRef.current >= 1) {
        holdingRef.current = false;
        setHolding(false);
        stopRaf();
        progRef.current = 0;
        setProgress(0);
        onConfirmed();
        return;
      }
      rafRef.current = requestAnimationFrame(step);
    } else {
      progRef.current = Math.max(0, progRef.current - dt / drainMs);
      setProgress(progRef.current);
      if (progRef.current > 0) {
        rafRef.current = requestAnimationFrame(step);
      } else {
        stopRaf();
      }
    }
  };

  const beginHold = () => {
    if (disabled) return;
    holdingRef.current = true;
    setHolding(true);
    lastTsRef.current = performance.now();
    stopRaf();
    rafRef.current = requestAnimationFrame(step);
  };

  const releaseHold = () => {
    if (!holdingRef.current) return;
    holdingRef.current = false;
    setHolding(false);
    lastTsRef.current = performance.now();
    stopRaf();
    rafRef.current = requestAnimationFrame(step);
  };

  const text = holding ? "Keep holding" : label;
  const rightInset = `${(1 - progress) * 100}%`;

  return (
    <button
      type="button"
      className="btn hold-btn"
      disabled={disabled}
      onPointerDown={beginHold}
      onPointerUp={releaseHold}
      onPointerLeave={releaseHold}
      onPointerCancel={releaseHold}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onKeyboardOpenDialog();
        }
      }}
      aria-label={`${label}. Hold to confirm, or press Enter to open confirm dialog.`}
    >
      <span className="hold-btn-base-text">{text}</span>
      <span
        className="hold-btn-sweep"
        style={{ clipPath: `inset(0 ${rightInset} 0 0)` }}
        aria-hidden="true"
      >
        <span className="hold-btn-sweep-text">{text}</span>
      </span>
    </button>
  );
};

/**
 * Settings toggle switch whose thumb stretches horizontally while pressed AND during movement.
 */
export const ToggleSwitch: React.FC<{
  checked: boolean;
  label: string;
  onToggle: (e: React.MouseEvent<HTMLButtonElement>) => void;
}> = ({ checked, label, onToggle }) => {
  const scale = useMotionScale();
  const [pressed, setPressed] = useState(false);

  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className="toggle-switch"
      onPointerDown={() => setPressed(true)}
      onPointerUp={() => setPressed(false)}
      onPointerLeave={() => setPressed(false)}
      onPointerCancel={() => setPressed(false)}
      onClick={onToggle}
    >
      <motion.span
        className="toggle-thumb"
        initial={false}
        animate={{
          x: pressed ? (checked ? 14 : 0) : checked ? 22 : 0,
          scaleX: pressed ? 1.38 : 1,
          scaleY: pressed ? 0.88 : 1,
        }}
        transition={scaleSpring(BASE_SPRINGS.toggle, scale)}
        style={{ transformOrigin: checked ? "right center" : "left center" }}
      />
    </button>
  );
};

/**
 * Origin-aware floating menu: expands from the tapped trigger corner and returns to it.
 */
export const OriginMenu: React.FC<{
  open: boolean;
  origin?: string;
  children: React.ReactNode;
}> = ({ open, origin = "top right", children }) => {
  const scale = useMotionScale();
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          role="menu"
          className="menu-floating"
          style={{ transformOrigin: origin }}
          initial={{ opacity: 0, scale: 0.78 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.78 }}
          transition={{
            duration: scaleDuration(BASE_DURATIONS.menu, scale),
            ease: ENTER_EASE,
          }}
          onClick={(e) => e.stopPropagation()}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );
};

/**
 * Bottom sheet that springs up cleanly and can be dragged down to close.
 */
export const BottomSheet: React.FC<{
  open: boolean;
  label: string;
  role?: "dialog" | "alertdialog";
  labelledBy?: string;
  onClose: () => void;
  children: React.ReactNode;
}> = ({ open, label, role = "dialog", labelledBy, onClose, children }) => {
  const scale = useMotionScale();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const handleDragEnd = (_e: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    if (info.offset.y > 90 || info.velocity.y > 420) {
      onClose();
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="sheet-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: scaleDuration(0.2, scale), ease: ENTER_EASE }}
          onClick={onClose}
        >
          <motion.div
            role={role}
            aria-modal="true"
            aria-label={labelledBy ? undefined : label}
            aria-labelledby={labelledBy}
            className="sheet-panel stack-16"
            initial={{ opacity: 0, y: "100%" }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: "100%", transition: { duration: scaleDuration(0.2, scale), ease: ENTER_EASE } }}
            transition={scaleSpring(BASE_SPRINGS.sheet, scale)}
            drag="y"
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0.04, bottom: 0.65 }}
            onDragEnd={handleDragEnd}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sheet-grab-handle" aria-hidden="true" />
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
