import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "motion/react";
import { Calendar, Move, Plus, Settings, Shirt, Sun, X } from "lucide-react";
import { BASE_SPRINGS, ENTER_EASE, scaleSpring, useMotionScale, useReducedMotionPref } from "../motion";
import { useMagnetic } from "./Magnetic";

export type AppScreen =
  | "today"
  | "wardrobe"
  | "add"
  | "planner"
  | "settings"
  | "item"
  | "builder"
  | "lab";

export type DialSide = "left" | "right";

export interface DialPosition {
  side: DialSide;
  yRatio: number; // 0..1 relative to viewport height (clamped inside safe margins)
}

export const SCREEN_ORDER: Record<AppScreen, number> = {
  today: 0,
  wardrobe: 1,
  item: 1,
  builder: 1,
  planner: 2,
  settings: 3,
  add: 4,
  lab: 5,
};

const ANGLE_STEP = 28; // 28 degrees between adjacent items so all stay on screen
const DRAG_THRESHOLD_PX = 8;
const CLOSE_DELAY_MS = 300;
const EDGE_MARGIN_TOP = 88;
const EDGE_MARGIN_BOTTOM = 88;
const LS_DIAL_POS = "wardrobe-dial-pos";
const LS_DIAL_LEGACY_SIDE = "wardrobe-dial-side";
const LS_DIAL_MIGRATED = "wardrobe-dial-migrated-v2";

export const DEFAULT_DIAL_POS: DialPosition = { side: "left", yRatio: 0.5 };

export function loadDialPosition(): DialPosition {
  try {
    // One-time migration: old code defaulted to "right"; reset once to "left"
    if (window.localStorage.getItem(LS_DIAL_MIGRATED) !== "1") {
      window.localStorage.removeItem(LS_DIAL_LEGACY_SIDE);
      window.localStorage.setItem(LS_DIAL_POS, JSON.stringify(DEFAULT_DIAL_POS));
      window.localStorage.setItem(LS_DIAL_MIGRATED, "1");
      return DEFAULT_DIAL_POS;
    }
    const raw = window.localStorage.getItem(LS_DIAL_POS);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<DialPosition>;
      const side: DialSide = parsed.side === "right" ? "right" : "left";
      const yRatio =
        typeof parsed.yRatio === "number" && !Number.isNaN(parsed.yRatio)
          ? Math.max(0.08, Math.min(0.92, parsed.yRatio))
          : 0.5;
      return { side, yRatio };
    }
  } catch {
    // ignore
  }
  return DEFAULT_DIAL_POS;
}

export function saveDialPosition(pos: DialPosition) {
  try {
    window.localStorage.setItem(LS_DIAL_POS, JSON.stringify(pos));
    window.localStorage.setItem(LS_DIAL_LEGACY_SIDE, pos.side);
    window.localStorage.setItem(LS_DIAL_MIGRATED, "1");
  } catch {
    // ignore
  }
}

interface NavEntry {
  id: "today" | "wardrobe" | "planner" | "settings";
  label: string;
  Icon: React.FC<{ size?: number }>;
}

const NAV_ITEMS: NavEntry[] = [
  { id: "today", label: "Today", Icon: Sun },
  { id: "wardrobe", label: "Wardrobe", Icon: Shirt },
  { id: "planner", label: "Planner", Icon: Calendar },
  { id: "settings", label: "Settings", Icon: Settings },
];

function clampY(yPx: number, vh: number): number {
  const minY = Math.min(vh * 0.45, EDGE_MARGIN_TOP);
  const maxY = Math.max(minY + 10, vh - EDGE_MARGIN_BOTTOM);
  return Math.max(minY, Math.min(maxY, yPx));
}

interface DialNavProps {
  activeScreen: AppScreen;
  dialPos: DialPosition;
  onDialPosChange: (next: DialPosition) => void;
  onNavigate: (screen: AppScreen, direction?: 1 | -1) => void;
  embedded?: boolean;
}

export const DialNav: React.FC<DialNavProps> = ({
  activeScreen,
  dialPos,
  onDialPosChange,
  onNavigate,
  embedded = false,
}) => {
  const scale = useMotionScale();
  const reduced = useReducedMotionPref();
  const [open, setOpen] = useState(embedded);
  const [movingMode, setMovingMode] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [dragXY, setDragXY] = useState<{ x: number; y: number } | null>(null);
  const [swayKey, setSwayKey] = useState(0);
  const [vw, setVw] = useState(() => (typeof window !== "undefined" ? window.innerWidth : 1280));
  const [vh, setVh] = useState(() => (typeof window !== "undefined" ? window.innerHeight : 800));

  const rootRef = useRef<HTMLDivElement>(null);
  const openTimerRef = useRef<number | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const pointerDownRef = useRef<{ x: number; y: number; type: string; moved: boolean } | null>(null);
  const openedAtRef = useRef(0);

  const hubMag = useMagnetic(!open || embedded || dragging);

  const highlightId =
    activeScreen === "item" || activeScreen === "builder" ? "wardrobe" : activeScreen;
  const activeIdx = Math.max(
    0,
    NAV_ITEMS.findIndex((x) => x.id === highlightId)
  );
  const currentEntry = NAV_ITEMS[activeIdx];
  const CurrentIcon = currentEntry.Icon;

  const cancelOpenTimer = useCallback(() => {
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
  }, []);

  const cancelCloseTimer = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const scheduleClose = useCallback(() => {
    if (embedded || movingMode) return;
    cancelOpenTimer();
    cancelCloseTimer();
    closeTimerRef.current = window.setTimeout(() => {
      setOpen(false);
      closeTimerRef.current = null;
    }, CLOSE_DELAY_MS);
  }, [embedded, movingMode, cancelOpenTimer, cancelCloseTimer]);

  useEffect(() => () => {
    cancelOpenTimer();
    cancelCloseTimer();
  }, [cancelOpenTimer, cancelCloseTimer]);

  // Re-clamp on resize so the dial always stays inside screen + safe areas
  useEffect(() => {
    const onResize = () => {
      setVw(window.innerWidth);
      setVh(window.innerHeight);
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // Outside click / tap and Escape close the dial
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMovingMode(false);
        if (!embedded) setOpen(false);
      }
    };
    const onDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setMovingMode(false);
        if (!embedded) setOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onDown);
    };
  }, [embedded]);

  const navigateWithDirection = (next: AppScreen) => {
    const curOrder = SCREEN_ORDER[activeScreen] ?? 0;
    const nextOrder = SCREEN_ORDER[next] ?? 0;
    const dir: 1 | -1 = nextOrder >= curOrder ? 1 : -1;
    onNavigate(next, dir);
  };

  const stepIndex = (delta: number) => {
    const nextIdx = Math.max(0, Math.min(NAV_ITEMS.length - 1, activeIdx + delta));
    if (nextIdx !== activeIdx) {
      onNavigate(NAV_ITEMS[nextIdx].id, delta >= 0 ? 1 : -1);
    }
  };

  const handleWheel = (e: React.WheelEvent) => {
    if (!open || Math.abs(e.deltaY) < 8) return;
    e.preventDefault();
    stepIndex(e.deltaY > 0 ? 1 : -1);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (movingMode) {
      const curY = clampY(dialPos.yRatio * vh, vh);
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        onDialPosChange({ ...dialPos, side: "left" });
        setSwayKey((k) => k + 1);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        onDialPosChange({ ...dialPos, side: "right" });
        setSwayKey((k) => k + 1);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        onDialPosChange({ ...dialPos, yRatio: clampY(curY - 36, vh) / vh });
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        onDialPosChange({ ...dialPos, yRatio: clampY(curY + 36, vh) / vh });
      } else if (e.key === "Enter" || e.key === "Escape") {
        e.preventDefault();
        setMovingMode(false);
      }
      return;
    }

    if (e.key === "ArrowDown" || e.key === "ArrowRight") {
      e.preventDefault();
      stepIndex(1);
    } else if (e.key === "ArrowUp" || e.key === "ArrowLeft") {
      e.preventDefault();
      stepIndex(-1);
    }
  };

  // Drag anywhere (>8px threshold) vs short press (<=8px opens/toggles dial)
  const onHandlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (embedded) return;
    cancelOpenTimer();
    cancelCloseTimer();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    pointerDownRef.current = {
      x: e.clientX,
      y: e.clientY,
      type: e.pointerType,
      moved: false,
    };
  };

  const onHandlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const start = pointerDownRef.current;
    if (!start || embedded) return;
    const dist = Math.hypot(e.clientX - start.x, e.clientY - start.y);
    if (!start.moved && dist > DRAG_THRESHOLD_PX) {
      start.moved = true;
      setDragging(true);
      setOpen(false);
    }
    if (start.moved) {
      setDragXY({ x: e.clientX, y: clampY(e.clientY, vh) });
    }
  };

  const onHandlePointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    const start = pointerDownRef.current;
    pointerDownRef.current = null;
    if (!start || embedded) return;
    e.currentTarget.releasePointerCapture?.(e.pointerId);

    if (start.moved) {
      const nextSide: DialSide = e.clientX < vw / 2 ? "left" : "right";
      const nextYRatio = clampY(e.clientY, vh) / Math.max(1, vh);
      onDialPosChange({ side: nextSide, yRatio: nextYRatio });
      setDragging(false);
      setDragXY(null);
      setSwayKey((k) => k + 1); // single pendulum sway on drop
      return;
    }

    // Short press toggles open/closed cleanly (only guard synthetic clicks on touch)
    e.preventDefault();
    const isTouch = e.pointerType === "touch";
    setOpen((v) => {
      if (!v && isTouch) openedAtRef.current = Date.now();
      return !v;
    });
  };

  const side: DialSide = embedded ? "left" : dialPos.side;
  const sideIsLeft = side === "left";
  const clampedY = clampY(dialPos.yRatio * vh, vh);
  const compactPhone = vw < 768;
  const arcRadius = compactPhone ? 132 : 168;
  const spring = scaleSpring(BASE_SPRINGS.dial, scale);

  // Wrapper anchored strictly on edge at clampedY (or cursor while dragging)
  const wrapperStyle: React.CSSProperties = embedded
    ? { position: "relative" }
    : dragging && dragXY
      ? {
          position: "fixed",
          left: dragXY.x,
          top: dragXY.y,
          transform: "translate(-50%, -50%)",
          right: "auto",
        }
      : {
          position: "fixed",
          top: clampedY,
          left: sideIsLeft ? 0 : "auto",
          right: sideIsLeft ? "auto" : 0,
          transform: "translateY(-50%)",
        };

  return (
    <div
      ref={rootRef}
      style={wrapperStyle}
      className={
        embedded
          ? "dial-embedded-wrap"
          : `dial-dock dial-side-${side} ${open ? "is-open" : "is-closed"} ${dragging ? "is-dragging" : ""} ${movingMode ? "is-moving" : ""}`
      }
      onMouseEnter={() => {
        if (embedded || dragging) return;
        if (window.matchMedia("(hover: hover) and (pointer: fine)").matches) {
          cancelCloseTimer();
          cancelOpenTimer();
          openTimerRef.current = window.setTimeout(() => {
            if (!pointerDownRef.current) setOpen(true);
            openTimerRef.current = null;
          }, 140);
        }
      }}
      onMouseLeave={() => {
        if (!embedded && !dragging && window.matchMedia("(hover: hover) and (pointer: fine)").matches) {
          scheduleClose();
        }
      }}
      onFocus={() => {
        // Skip focus-open while a pointer tap/drag is already handling the toggle
        if (!embedded && !dragging && !pointerDownRef.current) {
          cancelCloseTimer();
          setOpen(true);
        }
      }}
      onBlur={(e) => {
        if (!embedded && !e.currentTarget.contains(e.relatedTarget as Node)) {
          setMovingMode(false);
          scheduleClose();
        }
      }}
      onKeyDown={handleKeyDown}
      onWheel={handleWheel}
    >
      {/* Screen reader status during keyboard Move dial mode */}
      {movingMode && (
        <span className="sr-only" role="status">
          Moving dial. Use arrow keys to switch edge or adjust height, Enter to drop.
        </span>
      )}

      {/* Touch outside scrim portaled to body so parent transform never clips fixed inset */}
      {!embedded &&
        open &&
        compactPhone &&
        typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            <motion.div
              key="dial-scrim"
              className="dial-mobile-scrim"
              style={{ zIndex: 54 }}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16, ease: ENTER_EASE }}
              onClick={() => {
                setMovingMode(false);
                setOpen(false);
              }}
            />
          </AnimatePresence>,
          document.body
        )}

      {/* CONTRACTED: Garment swing tag hanging from a short loop at the edge */}
      {!embedded && (
        <motion.button
          key={`tag-${swayKey}`}
          type="button"
          className={`swing-tag swing-tag-${side} ${open ? "is-hidden-tag" : ""}`}
          aria-expanded={open}
          aria-label={`Navigation tag (${currentEntry.label}). Press to open or drag to move`}
          style={{
            transformOrigin: sideIsLeft ? "left center" : "right center",
          }}
          initial={swayKey > 0 && !reduced ? { rotate: sideIsLeft ? 13 : -13 } : false}
          animate={
            swayKey > 0 && !reduced
              ? { rotate: [sideIsLeft ? 13 : -13, sideIsLeft ? -8 : 8, sideIsLeft ? 4 : -4, 0] }
              : { rotate: 0, opacity: open ? 0 : 1, scale: open ? 0.92 : 1 }
          }
          transition={
            swayKey > 0 && !reduced
              ? { duration: 0.72, ease: ENTER_EASE }
              : { duration: reduced ? 0.08 : 0.2, ease: ENTER_EASE }
          }
          onPointerDown={onHandlePointerDown}
          onPointerMove={onHandlePointerMove}
          onPointerUp={onHandlePointerUp}
          onPointerCancel={() => {
            pointerDownRef.current = null;
            setDragging(false);
            setDragXY(null);
          }}
        >
          <span className="swing-tag-string" aria-hidden="true" />
          <span className="swing-tag-body">
            <span className="swing-tag-hole" aria-hidden="true" />
            <CurrentIcon size={15} aria-hidden="true" />
            <span className="swing-tag-text">{currentEntry.label}</span>
          </span>
        </motion.button>
      )}

      {/* EXPANDED: Inward-facing half-circle dial with layered OKLCH wash and 40ms staggered items */}
      <AnimatePresence>
        {(open || embedded) && (
          <motion.nav
            className={`dial-arc-panel dial-panel-${side} ${compactPhone ? "is-compact" : ""}`}
            aria-label="Main navigation"
            initial={
              reduced
                ? { opacity: 0 }
                : { opacity: 0, scale: 0.88, rotateY: sideIsLeft ? -24 : 24 }
            }
            animate={{ opacity: 1, scale: 1, rotateY: 0 }}
            exit={
              reduced
                ? { opacity: 0 }
                : { opacity: 0, scale: 0.9, rotateY: sideIsLeft ? -18 : 18 }
            }
            transition={reduced ? { duration: 0.12 } : { duration: 0.22, ease: ENTER_EASE }}
            style={{ transformOrigin: sideIsLeft ? "left center" : "right center" }}
          >
            <div className={`dial-arc-disc dial-disc-${side}`} aria-hidden="true" />

            {/* Hub: Add item (with stationary magnetic hit target) */}
            <div
              ref={hubMag.ref}
              className={`dial-hub-anchor dial-hub-${side}`}
            >
              <motion.button
                type="button"
                className={activeScreen === "add" ? "dial-hub is-active" : "dial-hub"}
                style={{ x: hubMag.x, y: hubMag.y }}
                aria-label="Add item"
                aria-current={activeScreen === "add" ? "page" : undefined}
                whileTap={{ scale: 0.94 }}
                transition={scaleSpring(BASE_SPRINGS.press, scale)}
                onClick={() => {
                  navigateWithDirection("add");
                  if (!embedded) setOpen(false);
                }}
              >
                <motion.span
                  className="dial-hub-icon"
                  style={{ x: hubMag.labelX, y: hubMag.labelY }}
                >
                  <Plus size={20} aria-hidden="true" />
                </motion.span>
              </motion.button>
            </div>

            {/* Arc items following the curve, staggered 40ms apart */}
            {NAV_ITEMS.map(({ id, label, Icon }, idx) => {
              const isActive = highlightId === id;
              // Spread symmetrically around horizontal inward axis so all 4 stay readable & upright
              const baseAngleDeg = (idx - 1.5) * ANGLE_STEP;
              const rad = (baseAngleDeg * Math.PI) / 180;
              const dist = Math.cos(rad) * arcRadius;
              const x = sideIsLeft ? dist : -dist;
              const y = Math.sin(rad) * arcRadius;

              return (
                <motion.button
                  key={id}
                  type="button"
                  className={`dial-arc-item ${isActive ? "is-active" : ""} dial-item-${side}`}
                  aria-current={isActive ? "page" : undefined}
                  aria-label={label}
                  initial={reduced ? { opacity: 0 } : { x: 0, y: 0, opacity: 0, scale: 0.88 }}
                  animate={{ x, y, opacity: 1, scale: isActive ? 1.04 : 1 }}
                  exit={
                    reduced
                      ? { opacity: 0, transition: { duration: 0.08 } }
                      : { x: 0, y: 0, opacity: 0, scale: 0.88, transition: { duration: 0.16, ease: ENTER_EASE } }
                  }
                  transition={
                    reduced
                      ? { duration: 0.1 }
                      : { ...spring, delay: idx * 0.04 }
                  }
                  whileTap={{ scale: 0.95 }}
                  onClick={() => {
                    if (Date.now() - openedAtRef.current < 240) return;
                    navigateWithDirection(id);
                    if (!embedded) setOpen(false);
                  }}
                >
                  <Icon size={16} aria-hidden="true" />
                  <span className="dial-item-label">{label}</span>
                </motion.button>
              );
            })}

            {/* Utility row at bottom-inner corner of arc: keyboard Move dial + Close */}
            {!embedded && (
              <div className={`dial-utility-row dial-util-${side}`}>
                <button
                  type="button"
                  className={`btn btn-ghost dial-util-btn ${movingMode ? "is-moving" : ""}`}
                  aria-pressed={movingMode}
                  onClick={() => setMovingMode((m) => !m)}
                  title="Use arrow keys to move the dial"
                >
                  <Move size={14} aria-hidden="true" />
                  <span>{movingMode ? "Drop" : "Move dial"}</span>
                </button>
                {compactPhone && (
                  <button
                    type="button"
                    className="btn btn-ghost dial-util-btn"
                    aria-label="Close navigation dial"
                    onClick={() => {
                      setMovingMode(false);
                      setOpen(false);
                    }}
                  >
                    <X size={14} aria-hidden="true" />
                  </button>
                )}
              </div>
            )}
          </motion.nav>
        )}
      </AnimatePresence>
    </div>
  );
};

export interface ColorSwatchOption {
  value: string;
  label: string;
  hex: string;
}

/**
 * Reusable small half-circle Color Dial built from the colors the user owns.
 */
export const ColorDial: React.FC<{
  colors: ColorSwatchOption[];
  activeColor: string;
  onChange: (value: string) => void;
}> = ({ colors, activeColor, onChange }) => {
  const scale = useMotionScale();
  const reduced = useReducedMotionPref();
  const [open, setOpen] = useState(false);

  const options = useMemo<ColorSwatchOption[]>(
    () => [{ value: "all", label: "All colors", hex: "" }, ...colors.slice(0, 10)],
    [colors]
  );

  const activeIdx = Math.max(
    0,
    options.findIndex((o) => o.value === activeColor)
  );
  const current = options[activeIdx] || options[0];
  const step = Math.min(26, 150 / Math.max(1, options.length - 1));

  const moveIdx = (delta: number) => {
    const next = Math.max(0, Math.min(options.length - 1, activeIdx + delta));
    if (next !== activeIdx) onChange(options[next].value);
  };

  return (
    <div
      className="color-dial-wrap"
      onKeyDown={(e) => {
        if (e.key === "ArrowRight" || e.key === "ArrowDown") {
          e.preventDefault();
          moveIdx(1);
        } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
          e.preventDefault();
          moveIdx(-1);
        } else if (e.key === "Escape") {
          setOpen(false);
        }
      }}
      onWheel={(e) => {
        if (!open || Math.abs(e.deltaY) < 6) return;
        e.preventDefault();
        moveIdx(e.deltaY > 0 ? 1 : -1);
      }}
    >
      <motion.button
        type="button"
        className="btn color-dial-trigger"
        aria-expanded={open}
        aria-label={`Filter by color: ${current.label}`}
        whileTap={{ scale: 0.96 }}
        transition={scaleSpring(BASE_SPRINGS.press, scale)}
        onClick={() => setOpen((v) => !v)}
      >
        <span
          className="swatch-circle"
          style={{
            background:
              current.hex ||
              "conic-gradient(var(--ink), var(--muted), var(--accent), var(--surface), var(--ink))",
          }}
          aria-hidden="true"
        />
        <span>{current.label}</span>
      </motion.button>

      <AnimatePresence>
        {open && (
          <motion.div
            className="color-dial-arc"
            role="listbox"
            aria-label="Wardrobe colors"
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.9 }}
            transition={reduced ? { duration: 0.01 } : scaleSpring(BASE_SPRINGS.dial, scale)}
          >
            <div className="color-dial-curve" aria-hidden="true" />
            {options.map((opt, idx) => {
              const selected = opt.value === activeColor;
              const angleDeg = -90 + (idx - activeIdx) * step;
              const clamped = Math.max(-165, Math.min(-15, angleDeg));
              const rad = (clamped * Math.PI) / 180;
              const r = 82;
              const x = Math.cos(rad) * r;
              const y = Math.sin(rad) * r;

              return (
                <motion.button
                  key={opt.value}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  aria-label={opt.label}
                  title={opt.label}
                  className={`color-dial-dot ${selected ? "is-selected" : ""}`}
                  initial={false}
                  animate={{ x, y, scale: selected ? 1.24 : 1 }}
                  transition={reduced ? { duration: 0.01 } : scaleSpring(BASE_SPRINGS.dial, scale)}
                  style={{
                    background:
                      opt.hex ||
                      "conic-gradient(var(--ink), var(--muted), var(--accent), var(--surface), var(--ink))",
                  }}
                  onClick={() => {
                    onChange(opt.value);
                    setOpen(false);
                  }}
                />
              );
            })}
            <span className="color-dial-caption text-small">{current.label}</span>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
