import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useAnimationControls, useMotionValue, animate } from "motion/react";
import { BookOpen, Calendar, MessageSquare, Move, Plus, Settings, Shirt, Sun, X } from "lucide-react";
import {
  BASE_DURATIONS,
  BASE_SPRINGS,
  ENTER_EASE,
  scaleDuration,
  scaleSpring,
  useMotionScale,
  useReducedMotionPref,
} from "../motion";
import { useMagnetic } from "./Magnetic";

export type AppScreen =
  | "today"
  | "wardrobe"
  | "add"
  | "planner"
  | "diary"
  | "stylist"
  | "memory"
  | "settings"
  | "item"
  | "builder"
  | "lab";

export type DialSide = "left" | "right";
export type DialState = "closed" | "opening" | "open" | "closing" | "dragging";

export interface DialPosition {
  side: DialSide;
  yRatio: number; // 0..1 relative to viewport height
}

export const SCREEN_ORDER: Record<AppScreen, number> = {
  today: 0,
  wardrobe: 1,
  item: 1,
  builder: 1,
  planner: 2,
  diary: 3,
  stylist: 4,
  memory: 4,
  settings: 5,
  add: 6,
  lab: 7,
};

const DRAG_THRESHOLD_PX = 8;
const EDGE_MARGIN_TOP = 88;
const EDGE_MARGIN_BOTTOM = 88;
const LS_DIAL_POS = "wardrobe-dial-pos";
const LS_DIAL_LEGACY_SIDE = "wardrobe-dial-side";
const LS_DIAL_MIGRATED = "wardrobe-dial-migrated-v3";

export const DEFAULT_DIAL_POS: DialPosition = { side: "left", yRatio: 0.5 };

export function loadDialPosition(): DialPosition {
  try {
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
  id: "today" | "wardrobe" | "planner" | "diary" | "stylist" | "settings";
  label: string;
  Icon: React.FC<{ size?: number }>;
}

const NAV_ITEMS: NavEntry[] = [
  { id: "today", label: "Today", Icon: Sun },
  { id: "wardrobe", label: "Wardrobe", Icon: Shirt },
  { id: "planner", label: "Planner", Icon: Calendar },
  { id: "diary", label: "Diary", Icon: BookOpen },
  { id: "stylist", label: "Stylist", Icon: MessageSquare },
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

/**
 * DialNav with explicit state machine (closed | opening | open | closing | dragging):
 * - Root .dial-dock is a 0x0 fixed anchor (NOT a flex row). Both tag grip and arc panel
 *   are absolutely positioned on that same anchor so neither ever pushes or resizes the other.
 * - One fixed hover region per state eliminates edge flicker completely.
 * - Closing panel has pointer-events: none immediately.
 * - Swing tag grip stays grabbable in EVERY state (including open) and never remounts.
 */
export const DialNav: React.FC<DialNavProps> = ({
  activeScreen,
  dialPos,
  onDialPosChange,
  onNavigate,
  embedded = false,
}) => {
  const scale = useMotionScale();
  const reduced = useReducedMotionPref();
  const [dialState, setDialState] = useState<DialState>(embedded ? "open" : "closed");
  const [movingMode, setMovingMode] = useState(false);
  const [vw, setVw] = useState(() => (typeof window !== "undefined" ? window.innerWidth : 1280));
  const [vh, setVh] = useState(() => (typeof window !== "undefined" ? window.innerHeight : 800));

  const dockX = useMotionValue(dialPos.side === "right" ? vw : 0);
  const dockY = useMotionValue(clampY(dialPos.yRatio * vh, vh));
  const swayControls = useAnimationControls();

  const rootRef = useRef<HTMLDivElement>(null);
  const openTimerRef = useRef<number | null>(null);
  const stateTimerRef = useRef<number | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const pointerDownRef = useRef<{
    id: number;
    startX: number;
    startY: number;
    type: string;
    moved: boolean;
    wasOpen: boolean;
  } | null>(null);
  const openedByTouchAtRef = useRef(0);

  const isExpanded = dialState === "opening" || dialState === "open";
  const isPanelVisible = embedded || dialState === "opening" || dialState === "open" || dialState === "closing";

  const hubMag = useMagnetic(!isExpanded || embedded);

  const highlightId =
    activeScreen === "item" || activeScreen === "builder"
      ? "wardrobe"
      : activeScreen === "memory"
        ? "stylist"
        : activeScreen;
  const activeIdx = Math.max(
    0,
    NAV_ITEMS.findIndex((x) => x.id === highlightId)
  );
  const currentEntry = NAV_ITEMS[activeIdx];

  const clearTimers = useCallback(() => {
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    if (stateTimerRef.current !== null) {
      window.clearTimeout(stateTimerRef.current);
      stateTimerRef.current = null;
    }
  }, []);

  const beginOpen = useCallback(
    (fromTouch = false) => {
      if (embedded) return;
      clearTimers();
      if (fromTouch) openedByTouchAtRef.current = Date.now();
      setDialState("opening");
      stateTimerRef.current = window.setTimeout(() => {
        setDialState((cur) => (cur === "opening" ? "open" : cur));
        stateTimerRef.current = null;
      }, scaleDuration(BASE_DURATIONS.dialUnroll, scale) * 1000);
    },
    [embedded, clearTimers, scale]
  );

  const beginClose = useCallback(
    (immediate = false) => {
      if (embedded || movingMode) return;
      clearTimers();
      const run = () => {
        setDialState((cur) => (cur === "closed" || cur === "dragging" ? cur : "closing"));
        stateTimerRef.current = window.setTimeout(() => {
          setDialState((cur) => (cur === "closing" ? "closed" : cur));
          stateTimerRef.current = null;
        }, scaleDuration(BASE_DURATIONS.dialUnroll * 0.85, scale) * 1000);
      };
      if (immediate) {
        run();
      } else {
        closeTimerRef.current = window.setTimeout(run, BASE_DURATIONS.dialCloseDelayMs);
      }
    },
    [embedded, movingMode, clearTimers, scale]
  );

  useEffect(() => () => clearTimers(), [clearTimers]);

  // Keep dock MotionValues smoothly synced with persisted edge & viewport resize
  useEffect(() => {
    if (embedded || dialState === "dragging") return;
    const targetX = dialPos.side === "right" ? vw : 0;
    const targetY = clampY(dialPos.yRatio * vh, vh);
    if (reduced) {
      dockX.set(targetX);
      dockY.set(targetY);
    } else {
      animate(dockX, targetX, scaleSpring(BASE_SPRINGS.dialSnap, scale));
      animate(dockY, targetY, scaleSpring(BASE_SPRINGS.dialSnap, scale));
    }
  }, [dialPos.side, dialPos.yRatio, vw, vh, embedded, dialState, reduced, scale, dockX, dockY]);

  useEffect(() => {
    const onResize = () => {
      setVw(window.innerWidth);
      setVh(window.innerHeight);
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // Outside tap/click and Escape close smoothly
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMovingMode(false);
        if (!embedded) beginClose(true);
      }
    };
    const onDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        // Guard against synthesized touch events hitting right after a tap opens the dial
        if (Date.now() - openedByTouchAtRef.current < 260) return;
        setMovingMode(false);
        if (!embedded) beginClose(true);
      }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onDown);
    };
  }, [embedded, beginClose]);

  const playDropSway = useCallback(
    (side: DialSide) => {
      if (reduced) return;
      const sign = side === "left" ? 1 : -1;
      void swayControls.start({
        rotate: [0, sign * 12, sign * -7.5, sign * 3.5, 0],
        transition: { duration: scaleDuration(BASE_DURATIONS.sway, scale), ease: ENTER_EASE },
      });
    },
    [reduced, swayControls, scale]
  );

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
    if (!isExpanded || Math.abs(e.deltaY) < 8) return;
    e.preventDefault();
    stepIndex(e.deltaY > 0 ? 1 : -1);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (movingMode) {
      const curY = clampY(dialPos.yRatio * vh, vh);
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        onDialPosChange({ ...dialPos, side: "left" });
        playDropSway("left");
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        onDialPosChange({ ...dialPos, side: "right" });
        playDropSway("right");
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

  // Hover logic lives on ONE fixed region whose shape strictly matches the current state
  const handleHoverEnter = () => {
    if (embedded || pointerDownRef.current || dialState === "dragging") return;
    if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    if (dialState === "closing") {
      beginOpen(false);
      return;
    }
    if (dialState === "closed") {
      if (openTimerRef.current !== null) window.clearTimeout(openTimerRef.current);
      openTimerRef.current = window.setTimeout(() => {
        if (!pointerDownRef.current) beginOpen(false);
        openTimerRef.current = null;
      }, BASE_DURATIONS.dialHoverOpenMs);
    }
  };

  const handleHoverLeave = () => {
    if (embedded || pointerDownRef.current || dialState === "dragging") return;
    if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    if (dialState === "opening" || dialState === "open") {
      beginClose(false);
    }
  };

  // Always-grabbable grip handlers (works in EVERY state, including open and after 500ms hover rest!)
  const onGripPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (embedded) return;
    clearTimers();
    e.stopPropagation();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    pointerDownRef.current = {
      id: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      type: e.pointerType,
      moved: false,
      wasOpen: dialState === "open",
    };
  };

  const onGripPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const start = pointerDownRef.current;
    if (!start || start.id !== e.pointerId || embedded) return;
    const dist = Math.hypot(e.clientX - start.startX, e.clientY - start.startY);
    if (!start.moved && dist > DRAG_THRESHOLD_PX) {
      start.moved = true;
      clearTimers();
      setDialState("dragging");
      setMovingMode(false);
    }
    if (start.moved) {
      dockX.set(Math.max(16, Math.min(vw - 16, e.clientX)));
      dockY.set(clampY(e.clientY, vh));
    }
  };

  const onGripPointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    const start = pointerDownRef.current;
    pointerDownRef.current = null;
    if (!start || start.id !== e.pointerId || embedded) return;
    e.currentTarget.releasePointerCapture?.(e.pointerId);

    if (start.moved) {
      const nextSide: DialSide = e.clientX < vw / 2 ? "left" : "right";
      const nextY = clampY(e.clientY, vh);
      const nextPos: DialPosition = { side: nextSide, yRatio: nextY / Math.max(1, vh) };
      setDialState("closed");
      onDialPosChange(nextPos);
      // Spring smoothly to the nearest edge without jumping
      animate(dockX, nextSide === "right" ? vw : 0, scaleSpring(BASE_SPRINGS.dialSnap, scale));
      animate(dockY, nextY, scaleSpring(BASE_SPRINGS.dialSnap, scale));
      playDropSway(nextSide);
      return;
    }

    // Short press toggles open/closed cleanly (suppress synthetic click on newly opened items for touch)
    e.preventDefault();
    if (start.wasOpen) {
      beginClose(true);
    } else {
      beginOpen(start.type === "touch");
    }
  };

  const side: DialSide = embedded ? "left" : dialPos.side;
  const sideIsLeft = side === "left";
  const compactPhone = vw < 768;
  // Auto-scale radius down on short screens so every arc item fits cleanly in the viewport
  const baseRadius = compactPhone ? 140 : 220;
  const arcRadius = Math.max(114, Math.min(baseRadius, Math.floor((vh - 150) / 2)));
  const discW = compactPhone ? arcRadius + 46 : arcRadius + 64;
  const discH = arcRadius * 2 + 88;
  const originPct = sideIsLeft ? "0% 50%" : "100% 50%";

  const spring = scaleSpring(BASE_SPRINGS.dial, scale);
  const unrollDur = scaleDuration(BASE_DURATIONS.dialUnroll, scale);

  return (
    <motion.div
      ref={rootRef}
      data-dial-state={dialState}
      data-dial-side={side}
      style={
        embedded
          ? { position: "relative" }
          : { position: "fixed", left: 0, top: 0, x: dockX, y: dockY, width: 0, height: 0 }
      }
      className={
        embedded
          ? "dial-embedded-wrap"
          : `dial-dock dial-side-${side} state-${dialState} ${movingMode ? "is-moving" : ""}`
      }
      onFocus={() => {
        if (!embedded && !pointerDownRef.current && dialState === "closed") {
          beginOpen(false);
        }
      }}
      onBlur={(e) => {
        if (Date.now() - openedByTouchAtRef.current < 260) return;
        if (!embedded && !e.currentTarget.contains(e.relatedTarget as Node)) {
          setMovingMode(false);
          beginClose(false);
        }
      }}
      onKeyDown={handleKeyDown}
      onWheel={handleWheel}
    >
      {movingMode && (
        <span className="sr-only" role="status">
          Moving dial. Use arrow keys to switch edge or adjust height, Enter to drop.
        </span>
      )}

      {/* Single fixed hover region per state (NEVER resizes while closing!) */}
      {!embedded && (
        <div
          className={`dial-hover-zone ${sideIsLeft ? "zone-left" : "zone-right"} ${
            isExpanded ? "zone-open" : "zone-closed"
          }`}
          onMouseEnter={handleHoverEnter}
          onMouseLeave={handleHoverLeave}
        >
          {/* Touch outside scrim portaled to body so transforms never clip it */}
          {isExpanded &&
            compactPhone &&
            typeof document !== "undefined" &&
            createPortal(
              <motion.div
                className="dial-mobile-scrim"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.16, ease: ENTER_EASE }}
                onClick={() => {
                  setMovingMode(false);
                  beginClose(true);
                }}
              />,
              document.body
            )}

          {/* EXPANDED: Unrolling half-circle dial anchored at EXACTLY (0,0), zero flex flow */}
          <AnimatePresence>
            {isPanelVisible && (
              <motion.nav
                key="dial-panel"
                className={`dial-arc-panel dial-panel-${side} ${compactPhone ? "is-compact" : ""}`}
                aria-label="Main navigation"
                style={{
                  pointerEvents: dialState === "closing" ? "none" : "auto",
                  transformOrigin: originPct,
                }}
                initial={
                  reduced
                    ? { opacity: 0 }
                    : { opacity: 0, clipPath: `circle(22px at ${originPct})`, scale: 0.94 }
                }
                animate={
                  reduced
                    ? { opacity: dialState === "closing" ? 0 : 1 }
                    : {
                        opacity: dialState === "closing" ? 0 : 1,
                        clipPath:
                          dialState === "closing"
                            ? `circle(22px at ${originPct})`
                            : `circle(${Math.max(discW, discH)}px at ${originPct})`,
                        scale: dialState === "closing" ? 0.94 : 1,
                      }
                }
                exit={
                  reduced
                    ? { opacity: 0 }
                    : { opacity: 0, clipPath: `circle(22px at ${originPct})`, scale: 0.94 }
                }
                transition={
                  reduced
                    ? { duration: 0.12 }
                    : dialState === "closing"
                      ? { duration: unrollDur * 0.72, ease: ENTER_EASE }
                      : { duration: unrollDur, ease: ENTER_EASE }
                }
              >
                <div className={`dial-arc-disc dial-disc-${side}`} aria-hidden="true" />

                {/* Hub: Add item (stationary magnetic hit area) */}
                <div ref={hubMag.ref} className={`dial-hub-anchor dial-hub-${side}`}>
                  <motion.button
                    type="button"
                    className={activeScreen === "add" ? "dial-hub is-active" : "dial-hub"}
                    style={{ x: hubMag.x, y: hubMag.y }}
                    aria-label="Add item"
                    aria-current={activeScreen === "add" ? "page" : undefined}
                    whileTap={{ scale: 0.94 }}
                    transition={scaleSpring(BASE_SPRINGS.press, scale)}
                    onClick={() => {
                      if (Date.now() - openedByTouchAtRef.current < 320) return;
                      navigateWithDirection("add");
                      if (!embedded) beginClose(true);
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

                {/* Arc items traveling out along the curve 50ms apart */}
                {NAV_ITEMS.map(({ id, label, Icon }, idx) => {
                  const isActive = highlightId === id;
                  const baseAngleDeg = (idx - (NAV_ITEMS.length - 1) / 2) * 24;
                  const rad = (baseAngleDeg * Math.PI) / 180;
                  const dist = Math.cos(rad) * arcRadius;
                  const targetX = sideIsLeft ? dist : -dist;
                  const targetY = Math.sin(rad) * arcRadius;
                  const itemDelay =
                    dialState === "closing"
                      ? (NAV_ITEMS.length - 1 - idx) * 0.025
                      : 0.08 + idx * BASE_DURATIONS.dialStagger;

                  return (
                    <motion.button
                      key={id}
                      type="button"
                      className={`dial-arc-item ${isActive ? "is-active" : ""} dial-item-${side}`}
                      aria-current={isActive ? "page" : undefined}
                      aria-label={label}
                      initial={
                        reduced
                          ? { opacity: 0 }
                          : { x: 0, y: 0, opacity: 0, scale: 0.9 }
                      }
                      animate={{
                        x: dialState === "closing" ? 0 : targetX,
                        y: dialState === "closing" ? 0 : targetY,
                        opacity: dialState === "closing" ? 0 : 1,
                        scale: dialState === "closing" ? 0.9 : isActive ? 1.04 : 1,
                      }}
                      transition={
                        reduced
                          ? { duration: 0.08 }
                          : dialState === "closing"
                            ? { duration: 0.16, ease: ENTER_EASE, delay: itemDelay * scale }
                            : { ...spring, delay: itemDelay * scale }
                      }
                      whileTap={{ scale: 0.95 }}
                      onClick={() => {
                        if (Date.now() - openedByTouchAtRef.current < 260) return;
                        navigateWithDirection(id);
                        if (!embedded) beginClose(true);
                      }}
                    >
                      <Icon size={16} aria-hidden="true" />
                      <span className="dial-item-label">{label}</span>
                    </motion.button>
                  );
                })}

                {/* Utility row: Move dial (keyboard) + Close on phone */}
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
                        beginClose(true);
                      }}
                    >
                      <X size={14} aria-hidden="true" />
                    </button>
                  )}
                </div>
              </motion.nav>
            )}
          </AnimatePresence>

          {/* ALWAYS-GRABBABLE HALF-CIRCLE "W" DIAL HANDLE (blends cleanly at edge; drags to either side at any height) */}
          <motion.button
            type="button"
            className={`w-dial-handle swing-tag w-dial-${side} ${isExpanded ? "is-open-handle" : ""} ${
              dialState === "dragging" ? "is-dragging-tag" : ""
            }`}
            aria-expanded={isExpanded}
            aria-label={`Navigation menu (${currentEntry.label}). Tap to open or drag to move`}
            style={{
              transformOrigin: sideIsLeft ? "left center" : "right center",
            }}
            animate={swayControls}
            onPointerDown={onGripPointerDown}
            onPointerMove={onGripPointerMove}
            onPointerUp={onGripPointerUp}
            onPointerCancel={() => {
              pointerDownRef.current = null;
              setDialState("closed");
              animate(dockX, dialPos.side === "right" ? vw : 0, scaleSpring(BASE_SPRINGS.dialSnap, scale));
            }}
          >
            <motion.span
              className="w-dial-glyph"
              aria-hidden="true"
              initial={false}
              animate={{
                rotate: reduced ? 0 : isExpanded ? (sideIsLeft ? 180 : -180) : 0,
              }}
              transition={reduced ? { duration: 0.01 } : scaleSpring(BASE_SPRINGS.dial, scale)}
            >
              W
            </motion.span>
          </motion.button>
        </div>
      )}

      {/* Embedded preview inside #motion-lab */}
      {embedded && (
        <nav className="dial-arc-panel dial-panel-left" aria-label="Embedded dial preview">
          <div className="dial-arc-disc dial-disc-left" aria-hidden="true" />
          <div className="dial-hub-anchor dial-hub-left">
            <button type="button" className="dial-hub" aria-label="Add item" onClick={() => onNavigate("add")}>
              <Plus size={20} aria-hidden="true" />
            </button>
          </div>
          {NAV_ITEMS.map(({ id, label, Icon }, idx) => {
            const isActive = highlightId === id;
            const rad = ((idx - (NAV_ITEMS.length - 1) / 2) * 24 * Math.PI) / 180;
            return (
              <motion.button
                key={id}
                type="button"
                className={`dial-arc-item dial-item-left ${isActive ? "is-active" : ""}`}
                initial={false}
                animate={{ x: Math.cos(rad) * 168, y: Math.sin(rad) * 168 }}
                transition={spring}
                onClick={() => onNavigate(id)}
              >
                <Icon size={16} aria-hidden="true" />
                <span className="dial-item-label">{label}</span>
              </motion.button>
            );
          })}
        </nav>
      )}
    </motion.div>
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
