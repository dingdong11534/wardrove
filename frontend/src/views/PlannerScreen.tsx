import React, { useCallback, useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { MoreHorizontal } from "lucide-react";
import { api, ApiError } from "../api";
import { formatLabel } from "../constants";
import type { PlannerEntry, SavedOutfit } from "../types";
import { ENTER_EASE, StateNotice } from "../components/Shared";
import { LiquidHeartButton } from "../components/ActionControls";

interface Props {
  isOffline: boolean;
  onOpenBuilder: () => void;
  notify: (text: string, opts?: { undoLabel?: string; onUndo?: () => void }) => void;
}

function isoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function addDays(d: Date, n: number): Date {
  const c = new Date(d);
  c.setDate(c.getDate() + n);
  return c;
}

export const PlannerScreen: React.FC<Props> = ({ isOffline, onOpenBuilder, notify }) => {
  const [weekStart, setWeekStart] = useState<Date>(() => {
    const now = new Date();
    now.setHours(0, 0, 0, 0);
    return now;
  });
  const [entries, setEntries] = useState<Record<string, PlannerEntry>>({});
  const [outfits, setOutfits] = useState<SavedOutfit[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [offlineLocal, setOfflineLocal] = useState(false);
  const [assignDay, setAssignDay] = useState<string | null>(null);
  const [openMenu, setOpenMenu] = useState<string | null>(null);

  const days = useMemo(
    () => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)),
    [weekStart]
  );

  const loadData = useCallback(async () => {
    setLoading(true);
    setError("");
    const startStr = isoDate(days[0]);
    const endStr = isoDate(days[6]);
    try {
      const [pRes, oRes] = await Promise.all([
        api.listPlanner(startStr, endStr),
        api.listOutfits(),
      ]);
      const map: Record<string, PlannerEntry> = {};
      for (const e of pRes.items) map[e.plan_date] = e;
      setEntries(map);
      setOutfits(oRes.items);
      setOfflineLocal(false);
    } catch (err) {
      if (err instanceof ApiError && err.isOffline) {
        setOfflineLocal(true);
      }
      setError(err instanceof Error ? err.message : "Could not load planner.");
    } finally {
      setLoading(false);
    }
  }, [days]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (!openMenu) return;
    const close = () => setOpenMenu(null);
    window.addEventListener("click", close);
    return () => window.removeEventListener("click", close);
  }, [openMenu]);

  const handleAssign = async (planDate: string, outfitId: string) => {
    try {
      const saved = await api.upsertPlanner(planDate, { outfit_id: outfitId });
      setEntries((prev) => ({ ...prev, [planDate]: saved }));
      setAssignDay(null);
      notify(`Outfit planned for ${planDate}`);
    } catch (err) {
      notify(err instanceof Error ? err.message : "Could not assign outfit.");
    }
  };

  const handleClearDay = async (planDate: string) => {
    const prevEntry = entries[planDate];
    if (!prevEntry) return;
    setEntries((prev) => {
      const next = { ...prev };
      delete next[planDate];
      return next;
    });
    try {
      await api.deletePlanner(planDate);
      notify(`Cleared plan for ${planDate}`, {
        undoLabel: "Undo",
        onUndo: () => {
          void api
            .upsertPlanner(planDate, {
              outfit_id: prevEntry.outfit_id,
              note: prevEntry.note,
            })
            .then((restored) => {
              setEntries((cur) => ({ ...cur, [planDate]: restored }));
              notify(`Restored plan for ${planDate}`);
            });
        },
      });
    } catch (err) {
      setEntries((prev) => ({ ...prev, [planDate]: prevEntry }));
      notify(err instanceof Error ? err.message : "Could not clear day.");
    }
  };

  const handleToggleFav = async (o: SavedOutfit) => {
    try {
      const upd = await api.updateOutfit(o.id, { is_favourite: !o.is_favourite });
      setOutfits((prev) => prev.map((x) => (x.id === o.id ? upd : x)));
      setEntries((prev) => {
        const next = { ...prev };
        for (const k of Object.keys(next)) {
          if (next[k].outfit?.id === o.id) next[k] = { ...next[k], outfit: upd };
        }
        return next;
      });
      notify(upd.is_favourite ? "Outfit favourited" : "Removed from favourites");
    } catch (err) {
      notify(err instanceof Error ? err.message : "Could not update favourite.");
    }
  };

  const handleDeleteOutfit = async (o: SavedOutfit) => {
    const backup = outfits;
    setOutfits((prev) => prev.filter((x) => x.id !== o.id));
    try {
      await api.deleteOutfit(o.id);
      void loadData();
      notify(`${o.title} deleted`, {
        undoLabel: "Undo",
        onUndo: () => {
          const gids = o.garments.map((g) => g.id);
          if (gids.length === 0) {
            setOutfits(backup);
            return;
          }
          void api
            .saveOutfit({
              title: o.title,
              template: o.template,
              garment_ids: gids,
              context: (o.context || {}) as Record<string, unknown>,
              is_favourite: o.is_favourite,
              status: o.status === "worn" ? "worn" : "saved",
            })
            .then(() => {
              void loadData();
              notify(`${o.title} restored`);
            });
        },
      });
    } catch (err) {
      setOutfits(backup);
      notify(err instanceof Error ? err.message : "Could not delete outfit.");
    }
  };

  const handleMarkWorn = async (o: SavedOutfit) => {
    try {
      const upd = await api.updateOutfit(o.id, { status: "worn" });
      setOutfits((prev) => prev.map((x) => (x.id === o.id ? upd : x)));
      notify(`Marked ${o.title} as worn`);
    } catch (err) {
      notify(err instanceof Error ? err.message : "Could not mark outfit worn.");
    }
  };

  const offline = isOffline || offlineLocal;

  return (
    <section className="stack-32" aria-labelledby="planner-heading">
      <div className="screen-header" style={{ marginBottom: 0 }}>
        <div className="stack-4">
          <h1 id="planner-heading" className="h-screen">
            Planner
          </h1>
          <p className="text-body text-muted">
            One row per day. Swipe left on a planned row or use its menu to favourite or clear it.
          </p>
        </div>
        <div className="row-8">
          <button
            type="button"
            className="btn"
            onClick={() => setWeekStart((d) => addDays(d, -7))}
          >
            Previous week
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => setWeekStart((d) => addDays(d, 7))}
          >
            Next week
          </button>
        </div>
      </div>

      {offline ? (
        <StateNotice
          title="Server is offline"
          body="Start the local Wardrobe backend on port 8000, then retry loading your week."
          actionLabel="Retry"
          onAction={() => void loadData()}
        />
      ) : error ? (
        <StateNotice
          title="Could not load planner"
          body={error}
          actionLabel="Retry"
          onAction={() => void loadData()}
        />
      ) : loading ? (
        <div className="stack-12" aria-busy="true">
          {Array.from({ length: 7 }).map((_, i) => (
            <div key={i} className="skeleton-line" style={{ height: 72, width: "100%" }} />
          ))}
        </div>
      ) : (
        <div className="planner-list" role="list" aria-label="Weekly outfit plan">
          <AnimatePresence initial={false}>
            {days.map((d) => {
              const key = isoDate(d);
              const entry = entries[key];
              const outfit = entry?.outfit || null;
              const thumb =
                outfit?.garments?.[0]?.image_thumb_url ||
                outfit?.garments?.[0]?.image_processed_url ||
                null;
              const dayName = d.toLocaleDateString(undefined, { weekday: "short" });
              const dateLabel = d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
              const isMenuOpen = openMenu === `day-${key}`;

              return (
                <motion.div
                  key={key}
                  layout
                  className="planner-row-outer"
                  role="listitem"
                >
                  {outfit && (
                    <div className="planner-row-bg" aria-hidden="true">
                      <span>Clear day</span>
                    </div>
                  )}

                  <motion.div
                    className="planner-row"
                    drag={outfit ? "x" : false}
                    dragConstraints={{ left: -120, right: 0 }}
                    dragElastic={0.12}
                    onDragEnd={(_e, info) => {
                      if (outfit && info.offset.x < -80) {
                        void handleClearDay(key);
                      }
                    }}
                  >
                    <div className="stack-4">
                      <span className="h-sub">{dayName}</span>
                      <span className="text-small text-muted">{dateLabel}</span>
                    </div>

                    <div className="planner-thumb">
                      {thumb ? (
                        <img src={thumb} alt={outfit?.title || "Planned outfit"} width={64} height={80} />
                      ) : (
                        <span className="text-small text-muted">Open</span>
                      )}
                    </div>

                    <div className="stack-4" style={{ minWidth: 0 }}>
                      <span className="text-body" style={{ fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {outfit ? outfit.title : "Nothing planned"}
                      </span>
                      {outfit?.missing_pieces && outfit.missing_pieces.length > 0 && (
                        <span className="text-small text-accent">
                          Missing piece: {outfit.missing_pieces.map((m) => m.label).join(", ")}
                        </span>
                      )}
                      {!outfit && (
                        <span className="text-small text-muted">Choose a saved outfit for this day.</span>
                      )}
                    </div>

                    <div className="row-8" style={{ position: "relative", flexWrap: "nowrap" }}>
                      <button
                        type="button"
                        className="btn"
                        onClick={() => setAssignDay(key)}
                      >
                        {outfit ? "Swap" : "Plan"}
                      </button>

                      {outfit && (
                        <>
                          <button
                            type="button"
                            className="btn btn-ghost btn-icon"
                            aria-label={`More actions for ${dayName} ${dateLabel}`}
                            aria-haspopup="menu"
                            aria-expanded={isMenuOpen}
                            onClick={(e) => {
                              e.stopPropagation();
                              setOpenMenu(isMenuOpen ? null : `day-${key}`);
                            }}
                          >
                            <MoreHorizontal size={18} aria-hidden="true" />
                          </button>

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
                                    setOpenMenu(null);
                                    void handleToggleFav(outfit);
                                  }}
                                >
                                  {outfit.is_favourite ? "Unfavourite" : "Favourite"}
                                </button>
                                <button
                                  type="button"
                                  role="menuitem"
                                  className="menu-action menu-action-destructive"
                                  onClick={() => {
                                    setOpenMenu(null);
                                    void handleClearDay(key);
                                  }}
                                >
                                  Clear day
                                </button>
                              </motion.div>
                            )}
                          </AnimatePresence>
                        </>
                      )}
                    </div>
                  </motion.div>
                </motion.div>
              );
            })}
          </AnimatePresence>
        </div>
      )}

      {/* Saved outfits library */}
      <hr className="divider" />
      <div className="stack-16">
        <div className="row-between">
          <h2 className="h-section">Saved outfits</h2>
          <button type="button" className="btn" onClick={onOpenBuilder}>
            Build outfit
          </button>
        </div>

        {outfits.length === 0 ? (
          <StateNotice
            title="No saved outfits yet"
            body="Save a suggestion from Today or assemble a combination in Outfit builder to plan your week."
            actionLabel="Build outfit"
            onAction={onOpenBuilder}
          />
        ) : (
          <div className="stack-8">
            <AnimatePresence initial={false}>
              {outfits.map((o) => {
                const thumb = o.garments?.[0]?.image_thumb_url || o.garments?.[0]?.image_processed_url;
                return (
                  <motion.div
                    key={o.id}
                    layout
                    exit={{ opacity: 0, height: 0, overflow: "hidden" }}
                    transition={{ duration: 0.22, ease: ENTER_EASE }}
                    className="saved-outfit-row"
                  >
                    <div className="planner-thumb">
                      {thumb ? (
                        <img src={thumb} alt={o.title} width={64} height={80} />
                      ) : (
                        <span className="text-small text-muted">None</span>
                      )}
                    </div>

                    <div className="stack-4" style={{ minWidth: 0 }}>
                      <span className="h-sub" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {o.title}
                      </span>
                      <span className="text-small text-muted">
                        {formatLabel(o.status)}
                        {o.worn_at ? `, ${new Date(o.worn_at).toLocaleDateString()}` : ""}
                      </span>
                      {o.missing_pieces && o.missing_pieces.length > 0 && (
                        <span className="text-small text-accent">
                          Missing piece: {o.missing_pieces.map((m) => m.label).join(", ")}
                        </span>
                      )}
                    </div>

                    <div className="row-8 saved-outfit-actions">
                      <LiquidHeartButton
                        active={o.is_favourite}
                        onToggle={() => void handleToggleFav(o)}
                      />
                      {o.status !== "worn" && (
                        <button type="button" className="btn" onClick={() => void handleMarkWorn(o)}>
                          Wear
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-ghost"
                        onClick={() => void handleDeleteOutfit(o)}
                      >
                        Delete
                      </button>
                    </div>
                  </motion.div>
                );
              })}
            </AnimatePresence>
          </div>
        )}
      </div>

      {/* Assign outfit dialog */}
      <AnimatePresence>
        {assignDay && (
          <motion.div
            className="sheet-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setAssignDay(null)}
          >
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-label={`Choose outfit for ${assignDay}`}
              className="sheet-panel stack-16"
              initial={{ opacity: 0, y: 20, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 16, scale: 0.98 }}
              transition={{ duration: 0.24, ease: ENTER_EASE }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="row-between">
                <h2 className="h-section">Plan {assignDay}</h2>
                <button type="button" className="btn btn-ghost" onClick={() => setAssignDay(null)}>
                  Close
                </button>
              </div>
              {outfits.length === 0 ? (
                <p className="text-body text-muted">
                  Save an outfit from Today or Outfit builder before assigning it to a day.
                </p>
              ) : (
                <div className="stack-8">
                  {outfits.map((o) => (
                    <button
                      key={o.id}
                      type="button"
                      className="btn"
                      style={{ justifyContent: "flex-start" }}
                      onClick={() => void handleAssign(assignDay, o.id)}
                    >
                      {o.title}
                    </button>
                  ))}
                </div>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
};
