export type GarmentState =
  | "ready"
  | "washing"
  | "drying"
  | "repair"
  | "packed"
  | "lent"
  | "misplaced"
  | "reserved";

export type ThemeMode = "light" | "dark" | "night" | "system";

export interface PaletteSwatch {
  hex: string;
  name: string;
  share: number;
  lab: number[];
  lch: { L: number; C: number; h: number | null };
  approx_tone: string;
  temperature: string;
  is_neutral: boolean;
}

export interface AttributeProvenance {
  field_name: string;
  value: unknown;
  source: "auto_estimated" | "user_confirmed" | "system";
  confidence: number;
  model_revision: string;
  created_at: string;
}

export interface GarmentStateEvent {
  id: number;
  garment_id: string;
  state: GarmentState;
  effective_from: string;
  effective_until: string | null;
  note: string;
  created_at: string;
}

export interface OutfitSummary {
  id: string;
  title: string;
  status: string;
  is_favourite: boolean;
  worn_at: string | null;
}

export interface Garment {
  id: string;
  name: string;
  category: string;
  subcategory: string;
  role: string;
  color_main: string;
  color_main_hex: string;
  color_secondary: string[];
  pattern: string;
  fabric: string;
  texture: string;
  fit: string;
  silhouette: string;
  length: string;
  style: string;
  formality: number;
  seasons: string[];
  temp_min_c: number | null;
  temp_max_c: number | null;
  occasions: string[];
  is_closed_footwear: boolean | null;
  rain_friendly: boolean | null;
  hem_clearance: string;
  sleeve_type: string;
  wear_modes: string[];
  image_original_url: string | null;
  image_processed_url: string | null;
  image_thumb_url: string | null;
  processing_method: string;
  processing_status: string;
  processing_note: string;
  dominant_palette: PaletteSwatch[];
  notes: string;
  purchase_price: number | null;
  is_sample: boolean;
  active_status: string;
  current_state: GarmentState;
  wear_count: number;
  last_worn_at: string | null;
  cost_per_wear: number | null;
  provenance: Record<string, AttributeProvenance>;
  revision: number;
  created_at: string;
  updated_at: string;
  duplicate_warning?: string;
  state_events?: GarmentStateEvent[];
  outfits_using?: OutfitSummary[];
}

export interface MissingPiece {
  role: string;
  label: string;
}

export interface ScoreFactor {
  weight: number;
  raw: number;
  reliability: number;
  adjusted: number;
  points: number;
}

export interface PaletteShare {
  name: string;
  hex: string;
  share: number;
  approx_tone: string;
  temperature: string;
  is_neutral: boolean;
  garments: string[];
}

export interface OutfitExplanation {
  summary: string;
  occasion_note: string;
  exposure_note: string;
  comfort_note: string;
  composition_note: string;
  taste_note: string;
  rotation_note: string;
  colour: {
    score: number;
    relation: string;
    lightness_contrast: number;
    tone_harmony: string;
    palette_shares: PaletteShare[];
    explanation: string;
    limitations: string;
  };
  silhouette_note: string;
  pattern_note: string;
  texture_note: string;
}

export interface RecommendedOutfit {
  rank: number;
  template: string;
  title: string;
  garments: Garment[];
  score_total: number;
  evidence_coverage: number;
  score_breakdown: Record<string, ScoreFactor>;
  checks: { name: string; status: "pass" | "fail" | "unknown"; detail: string }[];
  has_unknown_check: boolean;
  compromises: string[];
  diversity_penalty: number;
  adjusted_rank_score: number;
  comparison_note?: string;
  explanation: OutfitExplanation;
}

export interface GapAnalysis {
  status: string;
  summary: string;
  missing_roles: string[];
  temporary_blockers: string[];
  partial_outfit: Garment[];
  nearest_alternative: { garment: Garment; tradeoff: string } | null;
  wishlist_suggestions: {
    role_category: string;
    description: string;
    occasion: string;
    reason: string;
    priority: "low" | "optional" | "high";
  }[];
}

export interface RecommendationResponse {
  context: OutfitContext;
  weights_used: Record<string, number>;
  diversity_lambda: number;
  total_candidates_checked: number;
  total_feasible: number;
  rejected_summary: Record<string, number>;
  locked_issues: string[];
  outfits: RecommendedOutfit[];
  gap_analysis: GapAnalysis | null;
  disclaimer: string;
}

export interface OutfitContext {
  occasion: string;
  time_of_day: string;
  season: string;
  weather: string;
  temperature_c: number;
  indoor_ac: boolean;
  activity: string;
  formality_target: number | null;
  require_closed_footwear: boolean;
  strict_formality: boolean;
  vibe: string;
  preferred_style: string;
  comfort_priority: string;
  template_preference: string;
  locked_garment_ids: string[];
  excluded_garment_ids: string[];
  max_results: number;
  weight_preset: string;
  target_date?: string | null;
  include_optional_layer: boolean;
}

export interface SavedOutfit {
  id: string;
  title: string;
  description: string;
  template: string;
  context: Partial<OutfitContext>;
  score_total: number | null;
  evidence_coverage: number | null;
  explanation: Partial<OutfitExplanation>;
  is_saved: boolean;
  is_favourite: boolean;
  status: "suggested" | "saved" | "planned" | "worn" | "skipped";
  worn_at: string | null;
  garments: Garment[];
  missing_pieces: MissingPiece[];
  created_at: string;
  updated_at: string;
}

export interface PlannerEntry {
  plan_date: string;
  outfit_id: string | null;
  note: string;
  updated_at: string;
  outfit: SavedOutfit | null;
}

export interface DislikedCombo {
  a: string;
  b: string;
  reason: string;
}

export interface UserProfile {
  display_name: string;
  height_cm: number | null;
  optional_measurements: Record<string, number>;
  fit_preferences: string[];
  preferred_colours: string[];
  disliked_colours: string[];
  preferred_silhouettes: string[];
  preferred_styles: string[];
  preferred_formality: number | null;
  comfort_requirements: string[];
  disliked_combinations: DislikedCombo[];
  lifestyle_notes: string;
  theme: ThemeMode;
  updated_at?: string;
}

export interface WishlistItem {
  id: string;
  role_category: string;
  description: string;
  suggested_colours: string[];
  occasion: string;
  reason: string;
  priority: "low" | "optional" | "high";
  is_acquired: boolean;
  created_at: string;
}

export interface ScoringConfig {
  weights: Record<string, number>;
  diversity_lambda: number;
  presets?: Record<string, Record<string, number>>;
  updated_at?: string;
}

export interface EraseSelection {
  sample_items: boolean;
  outfits: boolean;
  planner: boolean;
  wear_history: boolean;
  preferences: boolean;
  all_garments: boolean;
  everything: boolean;
}

export interface ErasePreview {
  flags: EraseSelection;
  will_erase: {
    garments: number;
    sample_garments: number;
    own_garments: number;
    image_files: number;
    outfits: number;
    planner_days: number;
    wear_records: number;
    preferences_and_theme: boolean;
    wishlist_items: number;
  };
  will_keep: {
    garments: number;
    own_garments: number;
    outfits: number;
    planner_days: number;
    preferences_and_theme: boolean;
  };
  affected_outfits: { id: string; title: string; missing_pieces: string[] }[];
  warning: string;
}

export interface UiPrefs {
  theme: ThemeMode;
  motion_level: number;
  canvas_composition: "mixed" | "stacked" | "arches";
  dial_side: "left" | "right";
  dial_y_ratio: number;
  hand_tray_ids: string[];
  color_follows: boolean;
  color_strength: number;
}

export interface AuthUser {
  id: string;
  email: string;
  display_name: string;
  is_guest: boolean;
  expires_at: string | null;
  csrf_token: string;
  avatar_url: string | null;
  ui_prefs: UiPrefs;
}

export interface AuthMeResponse {
  authenticated: boolean;
  user: AuthUser | null;
  legacy_available: { has_legacy: boolean; garments_count: number; outfits_count: number };
  master_key_configured: boolean;
  storage_backend: string;
  media_backend: string;
  guest_ttl_hours: number;
}

export interface OutfitSwapSuggestion {
  replace_id: string;
  replace_name: string;
  with_id: string;
  with_name: string;
  with_thumb_url: string | null;
  score_delta: number;
  reason: string;
}

export interface OutfitRatingResponse {
  score_total: number;
  evidence_coverage: number;
  breakdown?: Record<string, ScoreFactor>;
  reasons: string[];
  compromises: string[];
  swaps: OutfitSwapSuggestion[];
  summary: string;
}

export interface WardrobeInsights {
  recently_worn: Garment[];
  not_worn_lately: Garment[];
  saved_looks: OutfitSummary[];
}

export interface DiaryEntry {
  id: string;
  worn_date: string;
  outfit_id: string | null;
  garment_ids: string[];
  custom_name: string;
  notes: string;
  rating: number | null;
  mood_label: string;
  photo_url: string | null;
  created_at?: string;
}

export type AiProviderId = "gemini" | "groq" | "xai";

export interface AiKeyInfo {
  id: string;
  provider: AiProviderId;
  label?: string;
  slot_name?: string;
  slot_index?: number;
  source?: "settings" | "env";
  last4: string;
  priority_order?: number;
  status: string;
  is_invalid?: boolean;
  is_active?: boolean;
  cooldown_until?: string | null;
  last_http_status?: number | null;
  last_error: string;
  last_tested_at: string | null;
  created_at?: string;
}

export interface AiDisclosure {
  name: string;
  receives: string;
  warning: string;
  accepted: boolean;
}

export interface MemoryItem {
  id: string;
  kind: "style" | "fit" | "colour" | "occasion" | "weather" | "mood" | "avoid";
  pref_key: string;
  value: unknown;
  source: string;
  confidence: number;
  user_agreed: number;
  updated_at: string;
}

export interface ChatToolAction {
  id: string;
  tool_name: string;
  args: Record<string, unknown>;
  status: "pending_confirm" | "confirmed" | "rejected" | "undone";
}

export interface ChatThread {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant" | "tool";
  content: string;
  attachments?: string[];
  outfit_cards?: RecommendedOutfit[];
  detected_intent?: { mood?: string; occasion?: string; weather?: string; summary?: string };
  tool_actions?: ChatToolAction[];
  provider_used?: string;
  model_used?: string;
  notices?: string[];
  created_at?: string;
}
