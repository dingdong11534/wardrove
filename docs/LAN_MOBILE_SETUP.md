# Opening Wardrove on your phone (same Wi-Fi)

Local development defaults to `127.0.0.1` for privacy. Follow these steps when you want to test on your phone over your home/trusted Wi-Fi network.

## 1. Find your laptop's LAN IP address

```bash
hostname -I | awk '{print $1}'
```

Suppose it prints `192.168.1.42`.

## 2. Configure `backend/.env` for local HTTP LAN dev

Copy `.env.example` to `backend/.env` (gitignored) and set:

```env
WARDROBE_ENV=development
WARDROBE_COOKIE_SECURE=false
WARDROBE_CORS_ORIGINS=http://192.168.1.42:5173
```

> **Security:** Keep `WARDROBE_COOKIE_SECURE=true` in production (Vercel / Render / HTTPS). Only relax it to `false` on a trusted local HTTP network.

## 3. Start both servers bound to your LAN interface

Terminal 1 (backend):
```bash
cd wardrobe-intelligence/backend
./.venv/bin/python -m uvicorn app.main:app --host 0.0.0.0 --port 8000
```

Terminal 2 (frontend — Vite proxies `/api` and `/media` to `127.0.0.1:8000` so cookies stay same-origin!):
```bash
cd wardrobe-intelligence/frontend
VITE_DEV_HOST=0.0.0.0 npm run dev
```

## 4. Open from your phone

Connect your phone to the **same Wi-Fi** and browse to:

```text
http://192.168.1.42:5173
```

If it does not load, allow TCP port `5173` on your local firewall (e.g. `sudo ufw allow 5173/tcp` on Ubuntu/Debian; port `8000` does not need to be opened publicly because Vite proxies it).

## 5. Return to loopback-only mode

Stop both servers and run without `VITE_DEV_HOST=0.0.0.0` / `--host 0.0.0.0`, or remove the LAN IP from `WARDROBE_CORS_ORIGINS`.
