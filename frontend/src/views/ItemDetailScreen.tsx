import React, { useEffect, useState } from "react";
import { motion } from "motion/react";
import { api } from "../api";
import { CATEGORIES, FITS, GARMENT_STATES, OCCASIONS, PATTERNS, formatLabel } from "../constants";
import type { Garment, GarmentState } from "../types";
import { BASE_SPRINGS, scaleSpring, useMotionScale } from "../motion";
import { CheckmarkDraw, SkeletonCrossfade, StateNotice } from "../components/Shared";
import { BottomSheet, HoldToConfirmButton, NumberOdometer, ProgressButton } from "../components/ActionControls";
import { useLivingTheme } from "../theme/ThemeContext";

interface Props {
  garmentId: string;
  onBack: () => void;
  onUpdated: (g: Garment) => void;
  onDeleted: (id: string, affectedCount: number) => void;
  onOpenPlanner: () => void;
  notify: (text: string) => void;
}

export const ItemDetailScreen: React.FC<Props> = ({
  garmentId,
  onBack,
  onUpdated,
  onDeleted,
  onOpenPlanner,
  notify,
}) => {
  const scale = useMotionScale();
  const { setActiveGarment, triggerSavedTheme } = useLivingTheme();
  const [garment, setGarment] = useState<Garment | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [showOriginal, setShowOriginal] = useState(false);
  const [editing, setEditing] = useState(false);
  const [savePhase, setSavePhase] = useState<"idle" | "progress" | "done">("idle");
  const [confirmOpen, setConfirmOpen] = useState(false);

  // Editable draft fields
  const [name, setName] = useState("");
  const [category, setCategory] = useState("shirt");
  const [colorMain, setColorMain] = useState("");
  const [pattern, setPattern] = useState("unknown");
  const [fit, setFit] = useState("unknown");
  const [fabric, setFabric] = useState("");
  const [formality, setFormality] = useState(2);
  const [occasions, setOccasions] = useState<string[]>([]);
  const [price, setPrice] = useState("");
  const [notes, setNotes] = useState("");

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    api
      .getGarment(garmentId)
      .then((g) => {
        if (cancelled) return;
        setGarment(g);
        setActiveGarment(g);
        setName(g.name);
        setCategory(g.category);
        setColorMain(g.color_main);
        setPattern(g.pattern);
        setFit(g.fit);
        setFabric(g.fabric);
        setFormality(g.formality);
        setOccasions(g.occasions);
        setPrice(g.purchase_price != null ? String(g.purchase_price) : "");
        setNotes(g.notes);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Could not load item.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
      setActiveGarment(null);
    };
  }, [garmentId, setActiveGarment]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!garment) return;
    setSavePhase("progress");
    try {
      const updated = await api.updateGarment(garment.id, {
        name: name.trim() || garment.name,
        category,
        color_main: colorMain.trim(),
        pattern,
        fit,
        fabric: fabric.trim(),
        formality,
        occasions,
        purchase_price: price ? Number(price) : null,
        notes: notes.trim(),
      });
      setGarment({ ...updated, outfits_using: garment.outfits_using });
      onUpdated(updated);
      triggerSavedTheme([updated], undefined, updated.name);
      setSavePhase("done");
      notify(`Changes saved for ${updated.name}`);
      window.setTimeout(() => {
        setSavePhase("idle");
        setEditing(false);
      }, 900);
    } catch (err) {
      setSavePhase("idle");
      notify(err instanceof Error ? err.message : "Could not save item changes.");
    }
  };

  const handleStateChange = async (next: GarmentState) => {
    if (!garment) return;
    try {
      const res = await api.setState(garment.id, next, "Updated from item detail");
      setGarment({ ...res.garment, outfits_using: garment.outfits_using });
      onUpdated(res.garment);
      notify(`${garment.name} marked ${next === "ready" ? "clean" : formatLabel(next).toLowerCase()}`);
    } catch (err) {
      notify(err instanceof Error ? err.message : "Could not update availability.");
    }
  };

  const handleRetryBg = async (preferOnnx: boolean) => {
    if (!garment) return;
    try {
      const updated = await api.reprocessGarment(garment.id, preferOnnx);
      setGarment({ ...updated, outfits_using: garment.outfits_using });
      onUpdated(updated);
      triggerSavedTheme([updated], undefined, updated.name);
      notify(`Background updated for ${updated.name}`);
    } catch (err) {
      notify(err instanceof Error ? err.message : "Could not retry background removal.");
    }
  };

  const handleConfirmDelete = async () => {
    if (!garment) return;
    try {
      const res = await api.deleteGarment(garment.id);
      setConfirmOpen(false);
      onDeleted(garment.id, res.affected_outfits?.length || 0);
    } catch (err) {
      notify(err instanceof Error ? err.message : "Could not delete item.");
    }
  };

  const skeletonNode = (
    <div className="item-detail-grid" aria-busy="true" aria-label="Loading item detail">
      <div className="skeleton-block" style={{ aspectRatio: "4 / 5", width: "100%" }} />
      <div className="stack-16">
        <div className="skeleton-line" style={{ width: "60%", height: 32 }} />
        <div className="skeleton-line" style={{ width: "40%" }} />
        <div className="skeleton-line" style={{ width: "80%" }} />
      </div>
    </div>
  );

  const displayImg = garment
    ? showOriginal
      ? garment.image_original_url
      : garment.image_processed_url || garment.image_thumb_url || garment.image_original_url
    : null;
  const outfitsUsing = garment?.outfits_using || [];

  return (
    <SkeletonCrossfade loading={loading} skeleton={skeletonNode}>
      {error || !garment ? (
        <StateNotice
          title="Item unavailable"
          body={error || "This garment could not be found."}
          actionLabel="Back to wardrobe"
          onAction={onBack}
        />
      ) : (
        <section className="stack-24" aria-labelledby="item-detail-heading">
          <div className="row-between">
            <button type="button" className="btn btn-ghost" style={{ paddingLeft: 0 }} onClick={onBack}>
              Back to wardrobe
            </button>
            {savePhase === "done" && (
              <span className="row-8 text-small">
                <CheckmarkDraw size={24} />
                <span>Saved</span>
              </span>
            )}
          </div>

          <div className="item-detail-grid">
            <div className="stack-12">
              <div className="garment-photo-frame">
                {displayImg ? (
                  <motion.img
                    layoutId={`garment-photo-${garment.id}`}
                    transition={scaleSpring(BASE_SPRINGS.carousel, scale)}
                    src={displayImg}
                    alt={`${formatLabel(garment.color_main)} ${formatLabel(garment.category)}`}
                    width={480}
                    height={600}
                  />
                ) : (
                  <span className="garment-placeholder">{garment.name}</span>
                )}
              </div>

              {garment.image_original_url && (
                <div className="row-8">
                  <button
                    type="button"
                    className="btn"
                    onClick={() => setShowOriginal((v) => !v)}
                  >
                    {showOriginal ? "Show cutout" : "Show original photo"}
                  </button>
                  <button type="button" className="btn btn-ghost" onClick={() => void handleRetryBg(true)}>
                    Retry cutout
                  </button>
                </div>
              )}
            </div>

            <div className="stack-24">
              <div className="stack-8">
                <h1 id="item-detail-heading" className="h-screen">
                  {garment.name}
                </h1>
                <p className="text-body text-muted">
                  {formatLabel(garment.category)}
                  {garment.color_main ? `, ${garment.color_main}` : ""}
                  {garment.is_sample ? ", sample item" : ""}
                </p>
                <p className="mono-id text-muted">ID {garment.id}</p>
              </div>

              <div className="stat-row">
                <div className="stack-4">
                  <span className="text-small text-muted">Times worn</span>
                  <NumberOdometer value={garment.wear_count} />
                </div>
                <div className="stack-4">
                  <span className="text-small text-muted">Cost per wear</span>
                  <NumberOdometer
                    value={garment.cost_per_wear != null ? `Rs ${garment.cost_per_wear}` : "Not set"}
                  />
                </div>
              </div>

              <div className="field" style={{ maxWidth: 260 }}>
                <label className="field-label" htmlFor="detail-state">
                  Availability
                </label>
                <select
                  id="detail-state"
                  className="select"
                  value={garment.current_state}
                  onChange={(e) => void handleStateChange(e.target.value as GarmentState)}
                >
                  {GARMENT_STATES.map((s) => (
                    <option key={s.value} value={s.value}>{s.label}</option>
                  ))}
                </select>
              </div>

              {!editing ? (
                <div className="stack-16">
                  <div className="stack-8">
                    <p className="text-body"><strong>Pattern:</strong> {formatLabel(garment.pattern)}</p>
                    <p className="text-body"><strong>Fit:</strong> {formatLabel(garment.fit)}</p>
                    <p className="text-body"><strong>Fabric:</strong> {garment.fabric || "Not recorded"}</p>
                    <p className="text-body"><strong>Formality:</strong> {garment.formality} of 5</p>
                    <p className="text-body">
                      <strong>Occasions:</strong>{" "}
                      {garment.occasions.length > 0
                        ? garment.occasions.map(formatLabel).join(", ")
                        : "Not tagged"}
                    </p>
                    {garment.notes && <p className="text-body text-muted">{garment.notes}</p>}
                  </div>

                  <div className="row-12">
                    <button type="button" className="btn btn-primary" onClick={() => setEditing(true)}>
                      Edit item
                    </button>
                    <HoldToConfirmButton
                      label={`Delete ${garment.category.replace("_", " ")}`}
                      onConfirmed={() => void handleConfirmDelete()}
                      onKeyboardOpenDialog={() => setConfirmOpen(true)}
                    />
                  </div>
                  <p className="text-small text-muted">
                    Hold the delete button to confirm, or focus it and press Enter for a dialog.
                  </p>
                </div>
              ) : (
                <form className="stack-16" onSubmit={handleSave}>
                  <div className="form-grid">
                    <div className="field">
                      <label className="field-label" htmlFor="edit-name">Name</label>
                      <input id="edit-name" className="input" value={name} onChange={(e) => setName(e.target.value)} />
                    </div>
                    <div className="field">
                      <label className="field-label" htmlFor="edit-cat">Category</label>
                      <select id="edit-cat" className="select" value={category} onChange={(e) => setCategory(e.target.value)}>
                        {CATEGORIES.map((c) => <option key={c} value={c}>{formatLabel(c)}</option>)}
                      </select>
                    </div>
                    <div className="field">
                      <label className="field-label" htmlFor="edit-col">Main color</label>
                      <input id="edit-col" className="input" value={colorMain} onChange={(e) => setColorMain(e.target.value)} />
                    </div>
                    <div className="field">
                      <label className="field-label" htmlFor="edit-pat">Pattern</label>
                      <select id="edit-pat" className="select" value={pattern} onChange={(e) => setPattern(e.target.value)}>
                        {PATTERNS.map((p) => <option key={p} value={p}>{formatLabel(p)}</option>)}
                      </select>
                    </div>
                    <div className="field">
                      <label className="field-label" htmlFor="edit-fit">Fit</label>
                      <select id="edit-fit" className="select" value={fit} onChange={(e) => setFit(e.target.value)}>
                        {FITS.map((f) => <option key={f} value={f}>{formatLabel(f)}</option>)}
                      </select>
                    </div>
                    <div className="field">
                      <label className="field-label" htmlFor="edit-fab">Fabric</label>
                      <input id="edit-fab" className="input" value={fabric} onChange={(e) => setFabric(e.target.value)} />
                    </div>
                    <div className="field">
                      <label className="field-label" htmlFor="edit-price">Purchase price</label>
                      <input id="edit-price" type="number" min={0} className="input" value={price} onChange={(e) => setPrice(e.target.value)} />
                    </div>
                    <div className="field">
                      <label className="field-label" htmlFor="edit-formality">Formality ({formality} of 5)</label>
                      <input id="edit-formality" type="range" min={1} max={5} value={formality} onChange={(e) => setFormality(Number(e.target.value))} />
                    </div>
                  </div>

                  <div className="field">
                    <span className="field-label">Occasions</span>
                    <div className="row-8">
                      {OCCASIONS.map((o) => {
                        const active = occasions.includes(o.value);
                        return (
                          <button
                            key={o.value}
                            type="button"
                            className={active ? "btn btn-primary" : "btn"}
                            aria-pressed={active}
                            onClick={() =>
                              setOccasions((prev) =>
                                prev.includes(o.value)
                                  ? prev.filter((x) => x !== o.value)
                                  : [...prev, o.value]
                              )
                            }
                          >
                            {o.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="field">
                    <label className="field-label" htmlFor="edit-notes">Notes</label>
                    <textarea id="edit-notes" className="textarea" value={notes} onChange={(e) => setNotes(e.target.value)} />
                  </div>

                  <div className="row-12">
                    <ProgressButton
                      type="submit"
                      phase={savePhase}
                      progress={savePhase === "progress" ? 0.65 : savePhase === "done" ? 1 : 0}
                      idleLabel="Save changes"
                      progressLabel="Saving"
                      doneLabel="Saved"
                    />
                    <button type="button" className="btn" onClick={() => setEditing(false)}>
                      Cancel
                    </button>
                  </div>
                </form>
              )}

              <hr className="divider" />
              <div className="stack-12">
                <h2 className="h-section">Outfits that use it</h2>
                {outfitsUsing.length === 0 ? (
                  <p className="text-body text-muted">No saved outfits include this item yet.</p>
                ) : (
                  <div className="stack-8">
                    {outfitsUsing.map((o) => (
                      <div key={o.id} className="row-between" style={{ padding: "12px 0", borderBottom: "1px solid var(--line)" }}>
                        <div className="stack-4">
                          <span className="h-sub">{o.title}</span>
                          <span className="text-small text-muted">{formatLabel(o.status)}</span>
                        </div>
                        <button type="button" className="btn" onClick={onOpenPlanner}>View outfits</button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          <BottomSheet
            open={confirmOpen}
            role="alertdialog"
            labelledBy="delete-dialog-title"
            label={`Delete ${garment.name}`}
            onClose={() => setConfirmOpen(false)}
          >
            <h2 id="delete-dialog-title" className="h-section">
              Delete {garment.name}?
            </h2>
            <p className="text-body text-muted">
              {outfitsUsing.length > 0
                ? `${outfitsUsing.length} saved ${outfitsUsing.length === 1 ? "outfit uses" : "outfits use"} this item. Those outfits will be kept and marked with a missing piece. This action cannot be undone.`
                : "This item will be removed from your wardrobe. This action cannot be undone."}
            </p>
            <div className="row-12">
              <button type="button" className="btn btn-destructive" onClick={() => void handleConfirmDelete()}>
                Delete item
              </button>
              <button type="button" className="btn" onClick={() => setConfirmOpen(false)}>
                Cancel
              </button>
            </div>
          </BottomSheet>
        </section>
      )}
    </SkeletonCrossfade>
  );
};
