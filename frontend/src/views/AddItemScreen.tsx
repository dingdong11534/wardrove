import React, { useRef, useState } from "react";
import { motion } from "motion/react";
import { Camera, Upload, RotateCcw } from "lucide-react";
import { api, ApiError } from "../api";
import { CATEGORIES, FITS, PATTERNS, formatLabel } from "../constants";
import type { Garment } from "../types";
import { CheckmarkDraw, ENTER_EASE, StateNotice, TextDecodeValue } from "../components/Shared";

interface QueueItem {
  localId: string;
  file: File;
  previewUrl: string;
  phase: "ready" | "uploading" | "removing_bg" | "done" | "error";
  bytesLoaded: number;
  bytesTotal: number;
  error: string;
  removeBg: boolean;
  name: string;
  category: string;
  colorMain: string;
  pattern: string;
  fit: string;
  fabric: string;
  formality: number;
  savedGarment: Garment | null;
  decodeKey: number;
}

interface Props {
  isOffline: boolean;
  onItemSaved: (g: Garment) => void;
  onDone: () => void;
  notify: (text: string) => void;
}

export const AddItemScreen: React.FC<Props> = ({
  isOffline,
  onItemSaved,
  onDone,
  notify,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [manualOpen, setManualOpen] = useState(false);
  const [manualName, setManualName] = useState("");
  const [manualCat, setManualCat] = useState("shirt");
  const [manualColor, setManualColor] = useState("");
  const [manualFit, setManualFit] = useState("regular");
  const [manualFormality, setManualFormality] = useState(2);
  const [manualBusy, setManualBusy] = useState(false);
  const [manualError, setManualError] = useState("");
  const [manualSaved, setManualSaved] = useState(false);

  const enqueueFiles = (list: FileList | null) => {
    if (!list || list.length === 0) return;
    const additions: QueueItem[] = Array.from(list).map((file, idx) => ({
      localId: `${Date.now()}_${idx}_${file.name}`,
      file,
      previewUrl: URL.createObjectURL(file),
      phase: "ready",
      bytesLoaded: 0,
      bytesTotal: file.size || 1,
      error: "",
      removeBg: true,
      name: "",
      category: "",
      colorMain: "",
      pattern: "",
      fit: "",
      fabric: "",
      formality: 2,
      savedGarment: null,
      decodeKey: 0,
    }));
    setQueue((prev) => [...prev, ...additions]);
    // Begin processing each uploaded photo immediately in the background
    for (const item of additions) {
      void uploadSingle(item);
    }
  };

  const patchItem = (localId: string, patch: Partial<QueueItem>) => {
    setQueue((prev) =>
      prev.map((item) => (item.localId === localId ? { ...item, ...patch } : item))
    );
  };

  const uploadSingle = async (item: QueueItem, overrideRemoveBg?: boolean) => {
    const useBg = overrideRemoveBg ?? item.removeBg;
    patchItem(item.localId, {
      phase: "uploading",
      bytesLoaded: 0,
      bytesTotal: item.file.size || 1,
      error: "",
      removeBg: useBg,
    });
    const fd = new FormData();
    fd.append("file", item.file);
    fd.append("remove_bg", String(useBg));
    if (item.name.trim()) fd.append("name", item.name.trim());
    if (item.category) fd.append("category", item.category);
    if (item.colorMain.trim()) fd.append("color_main", item.colorMain.trim());
    if (item.pattern) fd.append("pattern", item.pattern);
    if (item.fit) fd.append("fit", item.fit);
    if (item.fabric.trim()) fd.append("fabric", item.fabric.trim());
    fd.append("formality", String(item.formality));

    try {
      const saved = await api.uploadGarment(fd, {
        onBytesProgress: (loaded, total) => {
          patchItem(item.localId, {
            phase: "uploading",
            bytesLoaded: loaded,
            bytesTotal: total,
          });
        },
        onProcessingStart: () => {
          patchItem(item.localId, {
            phase: useBg ? "removing_bg" : "uploading",
          });
        },
      });
      patchItem(item.localId, {
        phase: "done",
        savedGarment: saved,
        name: item.name || saved.name,
        category: saved.category,
        colorMain: saved.color_main,
        pattern: saved.pattern,
        fit: saved.fit === "unknown" ? "" : saved.fit,
        decodeKey: Date.now(),
      });
      onItemSaved(saved);
      notify(`Item added: ${saved.name}`);
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : "Upload failed. Check the image file and try again.";
      patchItem(item.localId, { phase: "error", error: msg });
    }
  };

  const retryCutout = async (item: QueueItem, preferOnnx: boolean) => {
    if (!item.savedGarment) {
      void uploadSingle(item, preferOnnx);
      return;
    }
    patchItem(item.localId, { phase: "removing_bg", error: "" });
    try {
      const updated = await api.reprocessGarment(item.savedGarment.id, preferOnnx);
      patchItem(item.localId, {
        phase: "done",
        savedGarment: updated,
        category: updated.category,
        colorMain: updated.color_main,
        pattern: updated.pattern,
        decodeKey: Date.now(),
      });
      onItemSaved(updated);
      notify(`Background updated for ${updated.name}`);
    } catch (err) {
      patchItem(item.localId, {
        phase: "error",
        error: err instanceof Error ? err.message : "Could not retry background removal.",
      });
    }
  };

  const saveEdits = async (item: QueueItem) => {
    if (!item.savedGarment) return;
    try {
      const updated = await api.updateGarment(item.savedGarment.id, {
        name: item.name.trim() || item.savedGarment.name,
        category: item.category || item.savedGarment.category,
        color_main: item.colorMain.trim(),
        pattern: item.pattern || "unknown",
        fit: item.fit || "unknown",
        fabric: item.fabric.trim(),
        formality: item.formality,
      });
      patchItem(item.localId, { savedGarment: updated });
      onItemSaved(updated);
      notify(`Changes saved for ${updated.name}`);
    } catch (err) {
      patchItem(item.localId, {
        error: err instanceof Error ? err.message : "Could not save edits. Retry in a moment.",
      });
    }
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setManualBusy(true);
    setManualError("");
    setManualSaved(false);
    try {
      const nameVal =
        manualName.trim() ||
        `${manualColor ? formatLabel(manualColor) + " " : ""}${formatLabel(manualCat)}`;
      const created = await api.createGarment({
        name: nameVal,
        category: manualCat,
        color_main: manualColor.trim(),
        fit: manualFit,
        formality: manualFormality,
      });
      onItemSaved(created);
      setManualSaved(true);
      setManualName("");
      setManualColor("");
      notify(`Item added: ${created.name}`);
    } catch (err) {
      setManualError(
        err instanceof Error ? err.message : "Could not save item. Check the server and retry."
      );
    } finally {
      setManualBusy(false);
    }
  };

  return (
    <section className="upload-layout" aria-labelledby="add-heading">
      <div className="screen-header" style={{ marginBottom: 0 }}>
        <div className="stack-4">
          <h1 id="add-heading" className="h-screen">
            Add item
          </h1>
          <p className="text-body text-muted">
            Select one or several photos. Background removal runs automatically and no field is required.
          </p>
        </div>
        {queue.length > 0 && (
          <button type="button" className="btn" onClick={onDone}>
            Open wardrobe
          </button>
        )}
      </div>

      {isOffline && (
        <StateNotice
          title="Server is offline"
          body="Start the local Wardrobe backend on port 8000 before uploading photos or saving items."
        />
      )}

      {/* Upload dropzone + camera (non-nested interactive controls) */}
      <div
        className="upload-zone"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          enqueueFiles(e.dataTransfer.files);
        }}
      >
        <input
          id="batch-file-input"
          name="garment-files"
          ref={fileInputRef}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(e) => {
            enqueueFiles(e.target.files);
            e.target.value = "";
          }}
        />
        <input
          id="camera-file-input"
          name="garment-camera"
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          hidden
          onChange={(e) => {
            enqueueFiles(e.target.files);
            e.target.value = "";
          }}
        />

        <Upload size={24} aria-hidden="true" />
        <p className="text-lead" style={{ fontWeight: 500 }}>
          Drop clothing photos here or choose files
        </p>
        <p className="text-small text-muted">
          Batch upload supported for JPG, PNG, WebP, BMP, and TIFF up to 15 MB each.
        </p>
        <div className="row-12" style={{ marginTop: 8, justifyContent: "center" }}>
          <button
            type="button"
            className="btn btn-primary"
            disabled={isOffline}
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload size={16} aria-hidden="true" />
            <span>Upload photos</span>
          </button>
          <button
            type="button"
            className="btn"
            disabled={isOffline}
            onClick={() => cameraInputRef.current?.click()}
          >
            <Camera size={16} aria-hidden="true" />
            <span>Take photo</span>
          </button>
        </div>
      </div>

      {/* Processing Queue */}
      {queue.length > 0 && (
        <div className="stack-4" aria-label="Uploaded items queue">
          <h2 className="h-section">Uploaded items</h2>
          {queue.map((item) => {
            const pct = Math.round((item.bytesLoaded / Math.max(1, item.bytesTotal)) * 100);
            const imgSrc =
              item.savedGarment?.image_thumb_url ||
              item.savedGarment?.image_processed_url ||
              item.previewUrl;
            const isUploading = item.phase === "uploading";
            const isRemoving = item.phase === "removing_bg";

            return (
              <motion.div
                key={item.localId}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.22, ease: ENTER_EASE }}
                className="upload-queue-row"
              >
                <div className="garment-photo-frame">
                  <img
                    src={imgSrc}
                    alt={item.name || item.file.name}
                    width={400}
                    height={500}
                  />
                </div>

                <div className="stack-12">
                  {/* Status + Button-to-progress bar */}
                  <div className="row-between">
                    <div className="stack-4">
                      <span className="h-sub">{item.name || item.file.name}</span>
                      <span className="text-small text-muted">
                        {isUploading && `Sending photo: ${pct}% (${Math.round(item.bytesLoaded / 1024)} of ${Math.round(item.bytesTotal / 1024)} KB)`}
                        {isRemoving && "Removing background"}
                        {item.phase === "done" &&
                          `Saved using ${item.savedGarment?.processing_method}. Detected tags can be edited below.`}
                        {item.phase === "error" && (
                          <span className="text-accent">{item.error}</span>
                        )}
                      </span>
                    </div>

                    {item.phase === "done" && (
                      <span className="row-8 text-small" style={{ color: "var(--ink)" }}>
                        <CheckmarkDraw size={18} />
                        <span>Saved</span>
                      </span>
                    )}
                  </div>

                  {(isUploading || isRemoving) && (
                    <button type="button" className="btn progress-btn" disabled>
                      <span
                        className="progress-fill"
                        style={{ width: isRemoving ? "100%" : `${pct}%` }}
                      />
                      <span>
                        {isRemoving ? "Removing background" : `Uploading ${pct}%`}
                      </span>
                    </button>
                  )}

                  {/* Editable detected details (Text decode on detected values once under 600ms) */}
                  {item.phase === "done" && item.savedGarment && (
                    <div className="stack-16">
                      <div className="form-grid">
                        <div className="field">
                          <label className="field-label" htmlFor={`name-${item.localId}`}>
                            Name
                          </label>
                          <input
                            id={`name-${item.localId}`}
                            name={`name-${item.localId}`}
                            className="input"
                            value={item.name}
                            onChange={(e) => patchItem(item.localId, { name: e.target.value })}
                          />
                        </div>

                        <div className="field">
                          <label className="field-label" htmlFor={`cat-${item.localId}`}>
                            Category (detected:{" "}
                            <TextDecodeValue
                              key={`c-${item.decodeKey}`}
                              value={formatLabel(item.savedGarment.category)}
                              active={true}
                            />
                            )
                          </label>
                          <select
                            id={`cat-${item.localId}`}
                            name={`cat-${item.localId}`}
                            className="select"
                            value={item.category}
                            onChange={(e) => patchItem(item.localId, { category: e.target.value })}
                          >
                            {CATEGORIES.map((c) => (
                              <option key={c} value={c}>
                                {formatLabel(c)}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="field">
                          <label className="field-label" htmlFor={`col-${item.localId}`}>
                            Color (detected:{" "}
                            <TextDecodeValue
                              key={`cl-${item.decodeKey}`}
                              value={formatLabel(item.savedGarment.color_main || "unknown")}
                              active={true}
                            />
                            )
                          </label>
                          <input
                            id={`col-${item.localId}`}
                            name={`col-${item.localId}`}
                            className="input"
                            value={item.colorMain}
                            onChange={(e) => patchItem(item.localId, { colorMain: e.target.value })}
                            placeholder="Optional color name"
                          />
                        </div>

                        <div className="field">
                          <label className="field-label" htmlFor={`pat-${item.localId}`}>
                            Pattern (detected:{" "}
                            <TextDecodeValue
                              key={`p-${item.decodeKey}`}
                              value={formatLabel(item.savedGarment.pattern)}
                              active={true}
                            />
                            )
                          </label>
                          <select
                            id={`pat-${item.localId}`}
                            name={`pat-${item.localId}`}
                            className="select"
                            value={item.pattern}
                            onChange={(e) => patchItem(item.localId, { pattern: e.target.value })}
                          >
                            {PATTERNS.map((p) => (
                              <option key={p} value={p}>
                                {formatLabel(p)}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <div className="row-12">
                        <button
                          type="button"
                          className="btn"
                          onClick={() => void saveEdits(item)}
                        >
                          Save changes
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost"
                          onClick={() => void retryCutout(item, true)}
                        >
                          <RotateCcw size={16} aria-hidden="true" />
                          <span>Retry background removal</span>
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost"
                          onClick={() => void retryCutout(item, false)}
                        >
                          Try simple cutout
                        </button>
                      </div>
                    </div>
                  )}

                  {item.phase === "error" && (
                    <div className="row-12">
                      <button
                        type="button"
                        className="btn"
                        onClick={() => void uploadSingle(item, true)}
                      >
                        Retry upload
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost"
                        onClick={() => void uploadSingle(item, false)}
                      >
                        Skip background removal
                      </button>
                    </div>
                  )}
                </div>
              </motion.div>
            );
          })}
        </div>
      )}

      <hr className="divider" />

      {/* Optional manual entry without photo */}
      <div className="stack-16">
        <button
          type="button"
          className="btn btn-ghost"
          style={{ alignSelf: "flex-start", paddingLeft: 0 }}
          aria-expanded={manualOpen}
          onClick={() => setManualOpen((v) => !v)}
        >
          {manualOpen ? "Hide manual entry" : "Add an item without a photo"}
        </button>

        {manualOpen && (
          <form className="stack-16" onSubmit={handleManualSubmit} style={{ maxWidth: 640 }}>
            <div className="form-grid">
              <div className="field">
                <label className="field-label" htmlFor="manual-name">
                  Name (optional)
                </label>
                <input
                  id="manual-name"
                  name="manual-name"
                  className="input"
                  value={manualName}
                  onChange={(e) => setManualName(e.target.value)}
                  placeholder="For example, Blue linen shirt"
                />
              </div>
              <div className="field">
                <label className="field-label" htmlFor="manual-category">
                  Category
                </label>
                <select
                  id="manual-category"
                  name="manual-category"
                  className="select"
                  value={manualCat}
                  onChange={(e) => setManualCat(e.target.value)}
                >
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {formatLabel(c)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label className="field-label" htmlFor="manual-color">
                  Main color (optional)
                </label>
                <input
                  id="manual-color"
                  name="manual-color"
                  className="input"
                  value={manualColor}
                  onChange={(e) => setManualColor(e.target.value)}
                  placeholder="For example, indigo"
                />
              </div>
              <div className="field">
                <label className="field-label" htmlFor="manual-fit">
                  Fit
                </label>
                <select
                  id="manual-fit"
                  name="manual-fit"
                  className="select"
                  value={manualFit}
                  onChange={(e) => setManualFit(e.target.value)}
                >
                  {FITS.map((f) => (
                    <option key={f} value={f}>
                      {formatLabel(f)}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="field" style={{ maxWidth: 280 }}>
              <label className="field-label" htmlFor="manual-formality">
                Formality ({manualFormality} of 5)
              </label>
              <input
                id="manual-formality"
                name="manual-formality"
                type="range"
                min={1}
                max={5}
                value={manualFormality}
                onChange={(e) => setManualFormality(Number(e.target.value))}
              />
            </div>

            {manualError && <p className="text-small text-accent">{manualError}</p>}

            <div className="row-12">
              <button type="submit" className="btn btn-primary" disabled={manualBusy || isOffline}>
                {manualSaved ? <CheckmarkDraw size={16} /> : null}
                <span>{manualBusy ? "Saving" : "Save item"}</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </section>
  );
};
