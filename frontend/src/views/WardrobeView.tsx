import React, { useMemo, useState } from "react";
import { Plus, Search, Upload, Sparkles, Shirt } from "lucide-react";
import type { Garment } from "../types";
import { GARMENT_STATES, OCCASIONS, formatLabel } from "../constants";
import { GarmentCard } from "../components/GarmentCard";

interface Props {
  garments: Garment[];
  lockedIds: string[];
  loading: boolean;
  onOpenUpload: () => void;
  onOpenManualAdd: () => void;
  onSelectGarment: (g: Garment) => void;
  onToggleWash: (g: Garment) => void;
  onToggleLock: (id: string) => void;
  onSeedSample: () => void;
  onGoToStudio: () => void;
}

export const WardrobeView: React.FC<Props> = ({
  garments,
  lockedIds,
  loading,
  onOpenUpload,
  onOpenManualAdd,
  onSelectGarment,
  onToggleWash,
  onToggleLock,
  onSeedSample,
  onGoToStudio,
}) => {
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("all");
  const [stateFilter, setStateFilter] = useState("all");
  const [occasionFilter, setOccasionFilter] = useState("all");
  const [groupByCat, setGroupByCat] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return garments.filter((g) => {
      if (roleFilter !== "all" && g.role !== roleFilter && g.category !== roleFilter) return false;
      if (stateFilter !== "all" && g.current_state !== stateFilter) return false;
      if (occasionFilter !== "all" && !g.occasions.map((o) => o.toLowerCase()).includes(occasionFilter)) return false;
      if (q) {
        const hay = [
          g.name,
          g.category,
          g.color_main,
          ...g.color_secondary,
          g.fabric,
          g.texture,
          g.pattern,
          g.style,
          g.notes,
          ...g.occasions,
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [garments, search, roleFilter, stateFilter, occasionFilter]);

  const grouped = useMemo(() => {
    const map = new Map<string, Garment[]>();
    for (const g of filtered) {
      const k = g.category;
      const list = map.get(k) || [];
      list.push(g);
      map.set(k, list);
    }
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [filtered]);

  const readyCount = garments.filter((g) => g.current_state === "ready").length;
  const roles = ["all", "top", "bottom", "one_piece", "layer", "dupatta", "footwear", "accessory"];

  return (
    <section>
      <div className="page-header">
        <div>
          <h1>Digital Wardrobe</h1>
          <p>
            {garments.length} item{garments.length === 1 ? "" : "s"} · {readyCount} clean &amp; ready
            {lockedIds.length > 0 && (
              <>
                {" "}· <strong>{lockedIds.length} locked</strong> for{" "}
                <button className="btn btn-ghost btn-sm" style={{ padding: "0 4px", color: "var(--accent)" }} onClick={onGoToStudio}>
                  Outfit Studio →
                </button>
              </>
            )}
          </p>
        </div>
        <div className="row">
          <button className="btn" onClick={onOpenManualAdd}>
            <Plus size={15} /> Add manually
          </button>
          <button className="btn btn-primary" onClick={onOpenUpload}>
            <Upload size={15} /> Upload photo
          </button>
        </div>
      </div>

      {garments.length === 0 && !loading ? (
        <div className="empty-state stack" style={{ alignItems: "center" }}>
          <Shirt size={38} style={{ color: "var(--accent)" }} />
          <h2 style={{ margin: 0 }}>Your wardrobe starts small</h2>
          <p className="muted" style={{ maxWidth: 460, margin: 0 }}>
            Upload just 1 shirt/kurta, 1 pair of trousers, and 1 pair of shoes — or add them by name — to start generating explainable outfits. You can also load an optional India starter set to test monsoon, office, and swap workflows right away.
          </p>
          <div className="row" style={{ marginTop: 8 }}>
            <button className="btn btn-primary" onClick={onOpenUpload}>
              <Upload size={15} /> Upload first garment
            </button>
            <button className="btn" onClick={onOpenManualAdd}>
              <Plus size={15} /> Add by name
            </button>
            <button className="btn" onClick={onSeedSample}>
              <Sparkles size={15} /> Load sample wardrobe (12 items)
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="filter-bar">
            <div style={{ position: "relative" }}>
              <Search size={15} style={{ position: "absolute", left: 10, top: 10, color: "var(--text-subtle)" }} />
              <input
                className="input"
                style={{ paddingLeft: 32 }}
                placeholder="Search name, colour, fabric, occasion..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <select className="select" value={stateFilter} onChange={(e) => setStateFilter(e.target.value)} aria-label="Filter by status">
              <option value="all">All availability</option>
              {GARMENT_STATES.map((s) => (
                <option key={s.value} value={s.value}>{s.label}</option>
              ))}
            </select>
            <select className="select" value={occasionFilter} onChange={(e) => setOccasionFilter(e.target.value)} aria-label="Filter by occasion">
              <option value="all">All occasions</option>
              {OCCASIONS.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
            <button className={`btn ${groupByCat ? "btn-primary" : ""}`} onClick={() => setGroupByCat((v) => !v)}>
              {groupByCat ? "Grouped by category" : "Group by category"}
            </button>
          </div>

          <div className="chip-row">
            {roles.map((r) => (
              <button
                key={r}
                className={`chip ${roleFilter === r ? "active" : ""}`}
                onClick={() => setRoleFilter(r)}
              >
                {r === "all" ? "All roles" : formatLabel(r)}
              </button>
            ))}
          </div>

          {filtered.length === 0 ? (
            <div className="empty-state">
              <p className="muted" style={{ margin: 0 }}>No garments match these filters.</p>
              <button
                className="btn btn-sm"
                style={{ marginTop: 10 }}
                onClick={() => {
                  setSearch("");
                  setRoleFilter("all");
                  setStateFilter("all");
                  setOccasionFilter("all");
                }}
              >
                Clear filters
              </button>
            </div>
          ) : groupByCat ? (
            <div className="stack" style={{ gap: 24 }}>
              {grouped.map(([cat, list]) => (
                <div key={cat}>
                  <h2 style={{ fontSize: 16, margin: "0 0 10px" }}>
                    {formatLabel(cat)} <span className="muted small">({list.length})</span>
                  </h2>
                  <div className="garment-grid">
                    {list.map((g) => (
                      <GarmentCard
                        key={g.id}
                        garment={g}
                        isLocked={lockedIds.includes(g.id)}
                        onSelect={onSelectGarment}
                        onToggleWash={onToggleWash}
                        onToggleLock={() => onToggleLock(g.id)}
                      />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="garment-grid">
              {filtered.map((g) => (
                <GarmentCard
                  key={g.id}
                  garment={g}
                  isLocked={lockedIds.includes(g.id)}
                  onSelect={onSelectGarment}
                  onToggleWash={onToggleWash}
                  onToggleLock={() => onToggleLock(g.id)}
                />
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
};
