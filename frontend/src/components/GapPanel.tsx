import React from "react";
import { AlertCircle, Plus, Shirt, Sparkles } from "lucide-react";
import type { GapAnalysis } from "../types";
import { formatLabel } from "../constants";

interface Props {
  gap: GapAnalysis;
  occasion: string;
  onAddWishlist: (item: { role_category: string; description: string; occasion: string; reason: string; priority: "low" | "optional" | "high" }) => void;
}

export const GapPanel: React.FC<Props> = ({ gap, occasion, onAddWishlist }) => {
  const isTemp = gap.status === "temporary_unavailable";
  return (
    <section className={`card stack`} style={{ borderColor: isTemp ? "#e6c999" : "#d8d1c2" }}>
      <div className="row">
        <AlertCircle size={18} style={{ color: isTemp ? "var(--warn)" : "var(--accent)" }} />
        <h3 style={{ margin: 0, fontSize: 16 }}>
          {isTemp ? "Temporarily Blocked (Not a Shopping Gap)" : "Wardrobe Gap Diagnosis"}
        </h3>
      </div>
      <p style={{ margin: 0 }}>{gap.summary}</p>

      {gap.temporary_blockers.length > 0 && (
        <div className="notice notice-warn">
          <strong>Currently unavailable:</strong> {gap.temporary_blockers.join(" ")}
        </div>
      )}

      {gap.missing_roles.length > 0 && (
        <div className="row">
          <span className="small muted">Missing / unsatisfied role(s):</span>
          {gap.missing_roles.map((r) => (
            <span key={r} className="badge badge-danger">{formatLabel(r)}</span>
          ))}
        </div>
      )}

      {gap.partial_outfit.length > 0 && (
        <div>
          <div className="small muted" style={{ marginBottom: 6 }}>Best available partial outfit (incomplete):</div>
          <div className="row">
            {gap.partial_outfit.map((g) => (
              <div key={g.id} className="card row" style={{ padding: "6px 10px" }}>
                <Shirt size={14} />
                <span className="small"><strong>{g.name}</strong> ({formatLabel(g.role)})</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {gap.nearest_alternative && (
        <div className="notice notice-info">
          <strong>Nearest owned alternative:</strong> {gap.nearest_alternative.garment.name} —{" "}
          {gap.nearest_alternative.tradeoff}
        </div>
      )}

      {gap.wishlist_suggestions.length > 0 && (
        <div className="stack" style={{ gap: 8 }}>
          <div className="small muted row">
            <Sparkles size={13} /> Optional wishlist ideas (only shown for persistent role gaps — never pushed automatically):
          </div>
          {gap.wishlist_suggestions.map((w, idx) => (
            <div key={idx} className="row-between card" style={{ padding: "10px 12px", background: "var(--surface-muted)" }}>
              <div>
                <div style={{ fontWeight: 600 }}>{w.description}</div>
                <div className="small muted">{w.reason}</div>
              </div>
              <button
                className="btn btn-sm"
                onClick={() => onAddWishlist({ ...w, occasion: w.occasion || occasion })}
              >
                <Plus size={13} /> Add to wishlist
              </button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
};
