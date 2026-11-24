import asyncio
from fastapi import APIRouter
from fastapi.responses import StreamingResponse
from backend.app.core.events import event_bus

router = APIRouter(tags=["Live Telemetry & Events"])

@router.get("/events")
async def event_stream():
    """Server-Sent Events endpoint for real-time wallet, payment, and kiosk synchronization."""
    async def event_generator():
        q = event_bus.subscribe()
        try:
            # Yield initial connection heartbeat
            yield f"event: connected\ndata: {{\"status\": \"connected\"}}\n\n"
            while True:
                try:
                    payload = await asyncio.wait_for(q.get(), timeout=25.0)
                    yield f"event: message\ndata: {payload}\n\n"
                except asyncio.TimeoutError:
                    # Keep-alive comment
                    yield ": ping\n\n"
        finally:
            event_bus.unsubscribe(q)

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        }
    )
