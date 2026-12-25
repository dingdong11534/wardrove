import React, { useCallback, useEffect, useRef, useState } from "react";
import { Camera, Paperclip, Send, Square, Undo2 } from "lucide-react";
import { api } from "../api";
import type { AiDisclosure, AiProviderId, ChatMessage, Garment } from "../types";
import { useHand } from "../context/HandContext";

const ACCEPT_IMAGES =
  ".jpg,.jpeg,.png,.webp,.gif,.bmp,.tiff,.tif,.heic,.heif,.avif,image/jpeg,image/png,image/webp,image/gif,image/bmp,image/tiff,image/heic,image/heif,image/avif";

interface Props {
  onOpenMemory: () => void;
  onItemCreated: (g: Garment) => void;
  notify: (text: string) => void;
}

interface PendingAttachment {
  asset_id: string;
  url: string;
  name: string;
}

export const StylistScreen: React.FC<Props> = ({ onOpenMemory, onItemCreated, notify }) => {
  const { pickItem } = useHand();
  const [threadId, setThreadId] = useState<string>("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [disclosures, setDisclosures] = useState<Record<AiProviderId, AiDisclosure> | null>(null);
  const [consentModal, setConsentModal] = useState<AiProviderId | null>(null);
  const [attachments, setAttachments] = useState<PendingAttachment[]>([]);
  const [photoSendModal, setPhotoSendModal] = useState(false);
  const [intentNote, setIntentNote] = useState("");
  const abortRef = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  const init = useCallback(async () => {
    try {
      const [discRes, threadsRes] = await Promise.all([api.aiDisclosures(), api.listChatThreads()]);
      setDisclosures(discRes.providers);
      if (threadsRes.items.length > 0) {
        const tid = threadsRes.items[0].id;
        setThreadId(tid);
        const detail = await api.getChatThread(tid);
        setMessages(detail.messages);
      } else {
        const t = await api.createChatThread();
        setThreadId(t.id);
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : "Could not open stylist chat.");
    }
  }, [notify]);

  useEffect(() => {
    void init();
  }, [init]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, streaming]);

  // Keep mobile full-screen chat height pinned above the on-screen keyboard via visualViewport
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const sync = () => {
      document.documentElement.style.setProperty("--chat-vvh", `${Math.round(vv.height)}px`);
    };
    sync();
    vv.addEventListener("resize", sync);
    vv.addEventListener("scroll", sync);
    return () => {
      vv.removeEventListener("resize", sync);
      vv.removeEventListener("scroll", sync);
      document.documentElement.style.removeProperty("--chat-vvh");
    };
  }, []);

  const handleAttach = async (file: File) => {
    try {
      const res = await api.uploadChatAttachment(file);
      setAttachments((prev) => [...prev, { asset_id: res.asset_id, url: res.url, name: file.name }]);
      notify("Attachment added (metadata stripped)");
    } catch (err) {
      notify(err instanceof Error ? err.message : "Could not attach image (SVG rejected).");
    }
  };

  const handleSaveAsGarment = async (att: PendingAttachment) => {
    try {
      const g = await api.saveAttachmentAsGarment(att.asset_id, att.name.replace(/\.[^.]+$/, ""));
      onItemCreated(g);
      notify(`Saved "${g.name}" to your wardrobe`);
    } catch (err) {
      notify(err instanceof Error ? err.message : "Could not save attachment as wardrobe item.");
    }
  };

  const actuallySend = async (text: string, allowPhotoSend: boolean) => {
    let tid = threadId;
    if (!tid) {
      const t = await api.createChatThread();
      tid = t.id;
      setThreadId(tid);
    }

    const attachedIds = attachments.map((a) => a.asset_id);
    const userMsg: ChatMessage = {
      id: `local_u_${Date.now()}`,
      role: "user",
      content: text,
      attachments: attachedIds,
    };
    const asstTempId = `local_a_${Date.now()}`;
    const asstMsg: ChatMessage = { id: asstTempId, role: "assistant", content: "" };
    setMessages((prev) => [...prev, userMsg, asstMsg]);
    setInput("");
    setAttachments([]);
    setStreaming(true);

    const ctrl = new AbortController();
    abortRef.current = ctrl;

    try {
      await api.streamChatMessage(
        tid,
        { content: text, attachment_asset_ids: attachedIds, allow_photo_send: allowPhotoSend },
        {
          onMeta: (meta) => {
            if (meta.intent?.summary) setIntentNote(meta.intent.summary);
            setMessages((prev) =>
              prev.map((m) =>
                m.id === asstTempId
                  ? { ...m, provider_used: meta.provider_used, model_used: meta.model_used, notices: meta.notices, detected_intent: meta.intent }
                  : m
              )
            );
          },
          onDelta: (chunk) => {
            setMessages((prev) =>
              prev.map((m) => (m.id === asstTempId ? { ...m, content: m.content + chunk } : m))
            );
          },
          onOutfits: (evt) => {
            setMessages((prev) =>
              prev.map((m) => (m.id === asstTempId ? { ...m, id: evt.message_id, outfit_cards: evt.outfits } : m))
            );
          },
        },
        ctrl.signal
      );
    } catch (err) {
      if ((err as Error).name !== "AbortError") {
        notify(err instanceof Error ? err.message : "Stylist reply interrupted.");
      }
    } finally {
      abortRef.current = null;
      setStreaming(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = input.trim();
    if (!text || streaming) return;
    if (attachments.length > 0) {
      setPhotoSendModal(true);
      return;
    }
    await actuallySend(text, false);
  };

  const handleStop = () => {
    abortRef.current?.abort();
    setStreaming(false);
  };

  const handleAcceptConsent = async (provider: AiProviderId) => {
    try {
      await api.acceptAiConsent(provider);
      setDisclosures((prev) => (prev ? { ...prev, [provider]: { ...prev[provider], accepted: true } } : prev));
      setConsentModal(null);
      notify(`Privacy notice accepted for ${provider}`);
    } catch (err) {
      notify(err instanceof Error ? err.message : "Could not record consent.");
    }
  };

  const handleConfirmAction = async (actionId: string) => {
    try {
      await api.confirmToolAction(actionId);
      notify("Action applied (undo available)");
      if (threadId) {
        const d = await api.getChatThread(threadId);
        setMessages(d.messages);
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : "Could not confirm action.");
    }
  };

  const handleUndoAction = async (actionId: string) => {
    try {
      await api.undoToolAction(actionId);
      notify("Action undone");
      if (threadId) {
        const d = await api.getChatThread(threadId);
        setMessages(d.messages);
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : "Could not undo action.");
    }
  };

  return (
    <section className="stack-16" aria-labelledby="stylist-heading" style={{ maxWidth: 920 }}>
      <div className="screen-header">
        <div className="stack-4">
          <h1 id="stylist-heading" className="h-screen">Ask the stylist</h1>
          <p className="text-body text-muted">
            Works locally with no API key using the deterministic engine. Add Gemini, Groq, or xAI Grok keys in Settings for richer wording.
          </p>
        </div>
        <div className="row-8">
          <button type="button" className="btn" onClick={onOpenMemory}>
            What the stylist knows about me
          </button>
        </div>
      </div>

      {/* First-use privacy disclosure triggers */}
      {disclosures && (
        <div className="row-8">
          {(["gemini", "groq", "xai"] as AiProviderId[]).map((pid) => {
            const d = disclosures[pid];
            if (!d) return null;
            return (
              <button
                key={pid}
                type="button"
                className={d.accepted ? "btn btn-ghost" : "btn"}
                style={{ minHeight: 36, fontSize: 13 }}
                onClick={() => setConsentModal(pid)}
              >
                {d.name}: {d.accepted ? "privacy reviewed" : "review privacy notice"}
              </button>
            );
          })}
        </div>
      )}

      {/* Translucent chat panel with OPAQUE readable bubbles (>= 4.5:1) */}
      <div className="stylist-panel glass-panel">
        <div className="stylist-messages" role="log" aria-live="polite">
          {messages.length === 0 && (
            <div className="stack-8" style={{ padding: 16 }}>
              <p className="text-body text-muted">
                Tell me what your day looks like — for example: &ldquo;I have a college presentation and rain is expected&rdquo; or &ldquo;I feel low today, suggest something comfortable&rdquo;.
              </p>
              <div className="row-8">
                {["Presentation today, dry weather", "I feel low, easy clean look", "Rainy commute to college"].map((s) => (
                  <button key={s} type="button" className="btn" style={{ minHeight: 36, fontSize: 13 }} onClick={() => setInput(s)}>
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((m) => (
            <div key={m.id} className={`chat-row chat-row-${m.role}`}>
              <div className={`chat-bubble chat-bubble-${m.role}`}>
                <p className="text-body" style={{ whiteSpace: "pre-wrap" }}>{m.content || (streaming ? "..." : "")}</p>
                {m.notices && m.notices.length > 0 && (
                  <p className="text-small" style={{ opacity: 0.85, marginTop: 6 }}>{m.notices.join(" ")}</p>
                )}
                {m.provider_used && (
                  <p className="text-small" style={{ opacity: 0.72, marginTop: 4 }}>
                    Source: {m.provider_used}{m.model_used ? ` (${m.model_used})` : ""}
                  </p>
                )}

                {m.outfit_cards && m.outfit_cards.length > 0 && (
                  <div className="chat-outfits">
                    {m.outfit_cards.map((o, idx) => (
                      <div key={`${m.id}_o_${idx}`} className="chat-outfit-card">
                        <div className="row-between">
                          <span style={{ fontWeight: 500 }}>{o.title}</span>
                          <span className="text-small tabular-num">{o.score_total.toFixed(0)}/100</span>
                        </div>
                        <p className="text-small text-muted">{o.garments.map((g) => g.name).join(" + ")}</p>
                        <button
                          type="button"
                          className="btn"
                          style={{ minHeight: 34, fontSize: 13, marginTop: 6 }}
                          onClick={() => {
                            o.garments.forEach((g) => pickItem(g));
                            notify(`Put "${o.title}" in your hand`);
                          }}
                        >
                          Put in hand
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {m.tool_actions && m.tool_actions.length > 0 && (
                  <div className="stack-8" style={{ marginTop: 8 }}>
                    {m.tool_actions.map((act) => (
                      <div key={act.id} className="chat-outfit-card row-between">
                        <span className="text-small">
                          {act.tool_name} — {act.status}
                        </span>
                        {act.status === "pending_confirm" && (
                          <button type="button" className="btn btn-primary" style={{ minHeight: 32, fontSize: 13 }} onClick={() => void handleConfirmAction(act.id)}>
                            Confirm
                          </button>
                        )}
                        {act.status === "confirmed" && (
                          <button type="button" className="btn" style={{ minHeight: 32, fontSize: 13 }} onClick={() => void handleUndoAction(act.id)}>
                            <Undo2 size={13} /> Undo
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ))}
          <div ref={endRef} />
        </div>

        {intentNote && (
          <div className="intent-strip">
            <span className="text-small">Understood: {intentNote}</span>
          </div>
        )}

        {attachments.length > 0 && (
          <div className="row-8" style={{ padding: "8px 12px" }}>
            {attachments.map((att) => (
              <div key={att.asset_id} className="row-8 diary-card" style={{ padding: 6 }}>
                <img src={att.url} alt={att.name} style={{ width: 38, height: 46, objectFit: "cover", borderRadius: 4 }} />
                <button type="button" className="btn btn-ghost" style={{ minHeight: 32, fontSize: 13 }} onClick={() => void handleSaveAsGarment(att)}>
                  Save as item
                </button>
              </div>
            ))}
          </div>
        )}

        <form className="stylist-composer" onSubmit={(e) => void handleSubmit(e)}>
          <label className="btn btn-icon" aria-label="Take photo with camera" title="Take photo">
            <Camera size={18} />
            <input
              type="file"
              accept={ACCEPT_IMAGES}
              capture="environment"
              style={{ display: "none" }}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleAttach(f);
                e.target.value = "";
              }}
            />
          </label>
          <label className="btn btn-icon" aria-label="Attach photo from gallery" title="Attach image from gallery">
            <Paperclip size={18} />
            <input
              type="file"
              accept={ACCEPT_IMAGES}
              style={{ display: "none" }}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleAttach(f);
                e.target.value = "";
              }}
            />
          </label>
          <input
            className="input"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Describe your day, weather, or mood..."
            disabled={streaming}
          />
          {streaming ? (
            <button type="button" className="btn btn-destructive" onClick={handleStop} aria-label="Stop reply">
              <Square size={15} />
              <span>Stop</span>
            </button>
          ) : (
            <button type="submit" className="btn btn-primary" aria-label="Send message">
              <Send size={15} />
              <span>Send</span>
            </button>
          )}
        </form>
      </div>

      {/* First-use provider privacy disclosure dialog */}
      {consentModal && disclosures && disclosures[consentModal] && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={`${disclosures[consentModal].name} privacy notice`}>
          <div className="diary-card stack-12" style={{ maxWidth: 460, background: "var(--bg)" }}>
            <h2 className="h-section">{disclosures[consentModal].name} privacy notice</h2>
            <p className="text-body">{disclosures[consentModal].receives}</p>
            <p className="text-body text-accent">{disclosures[consentModal].warning}</p>
            <div className="row-8">
              <button type="button" className="btn btn-primary" onClick={() => void handleAcceptConsent(consentModal)}>
                I understand and agree
              </button>
              <button type="button" className="btn" onClick={() => setConsentModal(null)}>Cancel</button>
            </div>
          </div>
        </div>
      )}

      {/* Per-send photo confirmation */}
      {photoSendModal && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Confirm sending photo">
          <div className="diary-card stack-12" style={{ maxWidth: 440, background: "var(--bg)" }}>
            <h2 className="h-section">Send attached photo?</h2>
            <p className="text-body">
              If an external AI key is active (especially Gemini free tier), attached photos leave this device. Personal photos are never sent without asking each time.
            </p>
            <div className="row-8">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  setPhotoSendModal(false);
                  void actuallySend(input.trim(), true);
                }}
              >
                Send with photo
              </button>
              <button type="button" className="btn" onClick={() => setPhotoSendModal(false)}>Cancel</button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
