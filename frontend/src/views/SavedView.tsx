import React, { useState } from "react";
import { Heart, Trash2, CheckCircle2, Shirt, Bookmark } from "lucide-react";
import type { SavedOutfit } from "../types";
import { formatLabel } from "../constants";

interface Props {
  outfits: SavedOutfit[];
  onToggleFavourite: (o: SavedOutfit) => void;
  onMarkWorn: (o: SavedOutfit) => void;
  onDelete: (id: string) => void;
}

export const SavedView: React.FC<Props> = ({ outfits, onToggleFavourite, onMarkWorn, onDelete }) => {
  const [filter, setFilter] = useState<"all" | "fav" | "worn">("all");

  const visible = outfits.filter((o) => {
    if (filter === "fav") return o.is_favourite;
    if (filter === "worn") return o.status === "worn";
    return true;
  });

  return (
    <section>
      <div className="page-header">
        <div>
          <h1>Saved Outfits &amp; History</h1>
          <p>{outfits.length} saved · {outfits.filter((o) => o.is_favourite).length} favourites · {outfits.filter((o) => o.status === "worn").length} worn entries</p>
        </div>
        <div className="row">
          <button className={`chip ${filter === "all" ? "active" : ""}`} onClick={() => setFilter("all")}>All</button>
          <button className={`chip ${filter === "fav" ? "active" : ""}`} onClick={() => setFilter("fav")}>Favourites</button>
          <button className={`chip ${filter === "worn" ? "active" : ""}`} onClick={() => setFilter("worn")}>Worn history</button>
        </div>
      </div>

      {visible.length === 0 ? (
        <div className="empty-state stack" style={{ alignItems: "center" }}>
          <Bookmark size={32} style={{ color: "var(--accent)" }} />
          <p className="muted" style={{ margin: 0 }}>
            No outfits in this view yet. Save or mark an outfit as worn in Outfit Studio.
          </p>
        </div>
      ) : (
        <div className="stack" style={{ gap: 14 }}>
          {visible.map((o) => (
            <article key={o.id} className="outfit-card">
              <div className="row-between">
                <div>
                  <div className="row">
                    <span className={`badge ${o.status === "worn" ? "badge-ok" : "badge-info"}`}>
                      {formatLabel(o.status)}
                    </span>
                    {o.context?.occasion && (
                      <span className="badge badge-neutral">{formatLabel(o.context.occasion)}</span>
                    )}
                    {o.score_total != null && (
                      <span className="badge badge-neutral">Score {o.score_total.toFixed(1)}</span>
                    )}
                    {o.worn_at && (
                      <span className="small muted">Worn {new Date(o.worn_at).toLocaleDateString()}</span>
                    )}
                  </div>
                  <h3 style={{ margin: "6px 0 2px" }}>{o.title}</h3>
                </div>
                <div className="row">
                  <button className={`btn btn-sm ${o.is_favourite ? "btn-primary" : ""}`} onClick={() => onToggleFavourite(o)}>
                    <Heart size={13} fill={o.is_favourite ? "currentColor" : "none"} />
                    {o.is_favourite ? "Favourited" : "Favourite"}
                  </button>
                  {o.status !== "worn" && (
                    <button className="btn btn-sm" onClick={() => onMarkWorn(o)}>
                      <CheckCircle2 size={13} /> Mark worn
                    </button>
                  )}
                  <button className="btn btn-danger btn-sm" aria-label={`Delete outfit ${o.title}`} onClick={() => onDelete(o.id)}>
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>

              <div className="outfit-garments-strip">
                {o.garments.map((g) => {
                  const img = g.image_thumb_url || g.image_processed_url || g.image_original_url;
                  return (
                    <div key={g.id} className="outfit-piece">
                      <div className="outfit-piece-img checker-bg">
                        {img ? <img src={img} alt={g.name} /> : <Shirt size={22} className="muted" />}
                      </div>
                      <div className="outfit-piece-meta">
                        <strong>{g.name}</strong>
                      </div>
                    </div>
                  );
                })}
              </div>

              {o.explanation?.summary && (
                <p className="small muted" style={{ margin: 0 }}>{o.explanation.summary}</p>
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  );
};
