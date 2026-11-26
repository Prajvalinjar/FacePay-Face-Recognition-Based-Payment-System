from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.config import settings
from backend.app.db.session import get_db
from backend.app.ml.adapter import ml_adapter

router = APIRouter(tags=["Health"])


@router.get("/api/v1/health")
@router.get("/api/health")
async def api_health_check(db: AsyncSession = Depends(get_db)):
    """Safe service and database health probe exposing no credentials or internal configuration."""
    db_ok = False
    try:
        await db.execute(text("SELECT 1"))
        db_ok = True
    except Exception:
        db_ok = False

    scrfd_ok = ml_adapter.detector.is_available()
    arcface_ok = ml_adapter.recognizer.is_available()
    pad_ok = ml_adapter.pad.is_available()
    models_ok = scrfd_ok and arcface_ok and pad_ok

    if not db_ok:
        raise HTTPException(
            status_code=503,
            detail="Database health check failed.",
        )

    return {
        "status": "ok" if models_ok else "degraded",
        "service": "facepay-api",
        "version": settings.VERSION,
        "environment": settings.ENV,
        "database": "connected",
        "models": {
            "scrfd": scrfd_ok,
            "arcface": arcface_ok,
            "minifasnet_pad": pad_ok,
        },
        "demo_mode": settings.FACEPAY_DEMO_MODE,
        "real_money_payments_enabled": settings.REAL_MONEY_PAYMENTS_ENABLED,
        "automatic_wallet_settlement_enabled": settings.AUTOMATIC_WALLET_SETTLEMENT_ENABLED,
    }
