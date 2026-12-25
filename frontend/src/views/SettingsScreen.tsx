import React, { useEffect, useState } from "react";
import { api } from "../api";
import type { ErasePreview, EraseSelection, ThemeMode, UserProfile } from "../types";
import type { DialSide } from "../components/DialNav";
import type { AppThemeMode } from "../theme/engine";
import { useLivingTheme } from "../theme/ThemeContext";
import { useMotionLevel } from "../context/MotionContext";
import { useAuth } from "../context/AuthContext";
import { ApiKeysPanel } from "../components/ApiKeysPanel";
import { StateNotice } from "../components/Shared";
import {
  BottomSheet,
  HoldToConfirmButton,
  ProgressButton,
  ToggleSwitch,
} from "../components/ActionControls";

interface Props {
  theme: ThemeMode;
  resolvedTheme: AppThemeMode;
  dialSide: DialSide;
  isOffline: boolean;
  onThemeChange: (next: ThemeMode, origin?: { x: number; y: number }) => void;
  onDialSideChange: (side: DialSide) => void;
  onResetDial: () => void;
  onDataErased: () => void;
  notify: (text: string) => void;
}

const ERASE_OPTIONS: { key: keyof EraseSelection; label: string; erases: string; keeps: string }[] = [
  { key: "sample_items", label: "Sample items", erases: "sample garments and their images", keeps: "your own items" },
  { key: "outfits", label: "Outfits", erases: "saved outfits and their planner slots", keeps: "garments" },
  { key: "planner", label: "Planner", erases: "planned days", keeps: "outfits and garments" },
  { key: "wear_history", label: "Wear history", erases: "wear counts and wear dates", keeps: "garments and outfits" },
  { key: "preferences", label: "Preferences", erases: "styling preferences and theme", keeps: "wardrobe data" },
  { key: "all_garments", label: "All garments", erases: "every item, image, cutout, plus outfits, planner, and wear history that depend on them", keeps: "preferences" },
  { key: "everything", label: "Everything", erases: "all of the above", keeps: "the app itself" },
];

export const SettingsScreen: React.FC<Props> = ({
  theme,
  resolvedTheme,
  dialSide,
  isOffline,
  onThemeChange,
  onDialSideChange,
  onResetDial,
  onDataErased,
  notify,
}) => {
  const {
    colorFollows,
    strength,
    composition,
    setColorFollows,
    setStrength,
    setComposition,
  } = useLivingTheme();
  const { motionLevel, effectiveLevel, tier, autoDegraded, degradeReason, setMotionLevel, restoreEffects } = useMotionLevel();
  const { user, logout, upgradeGuest, changePassword, deleteAccount, refreshMe } = useAuth();
  const [curPw, setCurPw] = useState("");
  const [newPw, setNewPw] = useState("");
  const [upgEmail, setUpgEmail] = useState("");
  const [upgPw, setUpgPw] = useState("");
  const [upgName, setUpgName] = useState("");
  const [deleteAcctConfirm, setDeleteAcctConfirm] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [savePhase, setSavePhase] = useState<"idle" | "progress" | "done">("idle");

  const [prefColors, setPrefColors] = useState("");
  const [disColors, setDisColors] = useState("");
  const [fits, setFits] = useState("");
  const [comfort, setComfort] = useState("");

  const [selection, setSelection] = useState<EraseSelection>({
    sample_items: false,
    outfits: false,
    planner: false,
    wear_history: false,
    preferences: false,
    all_garments: false,
    everything: false,
  });
  const [preview, setPreview] = useState<ErasePreview | null>(null);
  const [erasing, setErasing] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const anySelected = Object.values(selection).some(Boolean);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api
      .getProfile()
      .then((p) => {
        if (cancelled) return;
        setProfile(p);
        setPrefColors(p.preferred_colours.join(", "));
        setDisColors(p.disliked_colours.join(", "));
        setFits(p.fit_preferences.join(", "));
        setComfort(p.comfort_requirements.join(", "));
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Could not load settings.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!anySelected || isOffline) {
      setPreview(null);
      return;
    }
    let cancelled = false;
    api
      .previewErase(selection)
      .then((res) => {
        if (!cancelled) setPreview(res);
      })
      .catch(() => {
        if (!cancelled) setPreview(null);
      });
    return () => {
      cancelled = true;
    };
  }, [selection, anySelected, isOffline]);

  const splitList = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean);

  const handleSavePrefs = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setSavePhase("progress");
    try {
      const updated = await api.updateProfile({
        ...profile,
        preferred_colours: splitList(prefColors),
        disliked_colours: splitList(disColors),
        fit_preferences: splitList(fits),
        comfort_requirements: splitList(comfort),
        theme,
      });
      setProfile(updated);
      setSavePhase("done");
      notify("Preferences saved");
      window.setTimeout(() => setSavePhase("idle"), 1500);
    } catch (err) {
      setSavePhase("idle");
      notify(err instanceof Error ? err.message : "Could not save preferences.");
    }
  };

  const handlePickMode = (next: AppThemeMode, e: React.MouseEvent<HTMLButtonElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    onThemeChange(next, { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
    if (profile && !isOffline) {
      // Backend DB CHECK allows light | dark | system; Night persists locally and syncs as dark
      const dbTheme = next === "night" ? "dark" : next;
      void api.updateProfile({ ...profile, theme: dbTheme }).catch(() => {
        // local theme already applied
      });
    }
  };

  const handleConfirmErase = async () => {
    if (!anySelected) return;
    setErasing(true);
    try {
      await api.executeErase(selection);
      setConfirmOpen(false);
      setSelection({
        sample_items: false,
        outfits: false,
        planner: false,
        wear_history: false,
        preferences: false,
        all_garments: false,
        everything: false,
      });
      setPreview(null);
      if (selection.preferences || selection.everything) {
        onThemeChange("light");
      }
      onDataErased();
      notify("Selected data erased");
    } catch (err) {
      notify(err instanceof Error ? err.message : "Could not erase data.");
    } finally {
      setErasing(false);
    }
  };

  return (
    <section className="stack-16" aria-labelledby="settings-heading" style={{ maxWidth: 760 }}>
      <h1 id="settings-heading" className="h-screen">
        Settings
      </h1>

      {/* Account section */}
      {user && (
        <div className="settings-section stack-12">
          <div className="row-between">
            <div className="row-12">
              {user.avatar_url ? (
                <img src={user.avatar_url} alt="Profile photo" style={{ width: 48, height: 48, borderRadius: 9999, objectFit: "cover" }} />
              ) : (
                <div className="avatar-fallback" aria-hidden="true">{(user.display_name || user.email).slice(0, 1).toUpperCase()}</div>
              )}
              <div className="stack-4">
                <h2 className="h-section">{user.display_name || "Your account"}</h2>
                <p className="text-small text-muted">{user.is_guest ? "Temporary guest session (40 sample pieces)" : user.email}</p>
              </div>
            </div>
            <div className="row-8">
              <label className="btn" style={{ minHeight: 38, fontSize: 13 }}>
                Profile photo
                <input
                  type="file"
                  accept=".jpg,.jpeg,.png,.webp,.gif,.bmp,.tiff,.tif,.heic,.heif,.avif,image/jpeg,image/png,image/webp,image/gif,image/bmp,image/tiff,image/heic,image/heif,image/avif"
                  hidden
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    void api.uploadProfilePhoto(f).then(() => {
                      notify("Profile photo updated (location stripped)");
                      void refreshMe();
                    }).catch((err) => notify(err instanceof Error ? err.message : "Could not upload photo."));
                    e.target.value = "";
                  }}
                />
              </label>
              <button type="button" className="btn" onClick={() => void logout()}>Log out</button>
            </div>
          </div>

          {user.is_guest ? (
            <form
              className="stack-8"
              onSubmit={(e) => {
                e.preventDefault();
                void upgradeGuest(upgEmail, upgPw, upgName)
                  .then(() => {
                    setUpgEmail(""); setUpgPw(""); setUpgName("");
                    notify("Guest upgraded to a full account");
                  })
                  .catch((err) => notify(err instanceof Error ? err.message : "Upgrade failed."));
              }}
            >
              <h3 className="h-sub">Keep this wardrobe — upgrade to an account</h3>
              <div className="two-col">
                <input className="input" type="text" placeholder="Display name" value={upgName} onChange={(e) => setUpgName(e.target.value)} />
                <input className="input" type="email" required placeholder="Email" value={upgEmail} onChange={(e) => setUpgEmail(e.target.value)} />
              </div>
              <div className="row-8">
                <input className="input" type="password" required minLength={8} placeholder="Password (8+ chars)" value={upgPw} onChange={(e) => setUpgPw(e.target.value)} />
                <button type="submit" className="btn btn-primary">Upgrade account</button>
              </div>
            </form>
          ) : (
            <form
              className="stack-8"
              onSubmit={(e) => {
                e.preventDefault();
                void changePassword(curPw, newPw)
                  .then(() => { setCurPw(""); setNewPw(""); notify("Password changed"); })
                  .catch((err) => notify(err instanceof Error ? err.message : "Could not change password."));
              }}
            >
              <h3 className="h-sub">Change password</h3>
              <div className="two-col">
                <input className="input" type="password" required placeholder="Current password" value={curPw} onChange={(e) => setCurPw(e.target.value)} />
                <input className="input" type="password" required minLength={8} placeholder="New password (8+ chars)" value={newPw} onChange={(e) => setNewPw(e.target.value)} />
              </div>
              <div className="row-8">
                <button type="submit" className="btn">Update password</button>
                <button type="button" className="btn btn-destructive" onClick={() => setDeleteAcctConfirm(true)}>Delete account</button>
              </div>
            </form>
          )}

          {deleteAcctConfirm && (
            <div className="diary-card stack-8">
              <p className="text-small text-accent">This permanently deletes your account, items, photos, diary, chats, and encrypted API keys. Cannot be undone.</p>
              <div className="row-8">
                <button type="button" className="btn btn-destructive" onClick={() => void deleteAccount().then(() => notify("Account deleted"))}>Confirm delete account</button>
                <button type="button" className="btn" onClick={() => setDeleteAcctConfirm(false)}>Cancel</button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Motion and color (0–100) */}
      <div className="settings-section stack-12">
        <div className="row-between">
          <div className="stack-4">
            <h2 className="h-section">Motion and color</h2>
            <p className="text-small text-muted">
              0 stops all animations, timers, and color shifts. 1–33 uses short fades. 34–66 adds interactions and color themes. 67–100 enables living shapes, 60s texture crossfades, and blur.
            </p>
          </div>
          <span className="h-sub tabular-num">{effectiveLevel} / 100 ({tier})</span>
        </div>
        <input
          type="range"
          min={0}
          max={100}
          step={1}
          value={motionLevel}
          aria-label="Motion and color intensity"
          onChange={(e) => {
            const val = Number(e.target.value);
            setMotionLevel(val);
            if (!isOffline) void api.updateUiPrefs({ motion_level: val }).catch(() => {});
          }}
        />
        {autoDegraded && (
          <div className="row-between">
            <span className="text-small text-accent">{degradeReason}</span>
            <button type="button" className="btn" onClick={restoreEffects}>Restore effects</button>
          </div>
        )}
      </div>

      {/* AI provider keys */}
      <div className="settings-section stack-12">
        <h2 className="h-section">AI stylist API keys</h2>
        <ApiKeysPanel isGuest={Boolean(user?.is_guest)} notify={notify} />
      </div>

      <div className="settings-section">
        <div className="row-between">
          <div className="stack-4">
            <h2 className="h-section">Appearance</h2>
            <p className="text-body text-muted">
              Choose Light, Dark, or Night (a dimmer ink ground for dark rooms). Night is saved on this device.
            </p>
          </div>
          <div className="row-8" role="group" aria-label="Theme mode">
            {(["light", "dark", "night"] as const).map((m) => (
              <button
                key={m}
                type="button"
                className={resolvedTheme === m ? "btn btn-primary" : "btn"}
                aria-pressed={resolvedTheme === m}
                onClick={(e) => handlePickMode(m, e)}
              >
                {m === "light" ? "Light" : m === "dark" ? "Dark" : "Night"}
              </button>
            ))}
          </div>
        </div>

        <div className="row-between" style={{ paddingTop: 12 }}>
          <div className="stack-4">
            <h3 className="h-sub">Color follows my clothes</h3>
            <p className="text-small text-muted">
              Derive subtle page tints and accent color from the garment or outfit on screen.
            </p>
          </div>
          <div className="toggle-switch-wrap">
            <span className="text-small text-muted">{colorFollows ? "On" : "Off"}</span>
            <ToggleSwitch
              checked={colorFollows}
              label="Color follows my clothes"
              onToggle={() => {
                const next = !colorFollows;
                setColorFollows(next);
                notify(next ? "Living color turned on" : "Default tokens restored");
              }}
            />
          </div>
        </div>

        <div className="row-between" style={{ paddingTop: 8, gap: 16 }}>
          <label htmlFor="color-strength-slider" className="h-sub">
            Color strength ({Math.round(strength * 100)}%)
          </label>
          <input
            id="color-strength-slider"
            type="range"
            min={0}
            max={100}
            step={5}
            disabled={!colorFollows}
            value={Math.round(strength * 100)}
            onChange={(e) => setStrength(Number(e.target.value) / 100)}
            style={{ width: 220, maxWidth: "55%" }}
          />
        </div>

        <div className="row-between" style={{ paddingTop: 12 }}>
          <div className="stack-4">
            <h3 className="h-sub">Background composition</h3>
            <p className="text-small text-muted">
              Choose how the flat cut-paper shapes arrange behind the page.
            </p>
          </div>
          <div className="row-8" role="group" aria-label="Background composition">
            {(["mixed", "stacked", "arches"] as const).map((comp) => (
              <button
                key={comp}
                type="button"
                className={composition === comp ? "btn btn-primary" : "btn"}
                aria-pressed={composition === comp}
                onClick={() => {
                  setComposition(comp);
                  notify(`Background set to ${comp}`);
                }}
              >
                {comp === "mixed" ? "Mixed" : comp === "stacked" ? "Stacked" : "Arches"}
              </button>
            ))}
          </div>
        </div>

        <div className="row-between" style={{ paddingTop: 12 }}>
          <div className="stack-4">
            <h3 className="h-sub">Dial position</h3>
            <p className="text-small text-muted">
              Default is the left edge. You can also drag the swing tag to either edge at any height.
            </p>
          </div>
          <div className="row-8" role="group" aria-label="Dial position">
            <button
              type="button"
              className={dialSide === "left" ? "btn btn-primary" : "btn"}
              aria-pressed={dialSide === "left"}
              onClick={() => {
                onDialSideChange("left");
                notify("Dial moved to left edge");
              }}
            >
              Left
            </button>
            <button
              type="button"
              className={dialSide === "right" ? "btn btn-primary" : "btn"}
              aria-pressed={dialSide === "right"}
              onClick={() => {
                onDialSideChange("right");
                notify("Dial moved to right edge");
              }}
            >
              Right
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => {
                onResetDial();
                notify("Dial position reset");
              }}
            >
              Reset dial position
            </button>
          </div>
        </div>
      </div>

      <div className="settings-section">
        <h2 className="h-section">Styling preferences</h2>
        <p className="text-body text-muted">
          Every field is optional and saved locally. Body measurements and shapes are never required.
        </p>

        {isOffline ? (
          <StateNotice
            title="Server is offline"
            body="Start the local Wardrobe backend on port 8000 to edit stored preferences or erase data."
          />
        ) : loading ? (
          <div className="skeleton-line" style={{ height: 64, width: "100%" }} />
        ) : error ? (
          <p className="text-small text-accent">{error}</p>
        ) : profile ? (
          <form className="stack-16" onSubmit={handleSavePrefs}>
            <div className="form-grid">
              <div className="field">
                <label className="field-label" htmlFor="pref-name">Name</label>
                <input id="pref-name" className="input" value={profile.display_name} onChange={(e) => setProfile({ ...profile, display_name: e.target.value })} />
              </div>
              <div className="field">
                <label className="field-label" htmlFor="pref-colors">Preferred colors</label>
                <input id="pref-colors" className="input" value={prefColors} onChange={(e) => setPrefColors(e.target.value)} placeholder="For example, indigo, stone, olive" />
              </div>
              <div className="field">
                <label className="field-label" htmlFor="pref-discolors">Colors to avoid</label>
                <input id="pref-discolors" className="input" value={disColors} onChange={(e) => setDisColors(e.target.value)} />
              </div>
              <div className="field">
                <label className="field-label" htmlFor="pref-fits">Preferred fits</label>
                <input id="pref-fits" className="input" value={fits} onChange={(e) => setFits(e.target.value)} placeholder="For example, straight, relaxed" />
              </div>
              <div className="field">
                <label className="field-label" htmlFor="pref-comfort">Comfort notes</label>
                <input id="pref-comfort" className="input" value={comfort} onChange={(e) => setComfort(e.target.value)} placeholder="For example, breathable" />
              </div>
            </div>
            <div className="field">
              <label className="field-label" htmlFor="pref-lifestyle">Routine notes</label>
              <textarea id="pref-lifestyle" className="textarea" value={profile.lifestyle_notes} onChange={(e) => setProfile({ ...profile, lifestyle_notes: e.target.value })} placeholder="For example, humid commute followed by an air-conditioned room." />
            </div>
            <div className="row-12">
              <ProgressButton
                type="submit"
                phase={savePhase}
                progress={savePhase === "progress" ? 0.7 : savePhase === "done" ? 1 : 0}
                idleLabel="Save preferences"
                progressLabel="Saving"
                doneLabel="Saved"
              />
            </div>
          </form>
        ) : null}
      </div>

      <div className="settings-section">
        <h2 className="h-section">Data export</h2>
        <p className="text-body text-muted">
          Download a copy of your database records and uploaded images before changing or erasing data.
        </p>
        <div className="row-12">
          <a className="btn" href={api.exportZipUrl()} download="wardrove_backup.zip">
            Export JSON and images
          </a>
          <a className="btn btn-ghost" href={api.exportJsonUrl()} download="wardrove_backup.json">
            Export JSON only
          </a>
        </div>
      </div>

      <div className="settings-section" style={{ borderBottom: "none" }}>
        <h2 className="h-section">Erase data</h2>
        <p className="text-body text-muted">
          Choose what to remove. Erasing cannot be undone, so export a backup first if you want a copy.
        </p>

        <div className="stack-4">
          {ERASE_OPTIONS.map((opt) => (
            <label key={opt.key} className="checkbox-row" htmlFor={`erase-${opt.key}`}>
              <input
                id={`erase-${opt.key}`}
                type="checkbox"
                checked={selection[opt.key]}
                onChange={(e) => setSelection((prev) => ({ ...prev, [opt.key]: e.target.checked }))}
              />
              <div className="stack-4">
                <span className="h-sub">{opt.label}</span>
                <span className="text-small text-muted">Erases {opt.erases}. Keeps {opt.keeps}.</span>
              </div>
            </label>
          ))}
        </div>

        {preview && (
          <div className="stack-12" style={{ paddingTop: 12 }}>
            <h3 className="h-sub">Summary before erasing</h3>
            <p className="text-body">
              <strong>Will erase:</strong>{" "}
              {preview.will_erase.garments} garments ({preview.will_erase.image_files} image files),{" "}
              {preview.will_erase.outfits} outfits,{" "}
              {preview.will_erase.planner_days} planned days,{" "}
              {preview.will_erase.wear_records} wear records
              {preview.will_erase.preferences_and_theme ? ", preferences and theme" : ""}
              {preview.will_erase.wishlist_items > 0 ? `, ${preview.will_erase.wishlist_items} wishlist items` : ""}.
            </p>
            <p className="text-body text-muted">
              <strong>Will keep:</strong>{" "}
              {preview.will_keep.garments} garments,{" "}
              {preview.will_keep.outfits} outfits,{" "}
              {preview.will_keep.planner_days} planned days
              {preview.will_keep.preferences_and_theme ? ", preferences and theme" : ""}.
            </p>
            {preview.affected_outfits.length > 0 && (
              <div className="stack-4">
                <p className="text-small text-accent">Affected outfits kept with missing pieces marked:</p>
                {preview.affected_outfits.map((o) => (
                  <p key={o.id} className="text-small text-muted">
                    {o.title}: missing {o.missing_pieces.join(", ")}
                  </p>
                ))}
              </div>
            )}
            <p className="text-small text-accent">{preview.warning}</p>
          </div>
        )}

        <div className="row-12">
          <HoldToConfirmButton
            label="Erase selected data"
            disabled={!anySelected || erasing || isOffline}
            onConfirmed={() => void handleConfirmErase()}
            onKeyboardOpenDialog={() => setConfirmOpen(true)}
          />
          <a className="btn" href={api.exportZipUrl()} download="wardrove_backup.zip">
            Export backup first
          </a>
        </div>
        <p className="text-small text-muted">
          Hold the button to erase, or focus it and press Enter for a confirmation dialog.
        </p>
      </div>

      <BottomSheet
        open={confirmOpen}
        role="alertdialog"
        labelledBy="erase-dialog-title"
        label="Confirm erase"
        onClose={() => setConfirmOpen(false)}
      >
        <h2 id="erase-dialog-title" className="h-section">Confirm erase</h2>
        <p className="text-body text-muted">
          Erasing cannot be undone.
          {preview
            ? ` This removes ${preview.will_erase.garments} garments, ${preview.will_erase.outfits} outfits, ${preview.will_erase.planner_days} planned days, and ${preview.will_erase.wear_records} wear records.`
            : ""}
        </p>
        <div className="row-12">
          <button
            type="button"
            className="btn btn-destructive"
            disabled={erasing}
            onClick={() => void handleConfirmErase()}
          >
            {erasing ? "Erasing" : "Erase selected data"}
          </button>
          <button type="button" className="btn" onClick={() => setConfirmOpen(false)}>
            Cancel
          </button>
        </div>
      </BottomSheet>
    </section>
  );
};
