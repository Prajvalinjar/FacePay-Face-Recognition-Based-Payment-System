import hashlib
import hmac
import secrets
from datetime import datetime, timedelta, timezone
from typing import Optional, Tuple
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.config import settings
from backend.app.db.models.payment import PaymentSession


def ensure_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt


def compute_customer_approval_proof(payment: PaymentSession) -> str:
    """
    Bind the customer's single-use approval token cryptographically to:
    - exact payment session ID,
    - matched customer user ID,
    - destination merchant & store ID,
    - exact immutable amount in paise,
    - exact token & session UTC expiry timestamps,
    - single-use server-side capture_auth_token seed.
    """
    seed = payment.capture_auth_token or ""
    cust = payment.customer_user_id or ""
    token_exp_ts = (
        int(ensure_utc(payment.auth_token_expires_at).replace(microsecond=0).timestamp())
        if payment.auth_token_expires_at
        else 0
    )
    sess_exp_ts = int(ensure_utc(payment.expires_at).replace(microsecond=0).timestamp())
    payload = (
        f"cust-approve:{payment.id}:{cust}:{payment.merchant_user_id}:"
        f"{payment.store_id}:{payment.amount_paise}:{token_exp_ts}:{sess_exp_ts}:{seed}"
    )
    return hmac.new(
        settings.SECRET_KEY.encode("utf-8"),
        payload.encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()


async def ensure_customer_approval_challenge(
    payment: PaymentSession,
    db: AsyncSession,
    *,
    rotate: bool = False,
) -> Tuple[str, datetime]:
    """
    Ensure an unexpired single-use approval seed exists for the matched customer
    and return the HMAC-bound proof. Never exposed to merchant endpoints.
    """
    now = datetime.now(timezone.utc)
    sess_exp = ensure_utc(payment.expires_at)
    cur_exp: Optional[datetime] = ensure_utc(payment.auth_token_expires_at) if payment.auth_token_expires_at else None

    needs_new = (
        rotate
        or not payment.capture_auth_token
        or not cur_exp
        or cur_exp <= now
    )
    if needs_new:
        payment.capture_auth_token = secrets.token_urlsafe(32)
        challenge_exp = min(sess_exp, now + timedelta(seconds=180))
        payment.auth_token_expires_at = challenge_exp
        payment.updated_at = now
        await db.commit()
        await db.refresh(payment)
        cur_exp = ensure_utc(payment.auth_token_expires_at)

    assert cur_exp is not None
    return compute_customer_approval_proof(payment), cur_exp


EXPRESS_CHALLENGE_TYPES = ("HEAD_NOD", "HEAD_TURN", "HEAD_TILT")

EXPRESS_CHALLENGE_PROMPTS = {
    "HEAD_NOD": "Nod your head gently down once to confirm this payment",
    "HEAD_TURN": "Slowly turn your head slightly to the side to confirm this payment",
    "HEAD_TILT": "Tilt your head slightly sideward once to confirm this payment",
}


def express_challenge_prompt(challenge_type: Optional[str]) -> Optional[str]:
    if not challenge_type:
        return None
    return EXPRESS_CHALLENGE_PROMPTS.get(
        challenge_type,
        "Complete the contactless head gesture shown above to confirm payment",
    )


def compute_express_challenge_proof(payment: PaymentSession) -> str:
    """
    Bind a FacePay Express contactless challenge cryptographically to:
    - exact payment session ID,
    - matched customer user ID,
    - destination merchant & store ID,
    - exact immutable amount in paise,
    - exact server-assigned gesture type,
    - exact challenge & session expiry UTC seconds,
    - single-use express challenge seed stored in payment.express_challenge_nonce.
    """
    seed = payment.express_challenge_nonce or ""
    cust = payment.customer_user_id or ""
    gesture = payment.express_challenge_type or ""
    ch_exp_ts = (
        int(ensure_utc(payment.express_challenge_expires_at).replace(microsecond=0).timestamp())
        if payment.express_challenge_expires_at
        else 0
    )
    sess_exp_ts = int(ensure_utc(payment.expires_at).replace(microsecond=0).timestamp())
    payload = (
        f"express-consent:{payment.id}:{cust}:{payment.merchant_user_id}:"
        f"{payment.store_id}:{payment.amount_paise}:{gesture}:{ch_exp_ts}:{sess_exp_ts}:{seed}"
    )
    return hmac.new(
        settings.SECRET_KEY.encode("utf-8"),
        payload.encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()
