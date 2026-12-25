import React, { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { LayoutGrid, MoreHorizontal, Search, Shirt, X } from "lucide-react";
import type { Garment } from "../types";
import { formatLabel } from "../constants";
import {
  BASE_DURATIONS,
  BASE_SPRINGS,
  ENTER_EASE,
  scaleDuration,
  scaleSpring,
  useMotionScale,
} from "../motion";
import { SkeletonCrossfade, StateNotice, WardrobeSkeleton } from "../components/Shared";
import { LiquidHeartButton, OriginMenu } from "../components/ActionControls";
import { ColorDial } from "../components/DialNav";
import { WardrobeRail } from "../components/WardrobeRail";
import { useHand } from "../context/HandContext";

interface Props {
  garments: Garment[];
  loading: boolean;
  error: string;
  isOffline: boolean;
  onRetry: () => void;
  onOpenItem: (g: Garment, origin?: { x: number; y: number }) => void;
  onOpenAdd: () => void;
  onOpenBuilder: () => void;
  onToggleWash: (g: Garment) => void;
  onDeleteItem: (g: Garment) => void;
}

const ROLE_FILTERS = [
  { value: "all", label: "All" },
  { value: "top", label: "Tops" },
  { value: "bottom", label: "Bottoms" },
  { value: "layer", label: "Layers" },
  { value: "one_piece", label: "One-piece" },
  { value: "dupatta", label: "Dupattas" },
  { value: "footwear", label: "Shoes" },
  { value: "accessory", label: "Accessories" },
];

export const WardrobeScreen: React.FC<Props> = ({
  garments,
  loading,
  error,
  isOffline,
  onRetry,
  onOpenItem,
  onOpenAdd,
  onOpenBuilder,
  onToggleWash,
  onDeleteItem,
}) => {
  const scale = useMotionScale();
  const { items: handItems, pickItem, isInHand } = useHand();
  const pickedIds = useMemo(() => new Set(handItems.map((x) => x.id)), [handItems]);
  const [roleFilter, setRoleFilter] = useState("all");
  const [colorFilter, setColorFilter] = useState("all");
  const [viewMode, setViewMode] = useState<"grid" | "rail">(() => {
    try {
      return window.localStorage.getItem("wardrobe-view-mode") === "rail" ? "rail" : "grid";
    } catch {
      return "grid";
    }
  });
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [menuOpenId, setMenuOpenId] = useState<string | null>(null);
  const [favItems, setFavItems] = useState<Record<string, boolean>>(() => {
    try {
      return JSON.parse(window.localStorage.getItem("wardrobe-fav-garments") || "{}");
    } catch {
      return {};
    }
  });
  const searchInputRef = useRef<HTMLInputElement>(null);

  const toggleViewMode = (mode: "grid" | "rail") => {
    setViewMode(mode);
    try {
      window.localStorage.setItem("wardrobe-view-mode", mode);
    } catch {
      // ignore
    }
  };

  const toggleFavItem = (id: string) => {
    setFavItems((prev) => {
      const next = { ...prev, [id]: !prev[id] };
      try {
        window.localStorage.setItem("wardrobe-fav-garments", JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  useEffect(() => {
    if (searchOpen) {
      const id = window.setTimeout(() => searchInputRef.current?.focus(), 60);
      return () => window.clearTimeout(id);
    }
  }, [searchOpen]);

  useEffect(() => {
    if (!menuOpenId) return;
    const onDocClick = () => setMenuOpenId(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpenId(null);
    };
    window.addEventListener("click", onDocClick);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("click", onDocClick);
      window.removeEventListener("keydown", onKey);
    };
  }, [menuOpenId]);

  const colorOptions = useMemo(() => {
    const seen = new Map<string, string>();
    for (const g of garments) {
      if (g.color_main && g.color_main_hex && !seen.has(g.color_main)) {
        seen.set(g.color_main, g.color_main_hex);
      }
    }
    return [...seen.entries()].map(([value, hex]) => ({
      value,
      label: formatLabel(value),
      hex,
    }));
  }, [garments]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return garments.filter((g) => {
      if (roleFilter !== "all" && g.role !== roleFilter) return false;
      if (colorFilter !== "all" && g.color_main !== colorFilter) return false;
      if (!q) return true;
      return [
        g.name,
        g.category,
        g.color_main,
        g.fabric,
        g.pattern,
        g.notes,
        ...g.occasions,
      ]
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  }, [garments, roleFilter, colorFilter, query]);

  const readyCount = garments.filter((g) => g.current_state === "ready").length;
  const hasSamples = garments.some((g) => g.is_sample);

  return (
    <section className="stack-24" aria-labelledby="wardrobe-heading">
      <div className="screen-header" style={{ marginBottom: 0 }}>
        <div className="stack-4">
          <h1 id="wardrobe-heading" className="h-screen">
            Wardrobe
          </h1>
          <p className="text-body text-muted">
            {garments.length === 0
              ? "No items added yet."
              : `${garments.length} ${garments.length === 1 ? "item" : "items"}, ${readyCount} clean and ready.${hasSamples ? " Includes sample items." : ""}`}
          </p>
        </div>

        <div className="search-bar-wrap">
          {/* Smooth layout search expansion (no mode="wait" snap) */}
          <motion.div
            layout
            className={`search-expand-shell ${searchOpen ? "is-open" : ""}`}
            transition={{ duration: scaleDuration(BASE_DURATIONS.search, scale), ease: ENTER_EASE }}
          >
            <button
              type="button"
              className="btn btn-ghost btn-icon"
              aria-label={searchOpen ? "Close search" : "Search wardrobe"}
              onClick={() => {
                if (searchOpen) setQuery("");
                setSearchOpen((v) => !v);
              }}
            >
              {searchOpen ? <X size={18} aria-hidden="true" /> : <Search size={18} aria-hidden="true" />}
            </button>
            {searchOpen && (
              <motion.input
                ref={searchInputRef}
                id="wardrobe-search-input"
                name="wardrobe-search"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: scaleDuration(0.18, scale), ease: ENTER_EASE }}
                className="search-inline-input"
                placeholder="Search color, item, fabric"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            )}
          </motion.div>

          <ColorDial
            colors={colorOptions}
            activeColor={colorFilter}
            onChange={setColorFilter}
          />

          <div className="row-8" role="group" aria-label="Wardrobe view mode" style={{ gap: 4 }}>
            <button
              type="button"
              className={viewMode === "grid" ? "btn btn-primary btn-icon" : "btn btn-icon"}
              aria-pressed={viewMode === "grid"}
              aria-label="Grid view"
              title="Grid view"
              onClick={() => toggleViewMode("grid")}
            >
              <LayoutGrid size={18} aria-hidden="true" />
            </button>
            <button
              type="button"
              className={viewMode === "rail" ? "btn btn-primary btn-icon" : "btn btn-icon"}
              aria-pressed={viewMode === "rail"}
              aria-label="Clothing rail view"
              title="Clothing rail view"
              onClick={() => toggleViewMode("rail")}
            >
              <Shirt size={18} aria-hidden="true" />
            </button>
          </div>

          <button type="button" className="btn" onClick={onOpenBuilder}>
            Build outfit
          </button>
        </div>
      </div>

      {/* Category filter strip with true gliding pill */}
      <div className="filter-strip" role="group" aria-label="Filter wardrobe by category">
        {ROLE_FILTERS.map((f) => {
          const active = roleFilter === f.value;
          return (
            <button
              key={f.value}
              type="button"
              className="filter-tab"
              aria-pressed={active}
              onClick={() => setRoleFilter(f.value)}
            >
              {active && (
                <motion.span
                  layoutId="wardrobe-filter-pill"
                  className="filter-pill-bg"
                  transition={scaleSpring(BASE_SPRINGS.pill, scale)}
                />
              )}
              <span style={{ position: "relative", zIndex: 1 }}>{f.label}</span>
            </button>
          );
        })}
      </div>

      <SkeletonCrossfade loading={loading} skeleton={<WardrobeSkeleton count={10} />}>
        {isOffline ? (
          <StateNotice
            title="Server is offline"
            body="Start the local Wardrobe backend on port 8000, then retry loading your items."
            actionLabel="Retry"
            onAction={onRetry}
          />
        ) : error ? (
          <StateNotice
            title="Could not load wardrobe"
            body={error}
            actionLabel="Retry"
            onAction={onRetry}
          />
        ) : garments.length === 0 ? (
          <StateNotice
            title="Your wardrobe is empty"
            body="Add one top, one pair of trousers, and one pair of shoes to start getting daily outfit suggestions."
            actionLabel="Add item"
            onAction={onOpenAdd}
          />
        ) : filtered.length === 0 ? (
          <StateNotice
            title="No matching items"
            body="No garments match the current search, color, or category filter. Clear the filters to see everything again."
            actionLabel="Clear filters"
            onAction={() => {
              setQuery("");
              setRoleFilter("all");
              setColorFilter("all");
            }}
          />
        ) : viewMode === "rail" ? (
          <WardrobeRail
            garments={filtered}
            favourites={favItems}
            pickedIds={pickedIds}
            onPickItem={pickItem}
            onOpenDetails={onOpenItem}
            onToggleFavourite={toggleFavItem}
          />
        ) : (
          <div className="garment-grid">
            <AnimatePresence mode="popLayout" initial={false}>
              {filtered.map((g) => {
                const imgUrl =
                  g.image_thumb_url || g.image_processed_url || g.image_original_url;
                const altText =
                  `${formatLabel(g.color_main)} ${formatLabel(g.category)}`.trim() || g.name;
                const isReady = g.current_state === "ready";
                const isMenuOpen = menuOpenId === g.id;
                const picked = isInHand(g.id);

                return (
                  <motion.article
                    key={g.id}
                    layout
                    initial={{ opacity: 0, scale: 0.95 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.88 }}
                    transition={{
                      duration: scaleDuration(BASE_DURATIONS.delete, scale),
                      ease: ENTER_EASE,
                    }}
                    className={`garment-tile ${picked ? "is-picked" : ""}`}
                    style={
                      g.color_main_hex
                        ? ({ "--tile-tint": g.color_main_hex } as React.CSSProperties)
                        : undefined
                    }
                  >
                    <div style={{ position: "relative" }}>
                      <button
                        type="button"
                        data-garment-id={g.id}
                        aria-pressed={picked}
                        className={`garment-photo-frame garment-tile-frame-tinted ${picked ? "is-in-hand" : ""}`}
                        onClick={(e) => pickItem(g, e.currentTarget)}
                        aria-label={picked ? `Remove ${g.name} from hand` : `Pick up ${g.name}`}
                      >
                        {imgUrl ? (
                          <motion.img
                            layoutId={`garment-photo-${g.id}`}
                            src={imgUrl}
                            alt={altText}
                            width={400}
                            height={500}
                            decoding="async"
                            className={
                              g.processing_method === "original-fallback"
                                ? "photo-cover"
                                : undefined
                            }
                          />
                        ) : (
                          <span className="garment-placeholder">
                            {formatLabel(g.color_main)} {formatLabel(g.category)}
                          </span>
                        )}
                      </button>

                      <div className="tile-fav-overlay">
                        <LiquidHeartButton
                          compact
                          active={Boolean(favItems[g.id])}
                          label=""
                          onToggle={() => toggleFavItem(g.id)}
                        />
                      </div>
                    </div>

                    <div className="garment-tile-caption">
                      <div className="garment-meta-row">
                        <span className="garment-name-btn two-line">{g.name}</span>
                        <button
                          type="button"
                          className="btn btn-ghost btn-icon"
                          style={{
                            flexShrink: 0,
                            width: 36,
                            height: 36,
                            minHeight: 36,
                            marginRight: -8,
                          }}
                          aria-label={`Actions for ${g.name}`}
                          aria-expanded={isMenuOpen}
                          aria-haspopup="menu"
                          onClick={(e) => {
                            e.stopPropagation();
                            setMenuOpenId(isMenuOpen ? null : g.id);
                          }}
                        >
                          <MoreHorizontal size={18} aria-hidden="true" />
                        </button>
                      </div>

                      <div className="row-between" style={{ gap: 6 }}>
                        <button
                          type="button"
                          className="tile-details-link"
                          onClick={(e) => {
                            const r = e.currentTarget.getBoundingClientRect();
                            onOpenItem(g, { x: r.left + r.width / 2, y: r.top + r.height / 2 });
                          }}
                        >
                          Details
                        </button>
                        {picked ? (
                          <span className="text-small text-accent">In hand</span>
                        ) : !isReady ? (
                          <span className="text-small text-accent">
                            {formatLabel(g.current_state)}
                          </span>
                        ) : null}
                      </div>
                    </div>

                    <OriginMenu open={isMenuOpen} origin="top right">
                      <button
                        type="button"
                        role="menuitem"
                        className="menu-action"
                        onClick={() => {
                          setMenuOpenId(null);
                          onOpenItem(g);
                        }}
                      >
                        View item
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        className="menu-action"
                        onClick={() => {
                          setMenuOpenId(null);
                          onToggleWash(g);
                        }}
                      >
                        {isReady ? "Mark in wash" : "Mark clean"}
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        className="menu-action menu-action-destructive"
                        onClick={() => {
                          setMenuOpenId(null);
                          onDeleteItem(g);
                        }}
                      >
                        Delete item
                      </button>
                    </OriginMenu>
                  </motion.article>
                );
              })}
            </AnimatePresence>
          </div>
        )}
      </SkeletonCrossfade>
    </section>
  );
};
