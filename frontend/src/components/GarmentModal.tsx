import React, { useState } from "react";
import { X, RefreshCw, Trash2, Check, Sparkles } from "lucide-react";
import { api } from "../api";
import { CATEGORIES, FITS, GARMENT_STATES, OCCASIONS, PATTERNS, SEASONS, formatLabel } from "../constants";
import type { Garment, GarmentState } from "../types";

interface Props {
  garment: Garment | null; // null = manual add mode
  onClose: () => void;
  onSaved: (g: Garment) => void;
  onDeleted?: (id: string) => void;
}

export const GarmentModal: React.FC<Props> = ({ garment, onClose, onSaved, onDeleted }) => {
  const isNew = garment === null;
  const [name, setName] = useState(garment?.name || "");
  const [category, setCategory] = useState(garment?.category || "shirt");
  const [subcategory, setSubcategory] = useState(garment?.subcategory || "");
  const [colorMain, setColorMain] = useState(garment?.color_main || "");
  const [colorHex, setColorHex] = useState(garment?.color_main_hex || "");
  const [colorSecondary, setColorSecondary] = useState((garment?.color_secondary || []).join(", "));
  const [pattern, setPattern] = useState(garment?.pattern || "solid");
  const [fabric, setFabric] = useState(garment?.fabric || "");
  const [texture, setTexture] = useState(garment?.texture || "");
  const [fit, setFit] = useState(garment?.fit || "regular");
  const [silhouette, setSilhouette] = useState(garment?.silhouette || "");
  const [length, setLength] = useState(garment?.length || "");
  const [style, setStyle] = useState(garment?.style || "");
  const [formality, setFormality] = useState(garment?.formality || 2);
  const [seasons, setSeasons] = useState<string[]>(garment?.seasons || []);
  const [occasions, setOccasions] = useState<string[]>(garment?.occasions || []);
  const [tempMin, setTempMin] = useState(garment?.temp_min_c != null ? String(garment.temp_min_c) : "");
  const [tempMax, setTempMax] = useState(garment?.temp_max_c != null ? String(garment.temp_max_c) : "");
  const [isClosed, setIsClosed] = useState<string>(
    garment?.is_closed_footwear == null ? "auto" : garment.is_closed_footwear ? "true" : "false"
  );
  const [rainFriendly, setRainFriendly] = useState<string>(
    garment?.rain_friendly == null ? "unknown" : garment.rain_friendly ? "true" : "false"
  );
  const [hemClearance, setHemClearance] = useState(garment?.hem_clearance || "unknown");
  const [purchasePrice, setPurchasePrice] = useState(
    garment?.purchase_price != null ? String(garment.purchase_price) : ""
  );
  const [notes, setNotes] = useState(garment?.notes || "");
  const [stateVal, setStateVal] = useState<GarmentState>(garment?.current_state || "ready");
  const [showOriginal, setShowOriginal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const toggleItem = (list: string[], setter: (v: string[]) => void, val: string) => {
    setter(list.includes(val) ? list.filter((x) => x !== val) : [...list, val]);
  };

  const provBadge = (field: string) => {
    const p = garment?.provenance?.[field];
    if (!p) return null;
    if (p.source === "user_confirmed") {
      return <span className="badge badge-confirmed" title="Confirmed by you — survives reprocessing">Confirmed</span>;
    }
    return (
      <span className="badge badge-auto" title={`Auto-estimated (${Math.round(p.confidence * 100)}% heuristic confidence) — edit to confirm`}>
        <Sparkles size={10} /> Auto {Math.round(p.confidence * 100)}%
      </span>
    );
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError("Garment name is required.");
      return;
    }
    setBusy(true);
    setError("");
    const payload: Partial<Garment> = {
      name: name.trim(),
      category,
      subcategory: subcategory.trim(),
      color_main: colorMain.trim(),
      color_main_hex: colorHex.trim(),
      color_secondary: colorSecondary.split(",").map((s) => s.trim()).filter(Boolean),
      pattern,
      fabric: fabric.trim(),
      texture: texture.trim(),
      fit,
      silhouette: silhouette.trim(),
      length: length.trim(),
      style: style.trim(),
      formality,
      seasons,
      occasions,
      temp_min_c: tempMin ? Number(tempMin) : null,
      temp_max_c: tempMax ? Number(tempMax) : null,
      is_closed_footwear: isClosed === "auto" ? null : isClosed === "true",
      rain_friendly: rainFriendly === "unknown" ? null : rainFriendly === "true",
      hem_clearance: hemClearance,
      purchase_price: purchasePrice ? Number(purchasePrice) : null,
      notes: notes.trim(),
    };

    try {
      let saved: Garment;
      if (isNew) {
        saved = await api.createGarment(payload);
      } else {
        saved = await api.updateGarment(garment!.id, payload);
        if (stateVal !== garment!.current_state) {
          const stRes = await api.setState(garment!.id, stateVal, "Updated from garment editor");
          saved = stRes.garment;
        }
      }
      onSaved(saved);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleReprocess = async (preferOnnx: boolean) => {
    if (!garment) return;
    setBusy(true);
    setError("");
    try {
      const updated = await api.reprocessGarment(garment.id, preferOnnx);
      onSaved(updated);
      setColorMain(updated.color_main);
      setColorHex(updated.color_main_hex);
      setPattern(updated.pattern);
      setCategory(updated.category);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!garment || !onDeleted) return;
    if (!confirm(`Delete "${garment.name}" from your wardrobe?`)) return;
    setBusy(true);
    try {
      await api.deleteGarment(garment.id);
      onDeleted(garment.id);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  };

  const imgDisplay = showOriginal ? garment?.image_original_url : (garment?.image_processed_url || garment?.image_original_url);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={isNew ? "Add garment" : `Edit ${garment?.name}`}>
        <div className="modal-header">
          <div>
            <h2 style={{ margin: 0, fontSize: 18 }}>{isNew ? "Add Garment Manually" : garment?.name}</h2>
            {!isNew && (
              <div className="small muted">
                Role: {formatLabel(garment.role)} · Method: <code>{garment.processing_method}</code> · Worn {garment.wear_count}×
                {garment.cost_per_wear != null ? ` · ₹${garment.cost_per_wear}/wear` : ""}
              </div>
            )}
          </div>
          <button className="btn btn-ghost" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <form className="modal-body stack" onSubmit={handleSave}>
          {!isNew && imgDisplay && (
            <div className="card" style={{ background: "var(--surface-muted)" }}>
              <div className="row" style={{ alignItems: "flex-start", gap: 16 }}>
                <div className="checker-bg" style={{ width: 170, height: 170, borderRadius: 12, display: "grid", placeItems: "center", padding: 8, flexShrink: 0, border: "1px solid var(--border)" }}>
                  <img src={imgDisplay} alt={garment.name} style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain" }} />
                </div>
                <div className="stack" style={{ flex: 1 }}>
                  <div className="small muted">{garment.processing_note || "No processing note recorded."}</div>
                  <div className="row">
                    {garment.image_original_url && (
                      <>
                        <button type="button" className="btn btn-sm" onClick={() => setShowOriginal((v) => !v)}>
                          {showOriginal ? "View cutout PNG" : "View original upload"}
                        </button>
                        <button type="button" className="btn btn-sm" disabled={busy} onClick={() => handleReprocess(true)}>
                          <RefreshCw size={13} /> Retry ONNX cutout
                        </button>
                        <button type="button" className="btn btn-sm" disabled={busy} onClick={() => handleReprocess(false)}>
                          Try classical cutout
                        </button>
                      </>
                    )}
                  </div>
                  {garment.dominant_palette?.length > 0 && (
                    <div>
                      <div className="small muted" style={{ marginBottom: 4 }}>Extracted palette (CIELAB, approx PCCS-inspired tone):</div>
                      <div className="row">
                        {garment.dominant_palette.map((sw, i) => (
                          <button
                            type="button"
                            key={i}
                            className="btn btn-sm"
                            onClick={() => {
                              setColorMain(sw.name);
                              setColorHex(sw.hex);
                            }}
                            title="Use as main colour"
                          >
                            <span className="swatch-dot" style={{ background: sw.hex }} />
                            {sw.name} ({Math.round(sw.share * 100)}%, {sw.approx_tone})
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          <div className="form-grid-2">
            <div className="field">
              <label>Name *</label>
              <input className="input" value={name} onChange={(e) => setName(e.target.value)} required placeholder="e.g. White Cotton Shirt" />
            </div>
            <div className="field">
              <label className="row-between"><span>Category</span> {provBadge("category")}</label>
              <select className="select" value={category} onChange={(e) => setCategory(e.target.value)}>
                {CATEGORIES.map((c) => <option key={c} value={c}>{formatLabel(c)}</option>)}
              </select>
            </div>
          </div>

          <div className="form-grid-2">
            <div className="field">
              <label className="row-between"><span>Main colour</span> {provBadge("color_main")}</label>
              <div className="row" style={{ flexWrap: "nowrap" }}>
                <input className="input" value={colorMain} onChange={(e) => setColorMain(e.target.value)} placeholder="e.g. indigo, ivory, stone" />
                <input
                  type="color"
                  value={colorHex && colorHex.startsWith("#") && colorHex.length === 7 ? colorHex : "#64748b"}
                  onChange={(e) => setColorHex(e.target.value.toUpperCase())}
                  style={{ width: 42, height: 36, border: "1px solid var(--border-strong)", borderRadius: 8, padding: 2 }}
                  title="Pick exact swatch hex"
                />
              </div>
            </div>
            <div className="field">
              <label>Secondary colours (comma-separated)</label>
              <input className="input" value={colorSecondary} onChange={(e) => setColorSecondary(e.target.value)} placeholder="e.g. ivory, gold" />
            </div>
          </div>

          <div className="form-grid-2">
            <div className="field">
              <label className="row-between"><span>Pattern</span> {provBadge("pattern")}</label>
              <select className="select" value={pattern} onChange={(e) => setPattern(e.target.value)}>
                {PATTERNS.map((p) => <option key={p} value={p}>{formatLabel(p)}</option>)}
              </select>
            </div>
            <div className="field">
              <label>Fit</label>
              <select className="select" value={fit} onChange={(e) => setFit(e.target.value)}>
                {FITS.map((f) => <option key={f} value={f}>{formatLabel(f)}</option>)}
              </select>
            </div>
          </div>

          <div className="form-grid-2">
            <div className="field">
              <label>Fabric (if known)</label>
              <input className="input" value={fabric} onChange={(e) => setFabric(e.target.value)} placeholder="e.g. cotton, linen, khadi, denim" />
            </div>
            <div className="field">
              <label>Texture (if known)</label>
              <input className="input" value={texture} onChange={(e) => setTexture(e.target.value)} placeholder="e.g. crisp, draped, matte, slub" />
            </div>
          </div>

          <div className="form-grid-2">
            <div className="field">
              <label>Style</label>
              <input className="input" value={style} onChange={(e) => setStyle(e.target.value)} placeholder="e.g. smart_casual, classic, minimalist" />
            </div>
            <div className="field">
              <label>Formality (1 casual – 5 formal)</label>
              <select className="select" value={formality} onChange={(e) => setFormality(Number(e.target.value))}>
                <option value={1}>1 — Very casual / active</option>
                <option value={2}>2 — Casual / everyday</option>
                <option value={3}>3 — Smart casual / college</option>
                <option value={4}>4 — Business / festive</option>
                <option value={5}>5 — Formal / ceremony</option>
              </select>
            </div>
          </div>

          <div className="form-grid-2">
            <div className="field">
              <label>Rain / wet commute friendly?</label>
              <select className="select" value={rainFriendly} onChange={(e) => setRainFriendly(e.target.value)}>
                <option value="unknown">Unsure / neutral</option>
                <option value="true">Yes — clears spray / dries fast</option>
                <option value="false">No — avoid in heavy rain</option>
              </select>
            </div>
            <div className="field">
              <label>Availability status</label>
              <select className="select" value={stateVal} disabled={isNew} onChange={(e) => setStateVal(e.target.value as GarmentState)}>
                {GARMENT_STATES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
              </select>
            </div>
          </div>

          <div className="form-grid-2">
            <div className="field">
              <label>Hem clearance (for trousers / skirts / dresses)</label>
              <select className="select" value={hemClearance} onChange={(e) => setHemClearance(e.target.value)}>
                <option value="unknown">Unknown</option>
                <option value="ankle_clear">Ankle-clear / cropped</option>
                <option value="regular">Standard break</option>
                <option value="low">Low / wide hem (catches spray)</option>
              </select>
            </div>
            <div className="field">
              <label>Closed footwear? (for lab/interview rules)</label>
              <select className="select" value={isClosed} onChange={(e) => setIsClosed(e.target.value)}>
                <option value="auto">Auto by category / not footwear</option>
                <option value="true">Yes — closed toe</option>
                <option value="false">No — open footwear</option>
              </select>
            </div>
          </div>

          <div className="form-grid-2">
            <div className="field">
              <label>Comfort temp min (°C, optional)</label>
              <input className="input" type="number" value={tempMin} onChange={(e) => setTempMin(e.target.value)} placeholder="e.g. 16" />
            </div>
            <div className="field">
              <label>Comfort temp max (°C, optional)</label>
              <input className="input" type="number" value={tempMax} onChange={(e) => setTempMax(e.target.value)} placeholder="e.g. 36" />
            </div>
          </div>

          <div className="field">
            <label>Occasions</label>
            <div className="row">
              {OCCASIONS.map((o) => (
                <button
                  type="button"
                  key={o.value}
                  className={`chip ${occasions.includes(o.value) ? "active" : ""}`}
                  onClick={() => toggleItem(occasions, setOccasions, o.value)}
                >
                  {o.label}
                </button>
              ))}
            </div>
          </div>

          <div className="field">
            <label>Seasons</label>
            <div className="row">
              {SEASONS.map((s) => (
                <button
                  type="button"
                  key={s}
                  className={`chip ${seasons.includes(s) ? "active" : ""}`}
                  onClick={() => toggleItem(seasons, setSeasons, s)}
                >
                  {formatLabel(s)}
                </button>
              ))}
            </div>
          </div>

          <div className="form-grid-2">
            <div className="field">
              <label>Purchase price (optional, for cost-per-wear)</label>
              <input className="input" type="number" min={0} value={purchasePrice} onChange={(e) => setPurchasePrice(e.target.value)} placeholder="e.g. 1200" />
            </div>
            <div className="field">
              <label>Silhouette / Length (optional)</label>
              <div className="row" style={{ flexWrap: "nowrap" }}>
                <input className="input" value={silhouette} onChange={(e) => setSilhouette(e.target.value)} placeholder="straight / wide" />
                <input className="input" value={length} onChange={(e) => setLength(e.target.value)} placeholder="ankle / knee" />
              </div>
            </div>
          </div>

          <div className="field">
            <label>Notes (fit, movement, collar itch, care, wet-hem experience)</label>
            <textarea className="textarea" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>

          {error && <div className="notice notice-danger">{error}</div>}

          <div className="row-between">
            <div>
              {!isNew && onDeleted && (
                <button type="button" className="btn btn-danger" disabled={busy} onClick={handleDelete}>
                  <Trash2 size={14} /> Delete
                </button>
              )}
            </div>
            <div className="row">
              <button type="button" className="btn" onClick={onClose}>Cancel</button>
              <button type="submit" className="btn btn-primary" disabled={busy}>
                <Check size={14} /> {busy ? "Saving..." : isNew ? "Add to Wardrobe" : "Save & Confirm Changes"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
