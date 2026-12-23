import React, { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { MoreHorizontal, Search, X } from "lucide-react";
import type { Garment } from "../types";
import { formatLabel } from "../constants";
import { ENTER_EASE, MOVE_EASE, StateNotice, WardrobeSkeleton } from "../components/Shared";

interface Props {
  garments: Garment[];
  loading: boolean;
  error: string;
  isOffline: boolean;
  onRetry: () => void;
  onOpenItem: (g: Garment) => void;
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
  const [roleFilter, setRoleFilter] = useState("all");
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [menuOpenId, setMenuOpenId] = useState<string | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (searchOpen) {
      const id = window.setTimeout(() => searchInputRef.current?.focus(), 200);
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

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return garments.filter((g) => {
      if (roleFilter !== "all" && g.role !== roleFilter) return false;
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
  }, [garments, roleFilter, query]);

  const readyCount = garments.filter((g) => g.current_state === "ready").length;
  const sampleCount = garments.filter((g) => g.is_sample).length;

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
              : `${garments.length} ${garments.length === 1 ? "item" : "items"}, ${readyCount} clean and ready${sampleCount > 0 ? `, ${sampleCount} sample` : ""}.`}
          </p>
        </div>

        <div className="search-bar-wrap">
          <AnimatePresence initial={false} mode="wait">
            {searchOpen ? (
              <motion.form
                key="search-open"
                className="search-expand-form"
                initial={{ opacity: 0, width: 44 }}
                animate={{ opacity: 1, width: "auto" }}
                exit={{ opacity: 0, width: 44 }}
                transition={{ duration: 0.22, ease: ENTER_EASE }}
                onSubmit={(e) => e.preventDefault()}
              >
                <label htmlFor="wardrobe-search-input" className="field-label" style={{ position: "absolute", left: -9999 }}>
                  Search wardrobe
                </label>
                <input
                  id="wardrobe-search-input"
                  name="wardrobe-search"
                  ref={(el) => {
                    searchInputRef.current = el;
                    if (el && searchOpen) el.focus();
                  }}
                  autoFocus
                  className="input"
                  style={{ minWidth: 180 }}
                  placeholder="Search color, item, fabric"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
                <button
                  type="button"
                  className="btn btn-ghost btn-icon"
                  aria-label="Close search"
                  onClick={() => {
                    setQuery("");
                    setSearchOpen(false);
                  }}
                >
                  <X size={18} aria-hidden="true" />
                </button>
              </motion.form>
            ) : (
              <motion.button
                key="search-closed"
                type="button"
                className="btn btn-ghost btn-icon"
                aria-label="Search wardrobe"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.14 }}
                onClick={() => setSearchOpen(true)}
              >
                <Search size={18} aria-hidden="true" />
              </motion.button>
            )}
          </AnimatePresence>

          <button type="button" className="btn" onClick={onOpenBuilder}>
            Build outfit
          </button>
        </div>
      </div>

      {/* Category filter strip with gliding indicator */}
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
              <span>{f.label}</span>
              {active && (
                <motion.span
                  layoutId="wardrobe-filter-pill"
                  className="filter-pill-indicator"
                  transition={{ duration: 0.22, ease: MOVE_EASE }}
                />
              )}
            </button>
          );
        })}
      </div>

      {/* Loading / Offline / Error / Empty / Grid */}
      {loading ? (
        <WardrobeSkeleton count={10} />
      ) : isOffline ? (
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
          body="No garments match the current search or category filter. Clear the filters to see everything again."
          actionLabel="Clear filters"
          onAction={() => {
            setQuery("");
            setRoleFilter("all");
          }}
        />
      ) : (
        <div className="garment-grid">
          <AnimatePresence initial={false}>
            {filtered.map((g) => {
              const imgUrl =
                g.image_thumb_url || g.image_processed_url || g.image_original_url;
              const altText = `${formatLabel(g.color_main)} ${formatLabel(g.category)}`.trim() || g.name;
              const isReady = g.current_state === "ready";
              const isMenuOpen = menuOpenId === g.id;

              return (
                <motion.article
                  key={g.id}
                  layout
                  initial={{ opacity: 1 }}
                  exit={{ opacity: 0, height: 0, marginBottom: 0, overflow: "hidden" }}
                  transition={{ duration: 0.22, ease: ENTER_EASE }}
                  className="garment-tile"
                >
                  <button
                    type="button"
                    className="garment-photo-frame"
                    onClick={() => onOpenItem(g)}
                    aria-label={`Open ${g.name}`}
                  >
                    {imgUrl ? (
                      <img
                        src={imgUrl}
                        alt={altText}
                        width={400}
                        height={500}
                        decoding="async"
                        className={g.processing_method === "original-fallback" ? "photo-cover" : undefined}
                      />
                    ) : (
                      <span className="garment-placeholder">
                        {formatLabel(g.color_main)} {formatLabel(g.category)}
                      </span>
                    )}
                  </button>

                  <div className="garment-tile-caption">
                    <div className="garment-meta-row">
                      <button
                        type="button"
                        className="garment-name-btn"
                        onClick={() => onOpenItem(g)}
                      >
                        {g.name}
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-icon"
                        style={{ flexShrink: 0, width: 44, height: 44, marginTop: -10, marginRight: -10 }}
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
                    <div className="garment-sub">
                      {g.color_main_hex && (
                        <span
                          className="swatch-circle"
                          style={{ background: g.color_main_hex }}
                          aria-hidden="true"
                        />
                      )}
                      <span className={!isReady ? "text-accent" : undefined}>
                        {isReady ? "Clean" : formatLabel(g.current_state)}
                      </span>
                      {g.is_sample && <span>Sample</span>}
                    </div>
                  </div>

                  <AnimatePresence>
                    {isMenuOpen && (
                      <motion.div
                        role="menu"
                        className="menu-floating"
                        initial={{ opacity: 0, scale: 0.95 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0, scale: 0.95 }}
                        transition={{ duration: 0.16, ease: ENTER_EASE }}
                        onClick={(e) => e.stopPropagation()}
                      >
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
                      </motion.div>
                    )}
                  </AnimatePresence>
                </motion.article>
              );
            })}
          </AnimatePresence>
        </div>
      )}
    </section>
  );
};
