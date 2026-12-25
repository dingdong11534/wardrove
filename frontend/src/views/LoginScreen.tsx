import React, { useState } from "react";
import { motion } from "motion/react";
import { useAuth } from "../context/AuthContext";
import { useMotionLevel } from "../context/MotionContext";
import { LayeredCanvas } from "../components/LayeredCanvas";
import { MotionQuickControl } from "../components/MotionQuickControl";
import { ThemeArcButton } from "../components/ThemeArcButton";
import type { AppThemeMode } from "../theme/engine";
import type { ThemeMode } from "../types";

interface Props {
  resolvedTheme: AppThemeMode;
  onThemeChange: (next: ThemeMode, origin?: { x: number; y: number }) => void;
}

const RAIL_SWATCHES = [
  { label: "Kurta", color: "var(--shape-1)", h: 170, rot: -4 },
  { label: "Shirt", color: "var(--shape-2)", h: 146, rot: 3 },
  { label: "Chino", color: "var(--shape-3)", h: 186, rot: -2 },
  { label: "Jacket", color: "var(--shape-5)", h: 158, rot: 4 },
  { label: "Dupatta", color: "var(--shape-4)", h: 194, rot: -3 },
  { label: "Loafer", color: "var(--shape-2)", h: 112, rot: 2 },
];

export const LoginScreen: React.FC<Props> = ({ resolvedTheme, onThemeChange }) => {
  const { login, signup, startGuest, legacyAvailable, guestTtlHours, offline, refreshMe } = useAuth();
  const { allowLivingBg, tier } = useMotionLevel();
  const [tab, setTab] = useState<"login" | "signup">(() => (legacyAvailable.has_legacy ? "signup" : "login"));
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [claimExisting, setClaimExisting] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      if (tab === "login") {
        await login(email, password);
      } else {
        await signup(email, password, displayName, claimExisting && legacyAvailable.has_legacy);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed. Check your details and try again.");
    } finally {
      setBusy(false);
    }
  };

  const handleGuest = async () => {
    setError("");
    setBusy(true);
    try {
      await startGuest();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start guest wardrobe.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login-shell">
      <LayeredCanvas />
      <div className="top-corner-controls">
        <MotionQuickControl />
        <ThemeArcButton mode={resolvedTheme} onSelect={onThemeChange} />
      </div>

      {/* Subtle slow-gliding clothing rail backdrop obeying the motion slider */}
      <div className="login-rail-backdrop" aria-hidden="true">
        <div className="login-rail-bar" />
        <div className="login-rail-items">
          {RAIL_SWATCHES.map((s, idx) => (
            <motion.div
              key={s.label}
              className="login-rail-hanger"
              style={{ height: s.h, background: s.color }}
              animate={
                allowLivingBg
                  ? { y: [0, 8, 0], rotate: [s.rot, s.rot * -1, s.rot] }
                  : { y: 0, rotate: s.rot }
              }
              transition={
                allowLivingBg
                  ? { duration: 7 + idx * 1.1, repeat: Infinity, ease: "easeInOut" }
                  : { duration: tier === "off" ? 0 : 0.25 }
              }
            >
              <span className="login-rail-hook" />
              <span className="login-rail-label">{s.label}</span>
            </motion.div>
          ))}
        </div>
      </div>

      <main className="login-card glass-surface" aria-labelledby="login-heading">
        <div className="stack-8">
          <h1 id="login-heading" className="h-screen">Wardrove</h1>
          <p className="text-body text-muted">
            Your private closet, outfit engine, and wear diary. Every photo and preference stays scoped to your account.
          </p>
        </div>

        {offline && (
          <div className="notice-bar" role="alert">
            <span>Backend server is offline. Start port 8000, then retry.</span>
            <button type="button" className="btn" onClick={() => void refreshMe()}>Retry</button>
          </div>
        )}

        <div className="row-8" role="tablist" aria-label="Sign in mode">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "login"}
            className={tab === "login" ? "btn btn-primary" : "btn"}
            onClick={() => { setTab("login"); setError(""); }}
          >
            Log in
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "signup"}
            className={tab === "signup" ? "btn btn-primary" : "btn"}
            onClick={() => { setTab("signup"); setError(""); }}
          >
            Create account
          </button>
        </div>

        <form className="stack-12" onSubmit={(e) => void handleSubmit(e)}>
          {tab === "signup" && (
            <label className="field">
              <span className="field-label">Display name (optional)</span>
              <input
                className="input"
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                autoComplete="name"
                placeholder="How should we greet you?"
              />
            </label>
          )}
          <label className="field">
            <span className="field-label">Email</span>
            <input
              className="input"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
              placeholder="you@example.com"
            />
          </label>
          <label className="field">
            <span className="field-label">Password (8+ characters)</span>
            <input
              className="input"
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={tab === "login" ? "current-password" : "new-password"}
            />
          </label>

          {tab === "signup" && legacyAvailable.has_legacy && (
            <label className="row-8" style={{ alignItems: "flex-start", cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={claimExisting}
                onChange={(e) => setClaimExisting(e.target.checked)}
                style={{ marginTop: 4 }}
              />
              <span className="text-small">
                Move my existing local wardrobe into this account ({legacyAvailable.garments_count} garments, {legacyAvailable.outfits_count} outfits).
              </span>
            </label>
          )}

          {error && <p className="text-small text-accent" role="alert">{error}</p>}

          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? "Working..." : tab === "login" ? "Log in" : "Create account"}
          </button>
        </form>

        <hr className="divider" />

        <div className="stack-8">
          <button type="button" className="btn" disabled={busy} onClick={() => void handleGuest()}>
            Try as guest (40 sample pieces)
          </button>
          <p className="text-small text-muted">
            Guest sessions get a private 40-piece Indian and everyday wardrobe that expires after {guestTtlHours} hours. Guests cannot store AI API keys, and you can upgrade to a regular account anytime.
          </p>
        </div>
      </main>
    </div>
  );
};
