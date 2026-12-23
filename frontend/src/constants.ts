import type { GarmentState } from "./types";

export const CATEGORIES = [
  "shirt",
  "t_shirt",
  "kurta",
  "trousers",
  "jeans",
  "chinos",
  "palazzo",
  "shorts",
  "skirt",
  "jacket",
  "blazer",
  "overshirt",
  "nehru_jacket",
  "sweater",
  "hoodie",
  "dress",
  "jumpsuit",
  "sari",
  "dupatta",
  "shoes",
  "sneakers",
  "loafers",
  "boots",
  "sandals",
  "flats",
  "heels",
  "mojari",
  "accessories",
  "belt",
  "bag",
  "watch",
  "scarf",
  "jewellery",
];

export const OCCASIONS = [
  { value: "college", label: "College" },
  { value: "office", label: "Office" },
  { value: "casual", label: "Casual outing" },
  { value: "date", label: "Date" },
  { value: "interview", label: "Interview" },
  { value: "wedding", label: "Wedding" },
  { value: "party", label: "Party" },
  { value: "travel", label: "Travel" },
  { value: "family_event", label: "Family event" },
  { value: "gym", label: "Gym" },
  { value: "everyday", label: "Everyday wear" },
];

export const SEASONS = ["all_season", "summer", "monsoon", "winter", "spring", "autumn"];

export const WEATHER_OPTIONS = [
  { value: "clear", label: "Clear / Dry" },
  { value: "humid", label: "Humid" },
  { value: "hot", label: "Hot" },
  { value: "rain", label: "Rain / Wet walk" },
  { value: "monsoon", label: "Heavy Monsoon" },
  { value: "windy", label: "Windy" },
  { value: "cold", label: "Cold / Chilly" },
];

export const TIME_OPTIONS = ["morning", "afternoon", "evening", "night", "all_day"];
export const ACTIVITY_OPTIONS = ["seated", "moderate", "walking", "commute", "travel", "active"];
export const VIBE_OPTIONS = [
  { value: "balanced", label: "Balanced" },
  { value: "minimal", label: "Quiet / Minimal" },
  { value: "relaxed", label: "Relaxed" },
  { value: "sharp", label: "Sharp / Crisp" },
  { value: "familiar", label: "Familiar / Repeat OK" },
  { value: "expressive", label: "Bold / Expressive" },
];

export const PATTERNS = ["unknown", "solid", "textured", "striped", "checked", "patterned", "floral", "embroidered"];
export const FITS = ["unknown", "slim", "fitted", "regular", "straight", "relaxed", "loose", "oversized", "wide", "flared"];
export const GARMENT_STATES: { value: GarmentState; label: string; tone: string }[] = [
  { value: "ready", label: "Clean & ready", tone: "ok" },
  { value: "washing", label: "Washing", tone: "warn" },
  { value: "drying", label: "Drying", tone: "warn" },
  { value: "repair", label: "In repair", tone: "danger" },
  { value: "packed", label: "Packed", tone: "info" },
  { value: "lent", label: "Lent out", tone: "info" },
  { value: "reserved", label: "Reserved", tone: "info" },
  { value: "misplaced", label: "Misplaced", tone: "danger" },
];

export const WEIGHT_PRESETS = [
  { value: "custom", label: "My default weights" },
  { value: "wet_commute", label: "Wet commute (exposure focus)" },
  { value: "dry_social", label: "Dry social (composition focus)" },
  { value: "interview", label: "Interview (occasion focus)" },
  { value: "travel", label: "Travel (comfort & weather)" },
  { value: "gym", label: "Gym (comfort & breathability)" },
];

const LABEL_OVERRIDES: Record<string, string> = {
  t_shirt: "T-Shirt",
  high_complexity_multi_hue: "High-complexity multi-hue",
  monochromatic_or_neutral_anchored: "Monochromatic / Neutral-anchored",
  split_complementary: "Split-complementary",
  two_hue_contrast: "Two-hue contrast",
  multi_hue_accent: "Multi-hue accent",
  neutral_monochrome: "Neutral monochrome",
  neutral_anchored: "Neutral-anchored",
  smart_casual: "Smart casual",
  kurta_set: "Kurta set",
  one_piece: "One-piece",
  all_season: "All season",
  all_day: "All day",
  ankle_clear: "Ankle-clear",
  family_event: "Family event",
};

export function formatLabel(slug: string): string {
  const key = (slug || "").toLowerCase();
  if (LABEL_OVERRIDES[key]) return LABEL_OVERRIDES[key];
  return (slug || "")
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function stateTone(state: GarmentState): string {
  return GARMENT_STATES.find((s) => s.value === state)?.tone || "neutral";
}
