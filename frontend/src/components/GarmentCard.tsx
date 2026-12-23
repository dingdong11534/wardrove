import React from "react";
import { Shirt, Droplets, RotateCcw, Lock } from "lucide-react";
import type { Garment } from "../types";
import { formatLabel, stateTone } from "../constants";

interface Props {
  garment: Garment;
  isLocked?: boolean;
  onSelect: (garment: Garment) => void;
  onToggleWash: (garment: Garment) => void;
  onToggleLock?: (garment: Garment) => void;
}

export const GarmentCard: React.FC<Props> = ({
  garment,
  isLocked,
  onSelect,
  onToggleWash,
  onToggleLock,
}) => {
  const imgUrl = garment.image_thumb_url || garment.image_processed_url || garment.image_original_url;
  const isAvailable = garment.current_state === "ready";
  const tone = stateTone(garment.current_state);

  return (
    <article className="garment-card" aria-label={garment.name}>
      <div
        className="garment-thumb checker-bg"
        onClick={() => onSelect(garment)}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => e.key === "Enter" && onSelect(garment)}
      >
        <span className={`badge badge-${tone} garment-state-float`}>
          {formatLabel(garment.current_state)}
        </span>
        {imgUrl ? (
          <img src={imgUrl} alt={garment.name} decoding="async" />
        ) : (
          <div
            className="garment-thumb-placeholder"
            style={{ background: garment.color_main_hex || "#64748b" }}
            title="No image uploaded"
          >
            <Shirt size={28} />
          </div>
        )}
      </div>
      <div className="garment-body">
        <div className="row-between">
          <h3 className="garment-title" onClick={() => onSelect(garment)}>
            {garment.name}
          </h3>
        </div>
        <div className="row small muted">
          <span
            className="swatch-dot"
            style={{ background: garment.color_main_hex || "#cbd5e1" }}
            aria-hidden="true"
          />
          <span>{formatLabel(garment.color_main || "Unknown colour")}</span>
          <span>·</span>
          <span>{formatLabel(garment.category)}</span>
        </div>
        <div className="row small muted" style={{ justifyContent: "space-between", marginTop: "auto" }}>
          <span>Formality {garment.formality}/5</span>
          <span>Worn {garment.wear_count}×</span>
        </div>
        <div className="row" style={{ marginTop: 6 }}>
          <button
            className="btn btn-sm"
            style={{ flex: 1 }}
            onClick={() => onToggleWash(garment)}
            title={isAvailable ? "Mark in wash" : "Mark clean & ready"}
          >
            {isAvailable ? <Droplets size={13} /> : <RotateCcw size={13} />}
            {isAvailable ? "Wash" : "Ready"}
          </button>
          {onToggleLock && (
            <button
              className={`btn btn-sm ${isLocked ? "btn-primary" : ""}`}
              onClick={() => onToggleLock(garment)}
              title={isLocked ? "Unlock item" : "Lock for next outfit generation"}
            >
              <Lock size={13} />
              {isLocked ? "Locked" : "Style"}
            </button>
          )}
        </div>
      </div>
    </article>
  );
};
