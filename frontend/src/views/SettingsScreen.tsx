import React, { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { api } from "../api";
import type { ErasePreview, EraseSelection, ThemeMode, UserProfile } from "../types";
import { CheckmarkDraw, ENTER_EASE, StateNotice } from "../components/Shared";
import { HoldToConfirmButton } from "../components/ActionControls";

interface Props {
  theme: ThemeMode;
  isOffline: boolean;
  onThemeChange: (next: ThemeMode, origin?: { x: number; y: number }) => void;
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
  isOffline,
  onThemeChange,
  onDataErased,
  notify,
}) => {
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [prefsSaved, setPrefsSaved] = useState(false);

  // Comma helpers
  const [prefColors, setPrefColors] = useState("");
  const [disColors, setDisColors] = useState("");
  const [fits, setFits] = useState("");
  const [comfort, setComfort] = useState("");

  // Selective erase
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
    setSavingPrefs(true);
    setPrefsSaved(false);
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
      setPrefsSaved(true);
      notify("Preferences saved");
      window.setTimeout(() => setPrefsSaved(false), 1800);
    } catch (err) {
      notify(err instanceof Error ? err.message : "Could not save preferences.");
    } finally {
      setSavingPrefs(false);
    }
  };

  const handleToggleDark = (e: React.MouseEvent<HTMLButtonElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const next: ThemeMode = theme === "dark" ? "light" : "dark";
    onThemeChange(next, { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
    if (profile && !isOffline) {
      void api.updateProfile({ ...profile, theme: next }).catch(() => {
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

      {/* Theme toggle with squash and dark mode wipe */}
      <div className="settings-section">
        <div className="row-between">
          <div className="stack-4">
            <h2 className="h-section">Appearance</h2>
            <p className="text-body text-muted">
              Switch between light and dark themes. Changes persist on this device and in the database.
            </p>
          </div>
          <div className="toggle-switch-wrap">
            <span className="text-small text-muted">{theme === "dark" ? "Dark" : "Light"}</span>
            <button
              type="button"
              role="switch"
              aria-checked={theme === "dark"}
              aria-label="Dark theme"
              className="toggle-switch"
              onClick={handleToggleDark}
            >
              <motion.span
                className="toggle-thumb"
                animate={{
                  x: theme === "dark" ? 22 : 0,
                  scaleX: [1, 1.22, 1],
                }}
                transition={{ duration: 0.24, ease: ENTER_EASE }}
              />
            </button>
          </div>
        </div>
      </div>

      {/* Styling preferences */}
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
                <input
                  id="pref-name"
                  name="display_name"
                  className="input"
                  value={profile.display_name}
                  onChange={(e) => setProfile({ ...profile, display_name: e.target.value })}
                />
              </div>
              <div className="field">
                <label className="field-label" htmlFor="pref-colors">Preferred colors</label>
                <input
                  id="pref-colors"
                  name="preferred_colours"
                  className="input"
                  value={prefColors}
                  onChange={(e) => setPrefColors(e.target.value)}
                  placeholder="For example, indigo, stone, olive"
                />
              </div>
              <div className="field">
                <label className="field-label" htmlFor="pref-discolors">Colors to avoid</label>
                <input
                  id="pref-discolors"
                  name="disliked_colours"
                  className="input"
                  value={disColors}
                  onChange={(e) => setDisColors(e.target.value)}
                />
              </div>
              <div className="field">
                <label className="field-label" htmlFor="pref-fits">Preferred fits</label>
                <input
                  id="pref-fits"
                  name="fit_preferences"
                  className="input"
                  value={fits}
                  onChange={(e) => setFits(e.target.value)}
                  placeholder="For example, straight, relaxed"
                />
              </div>
              <div className="field">
                <label className="field-label" htmlFor="pref-comfort">Comfort notes</label>
                <input
                  id="pref-comfort"
                  name="comfort_requirements"
                  className="input"
                  value={comfort}
                  onChange={(e) => setComfort(e.target.value)}
                  placeholder="For example, breathable"
                />
              </div>
            </div>
            <div className="field">
              <label className="field-label" htmlFor="pref-lifestyle">Routine notes</label>
              <textarea
                id="pref-lifestyle"
                name="lifestyle_notes"
                className="textarea"
                value={profile.lifestyle_notes}
                onChange={(e) => setProfile({ ...profile, lifestyle_notes: e.target.value })}
                placeholder="For example, humid commute followed by an air-conditioned room."
              />
            </div>
            <div className="row-12">
              <button type="submit" className="btn btn-primary" disabled={savingPrefs}>
                {prefsSaved && <CheckmarkDraw size={16} />}
                <span>{savingPrefs ? "Saving" : "Save preferences"}</span>
              </button>
            </div>
          </form>
        ) : null}
      </div>

      {/* Data export */}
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

      {/* Selective Erase data */}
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
                name={`erase-${opt.key}`}
                type="checkbox"
                checked={selection[opt.key]}
                onChange={(e) =>
                  setSelection((prev) => ({ ...prev, [opt.key]: e.target.checked }))
                }
              />
              <div className="stack-4">
                <span className="h-sub">{opt.label}</span>
                <span className="text-small text-muted">
                  Erases {opt.erases}. Keeps {opt.keeps}.
                </span>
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
                <p className="text-small text-accent">
                  Affected outfits kept with missing pieces marked:
                </p>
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

      {/* Keyboard-accessible Erase confirm dialog */}
      <AnimatePresence>
        {confirmOpen && (
          <motion.div
            className="sheet-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setConfirmOpen(false)}
          >
            <motion.div
              role="alertdialog"
              aria-modal="true"
              aria-labelledby="erase-dialog-title"
              className="sheet-panel stack-16"
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              transition={{ duration: 0.2, ease: ENTER_EASE }}
              onClick={(e) => e.stopPropagation()}
            >
              <h2 id="erase-dialog-title" className="h-section">
                Confirm erase
              </h2>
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
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
};
