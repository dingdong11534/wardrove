import React, { useEffect, useRef, useState } from "react";
import { motion, useSpring } from "motion/react";
import { useReducedMotionPref } from "../motion";

const MAGNET_RADIUS = 60;
const MAX_SHIFT = 8;
const LABEL_BOOST = 1.38;

/**
 * Check whether the device has a fine mouse pointer capable of hover magnetic feedback.
 */
function useFinePointer(): boolean {
  const [fine, setFine] = useState(false);
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(hover: hover) and (pointer: fine)");
    setFine(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setFine(e.matches);
    mq.addEventListener?.("change", onChange);
    return () => mq.removeEventListener?.("change", onChange);
  }, []);
  return fine;
}

/**
 * Magnetic hit-area hook:
 * - Outer wrapper stays stationary (clickable area NEVER moves).
 * - Inner visual element leans toward the cursor within 60px (max 8px).
 * - Optional inner label moves slightly more (up to ~11px).
 * - Automatically disabled on touch devices and when prefers-reduced-motion is set.
 */
export function useMagnetic(disabled = false) {
  const ref = useRef<HTMLDivElement>(null);
  const finePointer = useFinePointer();
  const reduced = useReducedMotionPref();
  const active = finePointer && !reduced && !disabled;

  const x = useSpring(0, { stiffness: 320, damping: 24, mass: 0.6 });
  const y = useSpring(0, { stiffness: 320, damping: 24, mass: 0.6 });
  const labelX = useSpring(0, { stiffness: 340, damping: 26, mass: 0.55 });
  const labelY = useSpring(0, { stiffness: 340, damping: 26, mass: 0.55 });

  useEffect(() => {
    if (!active) {
      x.set(0);
      y.set(0);
      labelX.set(0);
      labelY.set(0);
      return;
    }

    const onMove = (e: MouseEvent) => {
      const el = ref.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      // Compute distance from element edge box (not just center) so wide buttons respond reliably within 60px
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const dxBox = Math.max(r.left - e.clientX, 0, e.clientX - r.right);
      const dyBox = Math.max(r.top - e.clientY, 0, e.clientY - r.bottom);
      const dist = Math.hypot(dxBox, dyBox);

      if (dist <= MAGNET_RADIUS) {
        const pull = 1 - dist / MAGNET_RADIUS;
        const maxDx = Math.max(1, r.width / 2 + MAGNET_RADIUS);
        const maxDy = Math.max(1, r.height / 2 + MAGNET_RADIUS);
        const tx = Math.max(-MAX_SHIFT, Math.min(MAX_SHIFT, ((e.clientX - cx) / maxDx) * MAX_SHIFT * (0.6 + 0.4 * pull) * 2.1));
        const ty = Math.max(-MAX_SHIFT, Math.min(MAX_SHIFT, ((e.clientY - cy) / maxDy) * MAX_SHIFT * (0.6 + 0.4 * pull) * 2.1));
        x.set(tx);
        y.set(ty);
        labelX.set(tx * (LABEL_BOOST - 1));
        labelY.set(ty * (LABEL_BOOST - 1));
      } else {
        x.set(0);
        y.set(0);
        labelX.set(0);
        labelY.set(0);
      }
    };

    const onLeave = () => {
      x.set(0);
      y.set(0);
      labelX.set(0);
      labelY.set(0);
    };

    window.addEventListener("mousemove", onMove, { passive: true });
    document.addEventListener("mouseleave", onLeave);
    return () => {
      window.removeEventListener("mousemove", onMove);
      document.removeEventListener("mouseleave", onLeave);
    };
  }, [active, x, y, labelX, labelY]);

  return { ref, x, y, labelX, labelY, active };
}

export const MagneticWrap: React.FC<{
  children: (ctx: {
    labelX: ReturnType<typeof useSpring>;
    labelY: ReturnType<typeof useSpring>;
  }) => React.ReactNode;
  className?: string;
  disabled?: boolean;
}> = ({ children, className = "", disabled = false }) => {
  const { ref, x, y, labelX, labelY } = useMagnetic(disabled);
  return (
    <div ref={ref} className={`magnetic-outer ${className}`}>
      <motion.div className="magnetic-inner" style={{ x, y }}>
        {children({ labelX, labelY })}
      </motion.div>
    </div>
  );
};

