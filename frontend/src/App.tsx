import { useCallback, useEffect, useState } from "react";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { api, ApiError } from "./api";
import type { Garment, ThemeMode } from "./types";
import { BASE_DURATIONS, ENTER_EASE } from "./motion";
import { DialNav, type AppScreen, type DialSide } from "./components/DialNav";
import { ToastStack, type ToastMessage } from "./components/Shared";
import { TodayScreen } from "./views/TodayScreen";
import { WardrobeScreen } from "./views/WardrobeScreen";
import { AddItemScreen } from "./views/AddItemScreen";
import { ItemDetailScreen } from "./views/ItemDetailScreen";
import { OutfitBuilderScreen } from "./views/OutfitBuilderScreen";
import { PlannerScreen } from "./views/PlannerScreen";
import { SettingsScreen } from "./views/SettingsScreen";
import { MotionLabScreen } from "./views/MotionLabScreen";

export default function App() {
  const [screen, setScreen] = useState<AppScreen>(() => {
    if (import.meta.env.DEV && window.location.hash === "#motion-lab") return "lab";
    return "today";
  });
  const [garments, setGarments] = useState<Garment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [isOffline, setIsOffline] = useState(false);
  const [selectedGarmentId, setSelectedGarmentId] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [dialSide, setDialSide] = useState<DialSide>(() => {
    try {
      const saved = window.localStorage.getItem("wardrobe-dial-side");
      if (saved === "left" || saved === "right") return saved;
    } catch {
      // ignore
    }
    return "right";
  });
  const [theme, setTheme] = useState<ThemeMode>(() => {
    try {
      const saved = window.localStorage.getItem("wardrobe-theme");
      if (saved === "light" || saved === "dark" || saved === "system") return saved;
    } catch {
      // ignore
    }
    return "light";
  });

  // Sync #motion-lab hash navigation in development only
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const onHash = () => {
      if (window.location.hash === "#motion-lab") setScreen("lab");
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const navigate = useCallback((next: AppScreen) => {
    if (import.meta.env.DEV && next === "lab") {
      window.location.hash = "motion-lab";
    } else if (window.location.hash === "#motion-lab") {
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    }
    setScreen(next);
    window.scrollTo({ top: 0, behavior: "auto" });
  }, []);

  const handleDialSideChange = useCallback((next: DialSide) => {
    setDialSide(next);
    try {
      window.localStorage.setItem("wardrobe-dial-side", next);
    } catch {
      // ignore
    }
  }, []);

  const applyThemeDom = useCallback((next: ThemeMode) => {
    const resolved =
      next === "system"
        ? window.matchMedia("(prefers-color-scheme: dark)").matches
          ? "dark"
          : "light"
        : next;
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

  // 500ms circular dark mode wipe originating from the toggle switch
  const handleThemeChange = useCallback(
    (next: ThemeMode, origin?: { x: number; y: number }) => {
      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const doc = document as Document & {
        startViewTransition?: (cb: () => void) => { ready: Promise<void> };
      };
      if (origin && doc.startViewTransition && !reduced) {
        const endRadius = Math.hypot(
          Math.max(origin.x, window.innerWidth - origin.x),
          Math.max(origin.y, window.innerHeight - origin.y)
        );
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
        return;
      }
      setTheme(next);
    },
    [applyThemeDom]
  );

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback(
    (text: string, opts?: { undoLabel?: string; onUndo?: () => void }) => {
      const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [
        ...prev.slice(-2),
        { id, text, undoLabel: opts?.undoLabel, onUndo: opts?.onUndo },
      ]);
      window.setTimeout(() => {
        dismissToast(id);
      }, opts?.onUndo ? 6500 : 4200);
    },
    [dismissToast]
  );

  const loadWardrobe = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [gRes, pRes] = await Promise.all([api.listGarments(), api.getProfile()]);
      setGarments(gRes.items);
      if (pRes.theme === "light" || pRes.theme === "dark" || pRes.theme === "system") {
        setTheme(pRes.theme);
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
  }, []);

  useEffect(() => {
    void loadWardrobe();
  }, [loadWardrobe]);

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

  const handleItemSaved = (saved: Garment) => {
    setGarments((prev) => {
      const idx = prev.findIndex((x) => x.id === saved.id);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = saved;
        return copy;
      }
      return [saved, ...prev];
    });
  };

  const resolvedTheme: "light" | "dark" =
    theme === "dark" ||
    (theme === "system" &&
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-color-scheme: dark)").matches)
      ? "dark"
      : "light";

  return (
    <MotionConfig reducedMotion="user">
      <div className="app-shell">
        <DialNav activeScreen={screen} dialSide={dialSide} onNavigate={navigate} />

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
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: BASE_DURATIONS.screen, ease: ENTER_EASE }}
            >
              {screen === "today" && (
                <TodayScreen
                  garments={garments}
                  isOffline={isOffline}
                  onOpenItem={(g) => {
                    setSelectedGarmentId(g.id);
                    navigate("item");
                  }}
                  onOpenAdd={() => navigate("add")}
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
                  onOpenItem={(g) => {
                    setSelectedGarmentId(g.id);
                    navigate("item");
                  }}
                  onOpenAdd={() => navigate("add")}
                  onOpenBuilder={() => navigate("builder")}
                  onToggleWash={(g) => void handleToggleWash(g)}
                  onDeleteItem={(g) => void handleDeleteItem(g)}
                />
              )}

              {screen === "add" && (
                <AddItemScreen
                  isOffline={isOffline}
                  onItemSaved={handleItemSaved}
                  onDone={() => navigate("wardrobe")}
                  notify={(msg) => notify(msg)}
                />
              )}

              {screen === "item" && selectedGarmentId && (
                <ItemDetailScreen
                  garmentId={selectedGarmentId}
                  onBack={() => navigate("wardrobe")}
                  onUpdated={handleItemSaved}
                  onDeleted={(id, affectedCount) => {
                    setGarments((prev) => prev.filter((x) => x.id !== id));
                    navigate("wardrobe");
                    notify(
                      affectedCount > 0
                        ? `Item deleted (${affectedCount} ${affectedCount === 1 ? "outfit" : "outfits"} kept with missing piece)`
                        : "Item deleted"
                    );
                  }}
                  onOpenPlanner={() => navigate("planner")}
                  notify={(msg) => notify(msg)}
                />
              )}

              {screen === "builder" && (
                <OutfitBuilderScreen
                  garments={garments}
                  isOffline={isOffline}
                  onBack={() => navigate("wardrobe")}
                  onSaved={() => void loadWardrobe()}
                  notify={(msg) => notify(msg)}
                />
              )}

              {screen === "planner" && (
                <PlannerScreen
                  isOffline={isOffline}
                  onOpenBuilder={() => navigate("builder")}
                  notify={notify}
                />
              )}

              {screen === "settings" && (
                <SettingsScreen
                  theme={theme}
                  dialSide={dialSide}
                  isOffline={isOffline}
                  onThemeChange={handleThemeChange}
                  onDialSideChange={handleDialSideChange}
                  onDataErased={() => void loadWardrobe()}
                  notify={(msg) => notify(msg)}
                />
              )}

              {import.meta.env.DEV && screen === "lab" && (
                <MotionLabScreen
                  garments={garments}
                  theme={resolvedTheme}
                  onThemeChange={handleThemeChange}
                  onExit={() => navigate("today")}
                />
              )}
            </motion.div>
          </AnimatePresence>
        </main>

        <ToastStack toasts={toasts} onDismiss={dismissToast} />
      </div>
    </MotionConfig>
  );
}
