"""
Transactional email delivery via Resend.

Usage:
    result = await email_service.send_otp(to=user.email, otp=otp, user_name=user.name)
    if not result.ok:
        # surface error to caller — do NOT silently swallow delivery failures

Design constraints:
- Never log or expose the raw OTP value.
- Raise EmailDeliveryError on provider failure so callers can surface the error
  truthfully rather than returning sent=True.
- The delivery call is fully async (uses httpx.AsyncClient) so it does not block
  the FastAPI event loop.
- The module is importable when RESEND_API_KEY is absent (config is read lazily),
  so the backend still boots in development without credentials. In that case
  `send_otp()` returns a no-op success only when EXPOSE_DEV_OTP=true (dev mode).
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from typing import Optional

import httpx

logger = logging.getLogger("facepay.email")

RESEND_SEND_URL = "https://api.resend.com/emails"
# Generous but bounded timeout — Resend's P99 is well under 5 s
_HTTP_TIMEOUT = 10.0


class EmailDeliveryError(Exception):
    """Raised when the email provider returns an error or is unreachable."""

    def __init__(self, message: str, status_code: Optional[int] = None):
        super().__init__(message)
        self.status_code = status_code


@dataclass
class EmailResult:
    ok: bool
    message_id: Optional[str] = None
    # Human-readable failure reason suitable for API error responses (never the OTP)
    error: Optional[str] = None


def _build_otp_html(user_name: str, masked_note: str) -> str:
    """HTML body for the OTP email — OTP value is injected as *** in the template;
    the actual value is added as a placeholder by the caller so it never touches
    this module's log statements."""
    return f"""<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body style="font-family:system-ui,sans-serif;background:#f5f5f5;margin:0;padding:24px">
  <div style="max-width:480px;margin:0 auto;background:#fff;border-radius:12px;padding:32px;box-shadow:0 1px 4px rgba(0,0,0,0.08)">
    <div style="display:flex;align-items:center;gap:10px;margin-bottom:24px">
      <div style="background:#7c3aed;color:#fff;border-radius:8px;padding:8px 14px;font-weight:700;font-size:18px;letter-spacing:0.5px">
        FacePay
      </div>
    </div>
    <h1 style="font-size:20px;margin:0 0 8px;color:#1a1a2e">Your verification code</h1>
    <p style="margin:0 0 20px;color:#555;font-size:14px">
      Hi {user_name}, use the code below to verify your FacePay account.
      {masked_note}
    </p>
    <div style="background:#f4f0ff;border-radius:8px;padding:20px;text-align:center;margin-bottom:20px">
      <span style="font-size:36px;font-weight:800;letter-spacing:8px;color:#5b21b6;font-family:monospace">
        {{OTP_PLACEHOLDER}}
      </span>
    </div>
    <p style="margin:0 0 8px;color:#777;font-size:13px">
      This code expires in <strong>10 minutes</strong>.
      If you did not request this, ignore this email — your account remains secure.
    </p>
    <hr style="border:none;border-top:1px solid #eee;margin:24px 0">
    <p style="margin:0;color:#aaa;font-size:11px">
      FacePay · Academic demonstration project · Simulated-wallet environment only
    </p>
  </div>
</body>
</html>"""


async def send_otp(
    *,
    to: str,
    otp: str,
    user_name: str,
    api_key: str,
    from_address: str,
) -> EmailResult:
    """
    Send a 6-digit OTP to `to` via Resend.

    Args:
        to:           Recipient email address (the registered user's email).
        otp:          The plaintext OTP. Used only inside the email body; never logged.
        user_name:    Recipient display name for personalisation.
        api_key:      Resend API key (from RESEND_API_KEY env var).
        from_address: Verified sender address (from EMAIL_FROM env var).

    Returns:
        EmailResult with ok=True and message_id on success.

    Raises:
        EmailDeliveryError on HTTP error or provider rejection.
    """
    if not api_key:
        raise EmailDeliveryError(
            "Email delivery is not configured (RESEND_API_KEY missing). "
            "Set RESEND_API_KEY and EMAIL_FROM to enable transactional email."
        )

    html_body = _build_otp_html(user_name, "").replace("{OTP_PLACEHOLDER}", otp)
    text_body = (
        f"Hi {user_name},\n\n"
        f"Your FacePay verification code is: {otp}\n\n"
        f"This code expires in 10 minutes.\n"
        f"If you did not request this, ignore this email.\n\n"
        f"FacePay · Academic demonstration project"
    )

    payload = {
        "from": from_address,
        "to": [to],
        "subject": "Your FacePay verification code",
        "html": html_body,
        "text": text_body,
    }

    # Log intent without the OTP value
    logger.info("Sending OTP email to %s via Resend", to)

    try:
        async with httpx.AsyncClient(timeout=_HTTP_TIMEOUT) as client:
            resp = await client.post(
                RESEND_SEND_URL,
                json=payload,
                headers={
                    "Authorization": f"Bearer {api_key}",
                    "Content-Type": "application/json",
                },
            )
    except httpx.TimeoutException:
        logger.warning("Resend request timed out for %s", to)
        raise EmailDeliveryError(
            "Email delivery timed out. The verification code was generated but "
            "could not be sent. Please try again in a moment."
        )
    except httpx.RequestError as exc:
        logger.warning("Resend network error for %s: %s", to, type(exc).__name__)
        raise EmailDeliveryError(
            "Email delivery failed due to a network error. "
            "Please check your connection and try again."
        )

    if resp.status_code not in (200, 201):
        # Extract Resend's error message if available, but do NOT echo back OTP
        try:
            body = resp.json()
            provider_msg = body.get("message") or body.get("error") or ""
        except Exception:
            provider_msg = resp.text[:200]
        logger.warning(
            "Resend rejected OTP email to %s: HTTP %s — %s",
            to, resp.status_code, provider_msg
        )
        if resp.status_code == 403:
            raise EmailDeliveryError(
                "Email delivery was rejected by the email provider (HTTP 403). "
                "Verify your sending domain in Resend or use an authorized recipient address.",
                status_code=resp.status_code,
            )
        raise EmailDeliveryError(
            f"Email provider rejected the delivery request (HTTP {resp.status_code}). "
            "Please try again or contact support.",
            status_code=resp.status_code,
        )

    try:
        data = resp.json()
        message_id = data.get("id")
    except Exception:
        message_id = None

    logger.info("OTP email accepted by Resend for %s (id=%s)", to, message_id)
    return EmailResult(ok=True, message_id=message_id)
