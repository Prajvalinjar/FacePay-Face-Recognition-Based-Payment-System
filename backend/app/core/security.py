import os
import secrets
import hashlib
import base64
from typing import Optional
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

# Initialize Argon2 password hasher
ph = PasswordHasher(
    time_cost=2,
    memory_cost=19456,  # 19 MiB
    parallelism=1,
    hash_len=32,
    salt_len=16
)

# 256-bit encryption key for biometric templates
# In production, this would be managed by HSM or KMS
AES_KEY = hashlib.sha256(b"palmpass-aes256-master-key-2026-v2").digest()
aesgcm = AESGCM(AES_KEY)

def hash_password(password: str) -> str:
    """Hash a password using Argon2id."""
    return ph.hash(password)

def verify_password(plain_password: str, hashed_password: str) -> bool:
    """Verify a password against an Argon2 hash."""
    try:
        return ph.verify(hashed_password, plain_password)
    except VerifyMismatchError:
        return False

def generate_session_token() -> str:
    """Generate a secure opaque session token for the HttpOnly cookie."""
    return secrets.token_urlsafe(32)

def hash_session_token(token: str) -> str:
    """Hash a session token with SHA-256 before database lookup."""
    return hashlib.sha256(token.encode("utf-8")).hexdigest()

def encrypt_biometric_template(embedding_bytes: bytes) -> str:
    """
    Encrypt a 128-dim biometric embedding using AES-256-GCM.
    Returns base64-encoded ciphertext (nonce + ciphertext + tag).
    """
    nonce = secrets.token_bytes(12)  # 96-bit nonce for AES-GCM
    ciphertext = aesgcm.encrypt(nonce, embedding_bytes, None)
    payload = nonce + ciphertext
    return base64.b64encode(payload).decode("utf-8")

def decrypt_biometric_template(encrypted_b64: str) -> bytes:
    """
    Decrypt an AES-256-GCM encrypted biometric template.
    """
    payload = base64.b64decode(encrypted_b64.encode("utf-8"))
    nonce = payload[:12]
    ciphertext = payload[12:]
    return aesgcm.decrypt(nonce, ciphertext, None)
