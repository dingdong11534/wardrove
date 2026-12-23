import React, { useCallback, useEffect, useState } from "react";
import { MotionConfig } from "motion/react";
import { api, ApiError } from "./api";
import type { Garment, ThemeMode } from "./types";
import { DesktopHeader, MobileBottomNav, type AppScreen } from "./components/Navigation";
import { ToastStack, type ToastMessage } from "./components/Shared";
import { TodayScreen } from "./views/TodayScreen";
import { WardrobeScreen } from "./views/WardrobeScreen";
import { AddItemScreen } from "./views/AddItemScreen";
import { ItemDetailScreen } from "./views/ItemDetailScreen";
import { OutfitBuilderScreen } from "./views/OutfitBuilderScreen";
import { PlannerScreen } from "./views/PlannerScreen";
import { SettingsScreen } from "./views/SettingsScreen";

export default function App() {
  const [screen, setScreen] = useState<AppScreen>("today");
  const [garments, setGarments] = useState<Garment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [isOffline, setIsOffline] = useState(false);
  const [selectedGarmentId, setSelectedGarmentId] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [theme, setTheme] = useState<ThemeMode>(() => {
    try {
      const saved = window.localStorage.getItem("wardrobe-theme");
      if (saved === "light" || saved === "dark" || saved === "system") return saved;
    } catch {
      // ignore storage errors
    }
    return "light";
  });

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

  // Dark mode wipe originating from the toggle switch when supported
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
              { duration: 320, easing: "cubic-bezier(0.23, 1, 0.32, 1)", pseudoElement: "::view-transition-new(root)" }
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
      }, opts?.onUndo ? 6500 : 4500);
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
    try {
      const prevList = garments;
      setGarments((cur) => cur.filter((x) => x.id !== g.id));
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

  return (
    <MotionConfig reducedMotion="user">
      <div className="app-shell">
        <DesktopHeader activeScreen={screen} onNavigate={setScreen} />

        {isOffline && screen !== "wardrobe" && screen !== "today" && (
          <div className="offline-banner" role="alert">
            <span>Local server is offline. Start the backend on port 8000 to sync changes.</span>
            <button type="button" className="btn" onClick={() => void loadWardrobe()}>
              Retry
            </button>
          </div>
        )}

        <main className="page-main">
          {screen === "today" && (
            <TodayScreen
              garments={garments}
              isOffline={isOffline}
              onOpenItem={(g) => {
                setSelectedGarmentId(g.id);
                setScreen("item");
              }}
              onOpenAdd={() => setScreen("add")}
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
                setScreen("item");
              }}
              onOpenAdd={() => setScreen("add")}
              onOpenBuilder={() => setScreen("builder")}
              onToggleWash={(g) => void handleToggleWash(g)}
              onDeleteItem={(g) => void handleDeleteItem(g)}
            />
          )}

          {screen === "add" && (
            <AddItemScreen
              isOffline={isOffline}
              onItemSaved={handleItemSaved}
              onDone={() => setScreen("wardrobe")}
              notify={(msg) => notify(msg)}
            />
          )}

          {screen === "item" && selectedGarmentId && (
            <ItemDetailScreen
              garmentId={selectedGarmentId}
              onBack={() => setScreen("wardrobe")}
              onUpdated={handleItemSaved}
              onDeleted={(id, affectedCount) => {
                setGarments((prev) => prev.filter((x) => x.id !== id));
                setScreen("wardrobe");
                notify(
                  affectedCount > 0
                    ? `Item deleted (${affectedCount} ${affectedCount === 1 ? "outfit" : "outfits"} kept with missing piece)`
                    : "Item deleted"
                );
              }}
              onOpenPlanner={() => setScreen("planner")}
              notify={(msg) => notify(msg)}
            />
          )}

          {screen === "builder" && (
            <OutfitBuilderScreen
              garments={garments}
              isOffline={isOffline}
              onBack={() => setScreen("wardrobe")}
              onSaved={() => void loadWardrobe()}
              notify={(msg) => notify(msg)}
            />
          )}

          {screen === "planner" && (
            <PlannerScreen
              isOffline={isOffline}
              onOpenBuilder={() => setScreen("builder")}
              notify={notify}
            />
          )}

          {screen === "settings" && (
            <SettingsScreen
              theme={theme}
              isOffline={isOffline}
              onThemeChange={handleThemeChange}
              onDataErased={() => void loadWardrobe()}
              notify={(msg) => notify(msg)}
            />
          )}
        </main>

        <MobileBottomNav activeScreen={screen} onNavigate={setScreen} />
        <ToastStack toasts={toasts} onDismiss={dismissToast} />
      </div>
    </MotionConfig>
  );
}
