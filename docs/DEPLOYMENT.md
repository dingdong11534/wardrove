# Deployment Assessment & Guide (Vercel Services + Optional Render)

**Production Status:** **LIVE Full-Stack on Vercel Services (Beta)** — **https://wardrove.vercel.app** (`dpl_5PKjKG59KBBWUL4A7cTjKymY5dS4`, commit `054443a`, project `wardrove`, team `sync-b6b3`, auto-deploys from `main`).
**Optional Render Blueprint:** [`render.yaml`](../render.yaml) + [`backend/Dockerfile`](../backend/Dockerfile) remain intact if you later want a dedicated Docker container with `u2netp.onnx` pre-baked (`16 MB`) and a paid Render persistent disk (`$0.25/GB/mo`).

## 1. Active Production Architecture (Vercel Services, `$0/mo`)

Root [`vercel.json`](../vercel.json) composes both services into **one atomic Vercel deployment** on the same origin (zero CORS errors, zero `VITE_API_BASE` required):

| Service | Root / Entrypoint | Routes | Notes |
|---|---|---|---|
| `frontend` | `frontend/` (Vite 6 + React 19) | `/(.*)` → SPA `index.html` | Public HTTPS (`bom1` edge), security headers (`nosniff`, `Referrer-Policy`, HSTS) |
| `backend` | `backend/` (`app.main:app`, Python 3.12 Fluid Compute) | `/api/(.*)`, `/media/(.*)` | Real FastAPI engine, `/tmp/wardrobe_data` SQLite auto-seeded with 11 CC/PD sample garments (`border-lab-fallback`), structured JSON stdout logs |

### Honest Cloud Demo Limitations
- **Ephemeral per-instance `/tmp` storage:** Each Vercel serverless instance gets its own `/tmp/wardrobe_data/wardrobe.db` and `media/` directory, reset on cold start. For durable single-owner storage, run locally (`./start.sh`) or deploy `render.yaml` on paid Render + persistent disk (or migrate to managed Postgres + Blob/R2).
- **`4.5 MB` request body cap:** Uploads larger than `4.5 MB` hit Vercel Functions' payload ceiling (`413`).
- **Cutout engine in cloud:** Because `*.onnx` weights are excluded from Git, Vercel transparently uses the built-in `border-lab-fallback` CIELAB cutout (`onnx_model_present: false` reported honestly in `/api/health`). Render's `Dockerfile` downloads and SHA-256 verifies `u2netp.onnx` (4.4 MB) automatically.

## 2. Logging & Observability (Unified in Vercel Logs)

- **Backend Structured Logging (`backend/app/main.py`):** Emits single-line JSON to `stdout` (`ts`, `level`, `service`, `event`, `request_id`, `method`, `path`, `status`, `latency_ms`, `error_type`) and attaches `X-Request-ID` response headers (exposed via CORS). Never logs image bytes, query strings, request bodies, or user notes; skips noisy `200 /api/health` probes.
- **Verified Live in Vercel Runtime Logs (`2026-12-23`):** Confirmed `service=backend runtime=python3.12 stream=stdout` capturing `demo_seed_built`, `startup`, `GET /api/garments` (`5.5–6.7 ms`), `GET /api/profile` (`4.4–9.6 ms`), `POST /api/recommendations` (`132.5–134.3 ms`), and `GET /media/thumbnails/...` (`3.7 ms`, `bom1`).
- **Error Tracking:** `get_runtime_errors` reported **0 runtime errors** across the last hour.
- **External Drains & Analytics:** `list_drains` = `[]`. Vercel Web Analytics remains intentionally **off** to match the app's no-tracker privacy posture.

## 3. Production Verification Results (`2026-12-23`)

- [x] `GET https://wardrove.vercel.app` → **`HTTP 200 text/html; charset=utf-8`**
- [x] `GET https://wardrove.vercel.app/wardrobe` → **`HTTP 200 text/html; charset=utf-8`** (SPA deep link)
- [x] `GET https://wardrove.vercel.app/api/health` → **`HTTP/2 200 application/json`**, header `x-request-id: 800ff79fa191`, `runtime: "vercel"`, `storage_ephemeral: true`, `demo_autoseed: true`
- [x] `GET https://wardrove.vercel.app/api/garments` → **`count: 11`** (Wikimedia Commons CC/PD sample garments)
- [x] `POST https://wardrove.vercel.app/api/recommendations` (`college`, `rainy`, `26°C`) → **`3` real outfits returned** (`68.011`, `66.488`, `66.174`)
- [x] `GET /media/thumbnails/358610defcaa4ff49663ce9fdc91847c_thumb.png` → **`HTTP 200 image/png` (`163,841` bytes)**
- [x] `pytest -v tests/` → **`7 passed in 2.93s`**; `gitleaks git .` → **5 commits, 0 leaks**
- [ ] **Live browser screenshot QA:** *Pending Chrome remote-debugging `"Allow"` approval* (previous Chrome subagent timed out waiting 60s; HTTP/JSON/media/logs all verified).

## 4. Optional Dedicated Render Backend Setup

If you later want `u2netp.onnx` + a single always-shared container (or paid persistent disk):
1. Deploy **https://render.com/deploy?repo=https://github.com/dingdong11534/wardrove** (`WARDROBE_CORS_ORIGINS` is pre-filled in `render.yaml`).
2. For durable edits across restarts, switch `plan: starter` and uncomment `disk:` in `render.yaml` (`$0.25/GB/mo`).
3. Set `VITE_API_BASE=https://<your-service>.onrender.com` in Vercel (or point `vercel.json` `/api/*` + `/media/*` rewrites to Render) and redeploy.

## 5. Reproducible Local Model Asset Setup (`u2netp.onnx`)

Because `*.onnx` weights are excluded from Git via `.gitignore`, fetch the Apache-2.0 `u2netp.onnx` file (4.4 MB) manually on any fresh local environment (the Dockerfile does this automatically):

```bash
curl -fsSL "https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2netp.onnx" \
  -o backend/app/models/u2netp.onnx
echo "309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8  backend/app/models/u2netp.onnx" | sha256sum -c -
```
If absent, the backend gracefully falls back to the classical CIELAB border-connected cutout and honestly records `processing_method: "border-lab-fallback"`.
