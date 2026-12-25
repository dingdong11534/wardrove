import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { api, ApiError } from "./api";
import type { Garment, ThemeMode } from "./types";
import type { AppThemeMode } from "./theme/engine";
import { LivingThemeProvider, useLivingTheme } from "./theme/ThemeContext";
import { MotionLevelProvider, useMotionLevel } from "./context/MotionContext";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { HandProvider } from "./context/HandContext";
import { LayeredCanvas } from "./components/LayeredCanvas";
import { MotionQuickControl } from "./components/MotionQuickControl";
import { FlyingGarmentLayer, HandTray } from "./components/HandTray";
import { BASE_DURATIONS, ENTER_EASE, useReducedMotionPref } from "./motion";
import {
  DEFAULT_DIAL_POS,
  DialNav,
  SCREEN_ORDER,
  loadDialPosition,
  saveDialPosition,
  type AppScreen,
  type DialPosition,
} from "./components/DialNav";
import { ThemeArcButton } from "./components/ThemeArcButton";
import { ToastStack, type ToastMessage } from "./components/Shared";
import { TodayScreen } from "./views/TodayScreen";
import { WardrobeScreen } from "./views/WardrobeScreen";
import { AddItemScreen } from "./views/AddItemScreen";
import { ItemDetailScreen } from "./views/ItemDetailScreen";
import { OutfitBuilderScreen } from "./views/OutfitBuilderScreen";
import { PlannerScreen } from "./views/PlannerScreen";
import { SettingsScreen } from "./views/SettingsScreen";
import { MotionLabScreen } from "./views/MotionLabScreen";
import { LoginScreen } from "./views/LoginScreen";
import { DiaryScreen } from "./views/DiaryScreen";
import { StylistScreen } from "./views/StylistScreen";
import { MemoryScreen } from "./views/MemoryScreen";

interface LeadingEdgeWave {
  id: number;
  x: number;
  y: number;
  endRadius: number;
}

function resolveTheme(mode: ThemeMode): AppThemeMode {
  if (mode === "light" || mode === "dark" || mode === "night") return mode;
  if (typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches) {
    return "dark";
  }
  return "light";
}

function WardrobeAppInner({
  theme,
  resolvedTheme,
  onThemeChange,
}: {
  theme: ThemeMode;
  resolvedTheme: AppThemeMode;
  onThemeChange: (next: ThemeMode, origin?: { x: number; y: number }) => void;
}) {
  const { ripple, setActiveGarment, triggerSavedTheme } = useLivingTheme();
  const { setMotionLevel } = useMotionLevel();
  const { user, loading: authLoading } = useAuth();
  const reduced = useReducedMotionPref();

  // Sync persisted per-account UI preferences whenever a user logs in
  useEffect(() => {
    if (!user?.ui_prefs) return;
    if (typeof user.ui_prefs.motion_level === "number") {
      setMotionLevel(user.ui_prefs.motion_level);
    }
    if (user.ui_prefs.dial_side && typeof user.ui_prefs.dial_y_ratio === "number") {
      const nextPos: DialPosition = {
        side: user.ui_prefs.dial_side === "right" ? "right" : "left",
        yRatio: user.ui_prefs.dial_y_ratio,
      };
      setDialPos(nextPos);
      saveDialPosition(nextPos);
    }
  }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const [screen, setScreen] = useState<AppScreen>(() => {
    if (import.meta.env.DEV && window.location.hash === "#motion-lab") return "lab";
    return "today";
  });
  const [screenDir, setScreenDir] = useState<1 | -1>(1);
  const [garments, setGarments] = useState<Garment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [isOffline, setIsOffline] = useState(false);
  const [selectedGarmentId, setSelectedGarmentId] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [dialPos, setDialPos] = useState<DialPosition>(() => loadDialPosition());

  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const onHash = () => {
      if (window.location.hash === "#motion-lab") setScreen("lab");
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const navigate = useCallback(
    (next: AppScreen, direction?: 1 | -1) => {
      const dir =
        direction ?? ((SCREEN_ORDER[next] ?? 0) >= (SCREEN_ORDER[screen] ?? 0) ? 1 : -1);
      setScreenDir(dir);
      if (import.meta.env.DEV && next === "lab") {
        window.location.hash = "motion-lab";
      } else if (window.location.hash === "#motion-lab") {
        window.history.replaceState(null, "", window.location.pathname + window.location.search);
      }
      if (next !== "item") {
        setActiveGarment(null);
      }
      setScreen(next);
      window.scrollTo({ top: 0, behavior: "auto" });
    },
    [screen, setActiveGarment]
  );

  const handleDialPosChange = useCallback((next: DialPosition) => {
    setDialPos(next);
    saveDialPosition(next);
    if (user) {
      void api.updateUiPrefs({ dial_side: next.side, dial_y_ratio: next.yRatio }).catch(() => {});
    }
  }, [user]);

  const handleResetDial = useCallback(() => {
    handleDialPosChange(DEFAULT_DIAL_POS);
  }, [handleDialPosChange]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback(
    (text: string, opts?: { undoLabel?: string; onUndo?: () => void; variant?: "info" | "error" }) => {
      const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const inferredVariant =
        opts?.variant ??
        (/could not|failed|error|offline|invalid|rejected/i.test(text) ? "error" : "info");
      setToasts((prev) => [
        ...prev.slice(-2),
        { id, text, variant: inferredVariant, undoLabel: opts?.undoLabel, onUndo: opts?.onUndo },
      ]);
    },
    []
  );

  const loadWardrobe = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [gRes, pRes] = await Promise.all([api.listGarments(), api.getProfile()]);
      setGarments(gRes.items);
      // Respect local "night" mode since backend schema only accepts light | dark | system
      let localStored: string | null = null;
      try {
        localStored = window.localStorage.getItem("wardrobe-theme");
      } catch {
        // ignore
      }
      if (
        localStored !== "night" &&
        (pRes.theme === "light" || pRes.theme === "dark" || pRes.theme === "system")
      ) {
        onThemeChange(pRes.theme);
      }
      setIsOffline(false);
    } catch (err) {
      if (err instanceof ApiError && err.isOffline) {
        setIsOffline(true);
        setError(err.message);
      } else {
        setIsOffline(false);
        setError(err instanceof Error ? err.message : "Could not load wardrobe.");
      }
    } finally {
      setLoading(false);
    }
  }, [onThemeChange]);

  useEffect(() => {
    if (user) void loadWardrobe();
  }, [user?.id, loadWardrobe]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleToggleWash = async (g: Garment) => {
    const next = g.current_state === "ready" ? "washing" : "ready";
    try {
      const res = await api.setState(g.id, next, "Updated from Wardrobe");
      setGarments((prev) => prev.map((x) => (x.id === g.id ? res.garment : x)));
      notify(next === "ready" ? `${g.name} marked clean` : `${g.name} marked in wash`);
    } catch (err) {
      notify(err instanceof Error ? err.message : "Could not update item status.");
    }
  };

  const handleDeleteItem = async (g: Garment) => {
    const prevList = garments;
    setGarments((cur) => cur.filter((x) => x.id !== g.id));
    try {
      const res = await api.deleteGarment(g.id);
      const affCount = res.affected_outfits?.length || 0;
      notify(
        affCount > 0
          ? `${g.name} deleted (${affCount} ${affCount === 1 ? "outfit" : "outfits"} kept with missing piece)`
          : `${g.name} deleted`,
        {
          undoLabel: "Undo",
          onUndo: () => {
            setGarments(prevList);
            void api
              .createGarment({
                name: g.name,
                category: g.category,
                color_main: g.color_main,
                color_main_hex: g.color_main_hex,
                pattern: g.pattern,
                fit: g.fit,
                fabric: g.fabric,
                formality: g.formality,
                occasions: g.occasions,
                seasons: g.seasons,
                notes: g.notes,
                is_sample: g.is_sample,
              })
              .then(() => {
                void loadWardrobe();
                notify(`${g.name} restored`);
              });
          },
        }
      );
    } catch (err) {
      void loadWardrobe();
      notify(err instanceof Error ? err.message : "Could not delete item.");
    }
  };

  const handleOpenItem = (g: Garment, origin?: { x: number; y: number }) => {
    setSelectedGarmentId(g.id);
    setActiveGarment(g, origin);
    navigate("item", 1);
  };

  const handleItemSaved = (saved: Garment, origin?: { x: number; y: number }) => {
    setGarments((prev) => {
      const idx = prev.findIndex((x) => x.id === saved.id);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = saved;
        return copy;
      }
      return [saved, ...prev];
    });
    triggerSavedTheme([saved], origin, saved.name);
  };

  const sideClass = dialPos.side === "right" ? "shell-dial-right" : "shell-dial-left";

  if (authLoading) {
    return (
      <div className="login-shell">
        <LayeredCanvas />
        <p className="text-body text-muted">Loading your wardrobe...</p>
      </div>
    );
  }

  if (!user) {
    return <LoginScreen resolvedTheme={resolvedTheme} onThemeChange={onThemeChange} />;
  }

  return (
    <HandProvider garments={garments}>
      <div className={`app-shell ${sideClass}`}>
        {/* Fixed layered cut-paper / folded-fabric canvas behind ALL screens */}
        <LayeredCanvas />

        {/* Theme color ripple overlay (opening a garment or saving an outfit/item) */}
        <AnimatePresence>
          {ripple && !reduced && (
            <motion.div
              key={ripple.id}
              className="color-spread-ripple"
              aria-hidden="true"
              style={{
                left: ripple.x,
                top: ripple.y,
                backgroundColor: ripple.color,
              }}
              initial={{ scale: 0.04, opacity: 0.28 }}
              animate={{ scale: 28, opacity: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.72, ease: ENTER_EASE }}
            />
          )}
        </AnimatePresence>

        {/* Top-right quick controls: Motion slider + Light/Dark/Night arc button */}
        <div className="top-corner-controls">
          <MotionQuickControl
            onPersist={(lvl) => {
              void api.updateUiPrefs({ motion_level: lvl }).catch(() => {});
            }}
          />
          <ThemeArcButton mode={resolvedTheme} onSelect={onThemeChange} />
        </div>

        <DialNav
          activeScreen={screen}
          dialPos={dialPos}
          onDialPosChange={handleDialPosChange}
          onNavigate={navigate}
        />

        {isOffline && screen !== "wardrobe" && screen !== "today" && screen !== "lab" && (
          <div className="offline-banner" role="alert">
            <span>Local server is offline. Start the backend on port 8000 to sync changes.</span>
            <button type="button" className="btn" onClick={() => void loadWardrobe()}>
              Retry
            </button>
          </div>
        )}

        <main className="page-main">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={screen === "item" ? `item-${selectedGarmentId}` : screen}
            initial={reduced ? { opacity: 0 } : { opacity: 0, y: screenDir * 14 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, y: screenDir * -10 }}
            transition={{ duration: BASE_DURATIONS.screen, ease: ENTER_EASE }}
          >
            {screen === "today" && (
              <TodayScreen
                garments={garments}
                isOffline={isOffline}
                onOpenItem={handleOpenItem}
                onOpenAdd={() => navigate("add", 1)}
                onOpenBuilder={() => navigate("builder", 1)}
                onOpenStylist={() => navigate("stylist", 1)}
                onOutfitChanged={() => void loadWardrobe()}
                notify={(msg) => notify(msg)}
              />
            )}

            {screen === "wardrobe" && (
              <WardrobeScreen
                garments={garments}
                loading={loading}
                error={error}
                isOffline={isOffline}
                onRetry={() => void loadWardrobe()}
                onOpenItem={handleOpenItem}
                onOpenAdd={() => navigate("add", 1)}
                onOpenBuilder={() => navigate("builder", 1)}
                onToggleWash={(g) => void handleToggleWash(g)}
                onDeleteItem={(g) => void handleDeleteItem(g)}
              />
            )}

            {screen === "add" && (
              <AddItemScreen
                isOffline={isOffline}
                onItemSaved={handleItemSaved}
                onDone={() => navigate("wardrobe", -1)}
                notify={(msg) => notify(msg)}
              />
            )}

            {screen === "item" && selectedGarmentId && (
              <ItemDetailScreen
                garmentId={selectedGarmentId}
                onBack={() => navigate("wardrobe", -1)}
                onUpdated={handleItemSaved}
                onDeleted={(id, affectedCount) => {
                  setGarments((prev) => prev.filter((x) => x.id !== id));
                  setActiveGarment(null);
                  navigate("wardrobe", -1);
                  notify(
                    affectedCount > 0
                      ? `Item deleted (${affectedCount} ${affectedCount === 1 ? "outfit" : "outfits"} kept with missing piece)`
                      : "Item deleted"
                  );
                }}
                onOpenPlanner={() => navigate("planner", 1)}
                notify={(msg) => notify(msg)}
              />
            )}

            {screen === "builder" && (
              <OutfitBuilderScreen
                garments={garments}
                isOffline={isOffline}
                onBack={() => navigate("wardrobe", -1)}
                onSaved={() => void loadWardrobe()}
                notify={(msg) => notify(msg)}
              />
            )}

            {screen === "planner" && (
              <PlannerScreen
                isOffline={isOffline}
                onOpenBuilder={() => navigate("builder", 1)}
                notify={notify}
              />
            )}

            {screen === "diary" && (
              <DiaryScreen garments={garments} notify={(msg) => notify(msg)} />
            )}

            {screen === "stylist" && (
              <StylistScreen
                onOpenMemory={() => navigate("memory", 1)}
                onItemCreated={(g) => handleItemSaved(g)}
                notify={(msg) => notify(msg)}
              />
            )}

            {screen === "memory" && (
              <MemoryScreen
                onBack={() => navigate("stylist", -1)}
                notify={(msg) => notify(msg)}
              />
            )}

            {screen === "settings" && (
              <SettingsScreen
                theme={theme}
                resolvedTheme={resolvedTheme}
                dialSide={dialPos.side}
                isOffline={isOffline}
                onThemeChange={onThemeChange}
                onDialSideChange={(side) => handleDialPosChange({ ...dialPos, side })}
                onResetDial={handleResetDial}
                onDataErased={() => void loadWardrobe()}
                notify={(msg) => notify(msg)}
              />
            )}

            {import.meta.env.DEV && screen === "lab" && (
              <MotionLabScreen
                garments={garments}
                theme={resolvedTheme}
                onThemeChange={onThemeChange}
                onExit={() => navigate("today", -1)}
              />
            )}
          </motion.div>
        </AnimatePresence>
      </main>

        <FlyingGarmentLayer />
        <HandTray
          dialSide={dialPos.side}
          onOutfitChanged={() => void loadWardrobe()}
          notify={(msg) => notify(msg)}
        />
        <ToastStack toasts={toasts} onDismiss={dismissToast} />
      </div>
    </HandProvider>
  );
}

export default function App() {
  const [theme, setTheme] = useState<ThemeMode>(() => {
    try {
      const saved = window.localStorage.getItem("wardrobe-theme");
      if (saved === "light" || saved === "dark" || saved === "night" || saved === "system") {
        return saved;
      }
    } catch {
      // ignore
    }
    return "light";
  });

  const [edgeWave, setEdgeWave] = useState<LeadingEdgeWave | null>(null);
  const waveTimerRef = useRef<number | null>(null);

  const applyThemeDom = useCallback((next: ThemeMode) => {
    const resolved = resolveTheme(next);
    document.documentElement.setAttribute("data-theme", resolved);
    try {
      window.localStorage.setItem("wardrobe-theme", next);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    applyThemeDom(theme);
  }, [theme, applyThemeDom]);

  useEffect(() => {
    return () => {
      if (waveTimerRef.current) window.clearTimeout(waveTimerRef.current);
    };
  }, []);

  // 700ms circular theme wipe with accent-colored leading edge + crossfade fallback
  const handleThemeChange = useCallback(
    (next: ThemeMode, origin?: { x: number; y: number }) => {
      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const doc = document as Document & {
        startViewTransition?: (cb: () => void) => {
          ready: Promise<void>;
          finished: Promise<void>;
        };
      };

      // Sync backend profile when choosing light/dark/system ("night" persists locally & syncs "dark")
      if (origin && doc.startViewTransition && !reduced) {
        const endRadius = Math.hypot(
          Math.max(origin.x, window.innerWidth - origin.x),
          Math.max(origin.y, window.innerHeight - origin.y)
        );
        const waveId = Date.now();
        setEdgeWave({ id: waveId, x: origin.x, y: origin.y, endRadius: endRadius + 24 });
        if (waveTimerRef.current) window.clearTimeout(waveTimerRef.current);
        waveTimerRef.current = window.setTimeout(() => setEdgeWave(null), 780);

        document.documentElement.setAttribute("data-vt-switching", "true");
        const vt = doc.startViewTransition(() => {
          setTheme(next);
          applyThemeDom(next);
        });
        void vt.ready
          .then(() => {
            document.documentElement.animate(
              {
                clipPath: [
                  `circle(0px at ${origin.x}px ${origin.y}px)`,
                  `circle(${endRadius}px at ${origin.x}px ${origin.y}px)`,
                ],
              },
              {
                duration: BASE_DURATIONS.wipe * 1000,
                easing: "cubic-bezier(0.23, 1, 0.32, 1)",
                pseudoElement: "::view-transition-new(root)",
              }
            );
          })
          .catch(() => {
            // fallback already applied
          });
        void vt.finished.finally(() => {
          document.documentElement.removeAttribute("data-vt-switching");
        });
        return;
      }

      setTheme(next);
      applyThemeDom(next);
    },
    [applyThemeDom]
  );

  const resolvedTheme = resolveTheme(theme);

  return (
    <MotionConfig reducedMotion="user">
      <MotionLevelProvider>
        <AuthProvider>
          <LivingThemeProvider mode={resolvedTheme}>
            <WardrobeAppInner
              theme={theme}
              resolvedTheme={resolvedTheme}
              onThemeChange={handleThemeChange}
            />
            {/* Soft accent leading-edge ring slightly ahead of the 700ms View Transition circle wipe */}
            <AnimatePresence>
              {edgeWave && (
                <motion.div
                  key={edgeWave.id}
                  className="theme-leading-edge"
                  aria-hidden="true"
                  style={{
                    left: edgeWave.x,
                    top: edgeWave.y,
                    width: edgeWave.endRadius * 2,
                    height: edgeWave.endRadius * 2,
                  }}
                  initial={{ scale: 0.015, opacity: 0.72 }}
                  animate={{ scale: 1.02, opacity: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.7, ease: [0.23, 1, 0.32, 1] }}
                />
              )}
            </AnimatePresence>
          </LivingThemeProvider>
        </AuthProvider>
      </MotionLevelProvider>
    </MotionConfig>
  );
}
