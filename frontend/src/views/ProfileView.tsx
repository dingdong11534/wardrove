import React, { useEffect, useState } from "react";
import { Download, Check, Trash2, Plus, Sliders } from "lucide-react";
import { api } from "../api";
import type { ScoringConfig, UserProfile, WishlistItem } from "../types";
import { formatLabel } from "../constants";

interface Props {
  notify: (msg: string) => void;
}

export const ProfileView: React.FC<Props> = ({ notify }) => {
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [scoring, setScoring] = useState<ScoringConfig | null>(null);
  const [wishlist, setWishlist] = useState<WishlistItem[]>([]);

  // Text helpers for comma lists
  const [fitText, setFitText] = useState("");
  const [prefColText, setPrefColText] = useState("");
  const [disColText, setDisColText] = useState("");
  const [styleText, setStyleText] = useState("");
  const [silText, setSilText] = useState("");
  const [comfortText, setComfortText] = useState("");
  const [comboA, setComboA] = useState("");
  const [comboB, setComboB] = useState("");
  const [comboReason, setComboReason] = useState("");

  const [wishRole, setWishRole] = useState("shoes");
  const [wishDesc, setWishDesc] = useState("");

  useEffect(() => {
    (async () => {
      const [p, s, w] = await Promise.all([api.getProfile(), api.getScoringConfig(), api.listWishlist()]);
      setProfile(p);
      setScoring(s);
      setWishlist(w.items);
      setFitText(p.fit_preferences.join(", "));
      setPrefColText(p.preferred_colours.join(", "));
      setDisColText(p.disliked_colours.join(", "));
      setStyleText(p.preferred_styles.join(", "));
      setSilText(p.preferred_silhouettes.join(", "));
      setComfortText(p.comfort_requirements.join(", "));
    })();
  }, []);

  const parseList = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean);

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    const updated = await api.updateProfile({
      ...profile,
      fit_preferences: parseList(fitText),
      preferred_colours: parseList(prefColText),
      disliked_colours: parseList(disColText),
      preferred_styles: parseList(styleText),
      preferred_silhouettes: parseList(silText),
      comfort_requirements: parseList(comfortText),
    });
    setProfile(updated);
    notify("Personal profile saved locally.");
  };

  const addComboBan = () => {
    if (!profile || !comboA.trim() || !comboB.trim()) return;
    setProfile({
      ...profile,
      disliked_combinations: [
        ...profile.disliked_combinations,
        { a: comboA.trim(), b: comboB.trim(), reason: comboReason.trim() || `Avoid pairing ${comboA} + ${comboB}` },
      ],
    });
    setComboA("");
    setComboB("");
    setComboReason("");
  };

  const saveWeights = async () => {
    if (!scoring) return;
    const updated = await api.updateScoringConfig({
      occasion: scoring.weights.occasion ?? 25,
      exposure: scoring.weights.exposure ?? 25,
      comfort: scoring.weights.comfort ?? 15,
      composition: scoring.weights.composition ?? 20,
      taste: scoring.weights.taste ?? 10,
      rotation: scoring.weights.rotation ?? 5,
      diversity_lambda: scoring.diversity_lambda,
    });
    setScoring((prev) => ({ ...(prev || updated), ...updated }));
    notify("Scoring weights updated (normalized to 100).");
  };

  const addWish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!wishDesc.trim()) return;
    const created = await api.addWishlist({ role_category: wishRole, description: wishDesc.trim() });
    setWishlist((prev) => [created, ...prev]);
    setWishDesc("");
    notify("Added wishlist item.");
  };

  if (!profile || !scoring) {
    return <p className="muted">Loading preferences...</p>;
  }

  return (
    <section className="stack" style={{ gap: 20 }}>
      <div className="page-header" style={{ marginBottom: 0 }}>
        <div>
          <h1>Profile, Weights &amp; Wishlist</h1>
          <p>Every personal field is 100% optional and stored privately on this machine. No body-shape labels required.</p>
        </div>
        <a className="btn" href={api.exportBackupUrl()} download="wardrove_backup.json">
          <Download size={14} /> Export JSON backup
        </a>
      </div>

      {/* Profile Form */}
      <form className="card stack" onSubmit={saveProfile}>
        <h2 style={{ margin: 0, fontSize: 17 }}>Optional Styling Profile</h2>
        <div className="form-grid-2">
          <div className="field">
            <label>Display name (optional)</label>
            <input className="input" value={profile.display_name} onChange={(e) => setProfile({ ...profile, display_name: e.target.value })} />
          </div>
          <div className="field">
            <label>Height in cm (optional — skip anytime)</label>
            <input
              className="input"
              type="number"
              min={80}
              max={250}
              value={profile.height_cm ?? ""}
              onChange={(e) => setProfile({ ...profile, height_cm: e.target.value ? Number(e.target.value) : null })}
            />
          </div>
        </div>

        <div className="form-grid-2">
          <div className="field">
            <label>Preferred colours (comma-separated)</label>
            <input className="input" value={prefColText} onChange={(e) => setPrefColText(e.target.value)} placeholder="e.g. indigo, olive, ivory, stone" />
          </div>
          <div className="field">
            <label>Colours you prefer to avoid</label>
            <input className="input" value={disColText} onChange={(e) => setDisColText(e.target.value)} placeholder="e.g. neon yellow" />
          </div>
        </div>

        <div className="form-grid-2">
          <div className="field">
            <label>Fit preferences</label>
            <input className="input" value={fitText} onChange={(e) => setFitText(e.target.value)} placeholder="e.g. relaxed, straight, regular" />
          </div>
          <div className="field">
            <label>Preferred styles</label>
            <input className="input" value={styleText} onChange={(e) => setStyleText(e.target.value)} placeholder="e.g. minimalist, smart_casual" />
          </div>
        </div>

        <div className="form-grid-2">
          <div className="field">
            <label>Preferred silhouettes</label>
            <input className="input" value={silText} onChange={(e) => setSilText(e.target.value)} placeholder="e.g. straight, wide, structured" />
          </div>
          <div className="field">
            <label>Comfort requirements</label>
            <input className="input" value={comfortText} onChange={(e) => setComfortText(e.target.value)} placeholder="e.g. breathable, natural_fabrics" />
          </div>
        </div>

        <div className="field">
          <label>Lifestyle &amp; activity notes (optional)</label>
          <textarea className="textarea" value={profile.lifestyle_notes} onChange={(e) => setProfile({ ...profile, lifestyle_notes: e.target.value })} placeholder="e.g. Daily humid commute to college, cold AC lab, occasional presentations." />
        </div>

        {/* Disliked pair rules */}
        <div className="field">
          <label>Hard personal bans: disliked combinations</label>
          <div className="form-grid-2" style={{ gridTemplateColumns: "1fr 1fr 1.2fr auto" }}>
            <input className="input" placeholder="Item / colour A" value={comboA} onChange={(e) => setComboA(e.target.value)} />
            <input className="input" placeholder="Item / colour B" value={comboB} onChange={(e) => setComboB(e.target.value)} />
            <input className="input" placeholder="Reason (optional)" value={comboReason} onChange={(e) => setComboReason(e.target.value)} />
            <button type="button" className="btn" onClick={addComboBan}><Plus size={14} /> Add</button>
          </div>
          {profile.disliked_combinations.length > 0 && (
            <div className="row" style={{ marginTop: 6 }}>
              {profile.disliked_combinations.map((c, idx) => (
                <button
                  type="button"
                  key={idx}
                  className="chip"
                  onClick={() =>
                    setProfile({
                      ...profile,
                      disliked_combinations: profile.disliked_combinations.filter((_, i) => i !== idx),
                    })
                  }
                  title="Click to remove"
                >
                  {c.a} × {c.b} ✕
                </button>
              ))}
            </div>
          )}
        </div>

        <div>
          <button type="submit" className="btn btn-primary">
            <Check size={14} /> Save Profile
          </button>
        </div>
      </form>

      {/* Transparent Scoring Weights */}
      <div className="card stack">
        <div className="row">
          <Sliders size={17} style={{ color: "var(--accent)" }} />
          <h2 style={{ margin: 0, fontSize: 17 }}>Recommendation Engine Weights</h2>
        </div>
        <p className="small muted" style={{ margin: 0 }}>
          These weights are configurable personal heuristics (automatically normalized to sum to 100), not scientifically validated aesthetic formulas.
        </p>
        <div className="form-grid-2">
          {Object.entries(scoring.weights).map(([k, v]) => (
            <div key={k} className="field">
              <label className="row-between"><span>{formatLabel(k)}</span><span>{v.toFixed(0)}</span></label>
              <input
                type="range"
                min={0}
                max={60}
                value={v}
                onChange={(e) =>
                  setScoring({
                    ...scoring,
                    weights: { ...scoring.weights, [k]: Number(e.target.value) },
                  })
                }
              />
            </div>
          ))}
        </div>
        <div className="field" style={{ maxWidth: 320 }}>
          <label className="row-between"><span>Diversity penalty (λ)</span><span>{scoring.diversity_lambda}</span></label>
          <input
            type="range"
            min={0}
            max={20}
            step={0.5}
            value={scoring.diversity_lambda}
            onChange={(e) => setScoring({ ...scoring, diversity_lambda: Number(e.target.value) })}
          />
        </div>
        <div>
          <button className="btn btn-primary" onClick={saveWeights}>Save Default Weights</button>
        </div>
      </div>

      {/* Optional Wishlist */}
      <div className="card stack">
        <h2 style={{ margin: 0, fontSize: 17 }}>Optional Wardrobe Wishlist</h2>
        <p className="small muted" style={{ margin: 0 }}>Track genuine role gaps without shopping pressure.</p>
        <form className="row" onSubmit={addWish}>
          <select className="select" style={{ width: 150 }} value={wishRole} onChange={(e) => setWishRole(e.target.value)}>
            <option value="top">Top / Shirt</option>
            <option value="bottom">Bottom</option>
            <option value="layer">Layer</option>
            <option value="shoes">Shoes</option>
            <option value="accessories">Accessory</option>
          </select>
          <input
            className="input"
            style={{ flex: 1, minWidth: 200 }}
            placeholder="e.g. Rain-friendly dark closed loafers"
            value={wishDesc}
            onChange={(e) => setWishDesc(e.target.value)}
          />
          <button type="submit" className="btn btn-primary"><Plus size={14} /> Add</button>
        </form>
        {wishlist.length > 0 && (
          <div className="stack" style={{ gap: 8 }}>
            {wishlist.map((w) => (
              <div key={w.id} className="row-between card" style={{ padding: "10px 12px", background: "var(--surface-muted)" }}>
                <div>
                  <span style={{ fontWeight: 600, textDecoration: w.is_acquired ? "line-through" : "none" }}>
                    {w.description}
                  </span>{" "}
                  <span className="badge badge-neutral">{formatLabel(w.role_category)}</span>
                  {w.reason && <div className="small muted">{w.reason}</div>}
                </div>
                <div className="row">
                  <button
                    className="btn btn-sm"
                    onClick={async () => {
                      const upd = await api.updateWishlist(w.id, { is_acquired: !w.is_acquired });
                      setWishlist((prev) => prev.map((x) => (x.id === w.id ? upd : x)));
                    }}
                  >
                    {w.is_acquired ? "Undo acquired" : "Mark acquired"}
                  </button>
                  <button
                    className="btn btn-danger btn-sm"
                    onClick={async () => {
                      await api.deleteWishlist(w.id);
                      setWishlist((prev) => prev.filter((x) => x.id !== w.id));
                    }}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
};
