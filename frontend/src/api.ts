import type {
  ErasePreview,
  EraseSelection,
  Garment,
  GarmentState,
  OutfitContext,
  PlannerEntry,
  RecommendationResponse,
  SavedOutfit,
  ScoringConfig,
  UserProfile,
  WishlistItem,
} from "./types";

const API_BASE = ((import.meta.env.VITE_API_BASE as string | undefined) || "").replace(/\/+$/, "");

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
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, init);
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

/**
 * Upload a garment photo with actual byte-send progress events, then enter a separate
 * processing phase while the backend runs local background removal.
 */
function uploadGarmentWithProgress(
  form: FormData,
  callbacks?: UploadProgressCallbacks
): Promise<Garment> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${API_BASE}/api/garments/upload`);

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable) {
        callbacks?.onBytesProgress(ev.loaded, ev.total);
        if (ev.loaded >= ev.total) {
          callbacks?.onProcessingStart();
        }
      }
    };

    xhr.upload.onload = () => {
      callbacks?.onProcessingStart();
    };

    xhr.onerror = () => {
      reject(
        new ApiError(
          "Could not reach the local server during upload. Start the backend and try again.",
          0,
          true
        )
      );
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

export const api = {
  health: () =>
    request<{
      status: string;
      onnx_model_present: boolean;
      onnx_model_name: string;
      demo_autoseed?: boolean;
    }>("/api/health"),

  listGarments: (params?: { search?: string; category?: string; state?: string; color?: string; occasion?: string }) => {
    const qs = new URLSearchParams();
    if (params?.search) qs.set("search", params.search);
    if (params?.category) qs.set("category", params.category);
    if (params?.state) qs.set("state", params.state);
    if (params?.color) qs.set("color", params.color);
    if (params?.occasion) qs.set("occasion", params.occasion);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return request<{ count: number; items: Garment[] }>(`/api/garments${suffix}`);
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
    request<Garment>(`/api/garments/${encodeURIComponent(id)}/reprocess?prefer_onnx=${preferOnnx}`, {
      method: "POST",
    }),

  setState: (id: string, state: GarmentState, note = "") =>
    request<{ event: unknown; garment: Garment }>(`/api/garments/${encodeURIComponent(id)}/state`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ state, note }),
    }),

  recommend: (ctx: OutfitContext) =>
    request<RecommendationResponse>("/api/recommendations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(ctx),
    }),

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
    request<{ deleted: boolean }>(`/api/planner/${encodeURIComponent(planDate)}`, {
      method: "DELETE",
    }),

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

  exportJsonUrl: () => `${API_BASE}/api/export`,
  exportBackupUrl: () => `${API_BASE}/api/export`,
  exportZipUrl: () => `${API_BASE}/api/export/zip`,
};
