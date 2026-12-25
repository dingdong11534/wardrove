import React, { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import type { AppThemeMode } from "../theme/engine";
import { BASE_SPRINGS, ENTER_EASE, scaleSpring, useMotionScale, useReducedMotionPref } from "../motion";
import { useMagnetic } from "./Magnetic";

/**
 * Custom geometric icon morphing smoothly between:
 * - Light: sun circle + 8 short rays
 * - Dark: simple moon crescent
 * - Night: deeper crescent + plain circular dot stars (NO sparkle / 4-point star icon)
 */
export const ThemeMorphIcon: React.FC<{ mode: AppThemeMode; size?: number }> = ({
  mode,
  size = 18,
}) => {
  const reduced = useReducedMotionPref();
  const isSun = mode === "light";
  const isNight = mode === "night";

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="theme-morph-svg"
    >
      <mask id={`moon-mask-${size}-${mode}`}>
        <rect x="0" y="0" width="24" height="24" fill="white" />
        <motion.circle
          initial={false}
          animate={{
            cx: isSun ? 28 : isNight ? 16 : 16.5,
            cy: isSun ? 4 : isNight ? 7.5 : 8,
            r: isSun ? 0 : isNight ? 6.2 : 6,
          }}
          transition={reduced ? { duration: 0.01 } : { duration: 0.35, ease: ENTER_EASE }}
          fill="black"
        />
      </mask>

      <motion.circle
        cx={isNight ? 11 : 12}
        cy={isNight ? 12.5 : 12}
        initial={false}
        animate={{
          r: isSun ? 4.6 : 7.1,
          fill: isSun ? "currentColor" : "currentColor",
          cx: isNight ? 10.5 : 12,
          cy: isNight ? 13 : 12,
        }}
        transition={reduced ? { duration: 0.01 } : { duration: 0.35, ease: ENTER_EASE }}
        fill="currentColor"
        stroke="none"
        mask={`url(#moon-mask-${size}-${mode})`}
      />

      {/* Sun rays fade/retract smoothly */}
      <motion.g
        initial={false}
        animate={{ opacity: isSun ? 1 : 0, scale: isSun ? 1 : 0.6 }}
        style={{ transformOrigin: "12px 12px" }}
        transition={reduced ? { duration: 0.01 } : { duration: 0.25, ease: ENTER_EASE }}
      >
        <line x1="12" y1="2.2" x2="12" y2="4.4" />
        <line x1="12" y1="19.6" x2="12" y2="21.8" />
        <line x1="2.2" y1="12" x2="4.4" y2="12" />
        <line x1="19.6" y1="12" x2="21.8" y2="12" />
        <line x1="5.1" y1="5.1" x2="6.6" y2="6.6" />
        <line x1="17.4" y1="17.4" x2="18.9" y2="18.9" />
        <line x1="18.9" y1="5.1" x2="17.4" y2="6.6" />
        <line x1="6.6" y1="17.4" x2="5.1" y2="18.9" />
      </motion.g>

      {/* Plain circular dot stars for Night (no sparkles) */}
      <motion.g
        initial={false}
        animate={{ opacity: isNight ? 1 : 0, scale: isNight ? 1 : 0.5 }}
        style={{ transformOrigin: "18px 6px" }}
        transition={reduced ? { duration: 0.01 } : { duration: 0.3, ease: ENTER_EASE }}
      >
        <circle cx="18.2" cy="5.4" r="1.2" fill="currentColor" stroke="none" />
        <circle cx="21" cy="9.6" r="0.85" fill="currentColor" stroke="none" />
        <circle cx="15.5" cy="3.2" r="0.7" fill="currentColor" stroke="none" />
      </motion.g>
    </svg>
  );
};

const MODES: { id: AppThemeMode; label: string; angleDeg: number }[] = [
  { id: "light", label: "Light", angleDeg: 185 },
  { id: "dark", label: "Dark", angleDeg: 138 },
  { id: "night", label: "Night", angleDeg: 92 },
];

export const ThemeArcButton: React.FC<{
  mode: AppThemeMode;
  onSelect: (next: AppThemeMode, origin: { x: number; y: number }) => void;
}> = ({ mode, onSelect }) => {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const scale = useMotionScale();
  const reduced = useReducedMotionPref();
  const mag = useMagnetic(open);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onDown);
    };
  }, [open]);

  const handleChoose = (next: AppThemeMode, e: React.MouseEvent<HTMLButtonElement>) => {
    const r = rootRef.current?.getBoundingClientRect() ?? e.currentTarget.getBoundingClientRect();
    setOpen(false);
    onSelect(next, { x: r.left + r.width / 2, y: r.top + r.height / 2 });
  };

  const label = mode === "light" ? "Light" : mode === "dark" ? "Dark" : "Night";

  return (
    <div ref={rootRef} className="theme-arc-anchor">
      <AnimatePresence>
        {open && (
          <div className="theme-arc-fan" role="menu" aria-label="Choose theme">
            {MODES.map((m, idx) => {
              const rad = (m.angleDeg * Math.PI) / 180;
              const radius = 84;
              const x = Math.cos(rad) * radius;
              const y = Math.sin(rad) * radius;
              const active = m.id === mode;
              return (
                <motion.button
                  key={m.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={active}
                  className={`theme-arc-option ${active ? "is-active" : ""}`}
                  initial={{ opacity: 0, x: 0, y: 0, scale: 0.85 }}
                  animate={{ opacity: 1, x, y, scale: 1 }}
                  exit={{ opacity: 0, x: 0, y: 0, scale: 0.85 }}
                  transition={
                    reduced
                      ? { duration: 0.12 }
                      : { ...scaleSpring(BASE_SPRINGS.dial, scale), delay: idx * 0.04 }
                  }
                  onClick={(e) => handleChoose(m.id, e)}
                >
                  <ThemeMorphIcon mode={m.id} size={16} />
                  <span>{m.label}</span>
                </motion.button>
              );
            })}
          </div>
        )}
      </AnimatePresence>

      {/* Stationary magnetic hit box */}
      <div ref={mag.ref} className="magnetic-outer">
        <motion.button
          type="button"
          className="theme-arc-trigger"
          style={{ x: mag.x, y: mag.y }}
          aria-expanded={open}
          aria-haspopup="menu"
          aria-label={`Theme: ${label}. Open theme choices`}
          whileTap={{ scale: 0.94 }}
          transition={scaleSpring(BASE_SPRINGS.press, scale)}
          onClick={() => setOpen((v) => !v)}
        >
          <motion.span className="theme-arc-icon-wrap" style={{ x: mag.labelX, y: mag.labelY }}>
            <ThemeMorphIcon mode={mode} size={19} />
          </motion.span>
        </motion.button>
      </div>
    </div>
  );
};

