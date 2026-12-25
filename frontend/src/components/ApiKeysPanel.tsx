import React, { useCallback, useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Trash2 } from "lucide-react";
import { api } from "../api";
import type { AiKeyInfo, AiProviderId } from "../types";

interface Props {
  isGuest: boolean;
  notify: (text: string) => void;
}

const PROVIDER_LABELS: Record<AiProviderId, string> = {
  gemini: "Google Gemini",
  groq: "Groq (separate from xAI Grok)",
  xai: "xAI Grok (separate from Groq)",
};

export const ApiKeysPanel: React.FC<Props> = ({ isGuest, notify }) => {
  const [keys, setKeys] = useState<AiKeyInfo[]>([]);
  const [envKeys, setEnvKeys] = useState<AiKeyInfo[]>([]);
  const [activeKey, setActiveKey] = useState<{ id: string; provider: AiProviderId; last4: string; source: string } | null>(null);
  const [isOwner, setIsOwner] = useState(false);
  const [masterConfigured, setMasterConfigured] = useState(true);
  const [provider, setProvider] = useState<AiProviderId>("gemini");
  const [label, setLabel] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [saving, setSaving] = useState(false);
  const [probeResults, setProbeResults] = useState<Record<string, Record<string, string>>>({});
  const [testingId, setTestingId] = useState<string | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const res = await api.listAiKeys();
      setKeys(res.keys || []);
      setEnvKeys(res.env_keys || []);
      setActiveKey(res.active_key || null);
      setIsOwner(Boolean(res.is_owner));
      setMasterConfigured(res.master_key_configured);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load API keys.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!apiKey.trim()) return;
    setSaving(true);
    setError("");
    try {
      await api.addAiKey({ provider, label: label.trim(), api_key: apiKey.trim() });
      setApiKey("");
      setLabel("");
      await load();
      notify("API key saved encrypted");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save API key.");
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async (id: string) => {
    setTestingId(id);
    try {
      const res = await api.testAiKey(id);
      if (res.probes) {
        setProbeResults((prev) => ({ ...prev, [id]: res.probes! }));
      }
      if (res.ok) {
        notify(`Key ••${res.last4} passed live checks (${res.model || res.provider})`);
      } else {
        notify(`Key ••${res.last4} failed: ${res.error || "check key"}`);
      }
      await load();
    } catch (err) {
      notify(err instanceof Error ? err.message : "Key test failed.");
    } finally {
      setTestingId(null);
    }
  };

  const handleMove = async (idx: number, dir: -1 | 1) => {
    const next = [...keys];
    const swapIdx = idx + dir;
    if (swapIdx < 0 || swapIdx >= next.length) return;
    [next[idx], next[swapIdx]] = [next[swapIdx], next[idx]];
    setKeys(next);
    try {
      await api.reorderAiKeys(next.map((k) => k.id));
    } catch {
      await load();
    }
  };

  const handleDelete = async (k: AiKeyInfo) => {
    try {
      await api.deleteAiKey(k.id);
      await load();
      notify(`Deleted key ••${k.last4}`);
    } catch (err) {
      notify(err instanceof Error ? err.message : "Could not delete key.");
    }
  };

  if (isGuest) {
    return (
      <div className="stack-8">
        <p className="text-body text-muted">
          Guest accounts cannot save or use owner AI provider keys. Upgrade your account above to connect Google Gemini, Groq, or xAI Grok. The deterministic outfit engine works without any key.
        </p>
      </div>
    );
  }

  const renderStatus = (k: AiKeyInfo) => {
    const parts = [`••${k.last4}`, k.source === "env" ? "env slot" : `priority ${k.priority_order || 1}`, k.is_active ? "ACTIVE" : k.status];
    if (k.cooldown_until && new Date(k.cooldown_until).getTime() > Date.now()) {
      const secs = Math.max(1, Math.round((new Date(k.cooldown_until).getTime() - Date.now()) / 1000));
      parts.push(`cooling ${secs}s`);
    }
    if (k.is_invalid) parts.push("skipped until re-tested");
    if (k.last_error) parts.push(k.last_error);
    return parts.join(" | ");
  };

  return (
    <div className="stack-16">
      <p className="text-body text-muted">
        Up to 3 Google Gemini, 3 xAI Grok, and 1 Groq key per account (write-only AES-256-GCM). Settings keys are tried first, then owner environment slots (`Gemini 1→2→3 → Grok 1→2→3 → Groq`). Full keys are never displayed.
      </p>

      <p className="text-small">
        Active key:{" "}
        <strong>
          {activeKey
            ? `${PROVIDER_LABELS[activeKey.provider]} ••${activeKey.last4} (${activeKey.source})`
            : "None — using deterministic local engine"}
        </strong>
      </p>

      {!masterConfigured && (
        <p className="text-small text-accent" role="alert">
          Server environment variable <code>API_KEY_MASTER_SECRET</code> is not set. Saving new Settings keys is refused until configured.
        </p>
      )}

      {/* Settings keys */}
      <div className="stack-8">
        <h3 className="h-sub">Saved in Settings ({keys.length} / 7)</h3>
        {keys.length === 0 ? (
          <p className="text-small text-muted">No Settings keys added yet.</p>
        ) : (
          keys.map((k, idx) => (
            <div key={k.id} className="diary-card glass-surface stack-8">
              <div className="row-between">
                <div className="stack-4">
                  <span style={{ fontWeight: 500 }}>
                    {PROVIDER_LABELS[k.provider]} {k.label ? `— ${k.label}` : ""}
                  </span>
                  <span className="text-small text-muted mono-id">{renderStatus(k)}</span>
                </div>
                <div className="row-8">
                  <button type="button" className="btn btn-icon" aria-label="Move key up" disabled={idx === 0} onClick={() => void handleMove(idx, -1)}>
                    <ArrowUp size={15} />
                  </button>
                  <button type="button" className="btn btn-icon" aria-label="Move key down" disabled={idx === keys.length - 1} onClick={() => void handleMove(idx, 1)}>
                    <ArrowDown size={15} />
                  </button>
                  <button type="button" className="btn" disabled={testingId === k.id} onClick={() => void handleTest(k.id)}>
                    {testingId === k.id ? "Testing..." : "Test"}
                  </button>
                  <button type="button" className="btn btn-icon" aria-label={`Delete key ending ${k.last4}`} onClick={() => void handleDelete(k)}>
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>
              {probeResults[k.id] && (
                <p className="text-small text-muted mono-id">
                  {Object.entries(probeResults[k.id]).map(([p, v]) => `${p}: ${v}`).join(" | ")}
                </p>
              )}
            </div>
          ))
        )}
      </div>

      {/* Owner environment key slots (non-secret status only; never shown to guests or other users) */}
      {isOwner && (
        <div className="stack-8">
          <h3 className="h-sub">Owner environment slots</h3>
          {envKeys.length === 0 ? (
            <p className="text-small text-muted">
              No non-empty owner keys found in backend environment (`OWNER_GEMINI_API_KEY_1..3`, `OWNER_XAI_API_KEY_1..3`, `OWNER_GROQ_API_KEY`).
            </p>
          ) : (
            envKeys.map((k) => (
              <div key={k.id} className="diary-card glass-surface stack-8">
                <div className="row-between">
                  <div className="stack-4">
                    <span style={{ fontWeight: 500 }}>
                      {k.slot_name} ({PROVIDER_LABELS[k.provider]})
                    </span>
                    <span className="text-small text-muted mono-id">{renderStatus(k)}</span>
                  </div>
                  <button type="button" className="btn" disabled={testingId === k.id} onClick={() => void handleTest(k.id)}>
                    {testingId === k.id ? "Testing..." : "Test"}
                  </button>
                </div>
                {probeResults[k.id] && (
                  <p className="text-small text-muted mono-id">
                    {Object.entries(probeResults[k.id]).map(([p, v]) => `${p}: ${v}`).join(" | ")}
                  </p>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {keys.length < 7 && (
        <form className="stack-12" onSubmit={(e) => void handleAdd(e)}>
          <div className="two-col">
            <label className="field">
              <span className="field-label">Provider (3 Gemini / 3 Grok / 1 Groq)</span>
              <select className="select" value={provider} onChange={(e) => setProvider(e.target.value as AiProviderId)}>
                <option value="gemini">Google Gemini</option>
                <option value="xai">xAI Grok (separate from Groq)</option>
                <option value="groq">Groq (separate from xAI Grok)</option>
              </select>
            </label>
            <label className="field">
              <span className="field-label">Label (optional)</span>
              <input className="input" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Personal key" />
            </label>
          </div>
          <label className="field">
            <span className="field-label">API key (write-only)</span>
            <input
              className="input"
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder="Paste key here"
              autoComplete="off"
              required
            />
          </label>
          {error && <p className="text-small text-accent" role="alert">{error}</p>}
          <button type="submit" className="btn btn-primary" disabled={saving || !masterConfigured}>
            {saving ? "Encrypting..." : "Add API key"}
          </button>
        </form>
      )}
    </div>
  );
};
