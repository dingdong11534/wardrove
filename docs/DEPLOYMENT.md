# Deployment Assessment & Guide (Vercel + Render)

**Frontend Status:** **LIVE on Vercel Production** — **https://wardrove.vercel.app** (project `wardrove`, team `sync-b6b3`, auto-deploys from `main`, commit `6f536d3`+).
**Backend Status:** **Blueprint ready for Render** ([`render.yaml`](../render.yaml) + [`backend/Dockerfile`](../backend/Dockerfile)) — waiting on Render account sign-in/connection (no Render CLI/API/MCP connector available in this workspace).

## 1. Architecture Choice & Compatibility

| Component | Host | Details & Constraints |
|---|---|---|
| **Frontend (`frontend/` — React 19 + Vite 6)** | **Vercel (Free Hobby)** | Static build (`dist/`, ~485 kB JS+CSS uncompressed). `frontend/vercel.json` handles SPA rewrites while excluding `/api/*` and `/media/*` so missing backends return clean `404` instead of HTML. `frontend/src/api.ts` prefixes `/media/*` URLs with `VITE_API_BASE` when configured. |
| **Backend (`backend/` — FastAPI + SQLite + `u2netp.onnx`)** | **Render (Docker)** | `backend/Dockerfile` installs `requirements.txt`, downloads and SHA-256 verifies `u2netp.onnx` (4.4 MB), and pre-builds `/opt/demo_seed` (16 MB, 11 Wikimedia Commons CC/PD sample items) at build time for ~50 ms cold-start seeding. |

> **Free vs Paid Disk Trade-off on Render:** Render Free (`$0/mo`) sleeps after ~15 min inactivity and has **no persistent disk** — user uploads/edits reset when the container restarts, and `WARDROBE_DEMO_AUTOSEED=true` restores the 11 sample garments automatically. True persistence requires Render paid compute + persistent disk (`$0.25/GB/mo`, uncomment `disk:` in `render.yaml`).

**We did NOT silently replace the working FastAPI + SQLite + ONNX recommendation engine with mock data.**

## 2. Connect Render Backend (3 Steps, `$0/mo` Free Tier)

1. Open Render Blueprint deploy link (or Render Dashboard → **New** → **Blueprint** → select `dingdong11534/wardrove`):
   - **https://render.com/deploy?repo=https://github.com/dingdong11534/wardrove**
2. Wait for `wardrove-api` Docker build & `/api/health` check to turn green (`WARDROBE_CORS_ORIGINS` is already pre-set to `https://wardrove.vercel.app` and Vercel aliases in `render.yaml`).
3. In Vercel (**Project `wardrove` → Settings → Environment Variables**), add:
   - `VITE_API_BASE` = `https://<your-render-service>.onrender.com` (no trailing slash)
   - Trigger one **Redeploy** in Vercel so Vite bakes `VITE_API_BASE` into the production bundle.

## 3. Logging & Observability Configuration

- **Render Backend Logs (`backend/app/main.py`):** Structured single-line JSON written to `stdout` (`ts`, `level`, `service`, `event`, `request_id`, `method`, `path`, `status`, `latency_ms`, `error_type`), returned with `X-Request-ID` response headers (exposed via CORS). **Privacy-safe:** query strings, image bytes, request bodies, and user notes are never logged. Noisy `200 /api/health` probes are skipped unless status >= `400`.
- **Vercel Build & Runtime Logs:** Connected automatically in Vercel Dashboard (`Logs` tab, 1-hour retention on Hobby plan). Note that static Vite SPAs produce no serverless function invocations until Functions are added; HTTP/build errors appear in Build/Runtime tabs.
- **External Drains & Analytics:** No external log drains (`list_drains` = `[]`) are attached. Vercel Web Analytics was intentionally left **off** to stay consistent with the app's no-tracker privacy posture unless explicitly requested.

## 4. Production Verification Checks

### Verified via HTTP / Vercel MCP (2026-12-23)
- [x] Vercel build `dpl_CkkTTxnpnUntx6q1Qg3BXRW1iAWr` succeeded (`READY`, `14s`, `production` target, `wardrove.vercel.app` assigned with zero alias errors).
- [x] `GET https://wardrove.vercel.app` → **`HTTP/2 200`**, served from `bom1`, headers `x-content-type-options: nosniff`, `referrer-policy: strict-origin-when-cross-origin`, HSTS `max-age=63072000`.
- [x] `GET https://wardrove.vercel.app/wardrobe` → **`HTTP/2 200`** (SPA deep-link rewrite works).
- [x] **Bug caught & fixed during live check:** Initial `/(.*)` rewrite returned `200 text/html` for `/api/health` instead of `404`, which would have triggered a raw JSON parse error before Render is wired. Fixed via `"/((?!api/|media/).*)"` in `frontend/vercel.json` + content-type guard in `frontend/src/api.ts`.
- [x] Demo seed bundle verified locally in isolated temp dirs (`11/11` CC/PD garments with `u2netp-onnx`, `16 MB` total, CORS normalized, `pytest` 7/7 passing).
- [ ] **Live browser visual check:** *Pending Chrome remote-debugging approval* (the browser subagent timed out waiting for `"Allow remote debugging?"` to be clicked in Chrome; no live production screenshots captured yet).
- [ ] Re-verify end-to-end API flows, image cutouts, and `360px`/`1280px` screenshots once Render backend URL is wired to `VITE_API_BASE`.

## 5. Reproducible Local Model Asset Setup (`u2netp.onnx`)

Because `*.onnx` weights are excluded from Git via `.gitignore`, fetch the Apache-2.0 `u2netp.onnx` file (4.4 MB) manually on any fresh local environment (the Dockerfile does this automatically):

```bash
curl -fsSL "https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2netp.onnx" \
  -o backend/app/models/u2netp.onnx
echo "309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8  backend/app/models/u2netp.onnx" | sha256sum -c -
```
If absent, the backend gracefully falls back to the classical CIELAB border-connected cutout and honestly records `processing_method: "border-lab-fallback"`.
