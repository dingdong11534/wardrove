import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { Garment } from "../types";
import { useLivingTheme } from "../theme/ThemeContext";

const LS_HAND_IDS = "wardrobe-hand-tray-ids";

export interface FlyingGarment {
  id: string;
  garment: Garment;
  from: { x: number; y: number; w: number; h: number };
  to: { x: number; y: number; w: number; h: number };
  kind: "pickup" | "return";
}

interface HandContextValue {
  items: Garment[];
  isSetComplete: boolean;
  trayRef: React.RefObject<HTMLDivElement | null>;
  announcement: string;
  flights: FlyingGarment[];
  pickItem: (g: Garment, fromEl?: HTMLElement | null) => void;
  removeItem: (id: string) => void;
  clearHand: () => void;
  isInHand: (id: string) => boolean;
}

const HandContext = createContext<HandContextValue | null>(null);

function isSingleSlotRole(role: string): "top" | "bottom" | "footwear" | "one_piece" | null {
  if (role === "top") return "top";
  if (role === "bottom") return "bottom";
  if (role === "footwear") return "footwear";
  if (role === "one_piece") return "one_piece";
  return null;
}

function getRect(el: Element | null): { x: number; y: number; w: number; h: number } | null {
  if (!el) return null;
  const r = el.getBoundingClientRect();
  if (r.width === 0 && r.height === 0) return null;
  return { x: r.left, y: r.top, w: r.width, h: r.height };
}

export const HandProvider: React.FC<{
  garments: Garment[];
  children: React.ReactNode;
}> = ({ garments, children }) => {
  const { setHandGarments } = useLivingTheme();
  const trayRef = useRef<HTMLDivElement>(null);

  const [itemIds, setItemIds] = useState<string[]>(() => {
    try {
      const raw = window.localStorage.getItem(LS_HAND_IDS);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed.filter((x) => typeof x === "string");
      }
    } catch {
      // ignore
    }
    return [];
  });

  const [announcement, setAnnouncement] = useState("");
  const [flights, setFlights] = useState<FlyingGarment[]>([]);

  // Resolve persisted IDs against loaded wardrobe items (wait until garments finish loading)
  const items = useMemo(() => {
    if (garments.length === 0) return [];
    const byId = new Map(garments.map((g) => [g.id, g]));
    return itemIds.map((id) => byId.get(id)).filter((g): g is Garment => Boolean(g));
  }, [garments, itemIds]);

  // Persist hand IDs across screen changes & reloads
  useEffect(() => {
    try {
      window.localStorage.setItem(LS_HAND_IDS, JSON.stringify(itemIds));
    } catch {
      // ignore
    }
  }, [itemIds]);

  // Prune stale IDs only once wardrobe actually contains items
  useEffect(() => {
    if (garments.length === 0 || itemIds.length === 0) return;
    const valid = new Set(garments.map((g) => g.id));
    const kept = itemIds.filter((id) => valid.has(id));
    if (kept.length !== itemIds.length) {
      setItemIds(kept);
    }
  }, [garments, itemIds]);

  // Drive Priority-2 living theme directly from hand tray
  useEffect(() => {
    setHandGarments(items);
  }, [items, setHandGarments]);

  const isSetComplete = useMemo(() => {
    const hasTop = items.some((g) => g.role === "top");
    const hasBottom = items.some((g) => g.role === "bottom");
    const hasOnePiece = items.some((g) => g.role === "one_piece");
    const hasFootwear = items.some((g) => g.role === "footwear");
    return ((hasTop && hasBottom) || hasOnePiece) && hasFootwear;
  }, [items]);

  const spawnFlight = useCallback(
    (
      g: Garment,
      from: { x: number; y: number; w: number; h: number },
      to: { x: number; y: number; w: number; h: number },
      kind: "pickup" | "return"
    ) => {
      const reduced =
        typeof window !== "undefined" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (reduced) return;
      const fid = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      setFlights((prev) => [...prev, { id: fid, garment: g, from, to, kind }]);
      window.setTimeout(() => {
        setFlights((prev) => prev.filter((f) => f.id !== fid));
      }, 620);
    },
    []
  );

  const getDefaultTrayRect = () => {
    const tr = getRect(trayRef.current);
    if (tr) return { x: tr.x + tr.w / 2 - 36, y: tr.y + tr.h / 2 - 44, w: 72, h: 88 };
    const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
    const vh = typeof window !== "undefined" ? window.innerHeight : 800;
    return { x: vw - 120, y: vh - 128, w: 72, h: 88 };
  };

  const pickItem = useCallback(
    (g: Garment, fromEl?: HTMLElement | null) => {
      const already = itemIds.includes(g.id);
      if (already) {
        // Tapping an already-picked piece removes it back to the wardrobe
        const trayPos = getDefaultTrayRect();
        const cardPos = getRect(document.querySelector(`[data-garment-id="${g.id}"]`));
        if (cardPos) spawnFlight(g, trayPos, cardPos, "return");
        setItemIds((prev) => prev.filter((id) => id !== g.id));
        setAnnouncement(`Put back ${g.name}.`);
        return;
      }

      const slot = isSingleSlotRole(g.role);
      const removed: Garment[] = [];
      let nextIds = [...itemIds];

      if (slot === "one_piece") {
        // Replacing top & bottom with a one-piece
        for (const existing of items) {
          if (existing.role === "one_piece" || existing.role === "top" || existing.role === "bottom") {
            removed.push(existing);
          }
        }
        const remSet = new Set(removed.map((r) => r.id));
        nextIds = nextIds.filter((id) => !remSet.has(id));
      } else if (slot === "top" || slot === "bottom") {
        for (const existing of items) {
          if (existing.role === slot || existing.role === "one_piece") {
            removed.push(existing);
          }
        }
        const remSet = new Set(removed.map((r) => r.id));
        nextIds = nextIds.filter((id) => !remSet.has(id));
      } else if (slot === "footwear") {
        for (const existing of items) {
          if (existing.role === "footwear") removed.push(existing);
        }
        const remSet = new Set(removed.map((r) => r.id));
        nextIds = nextIds.filter((id) => !remSet.has(id));
      }

      nextIds.push(g.id);

      const trayPos = getDefaultTrayRect();
      const sourceRect =
        getRect(fromEl ?? null) || getRect(document.querySelector(`[data-garment-id="${g.id}"]`));
      if (sourceRect) spawnFlight(g, sourceRect, trayPos, "pickup");

      for (const old of removed) {
        const dest = getRect(document.querySelector(`[data-garment-id="${old.id}"]`));
        if (dest) spawnFlight(old, trayPos, dest, "return");
      }

      setItemIds(nextIds);

      const nextSet = nextIds
        .map((id) => (id === g.id ? g : items.find((x) => x.id === id)))
        .filter((x): x is Garment => Boolean(x));
      const complete =
        ((nextSet.some((x) => x.role === "top") && nextSet.some((x) => x.role === "bottom")) ||
          nextSet.some((x) => x.role === "one_piece")) &&
        nextSet.some((x) => x.role === "footwear");

      if (removed.length > 0) {
        setAnnouncement(
          `Swapped ${removed.map((r) => r.name).join(", ")} for ${g.name}.${
            complete ? " Outfit set complete." : ""
          }`
        );
      } else {
        setAnnouncement(
          `Picked up ${g.name}.${complete ? " Outfit set complete — ready to save or wear." : ""}`
        );
      }
    },
    [itemIds, items, spawnFlight]
  );

  const removeItem = useCallback(
    (id: string) => {
      const target = items.find((x) => x.id === id);
      if (target) {
        const trayPos = getDefaultTrayRect();
        const dest = getRect(document.querySelector(`[data-garment-id="${id}"]`));
        if (dest) spawnFlight(target, trayPos, dest, "return");
        setAnnouncement(`Removed ${target.name} from hand.`);
      }
      setItemIds((prev) => prev.filter((x) => x !== id));
    },
    [items, spawnFlight]
  );

  const clearHand = useCallback(() => {
    const trayPos = getDefaultTrayRect();
    for (const g of items) {
      const dest = getRect(document.querySelector(`[data-garment-id="${g.id}"]`));
      if (dest) spawnFlight(g, trayPos, dest, "return");
    }
    setItemIds([]);
    setAnnouncement("Put all items back.");
  }, [items, spawnFlight]);

  const isInHand = useCallback((id: string) => itemIds.includes(id), [itemIds]);

  const value = useMemo<HandContextValue>(
    () => ({
      items,
      isSetComplete,
      trayRef,
      announcement,
      flights,
      pickItem,
      removeItem,
      clearHand,
      isInHand,
    }),
    [items, isSetComplete, announcement, flights, pickItem, removeItem, clearHand, isInHand]
  );

  return (
    <HandContext.Provider value={value}>
      {children}
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>
    </HandContext.Provider>
  );
};

export function useHand(): HandContextValue {
  const ctx = useContext(HandContext);
  if (!ctx) {
    throw new Error("useHand must be used inside HandProvider");
  }
  return ctx;
}
