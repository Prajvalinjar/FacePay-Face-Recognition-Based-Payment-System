from fastapi import APIRouter
from backend.app.api.v1.endpoints.auth import router as auth_router
from backend.app.api.v1.endpoints.enrollment import router as enrollment_router
from backend.app.api.v1.endpoints.identification import router as identification_router
from backend.app.api.v1.endpoints.wallet import router as wallet_router
from backend.app.api.v1.endpoints.merchant import router as merchant_router
from backend.app.api.v1.endpoints.records import router as records_router
from backend.app.api.v1.endpoints.dashboard import router as dashboard_router
from backend.app.api.v1.endpoints.registration import router as registration_router
from backend.app.api.v1.endpoints.agent import router as agent_router
from backend.app.api.v1.endpoints.admin import router as admin_router
from backend.app.api.v1.endpoints.events import router as events_router
from backend.app.api.v1.endpoints.cashfree import router as cashfree_router
from backend.app.api.v1.endpoints.gateway import router as gateway_router
from backend.app.api.v1.endpoints.health import router as health_router

api_router = APIRouter()

api_router.include_router(health_router)

api_router.include_router(auth_router)
api_router.include_router(enrollment_router)
api_router.include_router(identification_router)
api_router.include_router(wallet_router)
api_router.include_router(gateway_router)
api_router.include_router(cashfree_router)
api_router.include_router(merchant_router)
api_router.include_router(records_router)
api_router.include_router(dashboard_router)
api_router.include_router(registration_router)
api_router.include_router(agent_router)
api_router.include_router(admin_router)
api_router.include_router(events_router)
