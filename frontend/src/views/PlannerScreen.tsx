import React, { useCallback, useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { api, ApiError } from "../api";
import { formatLabel } from "../constants";
import type { PlannerEntry, SavedOutfit } from "../types";
import { BASE_DURATIONS, ENTER_EASE, scaleDuration, useMotionScale } from "../motion";
import { SkeletonCrossfade, StateNotice } from "../components/Shared";
import { BottomSheet, LiquidHeartButton } from "../components/ActionControls";
import { WeekLookLine } from "../components/WeekLookLine";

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
  const scale = useMotionScale();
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
      if (err instanceof ApiError && err.isOffline) setOfflineLocal(true);
      setError(err instanceof Error ? err.message : "Could not load planner.");
    } finally {
      setLoading(false);
    }
  }, [days]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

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

  const handleMoveDay = async (fromIso: string, toIso: string) => {
    const moving = entries[fromIso];
    if (!moving?.outfit_id) return;
    const prevTo = entries[toIso];
    setEntries((prev) => {
      const next = { ...prev };
      delete next[fromIso];
      next[toIso] = { ...moving, plan_date: toIso };
      return next;
    });
    try {
      await api.upsertPlanner(toIso, { outfit_id: moving.outfit_id, note: moving.note });
      await api.deletePlanner(fromIso);
      notify(`Moved outfit to ${toIso}`);
    } catch (err) {
      setEntries((prev) => {
        const next = { ...prev, [fromIso]: moving };
        if (prevTo) next[toIso] = prevTo;
        else delete next[toIso];
        return next;
      });
      notify(err instanceof Error ? err.message : "Could not move outfit.");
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
            .upsertPlanner(planDate, { outfit_id: prevEntry.outfit_id, note: prevEntry.note })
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

  const skeletonNode = (
    <div className="stack-12" aria-busy="true">
      {Array.from({ length: 7 }).map((_, i) => (
        <div key={i} className="skeleton-line" style={{ height: 72, width: "100%" }} />
      ))}
    </div>
  );

  return (
    <section className="stack-32" aria-labelledby="planner-heading">
      <div className="screen-header" style={{ marginBottom: 0 }}>
        <div className="stack-4">
          <h1 id="planner-heading" className="h-screen">
            Planner
          </h1>
          <p className="text-body text-muted">
            Drag looks between days on desktop, or swipe rows on phone to favourite or clear.
          </p>
        </div>
        <div className="row-8">
          <button type="button" className="btn" onClick={() => setWeekStart((d) => addDays(d, -7))}>
            Previous week
          </button>
          <button type="button" className="btn" onClick={() => setWeekStart((d) => addDays(d, 7))}>
            Next week
          </button>
        </div>
      </div>

      <SkeletonCrossfade loading={loading} skeleton={skeletonNode}>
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
        ) : (
          <WeekLookLine
            days={days}
            entries={entries}
            onAssignDay={(iso) => setAssignDay(iso)}
            onClearDay={(iso) => void handleClearDay(iso)}
            onToggleFav={(o) => void handleToggleFav(o)}
            onMoveDay={(from, to) => void handleMoveDay(from, to)}
          />
        )}
      </SkeletonCrossfade>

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
          <div className="stack-4">
            <AnimatePresence initial={false}>
              {outfits.map((o) => {
                const thumb = o.garments?.[0]?.image_thumb_url || o.garments?.[0]?.image_processed_url;
                return (
                  <motion.div
                    key={o.id}
                    layout
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, height: 0, paddingTop: 0, paddingBottom: 0, overflow: "hidden" }}
                    transition={{ duration: scaleDuration(BASE_DURATIONS.delete, scale), ease: ENTER_EASE }}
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

                    <div className="row-8">
                      <LiquidHeartButton
                        active={o.is_favourite}
                        onToggle={() => void handleToggleFav(o)}
                      />
                      {o.status !== "worn" && (
                        <button type="button" className="btn" onClick={() => void handleMarkWorn(o)}>
                          Wear
                        </button>
                      )}
                      <button type="button" className="btn btn-ghost" onClick={() => void handleDeleteOutfit(o)}>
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

      <BottomSheet
        open={Boolean(assignDay)}
        label={assignDay ? `Choose outfit for ${assignDay}` : "Choose outfit"}
        onClose={() => setAssignDay(null)}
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
                onClick={() => assignDay && void handleAssign(assignDay, o.id)}
              >
                {o.title}
              </button>
            ))}
          </div>
        )}
      </BottomSheet>
    </section>
  );
};
