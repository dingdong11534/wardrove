import React, { useState } from "react";
import { AnimatePresence, motion, useMotionValue, useTransform } from "motion/react";
import { Heart, MoreHorizontal, Trash2 } from "lucide-react";
import type { PlannerEntry, SavedOutfit } from "../types";
import { BASE_DURATIONS, ENTER_EASE, scaleDuration, useMotionScale } from "../motion";
import { OriginMenu } from "./ActionControls";

interface Props {
  days: Date[];
  entries: Record<string, PlannerEntry>;
  onAssignDay: (iso: string) => void;
  onClearDay: (iso: string) => void;
  onToggleFav: (outfit: SavedOutfit) => void;
  onMoveDay: (fromIso: string, toIso: string) => void;
}

function isoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

const SwipeablePlannerRow: React.FC<{
  iso: string;
  dayName: string;
  dateLabel: string;
  outfit: SavedOutfit | null;
  menuOpen: boolean;
  onMenuToggle: () => void;
  onAssign: () => void;
  onClear: () => void;
  onFav: () => void;
}> = ({ iso, dayName, dateLabel, outfit, menuOpen, onMenuToggle, onAssign, onClear, onFav }) => {
  const scale = useMotionScale();
  const x = useMotionValue(0);
  const leftFill = useTransform(x, [0, 96], [0, 1]);
  const rightFill = useTransform(x, [0, -96], [0, 1]);
  const thumb =
    outfit?.garments?.[0]?.image_thumb_url ||
    outfit?.garments?.[0]?.image_processed_url ||
    null;

  return (
    <motion.div
      layout
      className="planner-row-outer"
      role="listitem"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, height: 0, overflow: "hidden" }}
      transition={{ duration: scaleDuration(BASE_DURATIONS.delete, scale), ease: ENTER_EASE }}
    >
      {outfit && (
        <>
          <motion.div
            className="planner-swipe-bg is-fav"
            style={{ opacity: leftFill }}
            aria-hidden="true"
          >
            <Heart size={18} />
            <span>Favourite</span>
          </motion.div>
          <motion.div
            className="planner-swipe-bg is-clear"
            style={{ opacity: rightFill }}
            aria-hidden="true"
          >
            <span>Clear day</span>
            <Trash2 size={18} />
          </motion.div>
        </>
      )}

      <motion.div
        className="planner-row"
        style={{ x }}
        drag={outfit ? "x" : false}
        dragConstraints={{ left: -128, right: 128 }}
        dragSnapToOrigin
        dragElastic={0.18}
        onDragEnd={(_e, info) => {
          if (!outfit) return;
          if (info.offset.x < -82 || info.velocity.x < -420) onClear();
          else if (info.offset.x > 82 || info.velocity.x > 420) onFav();
        }}
        data-plan-date={iso}
      >
        <div className="stack-4">
          <span className="h-sub">{dayName}</span>
          <span className="text-small text-muted">{dateLabel}</span>
        </div>

        <div className="planner-thumb">
          {thumb ? (
            <img src={thumb} alt={outfit?.title || "Planned outfit"} width={64} height={80} draggable={false} />
          ) : (
            <span className="text-small text-muted">Open</span>
          )}
        </div>

        <div className="stack-4" style={{ minWidth: 0 }}>
          <span
            className="text-body"
            style={{
              fontWeight: 500,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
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
          <button type="button" className="btn" onClick={onAssign}>
            {outfit ? "Swap" : "Plan"}
          </button>

          {outfit && (
            <>
              <button
                type="button"
                className="btn btn-ghost btn-icon"
                aria-label={`More actions for ${dayName} ${dateLabel}`}
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                onClick={(e) => {
                  e.stopPropagation();
                  onMenuToggle();
                }}
              >
                <MoreHorizontal size={18} aria-hidden="true" />
              </button>

              <OriginMenu open={menuOpen} origin="top right">
                <button type="button" role="menuitem" className="menu-action" onClick={onFav}>
                  {outfit.is_favourite ? "Unfavourite" : "Favourite"}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="menu-action menu-action-destructive"
                  onClick={onClear}
                >
                  Clear day
                </button>
              </OriginMenu>
            </>
          )}
        </div>
      </motion.div>
    </motion.div>
  );
};

/**
 * Week as a line of looks:
 * - Desktop: 7 tall outfit columns side by side with drag-and-drop between days.
 * - Phone: vertical list with finger/mouse swipe actions (favourite & clear) + menu.
 */
export const WeekLookLine: React.FC<Props> = ({
  days,
  entries,
  onAssignDay,
  onClearDay,
  onToggleFav,
  onMoveDay,
}) => {
  const [dragFrom, setDragFrom] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState<string | null>(null);
  const [openMenu, setOpenMenu] = useState<string | null>(null);

  return (
    <>
      {/* Desktop 7-column tall outfit line */}
      <div className="week-line-desktop" aria-label="Weekly outfit line">
        {days.map((d) => {
          const key = isoDate(d);
          const outfit = entries[key]?.outfit || null;
          const dayName = d.toLocaleDateString(undefined, { weekday: "short" });
          const dateLabel = d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
          const isDropTarget = dragOver === key && dragFrom && dragFrom !== key;

          return (
            <div
              key={key}
              className={`week-day-card ${isDropTarget ? "is-drop-target" : ""}`}
              draggable={Boolean(outfit)}
              onDragStart={() => setDragFrom(key)}
              onDragEnd={() => {
                setDragFrom(null);
                setDragOver(null);
              }}
              onDragOver={(e) => {
                if (dragFrom && dragFrom !== key) {
                  e.preventDefault();
                  setDragOver(key);
                }
              }}
              onDragLeave={() => setDragOver(null)}
              onDrop={(e) => {
                e.preventDefault();
                if (dragFrom && dragFrom !== key) onMoveDay(dragFrom, key);
                setDragFrom(null);
                setDragOver(null);
              }}
            >
              <div className="week-day-head">
                <span className="h-sub">{dayName}</span>
                <span className="text-small text-muted">{dateLabel}</span>
              </div>

              <button
                type="button"
                className="week-tall-frame"
                onClick={() => onAssignDay(key)}
                aria-label={outfit ? `${dayName} ${dateLabel}: ${outfit.title}. Tap to swap.` : `Plan ${dayName} ${dateLabel}`}
              >
                {outfit && outfit.garments.length > 0 ? (
                  <div className="week-stack-photos">
                    {outfit.garments.slice(0, 3).map((g, i) => {
                      const img = g.image_thumb_url || g.image_processed_url || g.image_original_url;
                      return img ? (
                        <img
                          key={g.id}
                          src={img}
                          alt={g.name}
                          width={140}
                          height={175}
                          style={{ zIndex: 3 - i }}
                          draggable={false}
                        />
                      ) : null;
                    })}
                  </div>
                ) : (
                  <span className="text-small text-muted">Plan</span>
                )}
              </button>

              <div className="stack-4">
                <span className="text-small week-day-title">
                  {outfit ? outfit.title : "Open day"}
                </span>
                {outfit && (
                  <div className="row-8" style={{ gap: 4 }}>
                    <button
                      type="button"
                      className="btn btn-ghost"
                      style={{ minHeight: 34, padding: "0 6px", fontSize: 13 }}
                      onClick={() => onToggleFav(outfit)}
                    >
                      {outfit.is_favourite ? "Saved" : "Like"}
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost text-accent"
                      style={{ minHeight: 34, padding: "0 6px", fontSize: 13 }}
                      onClick={() => onClearDay(key)}
                    >
                      Clear
                    </button>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Phone vertical swipeable rows */}
      <div className="week-line-mobile planner-list" role="list" aria-label="Weekly outfit plan">
        <AnimatePresence initial={false}>
          {days.map((d) => {
            const key = isoDate(d);
            const outfit = entries[key]?.outfit || null;
            const dayName = d.toLocaleDateString(undefined, { weekday: "short" });
            const dateLabel = d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
            return (
              <SwipeablePlannerRow
                key={key}
                iso={key}
                dayName={dayName}
                dateLabel={dateLabel}
                outfit={outfit}
                menuOpen={openMenu === key}
                onMenuToggle={() => setOpenMenu((m) => (m === key ? null : key))}
                onAssign={() => onAssignDay(key)}
                onClear={() => {
                  setOpenMenu(null);
                  onClearDay(key);
                }}
                onFav={() => {
                  setOpenMenu(null);
                  if (outfit) onToggleFav(outfit);
                }}
              />
            );
          })}
        </AnimatePresence>
      </div>
    </>
  );
};
