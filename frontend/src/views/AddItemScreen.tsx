import React, { useRef, useState } from "react";
import { motion } from "motion/react";
import { Camera, RotateCcw, Upload } from "lucide-react";
import { api, ApiError } from "../api";
import { CATEGORIES, FITS, PATTERNS, formatLabel } from "../constants";
import type { Garment } from "../types";
import { BASE_DURATIONS, ENTER_EASE, scaleDuration, useMotionScale } from "../motion";
import { CheckmarkDraw, StateNotice, TextDecodeValue } from "../components/Shared";
import { ProgressButton } from "../components/ActionControls";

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
  savePhase: "idle" | "progress" | "done";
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
  const scale = useMotionScale();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [manualOpen, setManualOpen] = useState(false);
  const [manualName, setManualName] = useState("");
  const [manualCat, setManualCat] = useState("shirt");
  const [manualColor, setManualColor] = useState("");
  const [manualFit, setManualFit] = useState("regular");
  const [manualFormality, setManualFormality] = useState(2);
  const [manualPhase, setManualPhase] = useState<"idle" | "progress" | "done">("idle");
  const [manualError, setManualError] = useState("");

  const patchItem = (localId: string, patch: Partial<QueueItem>) => {
    setQueue((prev) =>
      prev.map((item) => (item.localId === localId ? { ...item, ...patch } : item))
    );
  };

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
      savePhase: "idle",
      decodeKey: 0,
    }));
    setQueue((prev) => [...prev, ...additions]);
    for (const item of additions) {
      void uploadSingle(item);
    }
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
          patchItem(item.localId, { phase: "uploading", bytesLoaded: loaded, bytesTotal: total });
        },
        onProcessingStart: () => {
          patchItem(item.localId, { phase: useBg ? "removing_bg" : "uploading" });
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
    patchItem(item.localId, { savePhase: "progress" });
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
      patchItem(item.localId, { savedGarment: updated, savePhase: "done" });
      onItemSaved(updated);
      notify(`Changes saved for ${updated.name}`);
      window.setTimeout(() => patchItem(item.localId, { savePhase: "idle" }), 1400);
    } catch (err) {
      patchItem(item.localId, {
        savePhase: "idle",
        error: err instanceof Error ? err.message : "Could not save edits. Retry in a moment.",
      });
    }
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setManualPhase("progress");
    setManualError("");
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
      setManualPhase("done");
      setManualName("");
      setManualColor("");
      notify(`Item added: ${created.name}`);
      window.setTimeout(() => setManualPhase("idle"), 1600);
    } catch (err) {
      setManualPhase("idle");
      setManualError(
        err instanceof Error ? err.message : "Could not save item. Check the server and retry."
      );
    }
  };

  const activeUpload = queue.find((q) => q.phase === "uploading" || q.phase === "removing_bg");
  const activePct = activeUpload
    ? activeUpload.phase === "removing_bg"
      ? 1
      : activeUpload.bytesLoaded / Math.max(1, activeUpload.bytesTotal)
    : 0;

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
          ref={fileInputRef}
          type="file"
          accept=".jpg,.jpeg,.png,.webp,.gif,.bmp,.tiff,.tif,.heic,.heif,.avif,image/jpeg,image/png,image/webp,image/gif,image/bmp,image/tiff,image/heic,image/heif,image/avif"
          multiple
          hidden
          onChange={(e) => {
            enqueueFiles(e.target.files);
            e.target.value = "";
          }}
        />
        <input
          id="camera-file-input"
          ref={cameraInputRef}
          type="file"
          accept=".jpg,.jpeg,.png,.webp,.gif,.bmp,.tiff,.tif,.heic,.heif,.avif,image/jpeg,image/png,image/webp,image/gif,image/bmp,image/tiff,image/heic,image/heif,image/avif"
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
          Batch upload supported for JPG, PNG, WebP, GIF, BMP, TIFF, HEIC, HEIF, and AVIF up to 15 MB each (SVG rejected).
        </p>
        <div className="row-12" style={{ marginTop: 8, justifyContent: "center" }}>
          <ProgressButton
            phase={
              activeUpload
                ? "progress"
                : queue.some((q) => q.phase === "done")
                ? "done"
                : "idle"
            }
            progress={activeUpload ? activePct : 0}
            idleLabel="Upload photos"
            progressLabel={
              activeUpload?.phase === "removing_bg"
                ? "Removing background"
                : `Uploading ${Math.round(activePct * 100)}%`
            }
            doneLabel="Upload more"
            disabled={isOffline}
            onClick={() => fileInputRef.current?.click()}
          />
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
                transition={{ duration: scaleDuration(BASE_DURATIONS.screen, scale), ease: ENTER_EASE }}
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
                  <div className="row-between">
                    <div className="stack-4">
                      <span className="h-sub">{item.name || item.file.name}</span>
                      <span className="text-small text-muted">
                        {isUploading && `Sending photo: ${pct}% (${Math.round(item.bytesLoaded / 1024)} of ${Math.round(item.bytesTotal / 1024)} KB)`}
                        {isRemoving && "Removing background"}
                        {item.phase === "done" &&
                          `Processed via ${item.savedGarment?.processing_method}. Review detected tags below.`}
                        {item.phase === "error" && (
                          <span className="text-accent">{item.error}</span>
                        )}
                      </span>
                    </div>

                    {item.phase === "done" && (
                      <span className="row-8 text-small">
                        <CheckmarkDraw size={24} />
                        <span>Saved</span>
                      </span>
                    )}
                  </div>

                  {item.phase === "done" && item.savedGarment && (
                    <div className="stack-16">
                      {/* Prominent detected tag summary decoding left-to-right over 600ms */}
                      <div className="row-12">
                        <span className="text-body">
                          <strong>Category:</strong>{" "}
                          <TextDecodeValue
                            key={`c-${item.decodeKey}`}
                            value={formatLabel(item.savedGarment.category)}
                            active
                          />
                        </span>
                        <span className="text-body">
                          <strong>Color:</strong>{" "}
                          <TextDecodeValue
                            key={`cl-${item.decodeKey}`}
                            value={formatLabel(item.savedGarment.color_main || "unknown")}
                            active
                          />
                        </span>
                        <span className="text-body">
                          <strong>Pattern:</strong>{" "}
                          <TextDecodeValue
                            key={`p-${item.decodeKey}`}
                            value={formatLabel(item.savedGarment.pattern)}
                            active
                          />
                        </span>
                      </div>

                      <div className="form-grid">
                        <div className="field">
                          <label className="field-label" htmlFor={`name-${item.localId}`}>Name</label>
                          <input
                            id={`name-${item.localId}`}
                            className="input"
                            value={item.name}
                            onChange={(e) => patchItem(item.localId, { name: e.target.value })}
                          />
                        </div>
                        <div className="field">
                          <label className="field-label" htmlFor={`cat-${item.localId}`}>Category</label>
                          <select
                            id={`cat-${item.localId}`}
                            className="select"
                            value={item.category}
                            onChange={(e) => patchItem(item.localId, { category: e.target.value })}
                          >
                            {CATEGORIES.map((c) => <option key={c} value={c}>{formatLabel(c)}</option>)}
                          </select>
                        </div>
                        <div className="field">
                          <label className="field-label" htmlFor={`col-${item.localId}`}>Color</label>
                          <input
                            id={`col-${item.localId}`}
                            className="input"
                            value={item.colorMain}
                            onChange={(e) => patchItem(item.localId, { colorMain: e.target.value })}
                          />
                        </div>
                        <div className="field">
                          <label className="field-label" htmlFor={`pat-${item.localId}`}>Pattern</label>
                          <select
                            id={`pat-${item.localId}`}
                            className="select"
                            value={item.pattern}
                            onChange={(e) => patchItem(item.localId, { pattern: e.target.value })}
                          >
                            {PATTERNS.map((p) => <option key={p} value={p}>{formatLabel(p)}</option>)}
                          </select>
                        </div>
                      </div>

                      <div className="row-12">
                        <ProgressButton
                          phase={item.savePhase}
                          progress={item.savePhase === "progress" ? 0.65 : item.savePhase === "done" ? 1 : 0}
                          idleLabel="Save changes"
                          progressLabel="Saving"
                          doneLabel="Saved"
                          variant="default"
                          onClick={() => void saveEdits(item)}
                        />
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
                      <button type="button" className="btn" onClick={() => void uploadSingle(item, true)}>
                        Retry upload
                      </button>
                      <button type="button" className="btn btn-ghost" onClick={() => void uploadSingle(item, false)}>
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
                <label className="field-label" htmlFor="manual-name">Name (optional)</label>
                <input id="manual-name" className="input" value={manualName} onChange={(e) => setManualName(e.target.value)} placeholder="For example, Blue linen shirt" />
              </div>
              <div className="field">
                <label className="field-label" htmlFor="manual-category">Category</label>
                <select id="manual-category" className="select" value={manualCat} onChange={(e) => setManualCat(e.target.value)}>
                  {CATEGORIES.map((c) => <option key={c} value={c}>{formatLabel(c)}</option>)}
                </select>
              </div>
              <div className="field">
                <label className="field-label" htmlFor="manual-color">Main color (optional)</label>
                <input id="manual-color" className="input" value={manualColor} onChange={(e) => setManualColor(e.target.value)} placeholder="For example, indigo" />
              </div>
              <div className="field">
                <label className="field-label" htmlFor="manual-fit">Fit</label>
                <select id="manual-fit" className="select" value={manualFit} onChange={(e) => setManualFit(e.target.value)}>
                  {FITS.map((f) => <option key={f} value={f}>{formatLabel(f)}</option>)}
                </select>
              </div>
            </div>
            <div className="field" style={{ maxWidth: 280 }}>
              <label className="field-label" htmlFor="manual-formality">Formality ({manualFormality} of 5)</label>
              <input id="manual-formality" type="range" min={1} max={5} value={manualFormality} onChange={(e) => setManualFormality(Number(e.target.value))} />
            </div>
            {manualError && <p className="text-small text-accent">{manualError}</p>}
            <div className="row-12">
              <ProgressButton
                type="submit"
                phase={manualPhase}
                progress={manualPhase === "progress" ? 0.65 : manualPhase === "done" ? 1 : 0}
                idleLabel="Save item"
                progressLabel="Saving"
                doneLabel="Saved"
                disabled={isOffline}
              />
            </div>
          </form>
        )}
      </div>
    </section>
  );
};
