import React, { useState, useRef } from "react";
import { X, Upload, CheckCircle2, AlertCircle, Image as ImageIcon } from "lucide-react";
import { api } from "../api";
import { CATEGORIES, OCCASIONS, formatLabel } from "../constants";
import type { Garment } from "../types";

interface Props {
  onClose: () => void;
  onUploaded: (garment: Garment) => void;
}

export const UploadDrawer: React.FC<Props> = ({ onClose, onUploaded }) => {
  const fileRef = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [previews, setPreviews] = useState<string[]>([]);
  const [name, setName] = useState("");
  const [category, setCategory] = useState("");
  const [formality, setFormality] = useState(2);
  const [selectedOcc, setSelectedOcc] = useState<string[]>([]);
  const [removeBg, setRemoveBg] = useState(true);
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [results, setResults] = useState<Garment[]>([]);

  const handleFiles = (list: FileList | null) => {
    if (!list) return;
    const arr = Array.from(list);
    setFiles(arr);
    setPreviews(arr.map((f) => URL.createObjectURL(f)));
    setError("");
    setResults([]);
  };

  const toggleOcc = (val: string) => {
    setSelectedOcc((prev) =>
      prev.includes(val) ? prev.filter((x) => x !== val) : [...prev, val]
    );
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (files.length === 0) {
      setError("Select one or more clothing photos first.");
      return;
    }
    setBusy(true);
    setError("");
    const uploaded: Garment[] = [];
    const failures: string[] = [];

    for (const file of files) {
      const fd = new FormData();
      fd.append("file", file);
      if (files.length === 1 && name.trim()) fd.append("name", name.trim());
      if (category) fd.append("category", category);
      fd.append("formality", String(formality));
      fd.append("occasions", selectedOcc.join(","));
      fd.append("remove_bg", String(removeBg));
      fd.append("notes", notes);
      try {
        const g = await api.uploadGarment(fd);
        uploaded.push(g);
        onUploaded(g);
      } catch (err) {
        failures.push(`${file.name}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    setBusy(false);
    setResults(uploaded);
    if (failures.length > 0) {
      setError(failures.join(" | "));
    } else if (uploaded.length > 0) {
      setFiles([]);
      setPreviews([]);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Upload garment photos">
        <div className="modal-header">
          <div>
            <h2 style={{ margin: 0, fontSize: 18 }}>Upload Clothing Photo</h2>
            <p className="small muted" style={{ margin: 0 }}>
              Non-destructive: keeps your original untouched and runs local background removal (u2netp ONNX + fallback).
            </p>
          </div>
          <button className="btn btn-ghost" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <form className="modal-body stack" onSubmit={submit}>
          <div
            className="upload-dropzone"
            onClick={() => fileRef.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              handleFiles(e.dataTransfer.files);
            }}
          >
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              multiple
              hidden
              onChange={(e) => handleFiles(e.target.files)}
            />
            <Upload size={26} style={{ color: "var(--accent)", marginBottom: 6 }} />
            <div style={{ fontWeight: 600 }}>
              {files.length > 0
                ? `${files.length} photo${files.length > 1 ? "s" : ""} selected`
                : "Click or drop garment photo(s) here"}
            </div>
            <div className="small muted">JPG, PNG, WebP, BMP, TIFF · max 15 MB · batch supported</div>
          </div>

          {previews.length > 0 && (
            <div className="row" style={{ gap: 10 }}>
              {previews.map((src, i) => (
                <div key={i} className="checker-bg" style={{ width: 92, height: 92, borderRadius: 10, overflow: "hidden", border: "1px solid var(--border)" }}>
                  <img src={src} alt={files[i]?.name} style={{ width: "100%", height: "100%", objectFit: "contain" }} />
                </div>
              ))}
            </div>
          )}

          <div className="form-grid-2">
            <div className="field">
              <label>Garment name (optional for auto-name)</label>
              <input
                className="input"
                placeholder="e.g. Indigo Cotton Kurta"
                value={name}
                disabled={files.length > 1}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div className="field">
              <label>Category (leave blank for low-conf hint)</label>
              <select className="select" value={category} onChange={(e) => setCategory(e.target.value)}>
                <option value="">Auto-suggest (please review after)</option>
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>{formatLabel(c)}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="form-grid-2">
            <div className="field">
              <label>Default formality (1 casual – 5 formal)</label>
              <input
                type="range"
                min={1}
                max={5}
                value={formality}
                onChange={(e) => setFormality(Number(e.target.value))}
              />
              <span className="small muted">Level {formality} / 5</span>
            </div>
            <label className="row" style={{ paddingTop: 18, cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={removeBg}
                onChange={(e) => setRemoveBg(e.target.checked)}
              />
              <span>Remove background automatically (local ONNX)</span>
            </label>
          </div>

          <div className="field">
            <label>Occasions (optional)</label>
            <div className="row">
              {OCCASIONS.map((o) => (
                <button
                  type="button"
                  key={o.value}
                  className={`chip ${selectedOcc.includes(o.value) ? "active" : ""}`}
                  onClick={() => toggleOcc(o.value)}
                >
                  {o.label}
                </button>
              ))}
            </div>
          </div>

          <div className="field">
            <label>Notes (optional — e.g. hem drag, comfort, fabric tag)</label>
            <input className="input" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional personal notes" />
          </div>

          {error && (
            <div className="notice notice-danger row">
              <AlertCircle size={16} />
              <span>{error}</span>
            </div>
          )}

          {results.length > 0 && (
            <div className="stack">
              {results.map((g) => (
                <div key={g.id} className="notice notice-ok row-between">
                  <div className="row">
                    <div className="checker-bg" style={{ width: 52, height: 52, borderRadius: 8, overflow: "hidden" }}>
                      {g.image_thumb_url ? (
                        <img src={g.image_thumb_url} alt={g.name} style={{ width: "100%", height: "100%", objectFit: "contain" }} />
                      ) : (
                        <ImageIcon size={20} />
                      )}
                    </div>
                    <div>
                      <strong><CheckCircle2 size={14} style={{ verticalAlign: "-2px" }} /> {g.name}</strong>
                      <div className="small">
                        Method: <code>{g.processing_method}</code> · Detected colour: <strong>{g.color_main || "unknown"}</strong> (auto — edit anytime)
                      </div>
                      {g.duplicate_warning && <div className="small" style={{ color: "var(--warn)" }}>{g.duplicate_warning}</div>}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="row-between">
            <span className="small muted">EXIF/GPS stripped from processed cutouts. Runs 100% locally.</span>
            <div className="row">
              <button type="button" className="btn" onClick={onClose}>Close</button>
              <button type="submit" className="btn btn-primary" disabled={busy || files.length === 0}>
                {busy ? "Processing locally..." : `Upload & Process${files.length > 1 ? ` (${files.length})` : ""}`}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
