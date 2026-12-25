import React, { useEffect, useMemo, useRef, useState } from "react";
import { motion, useMotionValue } from "motion/react";
import { api } from "../api";
import { formatLabel } from "../constants";
import type { Garment } from "../types";
import { BASE_SPRINGS, scaleSpring, useMotionScale } from "../motion";
import { StateNotice } from "../components/Shared";
import { ProgressButton } from "../components/ActionControls";
import { OutfitMixer } from "../components/OutfitMixer";
import { useLivingTheme } from "../theme/ThemeContext";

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

const DraggableGarmentCard: React.FC<{
  g: Garment;
  inCanvas: boolean;
  canvasRef: React.RefObject<HTMLDivElement | null>;
  onToggle: () => void;
  onDragTheme: (g: Garment | null) => void;
}> = ({ g, inCanvas, canvasRef, onToggle, onDragTheme }) => {
  const scale = useMotionScale();
  const { setActiveGarment, setAmbientGarments, triggerSavedTheme } = useLivingTheme();
  const rotate = useMotionValue(0);
  const img = g.image_thumb_url || g.image_processed_url || g.image_original_url;
  const movedRef = useRef(false);

  return (
    <motion.div
      drag
      dragSnapToOrigin
      dragElastic={0.22}
      style={{ rotate }}
      whileDrag={{ scale: 1.08, zIndex: 20, boxShadow: "var(--shadow-float)" }}
      onDragStart={() => {
        movedRef.current = true;
        onDragTheme(g);
      }}
      onDrag={(_e, info) => {
        rotate.set(Math.max(-6, Math.min(6, info.velocity.x / 120)));
      }}
      onDragEnd={(_e, info) => {
        rotate.set(0);
        onDragTheme(null);
        const rect = canvasRef.current?.getBoundingClientRect();
        if (
          rect &&
          info.point.x >= rect.left &&
          info.point.x <= rect.right &&
          info.point.y >= rect.top &&
          info.point.y <= rect.bottom &&
          !inCanvas
        ) {
          onToggle();
        }
        window.setTimeout(() => {
          movedRef.current = false;
        }, 40);
      }}
      transition={scaleSpring(BASE_SPRINGS.drag, scale)}
      className="garment-tile"
    >
      <button
        type="button"
        className="garment-photo-frame"
        style={{
          outline: inCanvas ? "2px solid var(--accent)" : "none",
          outlineOffset: 2,
        }}
        onClick={() => {
          if (!movedRef.current) onToggle();
        }}
        aria-pressed={inCanvas}
        aria-label={inCanvas ? `Remove ${g.name} from outfit` : `Add ${g.name} to outfit`}
      >
        {img ? (
          <img
            src={img}
            alt={`${formatLabel(g.color_main)} ${formatLabel(g.category)}`}
            width={240}
            height={300}
            draggable={false}
          />
        ) : (
          <span className="garment-placeholder">{g.name}</span>
        )}
      </button>
      <span className="text-small garment-name-btn two-line">{g.name}</span>
      <span className="text-small text-muted">
        {inCanvas ? "Added" : g.current_state === "ready" ? "Tap or drag" : formatLabel(g.current_state)}
      </span>
    </motion.div>
  );
};

const DraggableCanvasSlot: React.FC<{
  g: Garment;
  onRemove: () => void;
}> = ({ g, onRemove }) => {
  const scale = useMotionScale();
  const { setActiveGarment, setAmbientGarments, triggerSavedTheme } = useLivingTheme();
  const rotate = useMotionValue(0);
  const img = g.image_thumb_url || g.image_processed_url || g.image_original_url;

  return (
    <motion.div
      layout
      drag
      dragSnapToOrigin
      style={{ rotate }}
      whileDrag={{ scale: 1.08, zIndex: 15, boxShadow: "var(--shadow-float)" }}
      onDrag={(_e, info) => {
        rotate.set(Math.max(-6, Math.min(6, info.velocity.x / 120)));
      }}
      onDragEnd={() => rotate.set(0)}
      transition={scaleSpring(BASE_SPRINGS.drag, scale)}
      className="builder-canvas-slot"
    >
      <div className="garment-photo-frame">
        {img ? (
          <img
            src={img}
            alt={`${formatLabel(g.color_main)} ${formatLabel(g.category)}`}
            width={300}
            height={375}
            draggable={false}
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
          onClick={onRemove}
          aria-label={`Remove ${g.name}`}
        >
          Remove
        </button>
      </div>
    </motion.div>
  );
};

export const OutfitBuilderScreen: React.FC<Props> = ({
  garments,
  isOffline,
  onBack,
  onSaved,
  notify,
}) => {
  const scale = useMotionScale();
  const { setActiveGarment, setAmbientGarments, triggerSavedTheme } = useLivingTheme();
  const [selected, setSelected] = useState<Garment[]>([]);
  const [title, setTitle] = useState("");
  const [planDate, setPlanDate] = useState("");
  const [filterRole, setFilterRole] = useState("all");
  const [savePhase, setSavePhase] = useState<"idle" | "progress" | "done">("idle");
  const [error, setError] = useState("");
  const canvasRef = useRef<HTMLDivElement>(null);

  const available = useMemo(
    () => garments.filter((g) => filterRole === "all" || g.role === filterRole),
    [garments, filterRole]
  );

  const addToCanvas = (g: Garment) => {
    setSelected((prev) => (prev.some((x) => x.id === g.id) ? prev : [...prev, g]));
    setSavePhase("idle");
  };

  useEffect(() => {
    setAmbientGarments(selected.length > 0 ? selected : null, "Mixer outfit");
    return () => setAmbientGarments(null);
  }, [selected, setAmbientGarments]);

  const removeFromCanvas = (id: string) => {
    setSelected((prev) => prev.filter((x) => x.id !== id));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selected.length === 0) {
      setError("Add at least one item to the canvas before saving.");
      return;
    }
    setSavePhase("progress");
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
      setSavePhase("done");
      triggerSavedTheme(selected, undefined, outfitTitle);
      onSaved();
      notify(planDate ? `Outfit saved and planned for ${planDate}` : "Outfit saved");
      window.setTimeout(() => setSavePhase("idle"), 1500);
    } catch (err) {
      setSavePhase("idle");
      setError(err instanceof Error ? err.message : "Could not save outfit.");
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
            Mix strips below, or tap and drag garments onto the canvas.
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
        <>
          <OutfitMixer
            garments={garments}
            onApplyCombination={(combo) => {
              setSelected(combo);
              setSavePhase("idle");
            }}
          />

          <div className="builder-layout">
            <form className="stack-16" onSubmit={handleSave}>
              <div ref={canvasRef} className="builder-canvas" aria-label="Outfit canvas" role="region">
                {selected.length === 0 ? (
                  <div style={{ gridColumn: "1 / -1", display: "flex", alignItems: "center", justifyContent: "center", minHeight: 220, textAlign: "center" }}>
                    <p className="text-body text-muted">
                      Shuffle the mixer or tap garments to add them here.
                    </p>
                  </div>
                ) : (
                  selected.map((g) => (
                    <DraggableCanvasSlot
                      key={g.id}
                      g={g}
                      onRemove={() => removeFromCanvas(g.id)}
                    />
                  ))
                )}
              </div>

              <div className="field">
                <label className="field-label" htmlFor="builder-title">Outfit name (optional)</label>
                <input
                  id="builder-title"
                  className="input"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="For example, Friday presentation"
                />
              </div>

              <div className="field">
                <label className="field-label" htmlFor="builder-date">Assign to a day (optional)</label>
                <input
                  id="builder-date"
                  type="date"
                  className="input"
                  value={planDate}
                  onChange={(e) => setPlanDate(e.target.value)}
                />
              </div>

              {error && <p className="text-small text-accent">{error}</p>}

              <div className="row-12">
                <ProgressButton
                  type="submit"
                  phase={savePhase}
                  progress={savePhase === "progress" ? 0.7 : savePhase === "done" ? 1 : 0}
                  idleLabel="Save outfit"
                  progressLabel="Saving"
                  doneLabel="Saved"
                  disabled={isOffline || selected.length === 0}
                />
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

            {/* Picker grid with true gliding layoutId pill */}
            <div className="stack-16">
              <div className="filter-strip" style={{ marginBottom: 0 }}>
                {ROLE_FILTERS.map((f) => {
                  const active = filterRole === f.value;
                  return (
                    <button
                      key={f.value}
                      type="button"
                      className="filter-tab"
                      aria-pressed={active}
                      onClick={() => setFilterRole(f.value)}
                    >
                      {active && (
                        <motion.span
                          layoutId="builder-filter-pill"
                          className="filter-pill-bg"
                          transition={scaleSpring(BASE_SPRINGS.pill, scale)}
                        />
                      )}
                      <span style={{ position: "relative", zIndex: 1 }}>{f.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="garment-grid" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(140px, 1fr))" }}>
                {available.map((g) => {
                  const inCanvas = selected.some((x) => x.id === g.id);
                  return (
                    <DraggableGarmentCard
                      key={g.id}
                      g={g}
                      inCanvas={inCanvas}
                      canvasRef={canvasRef}
                      onToggle={() => (inCanvas ? removeFromCanvas(g.id) : addToCanvas(g))}
                      onDragTheme={setActiveGarment}
                    />
                  );
                })}
              </div>
            </div>
          </div>
        </>
      )}
    </section>
  );
};
