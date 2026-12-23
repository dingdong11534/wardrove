# Deployment Assessment & Guide (Vercel)

**Deployment Status:** **NOT deployed yet — awaiting Vercel plugin sign-in & architectural approval for persistent backend storage.**
**Production URL:** *Pending deployment (no URL fabricated).*

## 1. Vercel Compatibility Analysis

| Component | Vercel Compatibility | Key Constraint |
|---|---|---|
| **Frontend (`frontend/` — React 19 + Vite 6)** | **Directly compatible** | Clean static build (`dist/`, ~480 KB uncompressed). Uses relative `/api` & `/media` paths (configurable via `VITE_API_BASE`). |
| **Backend (`backend/` — FastAPI + SQLite + Local Media + `u2netp.onnx`)** | **NOT directly compatible with serverless persistence** | Vercel Functions have **ephemeral, read-only/tmp filesystems**. Local SQLite writes (`wardrobe.db`), uploaded user images (`data/media/`), and `POST /api/erase` file deletions **will not persist** across invocations or deploys. Also note `onnxruntime` + `numpy` + `pillow` increase serverless cold-start bundle size. |

**We did NOT silently replace the working FastAPI + SQLite + ONNX recommendation engine with mock data** just to produce a green deploy URL.

## 2. Recommended Deployment Options

### Option A — Simplest Full-Stack Persistent Demo (Single-Container Backend + Vercel Frontend)
- **Frontend:** Deploy `frontend/` to **Vercel** (free Hobby tier) with `VITE_API_BASE` pointing to the backend URL (or proxy rewrite).
- **Backend:** Deploy `backend/` to a persistent-disk host (e.g., **Fly.io, Render, or Railway** with a small mounted volume for `wardrobe.db` and `data/media/`, plus `u2netp.onnx` SHA-256 fetched at build time).
- **Caveat:** Single-user prototype has **no login auth** — if deployed publicly, either add authentication/read-only demo mode first, or put behind access protection.

### Option B — Cloud-Native Multi-User Production Path (Future)
- **Frontend:** Vercel.
- **API:** FastAPI on Vercel Services (Beta) or container host.
- **Database:** Managed PostgreSQL (Neon or Supabase) with `owner_id` multi-tenancy + OIDC auth.
- **Media:** Private S3 / Cloudflare R2 with signed short-lived URLs.
- **Background Removal:** Optional on-demand serverless GPU (Modal L4) or client-side ONNX/WASM.

### Option C — Read-Only Showcase Preview on Vercel (Frontend Only)
- Deploy `frontend/` only to show UI/UX (would show the explicit `"Server is offline"` state unless backed by a live API or a clearly-labelled static demo fixture). Not recommended over Option A if full interactive recommendations are desired.

## 3. Current Blocker

The Antigravity `vercel-plugin` MCP server is installed **but waiting on user sign-in**. No Vercel project has been linked or created yet, and no paid cloud resources have been provisioned.

## 4. Reproducible Model Asset Setup (`u2netp.onnx`)

Because `*.onnx` weights are excluded from Git via `.gitignore`, fetch the Apache-2.0 `u2netp.onnx` file (4.4 MB) manually on any fresh environment:

```bash
curl -fsSL "https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2netp.onnx" \
  -o backend/app/models/u2netp.onnx
echo "309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8  backend/app/models/u2netp.onnx" | sha256sum -c -
```
If absent, the backend gracefully falls back to the classical CIELAB border-connected cutout and honestly records `processing_method: "border-lab-fallback"`.

## 5. Production Verification Checklist (To Run After Deploy)

- [ ] Confirm homepage & all 7 screens load over HTTPS
- [ ] Test recommendation generation, lock/wash constraints, and error/offline states
- [ ] Confirm no secrets, local DBs, or personal photos are accessible
- [ ] Test responsive layouts at `360px` and `1280px`
- [ ] Record verified production URL in `README.md` and here
