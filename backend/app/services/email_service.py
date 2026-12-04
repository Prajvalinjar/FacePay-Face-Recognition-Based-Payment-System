import html
import logging
import re
from typing import Optional
import httpx
from fastapi import status
from backend.app.core.config import settings

logger = logging.getLogger("facepay.email")


class EmailDeliveryError(Exception):
    """Raised when transactional email delivery fails or is rejected by the provider."""

    def __init__(self, public_message: str, status_code: int = status.HTTP_502_BAD_GATEWAY):
        super().__init__(public_message)
        self.public_message = public_message
        self.status_code = status_code


def is_resend_configured() -> bool:
    """Return True when a non-empty Resend API key is configured."""
    return bool((settings.RESEND_API_KEY or "").strip())


def has_resend_sender() -> bool:
    """Return True when a non-empty Resend sender email is configured."""
    return bool((settings.RESEND_FROM_EMAIL or "").strip())


def _safe_domain(email: str) -> str:
    if "@" not in (email or ""):
        return "unknown"
    return email.rsplit("@", 1)[-1].strip().lower()[:80]


def _sanitize_provider_reason(raw_reason: str, *, secrets_to_strip: tuple[str, ...]) -> str:
    cleaned = re.sub(r"\s+", " ", (raw_reason or "").strip())
    for secret in secrets_to_strip:
        if secret:
            cleaned = cleaned.replace(secret, "[REDACTED]")
    cleaned = re.sub(r"re_[A-Za-z0-9_]{8,}", "[REDACTED]", cleaned)
    return cleaned[:180]


def _build_otp_email_bodies(otp: str, recipient_name: Optional[str], expires_minutes: int) -> tuple[str, str]:
    safe_name = html.escape((recipient_name or "there").strip() or "there")
    safe_otp = html.escape(otp)
    text_body = (
        f"Hello {recipient_name.strip() if recipient_name and recipient_name.strip() else 'there'},\n\n"
        f"Your FacePay verification code is: {otp}\n\n"
        f"This 6-digit code expires in {expires_minutes} minutes.\n"
        "If you did not request this verification code, you can safely ignore this email.\n"
        "For your security, never share this code with anyone."
    )
    html_body = (
        "<div style=\"font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; "
        "max-width: 520px; margin: 0 auto; padding: 24px; color: #0f172a; background: #ffffff;\">"
        "<h2 style=\"margin: 0 0 12px; font-size: 20px; color: #4c1d95;\">FacePay Verification Code</h2>"
        f"<p style=\"margin: 0 0 16px; font-size: 14px; line-height: 1.5;\">Hello {safe_name},</p>"
        "<p style=\"margin: 0 0 16px; font-size: 14px; line-height: 1.5;\">"
        "Use the following 6-digit one-time verification code to verify your FacePay email address:</p>"
        "<div style=\"margin: 20px 0; padding: 16px; text-align: center; background: #f5f3ff; "
        "border: 1px solid #ddd6fe; border-radius: 10px;\">"
        f"<span style=\"font-size: 28px; font-weight: 800; letter-spacing: 6px; color: #4c1d95; font-family: monospace;\">{safe_otp}</span>"
        "</div>"
        f"<p style=\"margin: 0 0 12px; font-size: 13px; color: #475569;\">This code expires in {expires_minutes} minutes.</p>"
        "<p style=\"margin: 0; font-size: 12px; color: #64748b;\">"
        "If you did not request this code, please ignore this email. Never share this OTP with anyone.</p>"
        "</div>"
    )
    return text_body, html_body


async def send_email_verification_otp(
    *,
    to_email: str,
    otp: str,
    recipient_name: Optional[str] = None,
    expires_minutes: int = 10,
) -> str:
    """
    Send a 6-digit verification OTP email via Resend REST API.
    Returns the Resend email ID on success; raises EmailDeliveryError on rejection or transport failure.
    Never logs OTPs or API keys.
    """
    api_key = (settings.RESEND_API_KEY or "").strip()
    from_email = (settings.RESEND_FROM_EMAIL or "").strip()
    base_url = (settings.RESEND_API_BASE_URL or "https://api.resend.com").strip().rstrip("/")

    if not api_key:
        raise EmailDeliveryError(
            "Email verification delivery is not configured.",
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        )
    if not from_email:
        raise EmailDeliveryError(
            "Email verification sender address is not configured.",
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        )

    clean_to = (to_email or "").strip()
    if not clean_to or "@" not in clean_to:
        raise EmailDeliveryError(
            "Invalid destination email address for OTP delivery.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    text_body, html_body = _build_otp_email_bodies(otp, recipient_name, expires_minutes)
    payload = {
        "from": from_email,
        "to": [clean_to],
        "subject": "Your FacePay verification code",
        "text": text_body,
        "html": html_body,
    }
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
        "Accept": "application/json",
    }

    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.post(f"{base_url}/emails", json=payload, headers=headers)
    except httpx.TimeoutException:
        logger.warning("Resend OTP email timeout domain=%s", _safe_domain(clean_to))
        raise EmailDeliveryError(
            "Email delivery timed out while contacting the mail provider. Please try again.",
            status_code=status.HTTP_504_GATEWAY_TIMEOUT,
        )
    except httpx.HTTPError as exc:
        logger.warning("Resend OTP transport error domain=%s exc=%s", _safe_domain(clean_to), type(exc).__name__)
        raise EmailDeliveryError(
            "Unable to reach email delivery service. Please try again shortly.",
            status_code=status.HTTP_502_BAD_GATEWAY,
        )

    if resp.status_code not in (200, 201, 202):
        raw_msg = ""
        try:
            err_json = resp.json()
            if isinstance(err_json, dict):
                raw_msg = str(err_json.get("message") or err_json.get("error") or "")
        except ValueError:
            raw_msg = resp.text or ""
        safe_reason = _sanitize_provider_reason(raw_msg, secrets_to_strip=(api_key, otp))
        logger.warning(
            "Resend OTP delivery rejected status=%s domain=%s reason=%s",
            resp.status_code,
            _safe_domain(clean_to),
            safe_reason or "rejected",
        )
        if resp.status_code in (401, 403) and "testing emails" not in safe_reason.lower():
            raise EmailDeliveryError(
                "Email delivery failed due to mail provider authorization or sender configuration.",
                status_code=status.HTTP_502_BAD_GATEWAY,
            )
        detail = "Email delivery was rejected by the mail provider."
        if safe_reason and resp.status_code < 500:
            detail = f"Email delivery failed: {safe_reason}"
        raise EmailDeliveryError(detail, status_code=status.HTTP_502_BAD_GATEWAY)

    try:
        data = resp.json()
    except ValueError:
        logger.warning("Resend OTP delivery returned non-JSON success payload domain=%s", _safe_domain(clean_to))
        raise EmailDeliveryError(
            "Unexpected response from email delivery provider.",
            status_code=status.HTTP_502_BAD_GATEWAY,
        )

    message_id = str(data.get("id") or "").strip() if isinstance(data, dict) else ""
    if not message_id:
        logger.warning("Resend OTP delivery missing message id domain=%s", _safe_domain(clean_to))
        raise EmailDeliveryError(
            "Email delivery confirmation was incomplete.",
            status_code=status.HTTP_502_BAD_GATEWAY,
        )

    logger.info("Resend OTP email sent domain=%s message_id=%s", _safe_domain(clean_to), message_id)
    return message_id
