import React, { useState } from "react";
import { Sparkles, Lock, X, RotateCcw } from "lucide-react";
import { api } from "../api";
import {
  ACTIVITY_OPTIONS,
  OCCASIONS,
  SEASONS,
  TIME_OPTIONS,
  VIBE_OPTIONS,
  WEATHER_OPTIONS,
  WEIGHT_PRESETS,
  formatLabel,
} from "../constants";
import type { Garment, OutfitContext, RecommendationResponse, RecommendedOutfit } from "../types";
import { OutfitCard } from "../components/OutfitCard";
import { GapPanel } from "../components/GapPanel";

interface Props {
  garments: Garment[];
  lockedIds: string[];
  onToggleLock: (id: string) => void;
  onClearLocks: () => void;
  onSelectGarment: (g: Garment) => void;
  onOutfitSaved: () => void;
  notify: (msg: string) => void;
}

export const OutfitStudioView: React.FC<Props> = ({
  garments,
  lockedIds,
  onToggleLock,
  onClearLocks,
  onSelectGarment,
  onOutfitSaved,
  notify,
}) => {
  const [ctx, setCtx] = useState<OutfitContext>({
    occasion: "college",
    time_of_day: "morning",
    season: "monsoon",
    weather: "rain",
    temperature_c: 27,
    indoor_ac: true,
    activity: "commute",
    formality_target: null,
    require_closed_footwear: true,
    strict_formality: true,
    vibe: "balanced",
    preferred_style: "",
    comfort_priority: "normal",
    template_preference: "auto",
    locked_garment_ids: [],
    excluded_garment_ids: [],
    max_results: 3,
    weight_preset: "wet_commute",
    include_optional_layer: true,
  });

  const [result, setResult] = useState<RecommendationResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [lastUndoId, setLastUndoId] = useState<number | null>(null);
  const [savedMap, setSavedMap] = useState<Record<string, { id: string; isFav: boolean; status: "saved" | "worn" }>>({});

  const outfitKey = (o: RecommendedOutfit) =>
    o.garments.map((g) => g.id).sort().join("|");

  const runGenerate = async (overrideLocks?: string[]) => {
    setBusy(true);
    setError("");
    const activeLocks = overrideLocks ?? lockedIds;
    try {
      const res = await api.recommend({ ...ctx, locked_garment_ids: activeLocks });
      setResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSave = async (outfit: RecommendedOutfit, isFav: boolean, status: "saved" | "worn") => {
    const key = outfitKey(outfit);
    const existing = savedMap[key];
    try {
      if (existing) {
        const updated = await api.updateOutfit(existing.id, {
          is_favourite: existing.isFav || isFav,
          status: existing.status === "worn" ? "worn" : status,
        });
        setSavedMap((prev) => ({
          ...prev,
          [key]: { id: updated.id, isFav: updated.is_favourite, status: updated.status === "worn" ? "worn" : "saved" },
        }));
        onOutfitSaved();
        notify(
          status === "worn" && existing.status !== "worn"
            ? "Updated saved outfit to worn today (no duplicate created)."
            : isFav && !existing.isFav
            ? "Added saved outfit to favourites."
            : "Outfit already saved."
        );
        return;
      }
      const created = await api.saveOutfit({
        title: outfit.title,
        template: outfit.template,
        garment_ids: outfit.garments.map((g) => g.id),
        context: result?.context as unknown as Record<string, unknown>,
        score_total: outfit.score_total,
        evidence_coverage: outfit.evidence_coverage,
        explanation: outfit.explanation as unknown as Record<string, unknown>,
        is_favourite: isFav,
        status,
      });
      setSavedMap((prev) => ({
        ...prev,
        [key]: { id: created.id, isFav: created.is_favourite, status: created.status === "worn" ? "worn" : "saved" },
      }));
      onOutfitSaved();
      notify(status === "worn" ? "Logged as worn today (rotation & cost-per-wear updated)." : isFav ? "Saved to favourites." : "Outfit saved.");
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err));
    }
  };

  const handleFeedback = async (
    outfit: RecommendedOutfit,
    type: "like" | "dislike" | "too_warm" | "too_cold"
  ) => {
    try {
      const fb = await api.sendFeedback({
        garment_ids: outfit.garments.map((g) => g.id),
        occasion: ctx.occasion,
        feedback_type: type,
        reason: `${type} in ${ctx.occasion} (${ctx.weather})`,
        context_snapshot: { ...ctx },
      });
      setLastUndoId(fb.id);
      notify(`Recorded "${formatLabel(type)}" feedback for ${ctx.occasion}.`);
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err));
    }
  };

  const handleUndo = async () => {
    if (lastUndoId == null) return;
    await api.undoFeedback(lastUndoId);
    setLastUndoId(null);
    notify("Feedback undone.");
  };

  const handleAddWishlist = async (item: {
    role_category: string;
    description: string;
    occasion: string;
    reason: string;
    priority: "low" | "optional" | "high";
  }) => {
    await api.addWishlist(item);
    notify(`Added "${item.description}" to optional wishlist.`);
  };

  const lockedObjects = lockedIds
    .map((id) => garments.find((g) => g.id === id))
    .filter((x): x is Garment => Boolean(x));

  return (
    <section>
      <div className="page-header">
        <div>
          <h1>Outfit Studio</h1>
          <p>Deterministic, explainable recommendations from your clean, ready garments — zero LLM dependency.</p>
        </div>
        {lastUndoId != null && (
          <button className="btn btn-sm" onClick={handleUndo}>
            <RotateCcw size={13} /> Undo last feedback
          </button>
        )}
      </div>

      <div className="studio-layout">
        {/* Left context panel */}
        <aside className="card studio-controls stack">
          <h2 style={{ margin: 0, fontSize: 16 }}>Context &amp; Constraints</h2>

          <div className="form-grid-2">
            <div className="field">
              <label>Occasion</label>
              <select className="select" value={ctx.occasion} onChange={(e) => setCtx({ ...ctx, occasion: e.target.value })}>
                {OCCASIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </div>
            <div className="field">
              <label>Time of day</label>
              <select className="select" value={ctx.time_of_day} onChange={(e) => setCtx({ ...ctx, time_of_day: e.target.value })}>
                {TIME_OPTIONS.map((t) => <option key={t} value={t}>{formatLabel(t)}</option>)}
              </select>
            </div>
          </div>

          <div className="form-grid-2">
            <div className="field">
              <label>Weather (manual)</label>
              <select className="select" value={ctx.weather} onChange={(e) => setCtx({ ...ctx, weather: e.target.value })}>
                {WEATHER_OPTIONS.map((w) => <option key={w.value} value={w.value}>{w.label}</option>)}
              </select>
            </div>
            <div className="field">
              <label>Temperature (°C)</label>
              <input
                className="input"
                type="number"
                min={-10}
                max={50}
                value={ctx.temperature_c}
                onChange={(e) => setCtx({ ...ctx, temperature_c: Number(e.target.value) })}
              />
            </div>
          </div>

          <div className="form-grid-2">
            <div className="field">
              <label>Season</label>
              <select className="select" value={ctx.season} onChange={(e) => setCtx({ ...ctx, season: e.target.value })}>
                {SEASONS.map((s) => <option key={s} value={s}>{formatLabel(s)}</option>)}
              </select>
            </div>
            <div className="field">
              <label>Activity</label>
              <select className="select" value={ctx.activity} onChange={(e) => setCtx({ ...ctx, activity: e.target.value })}>
                {ACTIVITY_OPTIONS.map((a) => <option key={a} value={a}>{formatLabel(a)}</option>)}
              </select>
            </div>
          </div>

          <div className="form-grid-2">
            <div className="field">
              <label>Personal vibe</label>
              <select className="select" value={ctx.vibe} onChange={(e) => setCtx({ ...ctx, vibe: e.target.value })}>
                {VIBE_OPTIONS.map((v) => <option key={v.value} value={v.value}>{v.label}</option>)}
              </select>
            </div>
            <div className="field">
              <label>Template</label>
              <select className="select" value={ctx.template_preference} onChange={(e) => setCtx({ ...ctx, template_preference: e.target.value })}>
                <option value="auto">Auto (best fit)</option>
                <option value="separates">Separates (top + bottom)</option>
                <option value="kurta_set">Kurta ensemble</option>
                <option value="one_piece">One-piece (dress/sari)</option>
                <option value="active">Active / Gym</option>
              </select>
            </div>
          </div>

          <div className="field">
            <label>Comfort priority</label>
            <select className="select" value={ctx.comfort_priority} onChange={(e) => setCtx({ ...ctx, comfort_priority: e.target.value })}>
              <option value="normal">Balanced</option>
              <option value="high">High comfort / relaxed fits</option>
            </select>
          </div>

          <div className="field">
            <label>Scoring weights preset</label>
            <select className="select" value={ctx.weight_preset} onChange={(e) => setCtx({ ...ctx, weight_preset: e.target.value })}>
              {WEIGHT_PRESETS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
            </select>
          </div>

          <div className="stack" style={{ gap: 6 }}>
            <label className="row" style={{ cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={ctx.require_closed_footwear}
                onChange={(e) => setCtx({ ...ctx, require_closed_footwear: e.target.checked })}
              />
              <span className="small">Hard rule: closed footwear required</span>
            </label>
            <label className="row" style={{ cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={ctx.strict_formality}
                onChange={(e) => setCtx({ ...ctx, strict_formality: e.target.checked })}
              />
              <span className="small">Hard rule: enforce occasion formality floor</span>
            </label>
            <label className="row" style={{ cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={ctx.indoor_ac}
                onChange={(e) => setCtx({ ...ctx, indoor_ac: e.target.checked })}
              />
              <span className="small">Spending hours in indoor AC</span>
            </label>
          </div>

          {/* Locked garments */}
          <div className="divider" style={{ margin: "4px 0" }} />
          <div className="field">
            <div className="row-between">
              <label><Lock size={12} style={{ verticalAlign: "-1px" }} /> Locked pieces ({lockedObjects.length})</label>
              {lockedObjects.length > 0 && (
                <button className="btn btn-ghost btn-sm" onClick={onClearLocks}>Clear</button>
              )}
            </div>
            {lockedObjects.length === 0 ? (
              <span className="small muted">Lock any piece from Wardrobe or a result card to keep it and swap the rest.</span>
            ) : (
              <div className="row">
                {lockedObjects.map((g) => (
                  <button
                    key={g.id}
                    className="chip active row"
                    style={{ gap: 4 }}
                    onClick={() => onToggleLock(g.id)}
                  >
                    {g.name} <X size={12} />
                  </button>
                ))}
              </div>
            )}
          </div>

          <button className="btn btn-primary" disabled={busy} onClick={() => runGenerate()}>
            <Sparkles size={15} /> {busy ? "Evaluating outfits..." : "Generate Outfits"}
          </button>
        </aside>

        {/* Right results panel */}
        <div className="stack" style={{ gap: 16 }}>
          {error && <div className="notice notice-danger">{error}</div>}

          {!result && !busy && (
            <div className="empty-state stack" style={{ alignItems: "center" }}>
              <Sparkles size={34} style={{ color: "var(--accent)" }} />
              <h2 style={{ margin: 0 }}>Ready when you are</h2>
              <p className="muted" style={{ maxWidth: 440, margin: 0 }}>
                Adjust the occasion, weather, temperature, or lock a favourite piece on the left — then click <strong>Generate Outfits</strong>. Every suggestion uses only clean, ready items in your closet.
              </p>
              <button className="btn btn-primary" onClick={() => runGenerate()}>
                Generate outfits now
              </button>
            </div>
          )}

          {result && (
            <>
              <div className="row-between small muted">
                <span>
                  Checked <strong>{result.total_candidates_checked}</strong> combinations ·{" "}
                  <strong>{result.total_feasible}</strong> passed all hard constraints · Diversity λ={result.diversity_lambda}
                </span>
                <span>{result.outfits.length} shown</span>
              </div>

              {result.outfits.map((outfit) => (
                <OutfitCard
                  key={`${outfit.rank}-${outfit.garments.map((g) => g.id).join("_")}`}
                  outfit={outfit}
                  lockedIds={lockedIds}
                  savedState={savedMap[outfitKey(outfit)]}
                  onToggleLock={onToggleLock}
                  onSave={handleSave}
                  onFeedback={handleFeedback}
                  onOpenGarment={onSelectGarment}
                />
              ))}

              {result.gap_analysis && (
                <GapPanel
                  gap={result.gap_analysis}
                  occasion={ctx.occasion}
                  onAddWishlist={handleAddWishlist}
                />
              )}

              <div className="small muted" style={{ fontStyle: "italic", padding: "0 4px" }}>
                {result.disclaimer}
              </div>
            </>
          )}
        </div>
      </div>
    </section>
  );
};
