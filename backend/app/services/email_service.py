from email.message import EmailMessage
from email.utils import formataddr
import html
import logging
import re
import smtplib
import socket
import ssl
from typing import Optional
import anyio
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


def resolve_email_provider() -> str:
    """
    Resolve configured email OTP delivery provider explicitly:
    - "gmail_smtp": always send via Gmail SMTP (TLS port 587 + Google App Password).
    - "resend": send via Resend REST API only when explicitly selected.
    - "": dev preview fallback allowed solely in non-staging/non-production with EXPOSE_DEV_OTP=True;
      otherwise raises EmailDeliveryError (fail closed).
    """
    provider = (settings.EMAIL_PROVIDER or "").strip().lower()
    if provider == "gmail_smtp":
        return "gmail_smtp"
    if provider == "resend":
        return "resend"
    if provider == "":
        if settings.ENV not in {"production", "staging"} and bool(settings.EXPOSE_DEV_OTP):
            return "dev_preview"
        raise EmailDeliveryError(
            "Email verification delivery provider is not configured. Set EMAIL_PROVIDER=gmail_smtp or EMAIL_PROVIDER=resend.",
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        )
    raise EmailDeliveryError(
        "Unsupported email verification delivery provider configured.",
        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
    )


def _safe_domain(email: str) -> str:
    if "@" not in (email or ""):
        return "unknown"
    return email.rsplit("@", 1)[-1].strip().lower()[:80]


def _sanitize_provider_reason(raw_reason: str, *, secrets_to_strip: tuple[str, ...]) -> str:
    cleaned = re.sub(r"\s+", " ", (raw_reason or "").strip())
    for secret in secrets_to_strip:
        if secret:
            cleaned = cleaned.replace(secret, "[REDACTED]")
            compact = secret.replace(" ", "")
            if compact:
                cleaned = cleaned.replace(compact, "[REDACTED]")
    cleaned = re.sub(r"re_[A-Za-z0-9_]{8,}", "[REDACTED]", cleaned)
    return cleaned[:180]


def _validate_recipient_email(to_email: str) -> str:
    clean_to = (to_email or "").strip()
    if not clean_to or "@" not in clean_to or "\r" in clean_to or "\n" in clean_to:
        raise EmailDeliveryError(
            "Invalid destination email address for OTP delivery.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )
    return clean_to


def _build_otp_email_bodies(otp: str, recipient_name: Optional[str], expires_minutes: int) -> tuple[str, str]:
    raw_name = recipient_name.strip() if recipient_name and recipient_name.strip() else "there"
    safe_name = html.escape(raw_name)
    safe_otp = html.escape(otp)
    text_body = (
        f"Hello {raw_name},\n\n"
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


def _format_gmail_from_header(from_email: str, from_name: str) -> str:
    clean_from = (from_email or "").strip()
    if "<" in clean_from and ">" in clean_from:
        return clean_from
    clean_name = (from_name or "").strip()
    if clean_name:
        return formataddr((clean_name, clean_from))
    return clean_from


def _send_gmail_smtp_sync(
    *,
    host: str,
    port: int,
    smtp_user: str,
    app_password: str,
    from_header: str,
    to_email: str,
    otp: str,
    text_body: str,
    html_body: str,
    timeout_seconds: float,
) -> str:
    msg = EmailMessage()
    msg["Subject"] = "Your FacePay verification code"
    msg["From"] = from_header
    msg["To"] = to_email
    msg.set_content(text_body)
    msg.add_alternative(html_body, subtype="html")
    msg_id = str(msg.get("Message-ID") or f"gmail-smtp-{_safe_domain(to_email)}")

    tls_context = ssl.create_default_context()
    try:
        with smtplib.SMTP(host=host, port=port, timeout=timeout_seconds) as server:
            server.ehlo()
            server.starttls(context=tls_context)
            server.ehlo()
            server.login(smtp_user, app_password)
            refused = server.send_message(msg)
    except smtplib.SMTPAuthenticationError:
        logger.warning("Gmail SMTP authentication failed host=%s port=%s domain=%s", host, port, _safe_domain(to_email))
        raise EmailDeliveryError(
            "Gmail SMTP authentication failed. Check Gmail address and Google App Password.",
            status_code=status.HTTP_502_BAD_GATEWAY,
        )
    except (smtplib.SMTPRecipientsRefused, smtplib.SMTPSenderRefused, smtplib.SMTPDataError) as exc:
        logger.warning(
            "Gmail SMTP rejected message domain=%s exc=%s",
            _safe_domain(to_email),
            type(exc).__name__,
        )
        raise EmailDeliveryError(
            "Verification email was rejected by Gmail SMTP.",
            status_code=status.HTTP_502_BAD_GATEWAY,
        )
    except (TimeoutError, socket.timeout):
        logger.warning("Gmail SMTP timeout host=%s port=%s domain=%s", host, port, _safe_domain(to_email))
        raise EmailDeliveryError(
            "Email delivery timed out while contacting Gmail SMTP. Please try again.",
            status_code=status.HTTP_504_GATEWAY_TIMEOUT,
        )
    except (smtplib.SMTPException, ssl.SSLError, OSError) as exc:
        safe_reason = _sanitize_provider_reason(
            str(exc),
            secrets_to_strip=(app_password, smtp_user, otp),
        )
        logger.warning(
            "Gmail SMTP delivery error domain=%s exc=%s detail=%s",
            _safe_domain(to_email),
            type(exc).__name__,
            safe_reason or "error",
        )
        raise EmailDeliveryError(
            "Unable to deliver verification email via Gmail SMTP. Please try again shortly.",
            status_code=status.HTTP_502_BAD_GATEWAY,
        )

    if refused:
        logger.warning("Gmail SMTP refused recipient domain=%s", _safe_domain(to_email))
        raise EmailDeliveryError(
            "Verification email was rejected for the destination address.",
            status_code=status.HTTP_502_BAD_GATEWAY,
        )

    logger.info("Gmail SMTP OTP email sent host=%s port=%s domain=%s", host, port, _safe_domain(to_email))
    return msg_id


async def send_email_via_gmail_smtp(
    *,
    to_email: str,
    otp: str,
    recipient_name: Optional[str] = None,
    expires_minutes: int = 10,
) -> str:
    """
    Send a 6-digit OTP email through Gmail SMTP using STARTTLS on port 587
    and a Google App Password. Never logs OTPs or SMTP credentials.
    """
    host = (settings.GMAIL_SMTP_HOST or "smtp.gmail.com").strip() or "smtp.gmail.com"
    port = int(settings.GMAIL_SMTP_PORT or 587)
    smtp_user = (settings.GMAIL_SMTP_USER or "").strip()
    app_password = (settings.GMAIL_SMTP_APP_PASSWORD or "").strip()
    raw_from = (settings.GMAIL_SMTP_FROM_EMAIL or smtp_user).strip()
    from_name = (settings.GMAIL_SMTP_FROM_NAME or "FacePay").strip()
    timeout_seconds = float(settings.GMAIL_SMTP_TIMEOUT_SECONDS or 10.0)

    if not smtp_user or not app_password:
        raise EmailDeliveryError(
            "Gmail SMTP credentials are not configured.",
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        )
    if not raw_from or "@" not in raw_from:
        raise EmailDeliveryError(
            "Gmail SMTP sender email address is not configured.",
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        )

    clean_to = _validate_recipient_email(to_email)
    from_header = _format_gmail_from_header(raw_from, from_name)
    text_body, html_body = _build_otp_email_bodies(otp, recipient_name, expires_minutes)

    return await anyio.to_thread.run_sync(
        lambda: _send_gmail_smtp_sync(
            host=host,
            port=port,
            smtp_user=smtp_user,
            app_password=app_password,
            from_header=from_header,
            to_email=clean_to,
            otp=otp,
            text_body=text_body,
            html_body=html_body,
            timeout_seconds=timeout_seconds,
        )
    )


async def send_email_via_resend(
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
            "Resend email verification delivery is not configured.",
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        )
    if not from_email:
        raise EmailDeliveryError(
            "Resend sender email address is not configured.",
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        )

    clean_to = _validate_recipient_email(to_email)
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


async def send_email_verification_otp(
    *,
    to_email: str,
    otp: str,
    recipient_name: Optional[str] = None,
    expires_minutes: int = 10,
) -> tuple[str, Optional[str]]:
    """
    Dispatch email OTP using the resolved EMAIL_PROVIDER.
    Returns `(provider_used, message_id_or_none)`.
    """
    provider = resolve_email_provider()
    if provider == "gmail_smtp":
        msg_id = await send_email_via_gmail_smtp(
            to_email=to_email,
            otp=otp,
            recipient_name=recipient_name,
            expires_minutes=expires_minutes,
        )
        return "gmail_smtp", msg_id
    if provider == "resend":
        msg_id = await send_email_via_resend(
            to_email=to_email,
            otp=otp,
            recipient_name=recipient_name,
            expires_minutes=expires_minutes,
        )
        return "resend", msg_id
    return "dev_preview", None
