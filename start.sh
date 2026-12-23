#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
BACKEND_PY="$ROOT/backend/.venv/bin/python"

if [[ ! -x "$BACKEND_PY" ]]; then
  echo "Backend venv missing. Create it with:"
  echo "  uv venv \"$ROOT/backend/.venv\" --python 3.12"
  echo "  uv pip install --python \"$BACKEND_PY\" -r \"$ROOT/backend/requirements.txt\""
  exit 1
fi

echo "Starting Wardrove backend on http://127.0.0.1:8000 ..."
(cd "$ROOT/backend" && "$BACKEND_PY" -m uvicorn app.main:app --host 127.0.0.1 --port 8000) &
BACK_PID=$!

cleanup() {
  echo "Stopping Wardrove servers..."
  kill "$BACK_PID" 2>/dev/null || true
}
trap cleanup EXIT INT TERM

echo "Starting Wardrove frontend on http://127.0.0.1:5173 ..."
cd "$ROOT/frontend"
npm run dev
