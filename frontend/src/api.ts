import type {
  AiDisclosure,
  AiKeyInfo,
  AiProviderId,
  AuthMeResponse,
  AuthUser,
  ChatMessage,
  ChatThread,
  DiaryEntry,
  ErasePreview,
  EraseSelection,
  Garment,
  GarmentState,
  MemoryItem,
  OutfitContext,
  OutfitRatingResponse,
  PlannerEntry,
  RecommendationResponse,
  RecommendedOutfit,
  SavedOutfit,
  ScoringConfig,
  UiPrefs,
  UserProfile,
  WardrobeInsights,
  WishlistItem,
} from "./types";

const API_BASE = ((import.meta.env.VITE_API_BASE as string | undefined) || "").replace(/\/+$/, "");

let csrfTokenCache = "";

export function setCsrfToken(token: string) {
  csrfTokenCache = token || "";
}

function readCookie(name: string): string {
  if (typeof document === "undefined") return "";
  const match = document.cookie.match(new RegExp(`(?:^|;\\s*)${name}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : "";
}

function getCsrfToken(): string {
  return csrfTokenCache || readCookie("wardrove_csrf");
}

function prefixMediaUrls<T>(value: T): T {
  if (!API_BASE) return value;
  if (typeof value === "string") {
    return (value.startsWith("/media/") ? `${API_BASE}${value}` : value) as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => prefixMediaUrls(item)) as T;
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = prefixMediaUrls(v);
    }
    return out as T;
  }
  return value;
}

export class ApiError extends Error {
  status: number;
  isOffline: boolean;
  constructor(message: string, status = 0, isOffline = false) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.isOffline = isOffline;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const method = (init?.method || "GET").toUpperCase();
  const headers = new Headers(init?.headers || {});
  if (["POST", "PUT", "PATCH", "DELETE"].includes(method)) {
    const csrf = getCsrfToken();
    if (csrf && !headers.has("X-CSRF-Token")) {
      headers.set("X-CSRF-Token", csrf);
    }
  }
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      ...init,
      headers,
      credentials: "include",
    });
  } catch {
    throw new ApiError(
      API_BASE
        ? "Could not reach the backend server. It may be waking up; retry in a moment."
        : "Could not reach the local server. Start the backend on port 8000 and retry.",
      0,
      true
    );
  }
  if (!res.ok) {
    let message = `Request failed (${res.status}). Check your input and retry.`;
    let isOffline = false;
    try {
      const ct = res.headers.get("content-type") || "";
      if (ct.includes("application/json")) {
        const body = await res.json();
        if (body?.detail) {
          message = typeof body.detail === "string" ? body.detail : JSON.stringify(body.detail);
        }
      } else if (!API_BASE && path.startsWith("/api/") && res.status === 404) {
        message = "Backend API is not connected on this deployment yet. Deploy the Render backend and set VITE_API_BASE in Vercel.";
        isOffline = true;
      }
    } catch {
      // ignore non-JSON body
    }
    throw new ApiError(message, res.status, isOffline);
  }
  const contentType = res.headers.get("content-type") || "";
  if (!contentType.includes("application/json")) {
    throw new ApiError(
      "Backend API returned non-JSON data. Verify VITE_API_BASE points to the FastAPI backend.",
      res.status,
      true
    );
  }
  return prefixMediaUrls((await res.json()) as T);
}

export interface UploadProgressCallbacks {
  onBytesProgress: (loaded: number, total: number) => void;
  onProcessingStart: () => void;
}

function uploadGarmentWithProgress(
  form: FormData,
  callbacks?: UploadProgressCallbacks
): Promise<Garment> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${API_BASE}/api/garments/upload`);
    xhr.withCredentials = true;
    const csrf = getCsrfToken();
    if (csrf) xhr.setRequestHeader("X-CSRF-Token", csrf);

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable) {
        callbacks?.onBytesProgress(ev.loaded, ev.total);
        if (ev.loaded >= ev.total) callbacks?.onProcessingStart();
      }
    };
    xhr.upload.onload = () => callbacks?.onProcessingStart();
    xhr.onerror = () => {
      reject(new ApiError("Could not reach the local server during upload. Start the backend and try again.", 0, true));
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(prefixMediaUrls(JSON.parse(xhr.responseText) as Garment));
        } catch {
          reject(new ApiError("Server returned unreadable data. Try uploading again.", xhr.status));
        }
      } else {
        let msg = `Upload failed (${xhr.status}). Check the image file and try again.`;
        try {
          const parsed = JSON.parse(xhr.responseText);
          if (parsed?.detail) msg = String(parsed.detail);
        } catch {
          // ignore
        }
        reject(new ApiError(msg, xhr.status));
      }
    };
    xhr.send(form);
  });
}

export interface StreamCallbacks {
  onMeta?: (meta: { intent?: Record<string, string>; provider_used?: string; model_used?: string; notices?: string[] }) => void;
  onDelta: (text: string) => void;
  onOutfits?: (payload: { outfits: RecommendedOutfit[]; message_id: string }) => void;
  onDone?: () => void;
}

export const api = {
  // --- Auth & Account ---
  authMe: () => request<AuthMeResponse>("/api/auth/me"),
  signup: (payload: { email: string; password: string; display_name?: string; claim_existing?: boolean }) =>
    request<{ user: AuthUser; claimed_rows: number }>("/api/auth/signup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  login: (payload: { email: string; password: string }) =>
    request<{ user: AuthUser }>("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  logout: () => request<{ logged_out: boolean }>("/api/auth/logout", { method: "POST" }),
  startGuest: () =>
    request<{ user: AuthUser; seeded_items: number }>("/api/auth/guest", { method: "POST" }),
  upgradeGuest: (payload: { email: string; password: string; display_name?: string }) =>
    request<{ user: AuthUser }>("/api/auth/upgrade-guest", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  changePassword: (payload: { current_password: string; new_password: string }) =>
    request<{ changed: boolean }>("/api/auth/change-password", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  deleteAccount: () =>
    request<{ deleted: boolean; removed_media_files: number }>("/api/auth/account", { method: "DELETE" }),

  updateUiPrefs: (prefs: Partial<UiPrefs>) =>
    request<UiPrefs>("/api/profile/ui-prefs", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(prefs),
    }),

  uploadProfilePhoto: (file: File) => {
    const form = new FormData();
    form.append("file", file);
    return request<{ asset_id: string; avatar_url: string }>("/api/profile/photo", {
      method: "POST",
      body: form,
    });
  },

  // --- Core Health & Wardrobe ---
  health: () =>
    request<{ status: string; onnx_model_present: boolean; onnx_model_name: string; demo_autoseed?: boolean }>("/api/health"),

  listGarments: (params?: {
    search?: string;
    category?: string;
    state?: string;
    color?: string;
    occasion?: string;
    limit?: number;
    offset?: number;
  }) => {
    const qs = new URLSearchParams();
    if (params?.search) qs.set("search", params.search);
    if (params?.category) qs.set("category", params.category);
    if (params?.state) qs.set("state", params.state);
    if (params?.color) qs.set("color", params.color);
    if (params?.occasion) qs.set("occasion", params.occasion);
    if (params?.limit) qs.set("limit", String(params.limit));
    if (params?.offset) qs.set("offset", String(params.offset));
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return request<{ count: number; total?: number; items: Garment[] }>(`/api/garments${suffix}`);
  },

  getGarment: (id: string) => request<Garment>(`/api/garments/${encodeURIComponent(id)}`),

  createGarment: (payload: Partial<Garment>) =>
    request<Garment>("/api/garments", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),

  uploadGarment: uploadGarmentWithProgress,

  updateGarment: (id: string, payload: Partial<Garment>) =>
    request<Garment>(`/api/garments/${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),

  deleteGarment: (id: string) =>
    request<{ deleted: boolean; id: string; affected_outfits?: { id: string; title: string }[] }>(
      `/api/garments/${encodeURIComponent(id)}`,
      { method: "DELETE" }
    ),

  reprocessGarment: (id: string, preferOnnx = true) =>
    request<Garment>(`/api/garments/${encodeURIComponent(id)}/reprocess?prefer_onnx=${preferOnnx}`, { method: "POST" }),

  setState: (id: string, state: GarmentState, note = "") =>
    request<{ event: unknown; garment: Garment }>(`/api/garments/${encodeURIComponent(id)}/state`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ state, note }),
    }),

  // --- Recommendations, Rating & Insights ---
  recommend: (ctx: OutfitContext) =>
    request<RecommendationResponse>("/api/recommendations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(ctx),
    }),

  rateOutfit: (garmentIds: string[], context: Partial<OutfitContext> = {}) =>
    request<OutfitRatingResponse>("/api/outfits/rate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ garment_ids: garmentIds, context }),
    }),

  wardrobeInsights: () => request<WardrobeInsights>("/api/wardrobe/insights"),

  listOutfits: (favouriteOnly = false) =>
    request<{ count: number; items: SavedOutfit[] }>(`/api/outfits${favouriteOnly ? "?favourite_only=true" : ""}`),

  saveOutfit: (payload: {
    title: string;
    description?: string;
    template: string;
    garment_ids: string[];
    context: Record<string, unknown>;
    score_total?: number | null;
    evidence_coverage?: number | null;
    explanation?: Record<string, unknown>;
    is_favourite?: boolean;
    status?: "saved" | "planned" | "worn" | "skipped";
  }) =>
    request<SavedOutfit>("/api/outfits", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),

  updateOutfit: (id: string, payload: { title?: string; description?: string; is_favourite?: boolean; status?: string }) =>
    request<SavedOutfit>(`/api/outfits/${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),

  deleteOutfit: (id: string) =>
    request<{ deleted: boolean }>(`/api/outfits/${encodeURIComponent(id)}`, { method: "DELETE" }),

  listPlanner: (start?: string, end?: string) => {
    const qs = new URLSearchParams();
    if (start) qs.set("start", start);
    if (end) qs.set("end", end);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return request<{ items: PlannerEntry[] }>(`/api/planner${suffix}`);
  },

  upsertPlanner: (planDate: string, payload: { outfit_id: string | null; note?: string }) =>
    request<PlannerEntry>(`/api/planner/${encodeURIComponent(planDate)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),

  deletePlanner: (planDate: string) =>
    request<{ deleted: boolean }>(`/api/planner/${encodeURIComponent(planDate)}`, { method: "DELETE" }),

  // --- Wear Diary ---
  listDiary: (month = "") =>
    request<{ count: number; items: DiaryEntry[] }>(`/api/diary${month ? `?month=${encodeURIComponent(month)}` : ""}`),
  createDiary: (payload: {
    worn_date: string;
    garment_ids?: string[];
    custom_name?: string;
    notes?: string;
    rating?: number | null;
    mood_label?: string;
    save_mood?: boolean;
  }) =>
    request<DiaryEntry>("/api/diary", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  updateDiary: (id: string, payload: {
    worn_date: string;
    garment_ids?: string[];
    custom_name?: string;
    notes?: string;
    rating?: number | null;
    mood_label?: string;
    save_mood?: boolean;
  }) =>
    request<{ updated: boolean; id: string }>(`/api/diary/${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  deleteDiary: (id: string) =>
    request<{ deleted: boolean }>(`/api/diary/${encodeURIComponent(id)}`, { method: "DELETE" }),
  uploadDiaryPhoto: (id: string, file: File) => {
    const form = new FormData();
    form.append("file", file);
    return request<{ asset_id: string; photo_url: string }>(`/api/diary/${encodeURIComponent(id)}/photo`, {
      method: "POST",
      body: form,
    });
  },

  // --- Feedback, Profile, Wishlist & Erase ---
  sendFeedback: (payload: {
    outfit_id?: string | null;
    garment_ids: string[];
    occasion: string;
    feedback_type: "like" | "dislike" | "worn" | "too_warm" | "too_cold" | "uncomfortable" | "skip";
    reason?: string;
    context_snapshot?: Record<string, unknown>;
  }) =>
    request<{ id: number }>("/api/feedback", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),

  undoFeedback: (id: number) =>
    request<{ undone: boolean }>(`/api/feedback/${id}/undo`, { method: "POST" }),

  getProfile: () => request<UserProfile>("/api/profile"),
  updateProfile: (profile: UserProfile) =>
    request<UserProfile>("/api/profile", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(profile),
    }),

  getScoringConfig: () => request<ScoringConfig>("/api/scoring-config"),
  updateScoringConfig: (cfg: Record<string, number> & { diversity_lambda: number }) =>
    request<ScoringConfig>("/api/scoring-config", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(cfg),
    }),

  listWishlist: () => request<{ items: WishlistItem[] }>("/api/wishlist"),
  addWishlist: (payload: {
    role_category: string;
    description: string;
    suggested_colours?: string[];
    occasion?: string;
    reason?: string;
    priority?: "low" | "optional" | "high";
  }) =>
    request<WishlistItem>("/api/wishlist", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  updateWishlist: (id: string, payload: Partial<WishlistItem>) =>
    request<WishlistItem>(`/api/wishlist/${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  deleteWishlist: (id: string) =>
    request<{ deleted: boolean }>(`/api/wishlist/${encodeURIComponent(id)}`, { method: "DELETE" }),

  previewErase: (sel: EraseSelection) =>
    request<ErasePreview>("/api/erase/preview", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(sel),
    }),
  executeErase: (sel: EraseSelection) =>
    request<{ erased: boolean; removed_image_files: number; summary: ErasePreview }>("/api/erase", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...sel, confirm: "ERASE" }),
    }),

  // --- AI Provider Keys, Privacy Consents, Memory & Stylist Chat ---
  aiDisclosures: () =>
    request<{ providers: Record<AiProviderId, AiDisclosure>; master_key_configured: boolean }>("/api/ai/disclosures"),
  acceptAiConsent: (provider: AiProviderId) =>
    request<{ provider: AiProviderId; accepted: boolean }>(`/api/ai/consents/${provider}`, { method: "POST" }),
  listAiKeys: () =>
    request<{
      master_key_configured: boolean;
      is_owner: boolean;
      limits: Record<AiProviderId, number>;
      keys: AiKeyInfo[];
      env_keys: AiKeyInfo[];
      active_key: { id: string; provider: AiProviderId; last4: string; source: "settings" | "env" } | null;
      is_guest: boolean;
    }>("/api/ai/keys"),
  addAiKey: (payload: { provider: AiProviderId; label?: string; api_key: string }) =>
    request<AiKeyInfo>("/api/ai/keys", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  reorderAiKeys: (orderedIds: string[]) =>
    request<{ reordered: boolean }>("/api/ai/keys/reorder", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ordered_ids: orderedIds }),
    }),
  deleteAiKey: (id: string) =>
    request<{ deleted: boolean }>(`/api/ai/keys/${encodeURIComponent(id)}`, { method: "DELETE" }),
  testAiKey: (id: string) =>
    request<{
      ok: boolean;
      provider: AiProviderId;
      model?: string;
      models?: string[];
      probes?: Record<string, string>;
      error?: string;
      last4: string;
    }>(`/api/ai/keys/${encodeURIComponent(id)}/test`, { method: "POST" }),

  listMemory: () => request<{ items: MemoryItem[] }>("/api/memory"),
  patchMemory: (id: string, payload: { value: string; kind?: MemoryItem["kind"] }) =>
    request<{ updated: boolean; id: string }>(`/api/memory/${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  deleteMemory: (id: string) =>
    request<{ deleted: boolean }>(`/api/memory/${encodeURIComponent(id)}`, { method: "DELETE" }),

  listChatThreads: () => request<{ items: ChatThread[] }>("/api/chat/threads"),
  createChatThread: () => request<ChatThread>("/api/chat/threads", { method: "POST" }),
  getChatThread: (threadId: string) =>
    request<{ thread: ChatThread; messages: ChatMessage[] }>(`/api/chat/threads/${encodeURIComponent(threadId)}`),

  uploadChatAttachment: (file: File) => {
    const form = new FormData();
    form.append("file", file);
    return request<{ asset_id: string; url: string; mime_type: string }>("/api/chat/attachments", {
      method: "POST",
      body: form,
    });
  },
  saveAttachmentAsGarment: (assetId: string, name = "", category = "") => {
    const form = new FormData();
    if (name) form.append("name", name);
    if (category) form.append("category", category);
    return request<Garment>(`/api/chat/attachments/${encodeURIComponent(assetId)}/save-garment`, {
      method: "POST",
      body: form,
    });
  },

  streamChatMessage: async (
    threadId: string,
    payload: { content: string; attachment_asset_ids?: string[]; allow_photo_send?: boolean; context_weather?: Record<string, unknown> },
    cb: StreamCallbacks,
    signal?: AbortSignal
  ) => {
    const csrf = getCsrfToken();
    const res = await fetch(`${API_BASE}/api/chat/threads/${encodeURIComponent(threadId)}/stream`, {
      method: "POST",
      credentials: "include",
      signal,
      headers: {
        "Content-Type": "application/json",
        ...(csrf ? { "X-CSRF-Token": csrf } : {}),
      },
      body: JSON.stringify(payload),
    });
    if (!res.ok || !res.body) {
      throw new ApiError(`Stylist reply failed (${res.status}).`, res.status);
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const parts = buffer.split("\n\n");
      buffer = parts.pop() || "";
      for (const part of parts) {
        const line = part.trim();
        if (!line.startsWith("data:")) continue;
        try {
          const evt = JSON.parse(line.slice(5).trim());
          if (evt.type === "meta") cb.onMeta?.(evt);
          else if (evt.type === "delta") cb.onDelta(evt.text || "");
          else if (evt.type === "outfits") cb.onOutfits?.(prefixMediaUrls(evt));
          else if (evt.type === "done") cb.onDone?.();
        } catch {
          // ignore malformed SSE line
        }
      }
    }
  },

  confirmToolAction: (actionId: string) =>
    request<{ status: string; action_id: string; undo_available?: boolean }>(
      `/api/chat/actions/${encodeURIComponent(actionId)}/confirm`,
      { method: "POST" }
    ),
  undoToolAction: (actionId: string) =>
    request<{ status: string; action_id: string }>(
      `/api/chat/actions/${encodeURIComponent(actionId)}/undo`,
      { method: "POST" }
    ),

  exportJsonUrl: () => `${API_BASE}/api/export`,
  exportBackupUrl: () => `${API_BASE}/api/export`,
  exportZipUrl: () => `${API_BASE}/api/export/zip`,
};
