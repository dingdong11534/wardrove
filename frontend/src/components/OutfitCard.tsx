import React, { useState } from "react";
import { Bookmark, Heart, Lock, ThumbsDown, ThumbsUp, CheckCircle2, ChevronDown, ChevronUp, AlertTriangle, Shirt } from "lucide-react";
import type { Garment, RecommendedOutfit } from "../types";
import { formatLabel } from "../constants";

interface SavedState {
  id: string;
  isFav: boolean;
  status: "saved" | "worn";
}

interface Props {
  outfit: RecommendedOutfit;
  lockedIds: string[];
  savedState?: SavedState;
  onToggleLock: (id: string) => void;
  onSave: (outfit: RecommendedOutfit, isFav: boolean, status: "saved" | "worn") => void;
  onFeedback: (outfit: RecommendedOutfit, type: "like" | "dislike" | "too_warm" | "too_cold") => void;
  onOpenGarment: (g: Garment) => void;
}

export const OutfitCard: React.FC<Props> = ({
  outfit,
  lockedIds,
  savedState,
  onToggleLock,
  onSave,
  onFeedback,
  onOpenGarment,
}) => {
  const [showBreakdown, setShowBreakdown] = useState(outfit.rank === 1);
  const { explanation } = outfit;

  return (
    <article className="outfit-card">
      <div className="outfit-card-header">
        <div className="outfit-card-title-col">
          <div className="row">
            <span className="badge badge-info">Option #{outfit.rank} · {formatLabel(outfit.template)}</span>
            <span className="badge badge-neutral">Evidence {Math.round(outfit.evidence_coverage * 100)}%</span>
            {outfit.has_unknown_check && (
              <span className="badge badge-warn">Check required item</span>
            )}
          </div>
          <h3 style={{ margin: "6px 0 2px", fontSize: 17 }}>{outfit.title}</h3>
          {outfit.comparison_note && <div className="small muted">{outfit.comparison_note}</div>}
        </div>
        <div className="outfit-score-col">
          <div className="score-pill">{outfit.score_total.toFixed(1)}</div>
          <div className="small muted">heuristic score</div>
        </div>
      </div>

      {/* Garment Visual Strip */}
      <div className="outfit-garments-strip">
        {outfit.garments.map((g) => {
          const img = g.image_thumb_url || g.image_processed_url || g.image_original_url;
          const isLocked = lockedIds.includes(g.id);
          return (
            <div key={g.id} className="outfit-piece">
              <div className="outfit-piece-img checker-bg" onClick={() => onOpenGarment(g)} style={{ cursor: "pointer" }}>
                {img ? (
                  <img src={img} alt={g.name} />
                ) : (
                  <div className="garment-thumb-placeholder" style={{ width: 52, height: 52, background: g.color_main_hex || "#64748b" }}>
                    <Shirt size={22} />
                  </div>
                )}
              </div>
              <div className="outfit-piece-meta">
                <div style={{ fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{g.name}</div>
                <div className="row-between" style={{ marginTop: 4 }}>
                  <span className="muted">{formatLabel(g.role)}</span>
                  <button
                    className="btn btn-ghost btn-sm"
                    style={{ padding: "2px 5px", color: isLocked ? "var(--accent)" : undefined }}
                    onClick={() => onToggleLock(g.id)}
                    title={isLocked ? "Unlock item" : "Lock this piece"}
                  >
                    <Lock size={12} /> {isLocked ? "Locked" : "Keep"}
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Concise grounded rationale */}
      <p style={{ margin: "0 0 10px" }}>{explanation.summary}</p>

      {/* Palette strip */}
      {explanation.colour.palette_shares?.length > 0 && (
        <div style={{ marginBottom: 12 }}>
          <div className="palette-bar" title="Estimated visible colour shares">
            {explanation.colour.palette_shares.map((s, idx) => (
              <div
                key={idx}
                style={{ width: `${Math.max(4, s.share * 100)}%`, background: s.hex }}
                title={`${s.name} (${Math.round(s.share * 100)}%, ${s.approx_tone})`}
              />
            ))}
          </div>
          <div className="small muted" style={{ marginTop: 4 }}>
            Colour relation: <strong>{formatLabel(explanation.colour.relation)}</strong> · Contrast ΔL* {explanation.colour.lightness_contrast} · {explanation.colour.tone_harmony}
          </div>
        </div>
      )}

      {/* Compromises */}
      {outfit.compromises.length > 0 && (
        <div className="notice notice-warn" style={{ marginBottom: 12 }}>
          <div className="row" style={{ gap: 8, alignItems: "flex-start", flexWrap: "nowrap" }}>
            <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 2 }} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <strong>Compromises to know:</strong> {outfit.compromises.join(" ")}
            </div>
          </div>
        </div>
      )}

      {/* Constraints badges */}
      <div className="row" style={{ marginBottom: 12 }}>
        {outfit.checks.map((c, idx) => (
          <span
            key={idx}
            className={`badge ${c.status === "pass" ? "badge-ok" : c.status === "unknown" ? "badge-warn" : "badge-danger"}`}
            title={c.detail}
          >
            <CheckCircle2 size={11} /> {c.name}: {c.status}
          </span>
        ))}
      </div>

      {/* Expandable transparent score breakdown */}
      <button className="btn btn-ghost btn-sm" onClick={() => setShowBreakdown((v) => !v)} style={{ marginBottom: 8 }}>
        {showBreakdown ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        {showBreakdown ? "Hide score breakdown & styling notes" : "Inspect score breakdown & styling notes"}
      </button>

      {showBreakdown && (
        <div className="card" style={{ background: "var(--surface-muted)", marginBottom: 12 }}>
          <div className="stack" style={{ gap: 6 }}>
            {Object.entries(outfit.score_breakdown).map(([k, v]) => (
              <div key={k} className="score-bar-row">
                <span style={{ fontWeight: 600 }}>{formatLabel(k)}</span>
                <div className="score-bar-track">
                  <div className="score-bar-fill" style={{ width: `${Math.round(v.adjusted * 100)}%` }} />
                </div>
                <span className="small muted" style={{ textAlign: "right" }}>
                  {v.points.toFixed(1)}/{v.weight.toFixed(0)}
                </span>
              </div>
            ))}
          </div>
          <div className="divider" />
          <div className="small stack" style={{ gap: 4 }}>
            <div><strong>Silhouette:</strong> {explanation.silhouette_note}</div>
            <div><strong>Pattern:</strong> {explanation.pattern_note}</div>
            <div><strong>Texture:</strong> {explanation.texture_note}</div>
            <div><strong>Comfort:</strong> {explanation.comfort_note}</div>
            <div className="muted" style={{ fontStyle: "italic" }}>{explanation.colour.limitations}</div>
          </div>
        </div>
      )}

      {/* Actions */}
      <div className="row-between">
        <div className="row">
          <button
            className={`btn btn-sm ${savedState ? "" : "btn-primary"}`}
            disabled={Boolean(savedState)}
            onClick={() => onSave(outfit, false, "saved")}
          >
            <Bookmark size={13} /> {savedState ? "Saved" : "Save"}
          </button>
          <button
            className={`btn btn-sm ${savedState?.isFav ? "btn-primary" : ""}`}
            onClick={() => onSave(outfit, true, savedState?.status || "saved")}
          >
            <Heart size={13} fill={savedState?.isFav ? "currentColor" : "none"} />{" "}
            {savedState?.isFav ? "Favourited" : "Favourite"}
          </button>
          <button
            className="btn btn-sm"
            disabled={savedState?.status === "worn"}
            onClick={() => onSave(outfit, savedState?.isFav ?? false, "worn")}
          >
            <CheckCircle2 size={13} /> {savedState?.status === "worn" ? "Worn today" : "Mark worn today"}
          </button>
        </div>
        <div className="row">
          <button className="btn btn-ghost btn-sm" onClick={() => onFeedback(outfit, "like")} title="More like this">
            <ThumbsUp size={13} /> Like
          </button>
          <button className="btn btn-ghost btn-sm" onClick={() => onFeedback(outfit, "dislike")} title="Less like this">
            <ThumbsDown size={13} /> Dislike
          </button>
          <button className="btn btn-ghost btn-sm" onClick={() => onFeedback(outfit, "too_warm")}>
            Too warm
          </button>
        </div>
      </div>
    </article>
  );
};
