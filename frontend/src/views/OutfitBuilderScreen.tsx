import React, { useMemo, useRef, useState } from "react";
import { motion } from "motion/react";
import { api } from "../api";
import { formatLabel } from "../constants";
import type { Garment } from "../types";
import { CheckmarkDraw, ENTER_EASE, StateNotice } from "../components/Shared";

interface Props {
  garments: Garment[];
  isOffline: boolean;
  onBack: () => void;
  onSaved: () => void;
  notify: (text: string) => void;
}

const ROLE_FILTERS = [
  { value: "all", label: "All" },
  { value: "top", label: "Tops" },
  { value: "bottom", label: "Bottoms" },
  { value: "layer", label: "Layers" },
  { value: "one_piece", label: "One-piece" },
  { value: "dupatta", label: "Dupattas" },
  { value: "footwear", label: "Shoes" },
];

export const OutfitBuilderScreen: React.FC<Props> = ({
  garments,
  isOffline,
  onBack,
  onSaved,
  notify,
}) => {
  const [selected, setSelected] = useState<Garment[]>([]);
  const [title, setTitle] = useState("");
  const [planDate, setPlanDate] = useState("");
  const [filterRole, setFilterRole] = useState("all");
  const [saving, setSaving] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);
  const [error, setError] = useState("");
  const [tilts, setTilts] = useState<Record<string, number>>({});
  const canvasRef = useRef<HTMLDivElement>(null);

  const available = useMemo(
    () =>
      garments.filter((g) => {
        if (filterRole !== "all" && g.role !== filterRole) return false;
        return true;
      }),
    [garments, filterRole]
  );

  const addToCanvas = (g: Garment) => {
    setSelected((prev) => {
      if (prev.some((x) => x.id === g.id)) return prev;
      return [...prev, g];
    });
    setSavedFlash(false);
  };

  const removeFromCanvas = (id: string) => {
    setSelected((prev) => prev.filter((x) => x.id !== id));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selected.length === 0) {
      setError("Add at least one item to the canvas before saving.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const outfitTitle =
        title.trim() || selected.map((g) => g.name).slice(0, 3).join(", ");
      const hasKurta = selected.some((g) => g.category === "kurta");
      const hasOnePiece = selected.some((g) => g.role === "one_piece");
      const template = hasKurta ? "kurta_set" : hasOnePiece ? "one_piece" : "separates";
      const created = await api.saveOutfit({
        title: outfitTitle,
        template,
        garment_ids: selected.map((g) => g.id),
        context: { occasion: "custom" },
        is_favourite: false,
        status: planDate ? "planned" : "saved",
      });
      if (planDate) {
        await api.upsertPlanner(planDate, { outfit_id: created.id, note: outfitTitle });
      }
      setSavedFlash(true);
      onSaved();
      notify(planDate ? `Outfit saved and planned for ${planDate}` : "Outfit saved");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save outfit.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="stack-24" aria-labelledby="builder-heading">
      <div className="screen-header" style={{ marginBottom: 0 }}>
        <div className="stack-4">
          <h1 id="builder-heading" className="h-screen">
            Outfit builder
          </h1>
          <p className="text-body text-muted">
            Tap or drag garments onto the canvas, then name and save your outfit.
          </p>
        </div>
        <button type="button" className="btn" onClick={onBack}>
          Back to wardrobe
        </button>
      </div>

      {garments.length === 0 ? (
        <StateNotice
          title="No garments available"
          body="Add items to your wardrobe first, then return here to assemble outfits."
          actionLabel="Back to wardrobe"
          onAction={onBack}
        />
      ) : (
        <div className="builder-layout">
          {/* Canvas */}
          <form className="stack-16" onSubmit={handleSave}>
            <div
              ref={canvasRef}
              className="builder-canvas"
              aria-label="Outfit canvas"
              role="region"
            >
              {selected.length === 0 ? (
                <div
                  style={{
                    gridColumn: "1 / -1",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    minHeight: 220,
                    textAlign: "center",
                  }}
                >
                  <p className="text-body text-muted">
                    Tap or drag items from your wardrobe onto this canvas.
                  </p>
                </div>
              ) : (
                selected.map((g) => {
                  const img = g.image_thumb_url || g.image_processed_url || g.image_original_url;
                  return (
                    <motion.div
                      key={g.id}
                      layout
                      drag
                      dragSnapToOrigin
                      whileDrag={{ scale: 1.04, zIndex: 10, boxShadow: "var(--shadow-float)" }}
                      onDrag={(_e, info) => {
                        const deg = Math.max(-6, Math.min(6, info.velocity.x / 180));
                        setTilts((prev) => ({ ...prev, [g.id]: deg }));
                      }}
                      onDragEnd={() => {
                        setTilts((prev) => ({ ...prev, [g.id]: 0 }));
                      }}
                      animate={{ rotate: tilts[g.id] || 0 }}
                      transition={{ duration: 0.18, ease: ENTER_EASE }}
                      className="builder-canvas-slot"
                    >
                      <div className="garment-photo-frame">
                        {img ? (
                          <img
                            src={img}
                            alt={`${formatLabel(g.color_main)} ${formatLabel(g.category)}`}
                            width={300}
                            height={375}
                          />
                        ) : (
                          <span className="garment-placeholder">{g.name}</span>
                        )}
                      </div>
                      <div className="row-between" style={{ gap: 8, flexWrap: "nowrap" }}>
                        <span className="text-small" style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {g.name}
                        </span>
                        <button
                          type="button"
                          className="btn btn-ghost"
                          style={{ flexShrink: 0, minHeight: 36, padding: "0 8px", fontSize: 13 }}
                          onClick={() => removeFromCanvas(g.id)}
                          aria-label={`Remove ${g.name}`}
                        >
                          Remove
                        </button>
                      </div>
                    </motion.div>
                  );
                })
              )}
            </div>

            <div className="field">
              <label className="field-label" htmlFor="builder-title">
                Outfit name (optional)
              </label>
              <input
                id="builder-title"
                name="outfit-title"
                className="input"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="For example, Friday presentation"
              />
            </div>

            <div className="field">
              <label className="field-label" htmlFor="builder-date">
                Assign to a day (optional)
              </label>
              <input
                id="builder-date"
                name="plan-date"
                type="date"
                className="input"
                value={planDate}
                onChange={(e) => setPlanDate(e.target.value)}
              />
            </div>

            {error && <p className="text-small text-accent">{error}</p>}

            <div className="row-12">
              <button
                type="submit"
                className="btn btn-primary"
                disabled={saving || isOffline || selected.length === 0}
              >
                {savedFlash && <CheckmarkDraw size={16} />}
                <span>{saving ? "Saving" : "Save outfit"}</span>
              </button>
              {selected.length > 0 && (
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    setSelected([]);
                    setTitle("");
                    setPlanDate("");
                  }}
                >
                  Clear canvas
                </button>
              )}
            </div>
          </form>

          {/* Picker grid */}
          <div className="stack-16">
            <div className="filter-strip" style={{ marginBottom: 0 }}>
              {ROLE_FILTERS.map((f) => (
                <button
                  key={f.value}
                  type="button"
                  className="filter-tab"
                  aria-pressed={filterRole === f.value}
                  onClick={() => setFilterRole(f.value)}
                >
                  {f.label}
                  {filterRole === f.value && <span className="filter-pill-indicator" />}
                </button>
              ))}
            </div>

            <div className="garment-grid" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(136px, 1fr))" }}>
              {available.map((g) => {
                const img = g.image_thumb_url || g.image_processed_url || g.image_original_url;
                const inCanvas = selected.some((x) => x.id === g.id);
                return (
                  <motion.div
                    key={g.id}
                    drag
                    dragSnapToOrigin
                    dragElastic={0.18}
                    whileDrag={{ scale: 1.05, zIndex: 20, boxShadow: "var(--shadow-float)" }}
                    onDrag={(_e, info) => {
                      const deg = Math.max(-6, Math.min(6, info.velocity.x / 180));
                      setTilts((prev) => ({ ...prev, [`p-${g.id}`]: deg }));
                    }}
                    onDragEnd={(_e, info) => {
                      setTilts((prev) => ({ ...prev, [`p-${g.id}`]: 0 }));
                      const rect = canvasRef.current?.getBoundingClientRect();
                      if (
                        rect &&
                        info.point.x >= rect.left &&
                        info.point.x <= rect.right &&
                        info.point.y >= rect.top &&
                        info.point.y <= rect.bottom
                      ) {
                        addToCanvas(g);
                      }
                    }}
                    animate={{ rotate: tilts[`p-${g.id}`] || 0 }}
                    className="garment-tile"
                  >
                    <button
                      type="button"
                      className="garment-photo-frame"
                      style={{
                        outline: inCanvas ? "2px solid var(--accent)" : "none",
                        outlineOffset: 2,
                      }}
                      onClick={() => (inCanvas ? removeFromCanvas(g.id) : addToCanvas(g))}
                      aria-pressed={inCanvas}
                      aria-label={inCanvas ? `Remove ${g.name} from outfit` : `Add ${g.name} to outfit`}
                    >
                      {img ? (
                        <img
                          src={img}
                          alt={`${formatLabel(g.color_main)} ${formatLabel(g.category)}`}
                          width={240}
                          height={300}
                        />
                      ) : (
                        <span className="garment-placeholder">{g.name}</span>
                      )}
                    </button>
                    <span className="text-small" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {g.name}
                    </span>
                    <span className="text-small text-muted">
                      {inCanvas ? "Added" : g.current_state === "ready" ? "Tap or drag" : formatLabel(g.current_state)}
                    </span>
                  </motion.div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
