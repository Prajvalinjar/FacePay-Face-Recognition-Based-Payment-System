"""
Server-side unpredictable active liveness challenge generation and HMAC verification.
Zero database schema changes required: challenge action, timestamp, salt, and HMAC-SHA256
signature fit within PaymentSession.challenge_nonce (<= 64 chars) and are strictly single-use.
"""

import hashlib
import hmac
import secrets
from datetime import datetime, timezone, timedelta
from typing import Optional, Tuple

from backend.app.core.config import settings

CHALLENGE_ACTIONS = ("BLINK_TWICE", "TURN_LEFT", "TURN_RIGHT")

_ACTION_TO_CODE = {
    "BLINK_TWICE": "B2",
    "TURN_LEFT": "TL",
    "TURN_RIGHT": "TR",
}
_CODE_TO_ACTION = {v: k for k, v in _ACTION_TO_CODE.items()}

CHALLENGE_INSTRUCTIONS = {
    "BLINK_TWICE": "Look at the camera and blink twice naturally",
    "TURN_LEFT": "Turn your head left, then look back at the camera",
    "TURN_RIGHT": "Turn your head right, then look back at the camera",
}

DEFAULT_CHALLENGE_TTL_SECONDS = 45


def issue_liveness_challenge(
    session_id: str,
    ttl_seconds: int = DEFAULT_CHALLENGE_TTL_SECONDS,
    forced_action: Optional[str] = None,
) -> Tuple[str, str, str, str]:
    """
    Generate a fresh, unpredictable, HMAC-bound active liveness challenge token.
    Returns: (challenge_nonce_token, action, instruction, expires_at_iso)
    """
    if forced_action and forced_action in CHALLENGE_ACTIONS:
        action = forced_action
    else:
        action = secrets.choice(CHALLENGE_ACTIONS)

    code = _ACTION_TO_CODE[action]
    now = datetime.now(timezone.utc)
    issued_ts = int(now.timestamp())
    salt = secrets.token_hex(8)  # 16 chars
    payload = f"{session_id}|{code}|{issued_ts}|{salt}"
    sig = hmac.new(
        settings.SECRET_KEY.encode("utf-8"),
        payload.encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()[:16]

    # Length: 2 + 1 + 10 + 1 + 16 + 1 + 16 = 47 chars (well within String(64))
    token = f"{code}.{issued_ts}.{salt}.{sig}"
    expires_at_iso = (now + timedelta(seconds=ttl_seconds)).isoformat()
    return token, action, CHALLENGE_INSTRUCTIONS[action], expires_at_iso


def extract_challenge_metadata(
    session_id: str,
    token: Optional[str],
    ttl_seconds: int = DEFAULT_CHALLENGE_TTL_SECONDS,
) -> Tuple[Optional[str], Optional[str], Optional[str]]:
    """
    Inspect a stored challenge token cleanly without throwing.
    Returns (action, instruction, expires_at_iso) or (None, None, None).
    """
    if not token or not isinstance(token, str):
        return None, None, None
    parts = token.split(".")
    if len(parts) != 4:
        return None, None, None
    code, ts_str, salt, sig = parts
    action = _CODE_TO_ACTION.get(code)
    if not action:
        return None, None, None
    try:
        issued_ts = int(ts_str)
    except ValueError:
        return None, None, None
    payload = f"{session_id}|{code}|{issued_ts}|{salt}"
    expected_sig = hmac.new(
        settings.SECRET_KEY.encode("utf-8"),
        payload.encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()[:16]
    if not secrets.compare_digest(sig, expected_sig):
        return None, None, None
    expires_dt = datetime.fromtimestamp(issued_ts, tz=timezone.utc) + timedelta(seconds=ttl_seconds)
    return action, CHALLENGE_INSTRUCTIONS[action], expires_dt.isoformat()


def verify_liveness_challenge(
    session_id: str,
    provided_token: Optional[str],
    stored_token: Optional[str],
    ttl_seconds: int = DEFAULT_CHALLENGE_TTL_SECONDS,
) -> Tuple[bool, Optional[str], str]:
    """
    Verify single-use match, HMAC authenticity, session binding, and freshness window.
    Returns (ok, action, code_or_status).
    """
    if not stored_token or not isinstance(stored_token, str):
        return False, None, "INVALID_CHALLENGE_NONCE"
    if not provided_token or not isinstance(provided_token, str):
        return False, None, "INVALID_CHALLENGE_NONCE"

    clean_provided = provided_token.strip()
    if not clean_provided or not secrets.compare_digest(clean_provided, stored_token):
        return False, None, "INVALID_CHALLENGE_NONCE"

    parts = clean_provided.split(".")
    if len(parts) != 4:
        return False, None, "INVALID_CHALLENGE_NONCE"

    code, ts_str, salt, sig = parts
    action = _CODE_TO_ACTION.get(code)
    if not action:
        return False, None, "INVALID_CHALLENGE_NONCE"

    try:
        issued_ts = int(ts_str)
    except ValueError:
        return False, None, "INVALID_CHALLENGE_NONCE"

    payload = f"{session_id}|{code}|{issued_ts}|{salt}"
    expected_sig = hmac.new(
        settings.SECRET_KEY.encode("utf-8"),
        payload.encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()[:16]
    if not secrets.compare_digest(sig, expected_sig):
        return False, None, "INVALID_CHALLENGE_NONCE"

    now_ts = int(datetime.now(timezone.utc).timestamp())
    if now_ts - issued_ts > ttl_seconds or issued_ts - now_ts > 10:
        return False, None, "CHALLENGE_EXPIRED"

    return True, action, "OK"
