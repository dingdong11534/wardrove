import React, { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, type PanInfo } from "motion/react";
import { Calendar, Plus, Settings, Shirt, Sun, X } from "lucide-react";
import { BASE_SPRINGS, ENTER_EASE, scaleSpring, useMotionScale, useReducedMotionPref } from "../motion";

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

const ANGLE_STEP = 28; // 28 degrees between adjacent items so all stay on screen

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

interface DialNavProps {
  activeScreen: AppScreen;
  dialSide: DialSide;
  onNavigate: (screen: AppScreen) => void;
  embedded?: boolean; // used inside #motion-lab
}

export const DialNav: React.FC<DialNavProps> = ({
  activeScreen,
  dialSide,
  onNavigate,
  embedded = false,
}) => {
  const scale = useMotionScale();
  const reduced = useReducedMotionPref();
  const [expandedDesktop, setExpandedDesktop] = useState(embedded);
  const [openMobile, setOpenMobile] = useState(false);
  const [dragAngleOffset, setDragAngleOffset] = useState(0);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const touchStartIdxRef = useRef<number | null>(null);
  const isSlidingRef = useRef(false);

  const highlightId =
    activeScreen === "item" || activeScreen === "builder" ? "wardrobe" : activeScreen;
  const activeIdx = Math.max(
    0,
    NAV_ITEMS.findIndex((x) => x.id === highlightId)
  );
  const currentEntry = NAV_ITEMS[activeIdx];
  const CurrentIcon = currentEntry.Icon;

  // Close mobile/expanded dial on Escape or outside click
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpenMobile(false);
        if (!embedded) setExpandedDesktop(false);
      }
    };
    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpenMobile(false);
        if (!embedded) setExpandedDesktop(false);
      }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onPointerDown);
    };
  }, [embedded]);

  const stepIndex = (delta: number) => {
    const next = Math.max(0, Math.min(NAV_ITEMS.length - 1, activeIdx + delta));
    if (next !== activeIdx) onNavigate(NAV_ITEMS[next].id);
  };

  const handleWheel = (e: React.WheelEvent) => {
    if (!expandedDesktop && !openMobile) return;
    if (Math.abs(e.deltaY) < 8) return;
    e.preventDefault();
    stepIndex(e.deltaY > 0 ? 1 : -1);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowRight") {
      e.preventDefault();
      stepIndex(1);
    } else if (e.key === "ArrowUp" || e.key === "ArrowLeft") {
      e.preventDefault();
      stepIndex(-1);
    } else if (e.key === "Escape") {
      setOpenMobile(false);
      if (!embedded) setExpandedDesktop(false);
    }
  };

  const handleDrag = (_e: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    const deg = Math.max(-42, Math.min(42, info.offset.y * 0.45));
    setDragAngleOffset(deg);
  };

  const handleDragEnd = (_e: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    setDragAngleOffset(0);
    if (info.offset.y > 28) stepIndex(1);
    else if (info.offset.y < -28) stepIndex(-1);
  };

  // Phone press-slide-release across arc items
  const handleMobilePointerMove = (e: React.PointerEvent) => {
    if (!isSlidingRef.current || !openMobile) return;
    const el = document.elementFromPoint(e.clientX, e.clientY);
    const idxAttr = el?.closest("[data-dial-idx]")?.getAttribute("data-dial-idx");
    if (idxAttr !== null && idxAttr !== undefined) {
      const idx = Number(idxAttr);
      touchStartIdxRef.current = idx;
      setHoverIdx(idx);
    }
  };

  const handleMobilePointerUp = () => {
    if (!isSlidingRef.current) return;
    isSlidingRef.current = false;
    if (touchStartIdxRef.current !== null) {
      onNavigate(NAV_ITEMS[touchStartIdxRef.current].id);
      setOpenMobile(false);
    }
    touchStartIdxRef.current = null;
    setHoverIdx(null);
  };

  const spring = scaleSpring(BASE_SPRINGS.dial, scale);
  const desktopRadius = expandedDesktop ? 174 : 62;
  const sideIsLeft = embedded || dialSide === "left";

  return (
    <div
      ref={rootRef}
      className={embedded ? "dial-embedded-wrap" : `dial-root dial-side-${dialSide}`}
      onKeyDown={handleKeyDown}
      onWheel={handleWheel}
    >
      {/* Desktop Left-Edge Half-Circle Dial */}
      <nav
        className={`dial-desktop ${expandedDesktop ? "is-expanded" : ""}`}
        aria-label="Main navigation"
        onMouseEnter={() => setExpandedDesktop(true)}
        onMouseLeave={() => {
          if (!embedded) setExpandedDesktop(false);
        }}
        onFocus={() => setExpandedDesktop(true)}
        onBlur={(e) => {
          if (!embedded && !e.currentTarget.contains(e.relatedTarget as Node)) {
            setExpandedDesktop(false);
          }
        }}
      >
        <motion.div
          className="dial-arc-surface"
          animate={{
            width: expandedDesktop ? 220 : 96,
            height: expandedDesktop ? 440 : 192,
          }}
          transition={reduced ? { duration: 0.01 } : spring}
          drag="y"
          dragConstraints={{ top: 0, bottom: 0 }}
          dragElastic={0.14}
          onDrag={reduced ? undefined : handleDrag}
          onDragEnd={handleDragEnd}
          aria-hidden="true"
        />

        {/* Hub button: Add item */}
        <motion.button
          type="button"
          className={activeScreen === "add" ? "dial-hub is-active" : "dial-hub"}
          aria-label="Add item"
          aria-current={activeScreen === "add" ? "page" : undefined}
          whileTap={{ scale: 0.94 }}
          transition={scaleSpring(BASE_SPRINGS.press, scale)}
          onClick={() => onNavigate("add")}
          title="Add item"
        >
          <Plus size={20} aria-hidden="true" />
        </motion.button>

        {/* Arc items turning smoothly around the hub at 28-degree spacing */}
        {NAV_ITEMS.map(({ id, label, Icon }, idx) => {
          const isActive = highlightId === id;
          const relAngleDeg = (idx - activeIdx) * ANGLE_STEP + (reduced ? 0 : dragAngleOffset);
          const rad = (relAngleDeg * Math.PI) / 180;
          const targetX = Math.cos(rad) * desktopRadius;
          const targetY = Math.sin(rad) * desktopRadius;

          return (
            <motion.button
              key={id}
              type="button"
              className={`dial-item ${isActive ? "is-active" : ""} ${expandedDesktop ? "is-expanded" : ""}`}
              aria-current={isActive ? "page" : undefined}
              aria-label={label}
              initial={false}
              animate={{
                x: targetX,
                y: targetY,
                opacity: expandedDesktop || isActive ? 1 : 0.72,
                scale: isActive ? 1.04 : 0.96,
              }}
              whileTap={{ scale: 0.94 }}
              transition={reduced ? { duration: 0.01 } : spring}
              onClick={() => onNavigate(id)}
            >
              <Icon size={18} aria-hidden="true" />
              {expandedDesktop && <span className="dial-item-label">{label}</span>}
            </motion.button>
          );
        })}
      </nav>

      {/* Phone Thumb-Reach Half-Circle Dial (hidden on desktop unless embedded) */}
      {!embedded && (
        <div
          className={`dial-mobile dial-mobile-${dialSide}`}
          onPointerMove={handleMobilePointerMove}
          onPointerUp={handleMobilePointerUp}
          onPointerCancel={handleMobilePointerUp}
        >
          <AnimatePresence>
            {openMobile && (
              <motion.div
                className="dial-mobile-scrim"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.16, ease: ENTER_EASE }}
                onClick={() => setOpenMobile(false)}
              />
            )}
          </AnimatePresence>

          <AnimatePresence>
            {openMobile && (
              <motion.nav
                className={`dial-mobile-arc dial-arc-${dialSide}`}
                aria-label="Main navigation"
                initial={{ opacity: 0, scale: 0.86 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.86 }}
                transition={reduced ? { duration: 0.01 } : spring}
              >
                <div className="dial-mobile-disc" aria-hidden="true" />
                {NAV_ITEMS.map(({ id, label, Icon }, idx) => {
                  const isActive = highlightId === id || hoverIdx === idx;
                  // Clean vertical fan inside viewport (all 4 reachable above Close button, zero overlap)
                  const x = sideIsLeft ? 12 + (idx === 1 || idx === 2 ? 40 : 10) : -(12 + (idx === 1 || idx === 2 ? 40 : 10));
                  const y = -224 + idx * 54;

                  return (
                    <motion.button
                      key={id}
                      type="button"
                      data-dial-idx={idx}
                      className={`dial-mobile-item ${isActive ? "is-active" : ""}`}
                      style={sideIsLeft ? { left: 0 } : { right: 0 }}
                      aria-current={highlightId === id ? "page" : undefined}
                      initial={{ x: 0, y: 0, opacity: 0 }}
                      animate={{ x, y, opacity: 1 }}
                      exit={{ x: 0, y: 0, opacity: 0 }}
                      transition={reduced ? { duration: 0.01 } : spring}
                      onClick={() => {
                        onNavigate(id);
                        setOpenMobile(false);
                      }}
                    >
                      <Icon size={18} aria-hidden="true" />
                      <span>{label}</span>
                    </motion.button>
                  );
                })}

                <motion.button
                  type="button"
                  className="dial-mobile-add"
                  aria-label="Add item"
                  initial={{ scale: 0.9, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={{ scale: 0.9, opacity: 0 }}
                  onClick={() => {
                    onNavigate("add");
                    setOpenMobile(false);
                  }}
                >
                  <Plus size={18} aria-hidden="true" />
                  <span>Add</span>
                </motion.button>
              </motion.nav>
            )}
          </AnimatePresence>

          <motion.button
            type="button"
            className={`dial-mobile-handle dial-handle-${dialSide}`}
            aria-expanded={openMobile}
            aria-label={openMobile ? "Close navigation dial" : `Navigation dial, current screen ${currentEntry.label}`}
            whileTap={{ scale: 0.95 }}
            transition={scaleSpring(BASE_SPRINGS.press, scale)}
            onPointerDown={() => {
              isSlidingRef.current = true;
            }}
            onClick={() => setOpenMobile((v) => !v)}
          >
            {openMobile ? <X size={18} aria-hidden="true" /> : <CurrentIcon size={18} aria-hidden="true" />}
            <span>{openMobile ? "Close" : currentEntry.label}</span>
          </motion.button>
        </div>
      )}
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
 * Rotating/clicking/arrow-keys filter the Wardrobe grid and rail cleanly.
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
            background: current.hex || "conic-gradient(var(--ink), var(--muted), var(--accent), var(--surface), var(--ink))",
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
