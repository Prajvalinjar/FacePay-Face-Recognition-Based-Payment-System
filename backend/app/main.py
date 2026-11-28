import logging
import traceback
import uuid
from contextlib import asynccontextmanager
from fastapi import FastAPI, Request, HTTPException
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text

logger = logging.getLogger("facepay.api")
from backend.app.core.config import (
    DEFAULT_DEV_BIOMETRIC_KEY,
    DEFAULT_DEV_SECRET_KEY,
    settings,
)
from backend.app.api.v1.router import api_router
from backend.app.db.bootstrap_admin import bootstrap_initial_admin_if_configured
from backend.app.db.session import AsyncSessionLocal
from backend.app.ml.adapter import ml_adapter


@asynccontextmanager
async def lifespan(app: FastAPI):
    try:
        await bootstrap_initial_admin_if_configured()
    except Exception as exc:
        logger.warning("Startup admin bootstrap skipped: %s", exc)
    # Verify biometric ML models at startup and warm up inference graphs
    scrfd_ok = ml_adapter.detector.is_available()
    arcface_ok = ml_adapter.recognizer.is_available()
    pad_ok = ml_adapter.pad.is_available()
    if scrfd_ok and arcface_ok and pad_ok:
        ml_adapter.warm_up()
    if settings.ENV == "production":
        if settings.SECRET_KEY == DEFAULT_DEV_SECRET_KEY or len(settings.SECRET_KEY) < 32:
            print("[FACEPAY-SECURITY-WARNING] Production mode active without strong SECRET_KEY (>=32 chars).")
        if settings.BIOMETRIC_ENCRYPTION_KEY == DEFAULT_DEV_BIOMETRIC_KEY or len(settings.BIOMETRIC_ENCRYPTION_KEY) < 32:
            print("[FACEPAY-SECURITY-WARNING] Production mode active without unique BIOMETRIC_ENCRYPTION_KEY.")
        if settings.AUTOMATIC_WALLET_SETTLEMENT_ENABLED:
            print("[FACEPAY-SECURITY-WARNING] AUTOMATIC_WALLET_SETTLEMENT_ENABLED=true is active; explicit PIN confirmation bypasses recommended guard.")
    print(
        f"[FACEPAY-STARTUP] env={settings.ENV} scrfd={scrfd_ok} arcface={arcface_ok} "
        f"minifasnet_pad={pad_ok} demo_mode={settings.FACEPAY_DEMO_MODE} "
        f"real_money={settings.REAL_MONEY_PAYMENTS_ENABLED} "
        f"auto_settlement={settings.AUTOMATIC_WALLET_SETTLEMENT_ENABLED}"
    )
    yield


app = FastAPI(
    title=settings.PROJECT_NAME,
    version=settings.VERSION,
    description="FacePay - Facial Recognition Biometric Identification and Payment Backend",
    lifespan=lifespan,
)

# CORS middleware (configured from ALLOWED_ORIGINS / ALLOWED_ORIGIN_REGEX env vars)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.ALLOWED_ORIGINS,
    allow_origin_regex=settings.ALLOWED_ORIGIN_REGEX,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "Authorization", "X-Requested-With", "X-Request-ID"],
    expose_headers=["X-Request-ID"],
)


@app.middleware("http")
async def security_headers_middleware(request: Request, call_next):
    request_id = request.headers.get("x-request-id") or f"req-{uuid.uuid4().hex[:12]}"
    request.state.request_id = request_id
    response = await call_next(request)
    response.headers["X-Request-ID"] = request_id
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "no-referrer"
    if settings.ENV == "production":
        response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
    return response


# Standard error handler ensuring {"code", "message", "request_id"} response format
@app.exception_handler(HTTPException)
async def custom_http_exception_handler(request: Request, exc: HTTPException):
    request_id = getattr(request.state, "request_id", None) or request.headers.get("x-request-id") or f"req-{uuid.uuid4().hex[:12]}"
    code = None
    if isinstance(exc.detail, dict):
        msg = exc.detail.get("message") or "Request failed"
        code = exc.detail.get("code")
    elif isinstance(exc.detail, str):
        msg = exc.detail
    else:
        msg = "Request failed"

    if exc.status_code >= 500:
        logger.error(
            "HTTPException %s [request_id=%s] %s %s code=%s message=%s",
            exc.status_code,
            request_id,
            request.method,
            request.url.path,
            code,
            msg,
        )
    elif exc.status_code >= 400:
        logger.warning(
            "HTTPException %s [request_id=%s] %s %s code=%s message=%s",
            exc.status_code,
            request_id,
            request.method,
            request.url.path,
            code,
            msg,
        )

    headers = dict(getattr(exc, "headers", None) or {})
    headers["X-Request-ID"] = request_id
    payload = {"message": msg, "request_id": request_id}
    if code:
        payload["code"] = code
    return JSONResponse(
        status_code=exc.status_code,
        content=payload,
        headers=headers,
    )


@app.exception_handler(Exception)
async def general_exception_handler(request: Request, exc: Exception):
    request_id = getattr(request.state, "request_id", None) or request.headers.get("x-request-id") or f"req-{uuid.uuid4().hex[:12]}"
    logger.error(
        "Unhandled exception [request_id=%s] %s %s\n%s",
        request_id,
        request.method,
        request.url.path,
        traceback.format_exc(),
    )
    detail = "Internal server error" if settings.ENV == "production" else f"Internal server error: {str(exc)}"
    return JSONResponse(
        status_code=500,
        content={"code": "INTERNAL_SERVER_ERROR", "message": detail, "request_id": request_id},
        headers={"X-Request-ID": request_id},
    )


# Mount endpoints at root (for direct path calls like /auth/login)
app.include_router(api_router)
# Also mount at /api/v1 (for versioned REST clients)
app.include_router(api_router, prefix="/api/v1")


@app.get("/health")
async def health_check():
    return {
        "status": "healthy",
        "service": "FacePay Biometric Payment Engine",
        "version": settings.VERSION,
        "env": settings.ENV,
    }


@app.get("/health/ready")
async def readiness_check():
    db_ok = False
    try:
        async with AsyncSessionLocal() as db:
            await db.execute(text("SELECT 1"))
            db_ok = True
    except Exception:
        db_ok = False

    models = {
        "scrfd_detector": ml_adapter.detector.is_available(),
        "arcface_recognizer": ml_adapter.recognizer.is_available(),
        "minifasnet_v2": ml_adapter.pad.model_v2 is not None,
        "minifasnet_v1se": ml_adapter.pad.model_v1se is not None,
        "pad_ensemble_ready": ml_adapter.pad.is_available(),
    }
    ready = db_ok and models["scrfd_detector"] and models["arcface_recognizer"] and models["pad_ensemble_ready"]
    payload = {
        "status": "ready" if ready else "degraded",
        "database": "connected" if db_ok else "unreachable",
        "models": models,
        "security_flags": {
            "automatic_wallet_settlement_enabled": settings.AUTOMATIC_WALLET_SETTLEMENT_ENABLED,
            "remote_auto_activate_eligibility": settings.REMOTE_AUTO_ACTIVATE_ELIGIBILITY,
            "demo_auto_activate_template": settings.is_demo_template_auto_activation_enabled(),
            "cookie_secure": settings.COOKIE_SECURE,
        },
        "version": settings.VERSION,
    }
    return JSONResponse(status_code=200 if ready else 503, content=payload)


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("backend.app.main:app", host="0.0.0.0", port=8000, reload=True)
