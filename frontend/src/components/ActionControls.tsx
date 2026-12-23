import React, { useEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import { ENTER_EASE } from "./Shared";

/**
 * Number odometer transition strictly for user-data values (wear count, cost per wear).
 */
export const NumberOdometer: React.FC<{ value: string | number }> = ({ value }) => (
  <motion.span
    key={String(value)}
    className="odometer-num"
    initial={{ opacity: 0, y: 10 }}
    animate={{ opacity: 1, y: 0 }}
    transition={{ duration: 0.25, ease: ENTER_EASE }}
  >
    {value}
  </motion.span>
);

/**
 * Liquid heart button strictly for favouriting an outfit look.
 */
export const LiquidHeartButton: React.FC<{
  active: boolean;
  label?: string;
  onToggle: () => void;
}> = ({ active, label, onToggle }) => (
  <button
    type="button"
    className="btn heart-btn"
    aria-pressed={active}
    aria-label={label || (active ? "Remove from favourites" : "Favourite outfit")}
    onClick={onToggle}
  >
    <motion.svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill={active ? "var(--accent)" : "none"}
      stroke={active ? "var(--accent)" : "currentColor"}
      strokeWidth={1.9}
      animate={active ? { scale: [1, 1.22, 0.96, 1] } : { scale: 1 }}
      transition={{ duration: 0.28, ease: ENTER_EASE }}
      aria-hidden="true"
    >
      <path d="M12 20.5s-7-4.5-9-9a5 5 0 0 1 9-4.5A5 5 0 0 1 21 11.5c-2 4.5-9 9-9 9z" />
    </motion.svg>
    {label && <span>{label}</span>}
  </button>
);

/**
 * Hold-to-confirm button for destructive actions (delete item / erase data).
 * Keyboard alternative: pressing Enter/Space opens the accessible confirm dialog instead.
 */
export const HoldToConfirmButton: React.FC<{
  label: string;
  holdDurationMs?: number;
  disabled?: boolean;
  onConfirmed: () => void;
  onKeyboardOpenDialog: () => void;
}> = ({
  label,
  holdDurationMs = 1100,
  disabled = false,
  onConfirmed,
  onKeyboardOpenDialog,
}) => {
  const [holding, setHolding] = useState(false);
  const [progress, setProgress] = useState(0);
  const timerRef = useRef<number | null>(null);
  const startRef = useRef<number>(0);

  const cancelHold = () => {
    setHolding(false);
    setProgress(0);
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  };

  useEffect(() => cancelHold, []);

  const beginHold = () => {
    if (disabled) return;
    cancelHold();
    setHolding(true);
    startRef.current = performance.now();
    timerRef.current = window.setInterval(() => {
      const elapsed = performance.now() - startRef.current;
      const pct = Math.min(1, elapsed / holdDurationMs);
      setProgress(pct);
      if (pct >= 1) {
        cancelHold();
        onConfirmed();
      }
    }, 30);
  };

  return (
    <button
      type="button"
      className="btn btn-destructive hold-btn"
      disabled={disabled}
      onPointerDown={beginHold}
      onPointerUp={cancelHold}
      onPointerLeave={cancelHold}
      onPointerCancel={cancelHold}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onKeyboardOpenDialog();
        }
      }}
      aria-label={`${label}. Hold to confirm, or press Enter to open confirm dialog.`}
    >
      <span
        className="hold-btn-fill"
        style={{
          transform: `scaleX(${progress})`,
          background: "var(--bg)",
          opacity: holding ? 0.35 : 0,
        }}
      />
      <span>{holding ? "Keep holding" : label}</span>
    </button>
  );
};
