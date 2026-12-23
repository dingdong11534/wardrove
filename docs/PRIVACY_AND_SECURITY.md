# Privacy & Security Practices

**Disclaimer:** This document describes technical engineering controls and scoped regulatory research notes. It does **not** claim legal compliance or certification with DPDP, GDPR, SOC 2, or any other regulatory framework.

## 1. Local-First Privacy Posture

- **Loopback binding only:** Both dev servers bind to `127.0.0.1` (`8000` backend, `5173` frontend). No external cloud service receives wardrobe images, preferences, or location data by default.
- **No paid/remote AI calls:** Tag estimation, background removal (`u2netp.onnx`), colour science, and outfit ranking run 100% locally.
- **Data minimization:** Zero mandatory login, zero face photos, zero body scans, zero GPS permissions, zero advertising or third-party analytics SDKs.
- **Metadata stripping:** Uploaded photos are decoded, EXIF-orientation transposed, and saved as fresh PNG derivatives in `processed/` and `thumbnails/`, stripping source EXIF/GPS tags. Originals remain untouched locally inside `originals/` (gitignored).

## 2. Implemented Security Controls

| Control | Implementation | Verification |
|---|---|---|
| Upload type & integrity validation | Extension allowlist + Pillow `verify()` + `load()` magic-byte decoding (`JPEG/PNG/WEBP/BMP/TIFF`) | `test_upload_processing_and_security` rejects `.txt` and spoofed PNGs (`400`) |
| Size & decompression bomb limits | `MAX_UPLOAD_BYTES = 15 MB`, `MAX_IMAGE_PIXELS = 32 MP`, resize cap `1280px` | Enforced in `image_processing.py` |
| Path-traversal protection | UUID filenames + `resolve_safe_media_path()` checking `relative_to(MEDIA_DIR)` + route rejection of `..`, `/`, `\` | Verified in pytest |
| Parameterized SQL queries | All runtime queries use `?` placeholders with SQLite `PRAGMA foreign_keys = ON` | Code review (`database.py`, `services/`) |
| CORS restriction | Explicit loopback origins only (`127.0.0.1:5173`, `localhost:5173`, `:4173`), `allow_credentials=False` | `main.py` |
| Destructive-action guard | `POST /api/erase` requires literal `confirm: "ERASE"`; UI requires hold-to-confirm or keyboard `alertdialog` | `test_erase_requires_explicit_confirm` |
| Secret scanning | `gitleaks dir` scanned `backend/app` and `frontend/src` (8.66 MB): **no leaks found** | Verified 2026-12-23 |
| Git exclusion of private data | `.gitignore` excludes `.env`, `backend/data/`, `backend/backups/`, `*.db*`, `*.onnx`, `docs/PORTFOLIO_EVIDENCE.md` | Verified before init |

## 3. Known Security & Privacy Gaps (Must Fix Before Any Public/Multi-User Hosting)

1. **No authentication or authorization:** Single-owner local prototype. Public exposure would allow anyone reaching the server to read/modify/erase data.
2. **Soft-delete retains media on disk:** `DELETE /api/garments/{id}` keeps image files in `backend/data/media/` (5 soft-deleted garments currently retain files locally) until explicit `POST /api/erase`.
3. **Unencrypted local SQLite & media files:** Stored as standard local files under OS user permissions; no application-layer encryption at rest.
4. **No rate limiting or CSRF tokens:** Acceptable strictly on `127.0.0.1` loopback; required before remote deployment.

## 4. Scoped Regulatory Notes (Informational Only)

- **India DPDP Act 2023 & Rules 2025:** Parent-workspace research reviewed MeitY Gazette notifications (Nov 13/14, 2025; Dec 2025 correction). Under those notices, Section 3(c)(i) domestic/personal exclusion distinguishes private single-owner local processing from a hosted multi-user service. Most user-facing obligations fall on the 18-month timeline (planning boundary: May 2027 — reconfirm official orders before any commercial launch).
- **International screening (GDPR / BIPA):** Checked only at a high level for future hosted design (distinguishing ordinary clothing images from biometric identification or face/hand geometry scans). No compliance audit performed.
