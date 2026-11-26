import base64
import hashlib
import hmac
import re
import time
from typing import Any, Dict, List, Optional
import httpx
from fastapi import HTTPException, status
from backend.app.core.config import settings


def assert_sandbox_only() -> None:
    """
    Hard fail-closed guardrail ensuring Cashfree is NEVER invoked in production/live mode.
    """
    env_val = (settings.CASHFREE_ENV or "sandbox").strip().lower()
    base_url = (settings.CASHFREE_BASE_URL or "").strip().lower()

    if env_val != "sandbox":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="CASHFREE SANDBOX ONLY: Live/production Cashfree mode is strictly prohibited in this environment.",
        )
    if "sandbox.cashfree.com" not in base_url or "api.cashfree.com" in base_url:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="CASHFREE SANDBOX ONLY: Base URL must point exclusively to sandbox.cashfree.com.",
        )


def _is_placeholder(val: str) -> bool:
    low = val.strip().lower()
    return (
        not low
        or "your_sandbox" in low
        or "replace-with" in low
        or low.startswith("<")
        or low == "test_app_id"
    )


def is_cashfree_sandbox_configured() -> bool:
    app_id = (settings.CASHFREE_APP_ID or "").strip()
    secret = (settings.CASHFREE_SECRET_KEY or "").strip()
    return (
        (settings.CASHFREE_ENV or "").strip().lower() == "sandbox"
        and "sandbox.cashfree.com" in (settings.CASHFREE_BASE_URL or "").strip().lower()
        and not _is_placeholder(app_id)
        and not _is_placeholder(secret)
    )


def _sandbox_headers() -> Dict[str, str]:
    assert_sandbox_only()
    app_id = settings.CASHFREE_APP_ID.strip()
    secret = settings.CASHFREE_SECRET_KEY.strip()
    if _is_placeholder(app_id) or _is_placeholder(secret):
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=(
                "Cashfree Sandbox Not Configured. Official Cashfree checkout requires valid sandbox API keys; "
                "select FacePay Demo Simulator explicitly for local simulated checkout."
            ),
        )
    return {
        "Content-Type": "application/json",
        "Accept": "application/json",
        "x-client-id": app_id,
        "x-client-secret": secret,
        "x-api-version": settings.CASHFREE_API_VERSION,
    }


def _sanitize_phone(phone: Optional[str]) -> str:
    digits = re.sub(r"\D", "", phone or "")
    if len(digits) >= 10:
        return digits[-10:]
    return "9999999999"


async def create_sandbox_order(
    *,
    order_id: str,
    amount_paise: int,
    customer_id: str,
    customer_name: str,
    customer_email: str,
    customer_phone: Optional[str] = None,
    return_url: Optional[str] = None,
) -> Dict[str, Any]:
    """Create a payment order on Cashfree official SANDBOX API (POST https://sandbox.cashfree.com/pg/orders)."""
    headers = _sandbox_headers()
    base_url = settings.CASHFREE_BASE_URL.rstrip("/")
    target_return = (return_url or settings.CASHFREE_RETURN_URL).strip()
    if "{order_id}" not in target_return:
        sep = "&" if "?" in target_return else "?"
        target_return = f"{target_return}{sep}cashfree_order_id={{order_id}}"

    order_meta: Dict[str, Any] = {"return_url": target_return}
    webhook_url = (settings.CASHFREE_WEBHOOK_URL or "").strip()
    if webhook_url.startswith("https://"):
        order_meta["notify_url"] = webhook_url

    payload: Dict[str, Any] = {
        "order_id": order_id,
        "order_amount": round(amount_paise / 100.0, 2),
        "order_currency": "INR",
        "customer_details": {
            "customer_id": re.sub(r"[^a-zA-Z0-9_-]", "_", customer_id)[:50],
            "customer_name": (customer_name or "FacePay Customer")[:100],
            "customer_email": customer_email or "customer@facepay.local",
            "customer_phone": _sanitize_phone(customer_phone),
        },
        "order_meta": order_meta,
        "order_note": "FacePay Simulated Wallet Top-Up (Cashfree Sandbox - No Real Money)",
    }

    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.post(f"{base_url}/orders", headers=headers, json=payload)
    except httpx.RequestError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Unable to reach Cashfree Sandbox gateway: {type(exc).__name__}",
        )

    data = resp.json() if resp.content else {}
    if resp.status_code >= 400:
        msg = data.get("message") or data.get("error_description") or "Cashfree Sandbox order creation rejected"
        raise HTTPException(status_code=502, detail=f"Cashfree Sandbox error: {msg}")

    if not data.get("payment_session_id"):
        raise HTTPException(status_code=502, detail="Cashfree Sandbox did not return a payment_session_id")
    return data


async def fetch_sandbox_order(order_id: str) -> Dict[str, Any]:
    """Verify authoritative order status from Cashfree SANDBOX API (GET /pg/orders/{order_id})."""
    headers = _sandbox_headers()
    base_url = settings.CASHFREE_BASE_URL.rstrip("/")
    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.get(f"{base_url}/orders/{order_id}", headers=headers)
    except httpx.RequestError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Unable to verify order on Cashfree Sandbox: {type(exc).__name__}",
        )

    data = resp.json() if resp.content else {}
    if resp.status_code >= 400:
        msg = data.get("message") or "Cashfree Sandbox verification failed"
        raise HTTPException(status_code=502, detail=f"Cashfree Sandbox verify error: {msg}")
    return data


async def fetch_sandbox_order_payments(order_id: str) -> List[Dict[str, Any]]:
    """Fetch individual payment attempts for an order (GET /pg/orders/{order_id}/payments)."""
    headers = _sandbox_headers()
    base_url = settings.CASHFREE_BASE_URL.rstrip("/")
    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.get(f"{base_url}/orders/{order_id}/payments", headers=headers)
    except httpx.RequestError:
        return []

    if resp.status_code >= 400 or not resp.content:
        return []
    parsed = resp.json()
    return parsed if isinstance(parsed, list) else []


def verify_webhook_signature(
    *,
    raw_body: bytes,
    timestamp: Optional[str],
    signature: Optional[str],
    secret_key: Optional[str] = None,
    max_age_seconds: Optional[int] = 600,
) -> bool:
    """
    Verify Cashfree PG Webhook HMAC-SHA256 signature:
    computed = Base64(HMAC_SHA256(secret_key, x-webhook-timestamp + raw_body))
    """
    assert_sandbox_only()
    secret = (
        secret_key
        or settings.CASHFREE_WEBHOOK_SECRET
        or settings.CASHFREE_SECRET_KEY
        or ""
    ).strip()
    if not secret or not timestamp or not signature or not raw_body:
        return False

    if max_age_seconds is not None:
        try:
            ts_num = float(timestamp.strip())
            # Cashfree x-webhook-timestamp is epoch milliseconds (13 digits) or seconds
            ts_sec = ts_num / 1000.0 if ts_num > 1e12 else ts_num
            if abs(time.time() - ts_sec) > max_age_seconds:
                return False
        except ValueError:
            return False

    signed_payload = timestamp.strip().encode("utf-8") + raw_body
    digest = hmac.new(secret.encode("utf-8"), signed_payload, hashlib.sha256).digest()
    expected = base64.b64encode(digest).decode("ascii")
    return hmac.compare_digest(expected, signature.strip())
