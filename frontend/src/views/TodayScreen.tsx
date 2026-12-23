import React, { useCallback, useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { api, ApiError } from "../api";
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
import type {
  Garment,
  OutfitContext,
  RecommendationResponse,
  RecommendedOutfit,
} from "../types";
import { CheckmarkDraw, ENTER_EASE, StateNotice } from "../components/Shared";
import { LiquidHeartButton } from "../components/ActionControls";

interface Props {
  garments: Garment[];
  isOffline: boolean;
  onOpenItem: (g: Garment) => void;
  onOpenAdd: () => void;
  onOutfitChanged: () => void;
  notify: (text: string) => void;
}

function weatherSentence(ctx: OutfitContext): string {
  const wMap: Record<string, string> = {
    clear: "Dry weather",
    humid: "Humid air",
    hot: "Hot outside",
    rain: "Rain expected, take a layer or closed shoes",
    monsoon: "Heavy rain, keep hems clear and carry a layer",
    windy: "Windy conditions, bring a light outer layer",
    cold: "Cool weather, dress in warm layers",
  };
  const base = wMap[ctx.weather] || "Variable weather";
  const ac = ctx.indoor_ac ? " with air-conditioned rooms indoors" : "";
  return `${base} at ${ctx.temperature_c} degrees for ${formatLabel(ctx.occasion).toLowerCase()}${ac}.`;
}

export const TodayScreen: React.FC<Props> = ({
  garments,
  isOffline,
  onOpenItem,
  onOpenAdd,
  onOutfitChanged,
  notify,
}) => {
  const [ctx, setCtx] = useState<OutfitContext>({
    occasion: "college",
    time_of_day: "morning",
    season: "all_season",
    weather: "clear",
    temperature_c: 26,
    indoor_ac: true,
    activity: "commute",
    formality_target: null,
    require_closed_footwear: false,
    strict_formality: false,
    vibe: "balanced",
    preferred_style: "",
    comfort_priority: "normal",
    template_preference: "auto",
    locked_garment_ids: [],
    excluded_garment_ids: [],
    max_results: 4,
    weight_preset: "custom",
    include_optional_layer: true,
  });

  const [sheetOpen, setSheetOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [offlineLocal, setOfflineLocal] = useState(false);
  const [result, setResult] = useState<RecommendationResponse | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [savedIds, setSavedIds] = useState<Record<string, { id: string; isFav: boolean; status: "saved" | "worn" }>>({});

  const fetchSuggestions = useCallback(async (context: OutfitContext) => {
    setLoading(true);
    setError("");
    try {
      const res = await api.recommend(context);
      setResult(res);
      setActiveIndex(0);
      setOfflineLocal(false);
    } catch (err) {
      if (err instanceof ApiError && err.isOffline) {
        setOfflineLocal(true);
        setError(err.message);
      } else {
        setError(err instanceof Error ? err.message : "Could not load outfit suggestions.");
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchSuggestions(ctx);
  }, [fetchSuggestions]); // eslint-disable-line react-hooks/exhaustive-deps

  const outfits = result?.outfits || [];
  const activeOutfit = outfits[activeIndex] || null;
  const comboKey = (o: RecommendedOutfit) => o.garments.map((g) => g.id).sort().join("|");

  const saveOrWear = async (
    outfit: RecommendedOutfit,
    opts: { isFav?: boolean; status?: "saved" | "worn" }
  ) => {
    const key = comboKey(outfit);
    const existing = savedIds[key];
    try {
      if (existing) {
        const nextFav = opts.isFav !== undefined ? opts.isFav : existing.isFav;
        const nextStatus = existing.status === "worn" ? "worn" : opts.status || existing.status;
        const upd = await api.updateOutfit(existing.id, {
          is_favourite: nextFav,
          status: nextStatus,
        });
        setSavedIds((prev) => ({
          ...prev,
          [key]: { id: upd.id, isFav: upd.is_favourite, status: upd.status === "worn" ? "worn" : "saved" },
        }));
        onOutfitChanged();
        if (opts.status === "worn" && existing.status !== "worn") {
          notify("Outfit logged as worn today");
        } else if (opts.isFav !== undefined) {
          notify(opts.isFav ? "Outfit favourited" : "Removed from favourites");
        } else {
          notify("Outfit already saved");
        }
        return;
      }

      const created = await api.saveOutfit({
        title: outfit.title,
        template: outfit.template,
        garment_ids: outfit.garments.map((g) => g.id),
        context: (result?.context || ctx) as unknown as Record<string, unknown>,
        score_total: outfit.score_total,
        evidence_coverage: outfit.evidence_coverage,
        explanation: outfit.explanation as unknown as Record<string, unknown>,
        is_favourite: Boolean(opts.isFav),
        status: opts.status || "saved",
      });
      setSavedIds((prev) => ({
        ...prev,
        [key]: { id: created.id, isFav: created.is_favourite, status: created.status === "worn" ? "worn" : "saved" },
      }));
      onOutfitChanged();
      notify(opts.status === "worn" ? "Outfit logged as worn today" : opts.isFav ? "Outfit favourited" : "Outfit saved");
    } catch (err) {
      notify(err instanceof Error ? err.message : "Could not save outfit.");
    }
  };

  const handleCarouselKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowRight") {
      e.preventDefault();
      setActiveIndex((i) => Math.min(outfits.length - 1, i + 1));
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      setActiveIndex((i) => Math.max(0, i - 1));
    }
  };

  const activeSaved = activeOutfit ? savedIds[comboKey(activeOutfit)] : undefined;
  const offline = isOffline || offlineLocal;

  return (
    <section className="stack-32" aria-labelledby="today-heading">
      <div className="screen-header" style={{ marginBottom: 0 }}>
        <div className="stack-8">
          <h1 id="today-heading" className="h-screen">
            Today
          </h1>
          <p className="text-lead text-muted" style={{ maxWidth: 620 }}>
            {weatherSentence(ctx)}
          </p>
        </div>
        <button type="button" className="btn" onClick={() => setSheetOpen(true)}>
          Change details
        </button>
      </div>

      {loading ? (
        <div className="today-hero" aria-busy="true" aria-label="Loading outfit suggestions">
          <div className="stack-16">
            <div className="skeleton-line" style={{ width: "68%", height: 28 }} />
            <div className="skeleton-line" style={{ width: "90%" }} />
            <div className="skeleton-line" style={{ width: "52%" }} />
          </div>
          <div className="skeleton-block" style={{ aspectRatio: "4 / 5", width: "100%" }} />
        </div>
      ) : offline ? (
        <StateNotice
          title="Server is offline"
          body="Start the local Wardrobe backend on port 8000, then retry generating suggestions."
          actionLabel="Retry"
          onAction={() => void fetchSuggestions(ctx)}
        />
      ) : error ? (
        <StateNotice
          title="Could not build suggestions"
          body={error}
          actionLabel="Retry"
          onAction={() => void fetchSuggestions(ctx)}
        />
      ) : !activeOutfit ? (
        <StateNotice
          title={result?.gap_analysis?.status === "temporary_unavailable" ? "Items are unavailable right now" : "No complete outfit ready"}
          body={
            result?.gap_analysis?.summary ||
            "Add at least one top, one bottom, and one pair of shoes, or relax your filters inside Change details."
          }
          actionLabel={garments.length === 0 ? "Add item" : "Change details"}
          onAction={garments.length === 0 ? onOpenAdd : () => setSheetOpen(true)}
        />
      ) : (
        <>
          {/* Large editorial primary recommendation */}
          <div className="today-hero">
            <div className="stack-24">
              <div className="stack-12">
                <h2 className="h-section">{activeOutfit.title}</h2>
                <p className="text-body">
                  {activeOutfit.explanation.summary.replace(/\s*Trade-off:.*$/i, "")}
                </p>
                {activeOutfit.compromises.length > 0 && (
                  <p className="text-small text-accent">
                    Trade-off: {activeOutfit.compromises.join(" ")}
                  </p>
                )}
              </div>

              {/* Small garment thumbnails */}
              <div className="today-thumb-strip" aria-label="Items in this outfit">
                {activeOutfit.garments.map((g) => {
                  const img = g.image_thumb_url || g.image_processed_url || g.image_original_url;
                  return (
                    <button
                      key={g.id}
                      type="button"
                      className="garment-photo-frame"
                      aria-label={`Inspect ${g.name}`}
                      onClick={() => onOpenItem(g)}
                    >
                      {img ? (
                        <img
                          src={img}
                          alt={`${formatLabel(g.color_main)} ${formatLabel(g.category)}`}
                          width={160}
                          height={200}
                        />
                      ) : (
                        <span className="garment-placeholder">{g.name}</span>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* One primary button per view ("Wear this") + Save + Liquid heart */}
              <div className="row-12">
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={activeSaved?.status === "worn"}
                  onClick={() => void saveOrWear(activeOutfit, { status: "worn" })}
                >
                  {activeSaved?.status === "worn" && <CheckmarkDraw size={16} />}
                  <span>{activeSaved?.status === "worn" ? "Worn today" : "Wear this"}</span>
                </button>
                <button
                  type="button"
                  className="btn"
                  disabled={Boolean(activeSaved)}
                  onClick={() => void saveOrWear(activeOutfit, { status: "saved" })}
                >
                  {activeSaved && <CheckmarkDraw size={16} />}
                  <span>{activeSaved ? "Saved" : "Save outfit"}</span>
                </button>
                <LiquidHeartButton
                  active={Boolean(activeSaved?.isFav)}
                  onToggle={() =>
                    void saveOrWear(activeOutfit, { isFav: !activeSaved?.isFav })
                  }
                />
              </div>

              {/* Collapsible Details panel (score & evidence hidden by default) */}
              <div className="details-panel">
                <button
                  type="button"
                  className="btn btn-ghost"
                  style={{ paddingLeft: 0 }}
                  aria-expanded={detailsOpen}
                  onClick={() => setDetailsOpen((v) => !v)}
                >
                  {detailsOpen ? "Hide details" : "Details"}
                </button>

                <AnimatePresence initial={false}>
                  {detailsOpen && (
                    <motion.div
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: 0.2, ease: ENTER_EASE }}
                      className="stack-16"
                      style={{ marginTop: 12 }}
                    >
                      <p className="text-small text-muted">
                        Outfit score: <span className="tabular-num">{activeOutfit.score_total.toFixed(1)}</span> of 100,
                        evidence coverage: <span className="tabular-num">{Math.round(activeOutfit.evidence_coverage * 100)}%</span>
                      </p>

                      <div className="stack-8">
                        {Object.entries(activeOutfit.score_breakdown).map(([k, v]) => (
                          <div key={k} className="score-row">
                            <span className="text-muted">{formatLabel(k)}</span>
                            <div className="score-track">
                              <div
                                className="score-fill"
                                style={{ width: `${Math.round(v.adjusted * 100)}%` }}
                              />
                            </div>
                            <span className="tabular-num" style={{ textAlign: "right" }}>
                              {v.points.toFixed(1)} / {v.weight.toFixed(0)}
                            </span>
                          </div>
                        ))}
                      </div>

                      {activeOutfit.explanation.colour.palette_shares?.length > 0 && (
                        <div className="stack-8">
                          <div className="palette-strip">
                            {activeOutfit.explanation.colour.palette_shares.map((s, i) => (
                              <div
                                key={i}
                                style={{ width: `${Math.max(4, s.share * 100)}%`, background: s.hex }}
                                title={`${s.name} (${Math.round(s.share * 100)}%)`}
                              />
                            ))}
                          </div>
                          <p className="text-small text-muted">
                            {activeOutfit.explanation.colour.explanation}
                          </p>
                        </div>
                      )}

                      <p className="text-small text-muted">
                        {result?.disclaimer}
                      </p>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>

            {/* Large 4:5 outfit photo composition (editorial 1+2 balance when 3 pieces) */}
            <div
              className={`today-composition ${activeOutfit.garments.length === 3 ? "count-3" : activeOutfit.garments.length === 1 ? "count-1" : ""}`}
            >
              {activeOutfit.garments.slice(0, 4).map((g, idx) => {
                const img = g.image_processed_url || g.image_thumb_url || g.image_original_url;
                return (
                  <button
                    key={g.id}
                    type="button"
                    className={`garment-photo-frame ${activeOutfit.garments.length === 3 && idx === 0 ? "hero-span-row" : ""}`}
                    onClick={() => onOpenItem(g)}
                    aria-label={`Open ${g.name}`}
                  >
                    {img ? (
                      <img
                        src={img}
                        alt={`${formatLabel(g.color_main)} ${formatLabel(g.category)}`}
                        width={400}
                        height={500}
                      />
                    ) : (
                      <span className="garment-placeholder">{g.name}</span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Alternatives carousel with depth & arrow-key support */}
          {outfits.length > 1 && (
            <>
              <hr className="divider" />
              <div className="stack-16">
                <div className="row-between">
                  <h2 className="h-section">Alternatives</h2>
                  <div className="row-8">
                    <button
                      type="button"
                      className="btn"
                      disabled={activeIndex === 0}
                      onClick={() => setActiveIndex((i) => Math.max(0, i - 1))}
                    >
                      Previous
                    </button>
                    <button
                      type="button"
                      className="btn"
                      disabled={activeIndex >= outfits.length - 1}
                      onClick={() => setActiveIndex((i) => Math.min(outfits.length - 1, i + 1))}
                    >
                      Next
                    </button>
                  </div>
                </div>

                <div
                  className="today-carousel"
                  role="region"
                  aria-label="Alternative outfit suggestions"
                  tabIndex={0}
                  onKeyDown={handleCarouselKey}
                >
                  {outfits.map((alt, idx) => {
                    const isSelected = idx === activeIndex;
                    return (
                      <motion.button
                        key={`${alt.rank}-${comboKey(alt)}`}
                        type="button"
                        className="carousel-slide"
                        aria-pressed={isSelected}
                        animate={{
                          scale: isSelected ? 1 : 0.95,
                          opacity: isSelected ? 1 : 0.68,
                        }}
                        transition={{ duration: 0.24, ease: ENTER_EASE }}
                        onClick={() => setActiveIndex(idx)}
                      >
                        <div className="carousel-mini-grid">
                          {alt.garments.slice(0, 4).map((g) => {
                            const img = g.image_thumb_url || g.image_processed_url;
                            return img ? (
                              <img
                                key={g.id}
                                src={img}
                                alt={`${formatLabel(g.color_main)} ${formatLabel(g.category)}`}
                                width={200}
                                height={250}
                              />
                            ) : (
                              <span key={g.id} className="garment-placeholder">
                                {formatLabel(g.category)}
                              </span>
                            );
                          })}
                        </div>
                        <div className="stack-4">
                          <span className="h-sub" style={{ color: isSelected ? "var(--ink)" : "var(--muted)" }}>
                            {alt.title}
                          </span>
                          <span className="text-small text-muted">
                            {isSelected
                              ? "Showing above"
                              : (() => {
                                  const firstIds = new Set(outfits[0]?.garments.map((g) => g.id) || []);
                                  const swaps = alt.garments
                                    .filter((g) => !firstIds.has(g.id))
                                    .map((g) => g.name);
                                  return swaps.length > 0
                                    ? `Swaps in ${swaps.slice(0, 2).join(", ")}`
                                    : formatLabel(alt.template);
                                })()}
                          </span>
                        </div>
                      </motion.button>
                    );
                  })}
                </div>
              </div>
            </>
          )}
        </>
      )}

      {/* Honest missing/unavailable section (no buy prompts) */}
      {result?.gap_analysis && (
        <>
          <hr className="divider" />
          <div className="stack-8">
            <h2 className="h-section">Missing or unavailable</h2>
            <p className="text-body text-muted">{result.gap_analysis.summary}</p>
            {result.gap_analysis.temporary_blockers.map((msg, i) => (
              <p key={i} className="text-small text-accent">{msg}</p>
            ))}
          </div>
        </>
      )}

      {/* Change details bottom sheet */}
      <AnimatePresence>
        {sheetOpen && (
          <motion.div
            className="sheet-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2, ease: ENTER_EASE }}
            onClick={() => setSheetOpen(false)}
          >
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-label="Change day details"
              className="sheet-panel stack-16"
              initial={{ opacity: 0, y: 24, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 20, scale: 0.98 }}
              transition={{ duration: 0.28, ease: ENTER_EASE }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="row-between">
                <h2 className="h-section">Change details</h2>
                <button type="button" className="btn btn-ghost" onClick={() => setSheetOpen(false)}>
                  Close
                </button>
              </div>

              <div className="form-grid">
                <div className="field">
                  <label className="field-label" htmlFor="today-occasion">Occasion</label>
                  <select
                    id="today-occasion"
                    name="occasion"
                    className="select"
                    value={ctx.occasion}
                    onChange={(e) => setCtx({ ...ctx, occasion: e.target.value })}
                  >
                    {OCCASIONS.map((o) => (
                      <option key={o.value} value={o.value}>{o.label}</option>
                    ))}
                  </select>
                </div>

                <div className="field">
                  <label className="field-label" htmlFor="today-weather">Weather</label>
                  <select
                    id="today-weather"
                    name="weather"
                    className="select"
                    value={ctx.weather}
                    onChange={(e) => setCtx({ ...ctx, weather: e.target.value })}
                  >
                    {WEATHER_OPTIONS.map((w) => (
                      <option key={w.value} value={w.value}>{w.label}</option>
                    ))}
                  </select>
                </div>

                <div className="field">
                  <label className="field-label" htmlFor="today-temp">Temperature (C)</label>
                  <input
                    id="today-temp"
                    name="temperature_c"
                    type="number"
                    className="input"
                    value={ctx.temperature_c}
                    onChange={(e) => setCtx({ ...ctx, temperature_c: Number(e.target.value) })}
                  />
                </div>

                <div className="field">
                  <label className="field-label" htmlFor="today-time">Time of day</label>
                  <select
                    id="today-time"
                    name="time_of_day"
                    className="select"
                    value={ctx.time_of_day}
                    onChange={(e) => setCtx({ ...ctx, time_of_day: e.target.value })}
                  >
                    {TIME_OPTIONS.map((t) => (
                      <option key={t} value={t}>{formatLabel(t)}</option>
                    ))}
                  </select>
                </div>

                <div className="field">
                  <label className="field-label" htmlFor="today-season">Season</label>
                  <select
                    id="today-season"
                    name="season"
                    className="select"
                    value={ctx.season}
                    onChange={(e) => setCtx({ ...ctx, season: e.target.value })}
                  >
                    {SEASONS.map((s) => (
                      <option key={s} value={s}>{formatLabel(s)}</option>
                    ))}
                  </select>
                </div>

                <div className="field">
                  <label className="field-label" htmlFor="today-activity">Activity</label>
                  <select
                    id="today-activity"
                    name="activity"
                    className="select"
                    value={ctx.activity}
                    onChange={(e) => setCtx({ ...ctx, activity: e.target.value })}
                  >
                    {ACTIVITY_OPTIONS.map((a) => (
                      <option key={a} value={a}>{formatLabel(a)}</option>
                    ))}
                  </select>
                </div>

                <div className="field">
                  <label className="field-label" htmlFor="today-vibe">Mood</label>
                  <select
                    id="today-vibe"
                    name="vibe"
                    className="select"
                    value={ctx.vibe}
                    onChange={(e) => setCtx({ ...ctx, vibe: e.target.value })}
                  >
                    {VIBE_OPTIONS.map((v) => (
                      <option key={v.value} value={v.value}>{v.label}</option>
                    ))}
                  </select>
                </div>

                <div className="field">
                  <label className="field-label" htmlFor="today-preset">Weight preset</label>
                  <select
                    id="today-preset"
                    name="weight_preset"
                    className="select"
                    value={ctx.weight_preset}
                    onChange={(e) => setCtx({ ...ctx, weight_preset: e.target.value })}
                  >
                    {WEIGHT_PRESETS.map((p) => (
                      <option key={p.value} value={p.value}>{p.label}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="stack-8">
                <label className="checkbox-row" style={{ borderBottom: "none", padding: "4px 0" }}>
                  <input
                    id="today-ac"
                    type="checkbox"
                    checked={ctx.indoor_ac}
                    onChange={(e) => setCtx({ ...ctx, indoor_ac: e.target.checked })}
                  />
                  <span>Air-conditioned room indoors</span>
                </label>
                <label className="checkbox-row" style={{ borderBottom: "none", padding: "4px 0" }}>
                  <input
                    id="today-closed"
                    type="checkbox"
                    checked={ctx.require_closed_footwear}
                    onChange={(e) => setCtx({ ...ctx, require_closed_footwear: e.target.checked })}
                  />
                  <span>Require closed footwear</span>
                </label>
                <label className="checkbox-row" style={{ borderBottom: "none", padding: "4px 0" }}>
                  <input
                    id="today-strict"
                    type="checkbox"
                    checked={ctx.strict_formality}
                    onChange={(e) => setCtx({ ...ctx, strict_formality: e.target.checked })}
                  />
                  <span>Enforce occasion formality floor</span>
                </label>
              </div>

              <div className="row-12">
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => {
                    setSheetOpen(false);
                    void fetchSuggestions(ctx);
                  }}
                >
                  Update suggestions
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
};
