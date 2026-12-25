import React, { useCallback, useEffect, useState } from "react";
import { Calendar, Plus, Trash2, Upload } from "lucide-react";
import { api } from "../api";
import type { DiaryEntry, Garment } from "../types";
import { StateNotice } from "../components/Shared";

const ACCEPT_IMAGES =
  ".jpg,.jpeg,.png,.webp,.gif,.bmp,.tiff,.tif,.heic,.heif,.avif,image/jpeg,image/png,image/webp,image/gif,image/bmp,image/tiff,image/heic,image/heif,image/avif";

interface Props {
  garments: Garment[];
  notify: (text: string) => void;
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export const DiaryScreen: React.FC<Props> = ({ garments, notify }) => {
  const [entries, setEntries] = useState<DiaryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [viewMode, setViewMode] = useState<"list" | "calendar">("list");

  const [editingId, setEditingId] = useState<string | null>(null);
  const [wornDate, setWornDate] = useState(todayIso());
  const [customName, setCustomName] = useState("");
  const [notes, setNotes] = useState("");
  const [rating, setRating] = useState<number>(4);
  const [moodLabel, setMoodLabel] = useState("");
  const [saveMood, setSaveMood] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await api.listDiary();
      setEntries(res.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load wear diary.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const resetForm = () => {
    setEditingId(null);
    setWornDate(todayIso());
    setCustomName("");
    setNotes("");
    setRating(4);
    setMoodLabel("");
    setSaveMood(false);
    setSelectedIds([]);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        worn_date: wornDate,
        garment_ids: selectedIds,
        custom_name: customName.trim(),
        notes: notes.trim(),
        rating,
        mood_label: moodLabel.trim(),
        save_mood: saveMood && Boolean(moodLabel.trim()),
      };
      if (editingId) {
        await api.updateDiary(editingId, payload);
        notify("Diary entry updated");
      } else {
        await api.createDiary(payload);
        notify("Logged to wear diary");
      }
      resetForm();
      await load();
    } catch (err) {
      notify(err instanceof Error ? err.message : "Could not save diary entry.");
    } finally {
      setSaving(false);
    }
  };

  const handleEdit = (entry: DiaryEntry) => {
    setEditingId(entry.id);
    setWornDate(entry.worn_date);
    setCustomName(entry.custom_name);
    setNotes(entry.notes);
    setRating(entry.rating ?? 4);
    setMoodLabel(entry.mood_label || "");
    setSaveMood(Boolean(entry.mood_label));
    setSelectedIds(entry.garment_ids || []);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handlePhotoUpload = async (entryId: string, file: File) => {
    try {
      await api.uploadDiaryPhoto(entryId, file);
      notify("Wearing photo saved (location metadata stripped)");
      await load();
    } catch (err) {
      notify(err instanceof Error ? err.message : "Could not upload photo (SVG rejected).");
    }
  };

  const handleDelete = async (entry: DiaryEntry) => {
    try {
      await api.deleteDiary(entry.id);
      setEntries((prev) => prev.filter((x) => x.id !== entry.id));
      notify("Diary entry removed");
    } catch (err) {
      notify(err instanceof Error ? err.message : "Could not delete entry.");
    }
  };

  const toggleGarment = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  // Group entries by date for calendar grid
  const byDate = new Map<string, DiaryEntry[]>();
  for (const ent of entries) {
    const list = byDate.get(ent.worn_date) || [];
    list.push(ent);
    byDate.set(ent.worn_date, list);
  }
  const monthPrefix = wornDate.slice(0, 7);
  const daysInMonth = (() => {
    const [y, m] = monthPrefix.split("-").map(Number);
    const total = new Date(y, m, 0).getDate();
    return Array.from({ length: total }, (_, i) => `${monthPrefix}-${String(i + 1).padStart(2, "0")}`);
  })();

  return (
    <section className="stack-24" aria-labelledby="diary-heading" style={{ maxWidth: 960 }}>
      <div className="screen-header">
        <div className="stack-4">
          <h1 id="diary-heading" className="h-screen">Wear diary</h1>
          <p className="text-body text-muted">
            Record what you wore, rate comfort, and optionally attach a wearing photo. Location metadata is stripped on upload.
          </p>
        </div>
        <div className="row-8">
          <button type="button" className={viewMode === "list" ? "btn btn-primary" : "btn"} onClick={() => setViewMode("list")}>
            List
          </button>
          <button type="button" className={viewMode === "calendar" ? "btn btn-primary" : "btn"} onClick={() => setViewMode("calendar")}>
            <Calendar size={16} aria-hidden="true" />
            <span>Calendar</span>
          </button>
        </div>
      </div>

      <form className="diary-card glass-surface stack-12" onSubmit={(e) => void handleSubmit(e)}>
        <div className="row-between">
          <h2 className="h-sub">{editingId ? "Edit entry" : "Log a day"}</h2>
          {editingId && (
            <button type="button" className="btn btn-ghost" onClick={resetForm}>Cancel edit</button>
          )}
        </div>

        <div className="two-col">
          <label className="field">
            <span className="field-label">Date</span>
            <input className="input" type="date" value={wornDate} onChange={(e) => setWornDate(e.target.value)} required />
          </label>
          <label className="field">
            <span className="field-label">Outfit name</span>
            <input className="input" type="text" value={customName} onChange={(e) => setCustomName(e.target.value)} placeholder="Presentation kurta look" />
          </label>
        </div>

        <div className="two-col">
          <label className="field">
            <span className="field-label">Rating (1–5)</span>
            <select className="select" value={rating} onChange={(e) => setRating(Number(e.target.value))}>
              <option value={5}>5 — Great</option>
              <option value={4}>4 — Good</option>
              <option value={3}>3 — Okay</option>
              <option value={2}>2 — Needs tweaking</option>
              <option value={1}>1 — Uncomfortable</option>
            </select>
          </label>
          <label className="field">
            <span className="field-label">Mood note (optional, never saved without checkbox)</span>
            <input className="input" type="text" value={moodLabel} onChange={(e) => setMoodLabel(e.target.value)} placeholder="calm, tired, confident" />
          </label>
        </div>

        {moodLabel.trim() && (
          <label className="row-8" style={{ cursor: "pointer" }}>
            <input type="checkbox" checked={saveMood} onChange={(e) => setSaveMood(e.target.checked)} />
            <span className="text-small">Save this mood note with the diary entry</span>
          </label>
        )}

        <label className="field">
          <span className="field-label">Notes</span>
          <textarea className="textarea" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="How did it feel in the weather and throughout the day?" />
        </label>

        {garments.length > 0 && (
          <div className="stack-8">
            <span className="field-label">Pieces worn ({selectedIds.length})</span>
            <div className="row-8" style={{ maxHeight: 132, overflowY: "auto" }}>
              {garments.slice(0, 30).map((g) => {
                const picked = selectedIds.includes(g.id);
                return (
                  <button
                    key={g.id}
                    type="button"
                    className={picked ? "btn btn-primary" : "btn"}
                    style={{ minHeight: 36, padding: "0 10px", fontSize: 13 }}
                    onClick={() => toggleGarment(g.id)}
                  >
                    {g.name}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <button type="submit" className="btn btn-primary" disabled={saving}>
          <Plus size={16} aria-hidden="true" />
          <span>{saving ? "Saving..." : editingId ? "Update entry" : "Add diary entry"}</span>
        </button>
      </form>

      {error && <StateNotice title="Could not load diary" body={error} onAction={() => void load()} actionLabel="Retry" />}
      {!loading && entries.length === 0 && (
        <StateNotice title="No days logged yet" body="Add today or any past day above to start rotating neglected pieces better." />
      )}

      {viewMode === "calendar" && entries.length > 0 && (
        <div className="diary-calendar-grid">
          {daysInMonth.map((d) => {
            const list = byDate.get(d) || [];
            return (
              <button
                key={d}
                type="button"
                className={`diary-cal-cell ${list.length > 0 ? "has-entry" : ""}`}
                onClick={() => {
                  setWornDate(d);
                  if (list[0]) handleEdit(list[0]);
                }}
              >
                <span className="tabular-num text-small">{Number(d.slice(8))}</span>
                {list.length > 0 && <span className="text-small" style={{ fontWeight: 500 }}>{list[0].custom_name || `${list.length} look`}</span>}
              </button>
            );
          })}
        </div>
      )}

      {viewMode === "list" && entries.length > 0 && (
        <div className="stack-12">
          {entries.map((ent) => (
            <article key={ent.id} className="diary-card glass-surface stack-8">
              <div className="row-between">
                <div className="stack-4">
                  <span className="text-small text-muted tabular-num">{ent.worn_date}</span>
                  <h3 className="h-sub">{ent.custom_name || "Logged outfit"}</h3>
                </div>
                <div className="row-8">
                  {ent.rating && <span className="text-small tabular-num">Rating {ent.rating}/5</span>}
                  <button type="button" className="btn" style={{ minHeight: 36 }} onClick={() => handleEdit(ent)}>Edit</button>
                  <button type="button" className="btn btn-icon" aria-label="Delete diary entry" onClick={() => void handleDelete(ent)}>
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>
              {ent.photo_url && (
                <img src={ent.photo_url} alt={ent.custom_name || "Wearing photo"} className="diary-photo" />
              )}
              {ent.notes && <p className="text-body">{ent.notes}</p>}
              {ent.mood_label && <p className="text-small text-muted">Mood note: {ent.mood_label}</p>}
              <div className="row-8">
                <label className="btn" style={{ minHeight: 36, fontSize: 13 }}>
                  <Upload size={14} aria-hidden="true" />
                  <span>{ent.photo_url ? "Replace photo" : "Add wearing photo"}</span>
                  <input
                    type="file"
                    accept={ACCEPT_IMAGES}
                    style={{ display: "none" }}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handlePhotoUpload(ent.id, f);
                      e.target.value = "";
                    }}
                  />
                </label>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
};
