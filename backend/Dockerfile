FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /app

# Curl strictly for build-time checksum-verified u2netp.onnx download
RUN apt-get update \
    && apt-get install -y --no-install-recommends curl ca-certificates \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt ./
RUN pip install --upgrade pip && pip install -r requirements.txt

COPY app ./app
COPY sample_photos ./sample_photos

# Fetch Apache-2.0 u2netp.onnx (~4.4 MB) and verify exact SHA-256 checksum
RUN mkdir -p /app/app/models \
    && curl -fsSL "https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2netp.onnx" \
       -o /app/app/models/u2netp.onnx \
    && echo "309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8  /app/app/models/u2netp.onnx" | sha256sum -c -

# Pre-build the 11 CC/PD Wikimedia Commons sample garments once during Docker build
# so ephemeral free-tier restarts seed in ~50 ms with real u2netp-onnx cutouts.
RUN WARDROBE_DATA_DIR=/opt/demo_seed \
    WARDROBE_ENABLE_ONNX_BG=true \
    python -m app.seed_demo_bundle \
    && rm -rf /opt/demo_seed/wardrobe.db-wal /opt/demo_seed/wardrobe.db-shm

ENV WARDROBE_DATA_DIR=/app/data \
    WARDROBE_DEMO_SEED_DIR=/opt/demo_seed \
    WARDROBE_ENABLE_ONNX_BG=true

RUN mkdir -p /app/data

EXPOSE 8000
CMD ["sh", "-c", "exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
