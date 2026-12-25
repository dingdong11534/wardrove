"""AES-256-GCM encryption for per-account AI provider API keys.

Keys are write-only:
- Requires `API_KEY_MASTER_SECRET` in environment; refuses to save/encrypt if missing.
- Uses HKDF-SHA256 to derive a 32-byte AES-256 key from the configured secret.
- Random 96-bit nonce per encryption; authenticated with user_id + provider as AAD
  so a ciphertext row copied across users or providers fails decryption cleanly.
- Plaintext keys are never logged, returned, exported, or included in prompts.
"""

from __future__ import annotations

import base64
import os
import secrets

from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF


class MasterKeyMissingError(RuntimeError):
    """Raised when API_KEY_MASTER_SECRET is not configured in the server environment."""


def _get_master_key() -> bytes:
    secret = os.environ.get("API_KEY_MASTER_SECRET", "").strip()
    if not secret:
        raise MasterKeyMissingError(
            "API_KEY_MASTER_SECRET is not set on the server. Set it in your environment before saving API keys."
        )
    hkdf = HKDF(
        algorithm=hashes.SHA256(),
        length=32,
        salt=b"wardrove-api-key-envelope-v1",
        info=b"aes-256-gcm-user-provider-key",
    )
    return hkdf.derive(secret.encode("utf-8"))


def is_master_key_configured() -> bool:
    return bool(os.environ.get("API_KEY_MASTER_SECRET", "").strip())


def encrypt_api_key(plaintext: str, *, user_id: str, provider: str) -> tuple[str, str, str]:
    """Encrypt API key returning (ciphertext_b64, nonce_b64, last4)."""
    clean = plaintext.strip()
    if len(clean) < 8:
        raise ValueError("API key looks too short. Paste the full provider key.")
    key = _get_master_key()
    nonce = secrets.token_bytes(12)
    aad = f"{user_id}:{provider}".encode("utf-8")
    ct = AESGCM(key).encrypt(nonce, clean.encode("utf-8"), aad)
    return (
        base64.b64encode(ct).decode("ascii"),
        base64.b64encode(nonce).decode("ascii"),
        clean[-4:],
    )


def decrypt_api_key(ciphertext_b64: str, nonce_b64: str, *, user_id: str, provider: str) -> str:
    """Decrypt API key strictly for server-side provider calls."""
    key = _get_master_key()
    nonce = base64.b64decode(nonce_b64.encode("ascii"))
    ct = base64.b64decode(ciphertext_b64.encode("ascii"))
    aad = f"{user_id}:{provider}".encode("utf-8")
    pt = AESGCM(key).decrypt(nonce, ct, aad)
    return pt.decode("utf-8")
