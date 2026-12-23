import React from "react";
import { motion } from "motion/react";
import { Calendar, Plus, Settings, Shirt, Sun } from "lucide-react";
import { MOVE_EASE } from "./Shared";

export type AppScreen =
  | "today"
  | "wardrobe"
  | "add"
  | "planner"
  | "settings"
  | "item"
  | "builder";

interface Props {
  activeScreen: AppScreen;
  onNavigate: (screen: AppScreen) => void;
}

const NAV_ITEMS: { id: "today" | "wardrobe" | "planner" | "settings"; label: string; Icon: React.FC<{ size?: number }> }[] = [
  { id: "today", label: "Today", Icon: Sun },
  { id: "wardrobe", label: "Wardrobe", Icon: Shirt },
  { id: "planner", label: "Planner", Icon: Calendar },
  { id: "settings", label: "Settings", Icon: Settings },
];

export const DesktopHeader: React.FC<Props> = ({ activeScreen, onNavigate }) => {
  const navHighlight = activeScreen === "item" || activeScreen === "builder" ? "wardrobe" : activeScreen;
  return (
    <header className="desktop-header">
      <div className="desktop-header-inner">
        <button
          type="button"
          className="brand-wordmark"
          onClick={() => onNavigate("today")}
        >
          Wardrobe
        </button>

        <nav className="desktop-nav-links" aria-label="Main navigation">
          {NAV_ITEMS.map(({ id, label }) => {
            const isActive = navHighlight === id;
            return (
              <button
                key={id}
                type="button"
                className="nav-item"
                aria-current={isActive ? "page" : undefined}
                onClick={() => onNavigate(id)}
              >
                {isActive && (
                  <motion.span
                    layoutId="desktop-nav-pill"
                    className="nav-pill-bg"
                    transition={{ duration: 0.24, ease: MOVE_EASE }}
                  />
                )}
                <span>{label}</span>
              </button>
            );
          })}
        </nav>

        <button
          type="button"
          className={activeScreen === "add" ? "btn btn-surface" : "btn btn-primary"}
          onClick={() => onNavigate("add")}
        >
          <Plus size={16} aria-hidden="true" />
          <span>Add item</span>
        </button>
      </div>
    </header>
  );
};

export const MobileBottomNav: React.FC<Props> = ({ activeScreen, onNavigate }) => {
  const navHighlight = activeScreen === "item" || activeScreen === "builder" ? "wardrobe" : activeScreen;
  return (
    <nav className="mobile-nav" aria-label="Main navigation">
      {NAV_ITEMS.slice(0, 2).map(({ id, label, Icon }) => {
        const isActive = navHighlight === id;
        return (
          <button
            key={id}
            type="button"
            className="nav-item"
            aria-current={isActive ? "page" : undefined}
            onClick={() => onNavigate(id)}
          >
            {isActive && (
              <motion.span
                layoutId="mobile-nav-pill"
                className="nav-pill-bg"
                transition={{ duration: 0.24, ease: MOVE_EASE }}
              />
            )}
            <Icon size={18} aria-hidden="true" />
            <span>{label}</span>
          </button>
        );
      })}

      <button
        type="button"
        className="nav-add-mobile"
        aria-label="Add item"
        onClick={() => onNavigate("add")}
      >
        <Plus size={18} aria-hidden="true" />
      </button>

      {NAV_ITEMS.slice(2).map(({ id, label, Icon }) => {
        const isActive = navHighlight === id;
        return (
          <button
            key={id}
            type="button"
            className="nav-item"
            aria-current={isActive ? "page" : undefined}
            onClick={() => onNavigate(id)}
          >
            {isActive && (
              <motion.span
                layoutId="mobile-nav-pill"
                className="nav-pill-bg"
                transition={{ duration: 0.24, ease: MOVE_EASE }}
              />
            )}
            <Icon size={18} aria-hidden="true" />
            <span>{label}</span>
          </button>
        );
      })}
    </nav>
  );
};
