import React, { useMemo, useState } from "react";
import { AnimatePresence, motion, useMotionValue } from "motion/react";
import { MoreHorizontal, Search, X } from "lucide-react";
import type { Garment, SavedOutfit } from "../types";
import {
  BASE_DURATIONS,
  BASE_SPRINGS,
  ENTER_EASE,
  MOVE_EASE,
  MotionSpeedProvider,
  scaleDuration,
  scaleSpring,
} from "../motion";
import {
  CheckmarkDraw,
  SkeletonCrossfade,
  TextDecodeValue,
  ToastStack,
  type ToastMessage,
} from "../components/Shared";
import {
  BottomSheet,
  HoldToConfirmButton,
  LiquidHeartButton,
  NumberOdometer,
  OriginMenu,
  PressButton,
  ProgressButton,
  ToggleSwitch,
} from "../components/ActionControls";
import { ColorDial, DialNav, type AppScreen } from "../components/DialNav";
import { WardrobeRail } from "../components/WardrobeRail";
import { OutfitMixer } from "../components/OutfitMixer";
import { FlatLayHero } from "../components/FlatLayHero";
import { WeekLookLine } from "../components/WeekLookLine";
import { deriveThemeFromColors, garmentToColorInputs, type AppThemeMode } from "../theme/engine";
import { useLivingTheme } from "../theme/ThemeContext";

interface Props {
  garments: Garment[];
  onThemeChange: (next: AppThemeMode, origin?: { x: number; y: number }) => void;
  theme: AppThemeMode;
  onExit: () => void;
}

/**
 * Dev-only #motion-lab page showcasing every transition + creative layout component
 * with replay buttons and a "Slow 4x" toggle. Uses the exact same components as the app.
 */
export const MotionLabScreen: React.FC<Props> = ({ garments, onThemeChange, theme, onExit }) => {
  const { setActiveColors, activeLabel } = useLivingTheme();
  const [slow4x, setSlow4x] = useState(false);
  const scale = slow4x ? 4 : 1;
  const [labColorHex, setLabColorHex] = useState("#2A3A68");
  const [labStrength, setLabStrength] = useState(0.75);
  const [labGarmentId, setLabGarmentId] = useState<string>("");

  // Individual replay states
  const [progPhase, setProgPhase] = useState<"idle" | "progress" | "done">("idle");
  const [progVal, setProgVal] = useState(0);
  const [checkKey, setCheckKey] = useState(1);
  const [heartOn, setHeartOn] = useState(false);
  const [odoVal, setOdoVal] = useState("12");
  const [decodeKey, setDecodeKey] = useState(1);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [gridIds, setGridIds] = useState([1, 2, 3, 4]);
  const [holdCount, setHoldCount] = useState(0);
  const [activeCarousel, setActiveCarousel] = useState(1);
  const [pillTab, setPillTab] = useState("All");
  const [searchOpen, setSearchOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [toggleOn, setToggleOn] = useState(false);
  const [skelLoading, setSkelLoading] = useState(true);
  const [expandedLayout, setExpandedLayout] = useState(false);
  const [screenSlideKey, setScreenSlideKey] = useState(0);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [dialScreen, setDialScreen] = useState<AppScreen>("today");
  const [dialColor, setDialColor] = useState("all");
  const [favs, setFavs] = useState<Record<string, boolean>>({});
  const dragTilt = useMotionValue(0);

  const sampleGarments = garments.slice(0, 6);
  const sampleDays = useMemo(() => {
    const base = new Date();
    base.setHours(0, 0, 0, 0);
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(base);
      d.setDate(d.getDate() + i);
      return d;
    });
  }, []);

  const mockEntries = useMemo(() => {
    if (sampleGarments.length < 3) return {};
    const fmt = (d: Date) =>
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const o1: SavedOutfit = {
      id: "lab-1",
      title: "Kurta and chinos",
      template: "kurta_set",
      description: "",
      garments: sampleGarments.slice(0, 3),
      context: {},
      score_total: 0,
      evidence_coverage: 1,
      explanation: {},
      is_saved: true,
      missing_pieces: [],
      is_favourite: false,
      status: "planned",
      worn_at: null,
      created_at: "",
      updated_at: "",
    };
    const o2: SavedOutfit = {
      ...o1,
      id: "lab-2",
      title: "Shirt and jeans",
      garments: sampleGarments.slice(1, 4),
    };
    return {
      [fmt(sampleDays[0])]: { plan_date: fmt(sampleDays[0]), outfit_id: o1.id, note: "", updated_at: "", outfit: o1 },
      [fmt(sampleDays[2])]: { plan_date: fmt(sampleDays[2]), outfit_id: o2.id, note: "", updated_at: "", outfit: o2 },
    };
  }, [sampleGarments, sampleDays]);

  const runProgress = () => {
    setProgPhase("progress");
    setProgVal(0.08);
    const stepMs = 120 * scale;
    let p = 0.08;
    const t = window.setInterval(() => {
      p = Math.min(1, p + 0.18);
      setProgVal(p);
      if (p >= 1) {
        window.clearInterval(t);
        setProgPhase("done");
        window.setTimeout(() => {
          setProgPhase("idle");
          setProgVal(0);
        }, 1600 * scale);
      }
    }, stepMs);
  };

  const pushToast = () => {
    const id = `${Date.now()}_${Math.random()}`;
    const msgs = ["Outfit saved", "Shirt marked in wash", "Item deleted"];
    setToasts((prev) => [...prev.slice(-2), { id, text: msgs[prev.length % msgs.length], undoLabel: "Undo", onUndo: () => {} }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((x) => x.id !== id));
    }, 3500 * scale);
  };

  const colorOptions = useMemo(() => {
    const seen = new Map<string, string>();
    for (const g of garments) {
      if (g.color_main && g.color_main_hex && !seen.has(g.color_main)) {
        seen.set(g.color_main, g.color_main_hex);
      }
    }
    return [...seen.entries()].map(([value, hex]) => ({ value, label: value, hex }));
  }, [garments]);

  return (
    <MotionSpeedProvider scale={scale}>
      <section className="stack-32 lab-page" aria-labelledby="lab-heading">
        <div className="screen-header" style={{ marginBottom: 0 }}>
          <div className="stack-4">
            <h1 id="lab-heading" className="h-screen">
              Motion lab
            </h1>
            <p className="text-body text-muted">
              Development page using the same components as the app. Toggle Slow 4x to inspect every frame.
            </p>
          </div>
          <div className="row-12">
            <div className="toggle-switch-wrap">
              <span className="text-small">{slow4x ? "Slow 4x on" : "Slow 4x off"}</span>
              <ToggleSwitch
                checked={slow4x}
                label="Slow 4x motion"
                onToggle={() => setSlow4x((v) => !v)}
              />
            </div>
            <button type="button" className="btn" onClick={onExit}>
              Back to app
            </button>
          </div>
        </div>

        {/* Theme Engine Lab Panel: pick any garment or color and inspect Light / Dark / Night */}
        <div className="stack-16" aria-labelledby="lab-theme-heading">
          <div className="row-between">
            <div className="stack-4">
              <h2 id="lab-theme-heading" className="h-section">Living theme engine (OKLCH)</h2>
              <p className="text-small text-muted">
                Pick any garment or color hex to inspect Light, Dark, and Night side by side. Tone labels are PCCS-inspired approximations (not official JCRI chips or Wada palettes). Active page source: <strong>{activeLabel}</strong>
              </p>
            </div>
            <div className="row-8">
              <button
                type="button"
                className="btn"
                onClick={() => setActiveColors([{ hex: labColorHex, share: 1 }], `Lab ${labColorHex}`)}
              >
                Apply to page
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setActiveColors(null)}
              >
                Revert page
              </button>
            </div>
          </div>

          <div className="row-12">
            <label className="row-8 text-small" htmlFor="lab-garment-select">
              <span>Garment:</span>
              <select
                id="lab-garment-select"
                className="select"
                style={{ width: "auto", minWidth: 190 }}
                value={labGarmentId}
                onChange={(e) => {
                  const id = e.target.value;
                  setLabGarmentId(id);
                  const found = garments.find((g) => g.id === id);
                  if (found) {
                    const inp = garmentToColorInputs([found]);
                    if (inp[0]?.hex) setLabColorHex(inp[0].hex);
                  }
                }}
              >
                <option value="">Custom color</option>
                {garments.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name} ({g.color_main})
                  </option>
                ))}
              </select>
            </label>

            <label className="row-8 text-small" htmlFor="lab-color-input">
              <span>Hex:</span>
              <input
                id="lab-color-input"
                type="color"
                value={labColorHex}
                onChange={(e) => {
                  setLabGarmentId("");
                  setLabColorHex(e.target.value);
                }}
                style={{ width: 44, height: 36, padding: 2, borderRadius: 8, border: "1px solid var(--control)", background: "var(--surface)" }}
              />
              <span className="mono-id">{labColorHex.toUpperCase()}</span>
            </label>

            <label className="row-8 text-small" htmlFor="lab-strength-range">
              <span>Strength {Math.round(labStrength * 100)}%</span>
              <input
                id="lab-strength-range"
                type="range"
                min={0}
                max={100}
                step={5}
                value={Math.round(labStrength * 100)}
                onChange={(e) => setLabStrength(Number(e.target.value) / 100)}
              />
            </label>
          </div>

          <div className="lab-theme-grid">
            {(["light", "dark", "night"] as const).map((m) => {
              const found = garments.find((g) => g.id === labGarmentId);
              const inputs = found
                ? garmentToColorInputs([found])
                : [{ hex: labColorHex, share: 1 }];
              const t = deriveThemeFromColors(inputs, m, labStrength);
              return (
                <div
                  key={m}
                  className="lab-theme-card"
                  style={{
                    background: t.bg,
                    color: t.ink,
                    borderColor: t.line,
                  }}
                >
                  <div className="row-between">
                    <strong style={{ fontSize: 17, textTransform: "capitalize" }}>{m}</strong>
                    <span style={{ color: t.muted, fontSize: 13 }}>{t.toneLabel}</span>
                  </div>
                  <div
                    className="lab-theme-wash"
                    style={{
                      background: `radial-gradient(ellipse at 18% 20%, ${t.washB} 0%, ${t.washA} 55%, ${t.surface} 100%)`,
                      border: `1px solid ${t.control}`,
                    }}
                  >
                    <span style={{ color: t.ink, fontWeight: 500 }}>Wash preview</span>
                    <span style={{ color: t.muted, fontSize: 13 }}>
                      Text {t.contrasts.inkOnBg}:1 / Muted {t.contrasts.mutedOnBg}:1 / Control {t.contrasts.controlOnBg}:1
                    </span>
                  </div>
                  <div className="lab-swatch-row">
                    {[
                      ["bg", t.bg],
                      ["surface", t.surface],
                      ["line", t.line],
                      ["accent", t.accent],
                    ].map(([k, hx]) => (
                      <span key={k} className="lab-swatch-chip" style={{ color: t.muted }}>
                        <span
                          className="swatch-circle"
                          style={{ background: hx, borderColor: t.control }}
                        />
                        <span className="mono-id">{k} {hx}</span>
                      </span>
                    ))}
                  </div>
                  <button
                    type="button"
                    className="btn"
                    style={{
                      background: t.accent,
                      borderColor: t.accent,
                      color: t.accentInk,
                    }}
                    onClick={(e) => {
                      const r = e.currentTarget.getBoundingClientRect();
                      onThemeChange(m, { x: r.left + r.width / 2, y: r.top + r.height / 2 });
                    }}
                  >
                    Switch to {m}
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        {/* Grid of all 18 transitions + 4 extras */}
        <div className="lab-grid">
          <div className="lab-cell">
            <h2 className="h-sub">Button press (0.96 spring)</h2>
            <PressButton variant="primary">Press me</PressButton>
          </div>

          <div className="lab-cell">
            <h2 className="h-sub">Button to progress</h2>
            <ProgressButton
              phase={progPhase}
              progress={progVal}
              idleLabel="Save photo"
              progressLabel={`Uploading ${Math.round(progVal * 100)}%`}
              doneLabel="Saved"
              onClick={runProgress}
            />
          </div>

          <div className="lab-cell">
            <h2 className="h-sub">Checkmark draw (24px, 400ms)</h2>
            <div className="row-12">
              <CheckmarkDraw key={checkKey} size={24} />
              <button type="button" className="btn" onClick={() => setCheckKey((k) => k + 1)}>
                Replay
              </button>
            </div>
          </div>

          <div className="lab-cell">
            <h2 className="h-sub">Liquid heart (rising wave)</h2>
            <div className="row-12">
              <LiquidHeartButton active={heartOn} label={heartOn ? "Favourited" : "Favourite"} onToggle={() => setHeartOn((v) => !v)} />
              <LiquidHeartButton active={heartOn} compact onToggle={() => setHeartOn((v) => !v)} />
            </div>
          </div>

          <div className="lab-cell">
            <h2 className="h-sub">Number odometer (500ms/col)</h2>
            <div className="row-12">
              <NumberOdometer value={odoVal} />
              <button type="button" className="btn" onClick={() => setOdoVal((v) => String(Number(v) + 17))}>
                Roll
              </button>
            </div>
          </div>

          <div className="lab-cell">
            <h2 className="h-sub">Text decode (600ms)</h2>
            <div className="row-12">
              <span className="text-lead" style={{ fontWeight: 500, minWidth: 110 }}>
                <TextDecodeValue key={decodeKey} value="Blue khadi kurta" active />
              </span>
              <button type="button" className="btn" onClick={() => setDecodeKey((k) => k + 1)}>
                Replay
              </button>
            </div>
          </div>

          <div className="lab-cell">
            <h2 className="h-sub">Toast stack (24px, peek behind)</h2>
            <button type="button" className="btn" onClick={pushToast}>
              Push toast
            </button>
          </div>

          <div className="lab-cell">
            <h2 className="h-sub">Hold to confirm (1.1s sweep + drain)</h2>
            <div className="row-12">
              <HoldToConfirmButton
                label="Delete item"
                onConfirmed={() => setHoldCount((c) => c + 1)}
                onKeyboardOpenDialog={() => setHoldCount((c) => c + 1)}
              />
              <span className="text-small text-muted">Done: {holdCount}</span>
            </div>
          </div>

          <div className="lab-cell">
            <h2 className="h-sub">Delete collapse (popLayout grid)</h2>
            <div className="lab-mini-grid">
              <AnimatePresence mode="popLayout">
                {gridIds.map((id) => (
                  <motion.button
                    key={id}
                    layout
                    type="button"
                    className="lab-mini-tile"
                    initial={{ opacity: 0, scale: 0.92 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.85 }}
                    transition={{ duration: scaleDuration(BASE_DURATIONS.delete, scale), ease: ENTER_EASE }}
                    onClick={() => setGridIds((prev) => prev.filter((x) => x !== id))}
                  >
                    Tile {id}
                  </motion.button>
                ))}
              </AnimatePresence>
            </div>
            <button type="button" className="btn" onClick={() => setGridIds([1, 2, 3, 4])}>
              Reset tiles
            </button>
          </div>

          <div className="lab-cell">
            <h2 className="h-sub">Drag lift (1.08) + velocity tilt (6°)</h2>
            <motion.div
              className="lab-drag-card"
              drag
              dragSnapToOrigin
              style={{ rotate: dragTilt }}
              whileDrag={{ scale: 1.08, boxShadow: "var(--shadow-float)", zIndex: 10 }}
              onDrag={(_e, info) => dragTilt.set(Math.max(-6, Math.min(6, info.velocity.x / 120)))}
              onDragEnd={() => dragTilt.set(0)}
              transition={scaleSpring(BASE_SPRINGS.drag, scale)}
            >
              Drag me sideways
            </motion.div>
          </div>

          <div className="lab-cell">
            <h2 className="h-sub">Tab pill glide</h2>
            <div className="filter-strip" style={{ marginBottom: 0 }}>
              {["All", "Tops", "Bottoms", "Shoes"].map((tab) => {
                const active = pillTab === tab;
                return (
                  <button
                    key={tab}
                    type="button"
                    className="filter-tab"
                    aria-pressed={active}
                    onClick={() => setPillTab(tab)}
                  >
                    {active && (
                      <motion.span
                        layoutId="lab-pill"
                        className="filter-pill-bg"
                        transition={scaleSpring(BASE_SPRINGS.pill, scale)}
                      />
                    )}
                    <span style={{ position: "relative", zIndex: 1 }}>{tab}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="lab-cell">
            <h2 className="h-sub">Search expand</h2>
            <div className="search-bar-wrap">
              <motion.div
                layout
                className={`search-expand-shell ${searchOpen ? "is-open" : ""}`}
                transition={{ duration: scaleDuration(BASE_DURATIONS.search, scale), ease: ENTER_EASE }}
              >
                <button
                  type="button"
                  className="btn btn-ghost btn-icon"
                  aria-label={searchOpen ? "Close search" : "Open search"}
                  onClick={() => setSearchOpen((v) => !v)}
                >
                  {searchOpen ? <X size={18} /> : <Search size={18} />}
                </button>
                {searchOpen && (
                  <motion.input
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={{ duration: scaleDuration(0.18, scale) }}
                    className="search-inline-input"
                    placeholder="Search items"
                    autoFocus
                  />
                )}
              </motion.div>
              <span className="text-small text-muted">Neighbour</span>
            </div>
          </div>

          <div className="lab-cell">
            <h2 className="h-sub">Origin-aware menu</h2>
            <div style={{ position: "relative", alignSelf: "flex-start" }}>
              <button
                type="button"
                className="btn btn-icon"
                aria-label="Open menu"
                aria-expanded={menuOpen}
                onClick={() => setMenuOpen((v) => !v)}
              >
                <MoreHorizontal size={18} />
              </button>
              <OriginMenu open={menuOpen} origin="top left">
                <button type="button" className="menu-action" onClick={() => setMenuOpen(false)}>View item</button>
                <button type="button" className="menu-action" onClick={() => setMenuOpen(false)}>Mark in wash</button>
              </OriginMenu>
            </div>
          </div>

          <div className="lab-cell">
            <h2 className="h-sub">Toggle squash + Dark wipe (500ms)</h2>
            <div className="row-12">
              <ToggleSwitch checked={toggleOn} label="Sample toggle" onToggle={() => setToggleOn((v) => !v)} />
              <ToggleSwitch
                checked={theme === "dark"}
                label="Theme wipe toggle"
                onToggle={(e) => {
                  const r = e.currentTarget.getBoundingClientRect();
                  onThemeChange(theme === "dark" ? "light" : "dark", { x: r.left + r.width / 2, y: r.top + r.height / 2 });
                }}
              />
            </div>
          </div>

          <div className="lab-cell">
            <h2 className="h-sub">Skeleton handoff (crossfade)</h2>
            <SkeletonCrossfade loading={skelLoading} skeleton={<div className="skeleton-line" style={{ height: 48, width: "100%" }} />}>
              <div className="lab-mini-tile" style={{ width: "100%", height: 48 }}>Content loaded cleanly</div>
            </SkeletonCrossfade>
            <button type="button" className="btn" onClick={() => setSkelLoading((v) => !v)}>
              {skelLoading ? "Show content" : "Show skeleton"}
            </button>
          </div>

          <div className="lab-cell">
            <h2 className="h-sub">layoutId photo + screen slide + sheet</h2>
            <div className="row-8">
              <button type="button" className="btn" onClick={() => setExpandedLayout((v) => !v)}>
                {expandedLayout ? "Shrink" : "Expand"}
              </button>
              <button type="button" className="btn" onClick={() => setScreenSlideKey((k) => k + 1)}>
                Slide screen
              </button>
              <button type="button" className="btn" onClick={() => setSheetOpen(true)}>
                Open sheet
              </button>
            </div>
            <AnimatePresence mode="wait">
              <motion.div
                key={screenSlideKey}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: scaleDuration(BASE_DURATIONS.screen, scale), ease: ENTER_EASE }}
                className="text-small text-muted"
              >
                Screen transition #{screenSlideKey}
              </motion.div>
            </AnimatePresence>
            <motion.div
              layout
              className={expandedLayout ? "lab-layout-big" : "lab-layout-small"}
              transition={scaleSpring(BASE_SPRINGS.carousel, scale)}
            >
              Garment photo box
            </motion.div>
          </div>
        </div>

        {/* Carousel Depth demo */}
        <div className="stack-12">
          <div className="row-between">
            <h2 className="h-section">Carousel depth (0.85 side scale, offset behind)</h2>
            <div className="row-8">
              <button type="button" className="btn" onClick={() => setActiveCarousel((i) => Math.max(0, i - 1))}>Prev</button>
              <button type="button" className="btn" onClick={() => setActiveCarousel((i) => Math.min(2, i + 1))}>Next</button>
            </div>
          </div>
          <div className="depth-carousel-stage">
            {["Look A", "Look B", "Look C"].map((lbl, idx) => {
              const offset = idx - activeCarousel;
              return (
                <motion.button
                  key={lbl}
                  type="button"
                  className="depth-carousel-card"
                  animate={{
                    x: offset * 170,
                    scale: offset === 0 ? 1 : 0.85,
                    opacity: offset === 0 ? 1 : 0.65,
                    zIndex: offset === 0 ? 3 : 1,
                  }}
                  transition={scaleSpring(BASE_SPRINGS.carousel, scale)}
                  onClick={() => setActiveCarousel(idx)}
                >
                  {lbl}
                </motion.button>
              );
            })}
          </div>
        </div>

        {/* Creative Layout Prototypes */}
        <hr className="divider" />
        <div className="stack-24">
          <h2 className="h-section">Creative layout prototypes</h2>
          <div className="row-12" style={{ alignItems: "flex-start" }}>
            <DialNav
              activeScreen={dialScreen}
              dialPos={{ side: "left", yRatio: 0.5 }}
              onDialPosChange={() => {}}
              onNavigate={setDialScreen}
              embedded
            />
            <div className="stack-12">
              <p className="text-body">Active dial screen: <strong>{dialScreen}</strong></p>
              <ColorDial colors={colorOptions} activeColor={dialColor} onChange={setDialColor} />
            </div>
          </div>

          {sampleGarments.length >= 3 && (
            <>
              <WardrobeRail
                garments={sampleGarments}
                favourites={favs}
                pickedIds={new Set()}
                onPickItem={() => {}}
                onOpenDetails={() => {}}
                onToggleFavourite={(id) => setFavs((p) => ({ ...p, [id]: !p[id] }))}
              />
              <OutfitMixer garments={garments} onApplyCombination={() => {}} />
              <div style={{ maxWidth: 420 }}>
                <FlatLayHero
                  outfitKey="lab-flatlay"
                  garments={sampleGarments.slice(0, 3)}
                  allGarments={garments}
                  onInspectItem={() => {}}
                />
              </div>
              <WeekLookLine
                days={sampleDays}
                entries={mockEntries}
                onAssignDay={() => {}}
                onClearDay={() => {}}
                onToggleFav={() => {}}
                onMoveDay={() => {}}
              />
            </>
          )}
        </div>

        <BottomSheet open={sheetOpen} label="Motion lab sheet" onClose={() => setSheetOpen(false)}>
          <h2 className="h-section">Spring bottom sheet</h2>
          <p className="text-body text-muted">Drag down on the handle or press Escape to close.</p>
          <button type="button" className="btn btn-primary" onClick={() => setSheetOpen(false)}>
            Done
          </button>
        </BottomSheet>

        <ToastStack toasts={toasts} onDismiss={(id) => setToasts((p) => p.filter((x) => x.id !== id))} />
      </section>
    </MotionSpeedProvider>
  );
};
