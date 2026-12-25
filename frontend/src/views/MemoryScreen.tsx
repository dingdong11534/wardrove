import React, { useCallback, useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import { api } from "../api";
import type { MemoryItem } from "../types";
import { StateNotice } from "../components/Shared";

interface Props {
  onBack: () => void;
  notify: (text: string) => void;
}

export const MemoryScreen: React.FC<Props> = ({ onBack, notify }) => {
  const [items, setItems] = useState<MemoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [edits, setEdits] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await api.listMemory();
      setItems(res.items);
      const map: Record<string, string> = {};
      for (const it of res.items) {
        map[it.id] = typeof it.value === "string" ? it.value : JSON.stringify(it.value);
      }
      setEdits(map);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load stylist memory.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSave = async (item: MemoryItem) => {
    const val = (edits[item.id] || "").trim();
    if (!val) return;
    try {
      await api.patchMemory(item.id, { value: val, kind: item.kind });
      notify("Preference updated");
      await load();
    } catch (err) {
      notify(err instanceof Error ? err.message : "Could not update preference.");
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await api.deleteMemory(id);
      setItems((prev) => prev.filter((x) => x.id !== id));
      notify("Preference forgotten");
    } catch (err) {
      notify(err instanceof Error ? err.message : "Could not delete preference.");
    }
  };

  return (
    <section className="stack-24" aria-labelledby="memory-heading" style={{ maxWidth: 780 }}>
      <div className="screen-header">
        <div className="stack-4">
          <h1 id="memory-heading" className="h-screen">What the stylist knows about me</h1>
          <p className="text-body text-muted">
            Every preference learned from stylist chats appears here. Mood notes are only ever saved if you explicitly agree.
          </p>
        </div>
        <button type="button" className="btn" onClick={onBack}>Back to stylist</button>
      </div>

      {error && <StateNotice title="Could not load memory" body={error} onAction={() => void load()} actionLabel="Retry" />}

      {!loading && items.length === 0 && (
        <StateNotice
          title="Nothing saved yet"
          body="As you approve preference suggestions in the stylist chat, they will appear here so you can edit or delete them anytime."
        />
      )}

      <div className="stack-12">
        {items.map((it) => (
          <div key={it.id} className="diary-card glass-surface stack-8">
            <div className="row-between">
              <span className="text-small text-muted">
                {it.kind} — {it.pref_key} (source: {it.source})
              </span>
              <button type="button" className="btn btn-icon" aria-label={`Delete ${it.pref_key}`} onClick={() => void handleDelete(it.id)}>
                <Trash2 size={15} />
              </button>
            </div>
            <div className="row-8">
              <input
                className="input"
                value={edits[it.id] || ""}
                onChange={(e) => setEdits((prev) => ({ ...prev, [it.id]: e.target.value }))}
              />
              <button type="button" className="btn btn-primary" onClick={() => void handleSave(it)}>Save</button>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
};
