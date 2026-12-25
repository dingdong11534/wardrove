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
  WardrobeInsights,
} from "../types";
import {
  BASE_DURATIONS,
  BASE_SPRINGS,
  ENTER_EASE,
  scaleDuration,
  scaleSpring,
  useMotionScale,
} from "../motion";
import { CheckmarkDraw, SkeletonCrossfade, StateNotice } from "../components/Shared";
import { BottomSheet, LiquidHeartButton, PressButton } from "../components/ActionControls";
import { FlatLayHero } from "../components/FlatLayHero";
import { useLivingTheme } from "../theme/ThemeContext";

interface Props {
  garments: Garment[];
  isOffline: boolean;
  onOpenItem: (g: Garment) => void;
  onOpenAdd: () => void;
  onOpenBuilder?: () => void;
  onOpenStylist?: () => void;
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
  const ac = ctx.indoor_ac ? " with cooled rooms indoors" : "";
  return `${base} at ${ctx.temperature_c} degrees for ${formatLabel(ctx.occasion).toLowerCase()}${ac}.`;
}

/** Trim formality numbers, ΔE, and hue degree strings out of main plain-word explanation. */
function plainSummary(raw: string): string {
  const cleaned = raw
    .replace(/\s*Trade-off:.*$/i, "")
    .replace(/\([^)]*(?:deg|°|ΔE|formality|\d+\s*\/\s*5)[^)]*\)/gi, "")
    .replace(/\s+([.,;!?])/g, "$1")
    .replace(/\s{2,}/g, " ")
    .trim();
  const sentences = cleaned.split(/(?<=[.!?])\s+/).slice(0, 2);
  return sentences.join(" ");
}

export const TodayScreen: React.FC<Props> = ({
  garments,
  isOffline,
  onOpenItem,
  onOpenAdd,
  onOpenBuilder,
  onOpenStylist,
  onOutfitChanged,
  notify,
}) => {
  const scale = useMotionScale();
  const { setAmbientGarments, triggerSavedTheme } = useLivingTheme();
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
  const [swappedPieces, setSwappedPieces] = useState<Record<string, Garment[]>>({});
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [savedIds, setSavedIds] = useState<Record<string, { id: string; isFav: boolean; status: "saved" | "worn" }>>({});
  const [insights, setInsights] = useState<WardrobeInsights | null>(null);
  const [notForMeOpen, setNotForMeOpen] = useState(false);
  const [versusOpen, setVersusOpen] = useState(false);
  const [versusIdx, setVersusIdx] = useState<[number, number]>([0, 1]);

  useEffect(() => {
    api.wardrobeInsights().then(setInsights).catch(() => setInsights(null));
  }, [garments.length]);

  const fetchSuggestions = useCallback(async (context: OutfitContext) => {
    setLoading(true);
    setError("");
    try {
      const res = await api.recommend(context);
      setResult(res);
      setActiveIndex(0);
      setSwappedPieces({});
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
  const rawActive = outfits[activeIndex] || null;
  const comboKey = (o: RecommendedOutfit) => o.garments.map((g) => g.id).sort().join("|");
  const activeKey = rawActive ? comboKey(rawActive) : "";
  const activeGarments = rawActive ? swappedPieces[activeKey] || rawActive.garments : [];

  // Drive Priority-3 ambient living theme from Today / carousel outfit (150ms debounced in context)
  useEffect(() => {
    if (activeGarments.length > 0 && rawActive) {
      setAmbientGarments(activeGarments, rawActive.title);
    }
    return () => setAmbientGarments(null);
  }, [activeKey, rawActive?.title]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleSwapPiece = (oldId: string, replacement: Garment) => {
    if (!rawActive) return;
    const nextPieces = activeGarments.map((g) => (g.id === oldId ? replacement : g));
    setSwappedPieces((prev) => ({ ...prev, [activeKey]: nextPieces }));
    notify(`Swapped in ${replacement.name}`);
  };

  const saveOrWear = async (
    outfit: RecommendedOutfit,
    opts: { isFav?: boolean; status?: "saved" | "worn" },
    origin?: { x: number; y: number }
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
        garment_ids: activeGarments.map((g) => g.id),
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
      triggerSavedTheme(activeGarments, origin, outfit.title);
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

  const activeSaved = rawActive ? savedIds[activeKey] : undefined;
  const offline = isOffline || offlineLocal;

  const skeletonNode = (
    <div className="today-hero" aria-busy="true" aria-label="Loading outfit suggestions">
      <div className="skeleton-block" style={{ aspectRatio: "4 / 4.2", width: "100%", borderRadius: 16 }} />
      <div className="stack-16">
        <div className="skeleton-line" style={{ width: "68%", height: 28 }} />
        <div className="skeleton-line" style={{ width: "90%" }} />
        <div className="skeleton-line" style={{ width: "52%" }} />
      </div>
    </div>
  );

  return (
    <section className="stack-24" aria-labelledby="today-heading">
      <div className="screen-header" style={{ marginBottom: 0 }}>
        <div className="stack-4">
          <h1 id="today-heading" className="h-screen">
            Today
          </h1>
          <p className="text-body text-muted" style={{ maxWidth: 620 }}>
            {weatherSentence(ctx)}
          </p>
        </div>
        <button type="button" className="btn" onClick={() => setSheetOpen(true)}>
          Change details
        </button>
      </div>

      {/* Decision Hub entryways */}
      <div className="decision-entries" role="group" aria-label="Ways to decide what to wear">
        <button type="button" className="decision-entry glass-surface" onClick={() => setSheetOpen(true)}>
          <span className="h-sub">By occasion or weather</span>
          <span className="text-small text-muted">{formatLabel(ctx.occasion)}, {ctx.temperature_c}°C</span>
        </button>
        <button
          type="button"
          className="decision-entry glass-surface"
          disabled={outfits.length < 2}
          onClick={() => { setVersusIdx([0, 1]); setVersusOpen(true); }}
        >
          <span className="h-sub">This or that</span>
          <span className="text-small text-muted">Pick between two looks</span>
        </button>
        <button
          type="button"
          className="decision-entry glass-surface"
          onClick={() => {
            if (outfits.length > 1) {
              setActiveIndex((i) => (i + 1) % outfits.length);
              notify("Shuffled to another look");
            } else {
              void fetchSuggestions(ctx);
            }
          }}
        >
          <span className="h-sub">Shuffle with locks</span>
          <span className="text-small text-muted">{ctx.locked_garment_ids.length} pieces locked</span>
        </button>
        <button type="button" className="decision-entry glass-surface" onClick={() => onOpenBuilder?.()}>
          <span className="h-sub">Build in my hand</span>
          <span className="text-small text-muted">Mix pieces and get a rating</span>
        </button>
        <button type="button" className="decision-entry glass-surface" onClick={() => onOpenStylist?.()}>
          <span className="h-sub">Ask the stylist</span>
          <span className="text-small text-muted">Chat by mood or plan</span>
        </button>
      </div>

      <SkeletonCrossfade loading={loading} skeleton={skeletonNode}>
        {offline ? (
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
        ) : !rawActive ? (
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
          <div className="stack-32">
            {/* Hero flat lay FIRST so it sits cleanly above the fold on 390px phone */}
            <div className="today-hero">
              <FlatLayHero
                outfitKey={activeKey}
                garments={activeGarments}
                allGarments={garments}
                onSwapPiece={handleSwapPiece}
                onInspectItem={onOpenItem}
              />

              <div className="stack-24">
                <div className="stack-12">
                  <h2 className="h-section">{rawActive.title}</h2>
                  <p className="text-lead">{plainSummary(rawActive.explanation.summary)}</p>
                  <p className="text-small text-muted">
                    Nudge a piece to see it spring back, or tap it to swap.
                  </p>
                  {rawActive.compromises.length > 0 && (
                    <p className="text-small text-accent">
                      Trade-off: {rawActive.compromises.join(" ")}
                    </p>
                  )}
                </div>

                {/* One primary button per view ("Wear this") + Save + Liquid heart */}
                <div className="row-12">
                  <PressButton
                    type="button"
                    variant="primary"
                    disabled={activeSaved?.status === "worn"}
                    onClick={(e) => {
                      const r = e.currentTarget.getBoundingClientRect();
                      void saveOrWear(
                        rawActive,
                        { status: "worn" },
                        { x: r.left + r.width / 2, y: r.top + r.height / 2 }
                      );
                    }}
                  >
                    {activeSaved?.status === "worn" && <CheckmarkDraw size={24} />}
                    <span>{activeSaved?.status === "worn" ? "Worn today" : "Wear this"}</span>
                  </PressButton>
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.96 }}
                    className="btn"
                    disabled={Boolean(activeSaved)}
                    onClick={(e) => {
                      const r = e.currentTarget.getBoundingClientRect();
                      void saveOrWear(
                        rawActive,
                        { status: "saved" },
                        { x: r.left + r.width / 2, y: r.top + r.height / 2 }
                      );
                    }}
                  >
                    {activeSaved && <CheckmarkDraw size={24} />}
                    <span>{activeSaved ? "Saved" : "Save outfit"}</span>
                  </motion.button>
                  <LiquidHeartButton
                    active={Boolean(activeSaved?.isFav)}
                    onToggle={() =>
                      void saveOrWear(rawActive, { isFav: !activeSaved?.isFav })
                    }
                  />
                  <button type="button" className="btn btn-ghost" onClick={() => setNotForMeOpen(true)}>
                    Not for me
                  </button>
                </div>

                {notForMeOpen && (
                  <div className="diary-card glass-surface stack-8">
                    <span className="text-small" style={{ fontWeight: 500 }}>Why skip this outfit?</span>
                    <div className="row-8">
                      {(["too_warm", "too_cold", "uncomfortable", "dislike"] as const).map((reason) => (
                        <button
                          key={reason}
                          type="button"
                          className="btn"
                          style={{ minHeight: 34, fontSize: 13 }}
                          onClick={() => {
                            void api.sendFeedback({
                              garment_ids: activeGarments.map((g) => g.id),
                              occasion: ctx.occasion,
                              feedback_type: reason,
                              reason: formatLabel(reason),
                            }).then(() => {
                              setNotForMeOpen(false);
                              notify("Feedback saved — future suggestions will adjust");
                              if (outfits.length > 1) setActiveIndex((i) => (i + 1) % outfits.length);
                            });
                          }}
                        >
                          {reason === "too_warm" ? "Too warm" : reason === "too_cold" ? "Too cold" : reason === "uncomfortable" ? "Uncomfortable" : "Not my style"}
                        </button>
                      ))}
                      <button type="button" className="btn btn-ghost" style={{ minHeight: 34, fontSize: 13 }} onClick={() => setNotForMeOpen(false)}>
                        Cancel
                      </button>
                    </div>
                  </div>
                )}

                {versusOpen && outfits[versusIdx[0]] && outfits[versusIdx[1]] && (
                  <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="This or that outfit picker">
                    <div className="diary-card stack-16" style={{ maxWidth: 680, width: "92%", background: "var(--bg)" }}>
                      <div className="row-between">
                        <h2 className="h-section">This or that</h2>
                        <button type="button" className="btn btn-ghost" onClick={() => setVersusOpen(false)}>Close</button>
                      </div>
                      <div className="two-col">
                        {versusIdx.map((oIdx) => {
                          const candidate = outfits[oIdx];
                          return (
                            <button
                              key={oIdx}
                              type="button"
                              className="diary-card glass-surface stack-8"
                              style={{ textAlign: "left" }}
                              onClick={() => {
                                const nextChallenger = Math.max(versusIdx[0], versusIdx[1]) + 1;
                                if (nextChallenger < outfits.length) {
                                  setVersusIdx([oIdx, nextChallenger]);
                                } else {
                                  setActiveIndex(oIdx);
                                  setVersusOpen(false);
                                  notify(`Selected "${candidate.title}"`);
                                }
                              }}
                            >
                              <div className="carousel-mini-grid">
                                {candidate.garments.slice(0, 4).map((g) => (
                                  <img key={g.id} src={g.image_thumb_url || g.image_processed_url || ""} alt={g.name} />
                                ))}
                              </div>
                              <span className="h-sub">{candidate.title}</span>
                              <span className="text-small text-muted">{plainSummary(candidate.explanation.summary)}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}

                {/* Collapsible Details panel (formality numbers, color degrees, score & evidence) */}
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
                        initial={{ opacity: 0, y: -6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -6 }}
                        transition={{ duration: scaleDuration(BASE_DURATIONS.menu, scale), ease: ENTER_EASE }}
                        className="stack-16"
                        style={{ marginTop: 12 }}
                      >
                        <p className="text-small text-muted">
                          Outfit score: <span className="tabular-num">{rawActive.score_total.toFixed(1)}</span> of 100,
                          evidence coverage: <span className="tabular-num">{Math.round(rawActive.evidence_coverage * 100)}%</span>
                        </p>

                        <div className="stack-8">
                          {Object.entries(rawActive.score_breakdown).map(([k, v]) => (
                            <div key={k} className="score-row">
                              <span className="text-muted">{formatLabel(k)}</span>
                              <div className="score-track">
                                <div
                                  className="score-fill"
                                  style={{ width: `${Math.round(v.adjusted * 100)}%` }}
                                />
                              </div>
                              <span className="tabular-num">
                                {v.points.toFixed(1)} / {v.weight.toFixed(0)}
                              </span>
                            </div>
                          ))}
                        </div>

                        {rawActive.explanation.colour.palette_shares?.length > 0 && (
                          <div className="stack-8">
                            <div className="palette-strip">
                              {rawActive.explanation.colour.palette_shares.map((s, i) => (
                                <div
                                  key={i}
                                  style={{ width: `${Math.max(4, s.share * 100)}%`, background: s.hex }}
                                  title={`${s.name} (${Math.round(s.share * 100)}%)`}
                                />
                              ))}
                            </div>
                            <p className="text-small text-muted">
                              {rawActive.explanation.colour.explanation}
                            </p>
                          </div>
                        )}

                        <p className="text-small text-muted">{result?.disclaimer}</p>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              </div>
            </div>

            {/* Depth Carousel (side cards at 0.85 scale, offset behind, swipe + arrows) */}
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

                  <motion.div
                    className="depth-carousel-stage"
                    role="region"
                    aria-label="Alternative outfit suggestions"
                    tabIndex={0}
                    onKeyDown={handleCarouselKey}
                    drag="x"
                    dragConstraints={{ left: 0, right: 0 }}
                    dragElastic={0.18}
                    onDragEnd={(_e, info) => {
                      if (info.offset.x < -48 || info.velocity.x < -300) {
                        setActiveIndex((i) => Math.min(outfits.length - 1, i + 1));
                      } else if (info.offset.x > 48 || info.velocity.x > 300) {
                        setActiveIndex((i) => Math.max(0, i - 1));
                      }
                    }}
                  >
                    {outfits.map((alt, idx) => {
                      const offset = idx - activeIndex;
                      const absOff = Math.abs(offset);
                      const isSelected = offset === 0;
                      const hidden = absOff > 2;
                      return (
                        <motion.button
                          key={`${alt.rank}-${comboKey(alt)}`}
                          type="button"
                          className="depth-carousel-card"
                          aria-pressed={isSelected}
                          animate={{
                            x: offset * 186,
                            scale: isSelected ? 1 : 0.85,
                            opacity: hidden ? 0 : isSelected ? 1 : 0.62,
                            zIndex: 10 - absOff,
                          }}
                          transition={scaleSpring(BASE_SPRINGS.carousel, scale)}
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
                                  width={160}
                                  height={200}
                                  draggable={false}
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
                              {isSelected ? "Showing above" : formatLabel(alt.template)}
                            </span>
                          </div>
                        </motion.button>
                      );
                    })}
                  </motion.div>
                </div>
              </>
            )}

            {/* Honest missing/unavailable section (no buy prompts) */}
            {insights && (insights.recently_worn.length > 0 || insights.not_worn_lately.length > 0 || insights.saved_looks.length > 0) && (
              <>
                <hr className="divider" />
                <div className="two-col">
                  <div className="stack-8">
                    <h2 className="h-sub">Recently worn</h2>
                    {insights.recently_worn.length === 0 ? (
                      <p className="text-small text-muted">Log outfits in Wear diary to track rotation.</p>
                    ) : (
                      <div className="row-8">
                        {insights.recently_worn.slice(0, 4).map((g) => (
                          <button key={g.id} type="button" className="btn btn-ghost" style={{ minHeight: 36, padding: "0 8px" }} onClick={() => onOpenItem(g)}>
                            {g.name}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="stack-8">
                    <h2 className="h-sub">Not worn lately</h2>
                    <div className="row-8">
                      {insights.not_worn_lately.slice(0, 4).map((g) => (
                        <button key={g.id} type="button" className="btn btn-ghost" style={{ minHeight: 36, padding: "0 8px" }} onClick={() => onOpenItem(g)}>
                          {g.name}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
                {insights.saved_looks.length > 0 && (
                  <div className="stack-8">
                    <h2 className="h-sub">Saved looks</h2>
                    <div className="row-8">
                      {insights.saved_looks.slice(0, 5).map((o) => (
                        <span key={o.id} className="diary-card text-small" style={{ padding: "6px 12px" }}>{o.title}</span>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}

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
          </div>
        )}
      </SkeletonCrossfade>

      <BottomSheet
        open={sheetOpen}
        label="Change day details"
        onClose={() => setSheetOpen(false)}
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
              type="checkbox"
              checked={ctx.indoor_ac}
              onChange={(e) => setCtx({ ...ctx, indoor_ac: e.target.checked })}
            />
            <span>Air-conditioned room indoors</span>
          </label>
          <label className="checkbox-row" style={{ borderBottom: "none", padding: "4px 0" }}>
            <input
              type="checkbox"
              checked={ctx.require_closed_footwear}
              onChange={(e) => setCtx({ ...ctx, require_closed_footwear: e.target.checked })}
            />
            <span>Require closed footwear</span>
          </label>
          <label className="checkbox-row" style={{ borderBottom: "none", padding: "4px 0" }}>
            <input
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
      </BottomSheet>
    </section>
  );
};
