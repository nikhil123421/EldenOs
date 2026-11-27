"""Health and connectivity endpoints.

Both endpoints perform a real database round-trip. Nothing is hardcoded.
"""

from fastapi import APIRouter
from fastapi.responses import JSONResponse

from app.core.config import get_settings
from app.db.session import check_database

router = APIRouter(tags=["system"])
settings = get_settings()


@router.get("/health")
def health() -> JSONResponse:
    """Liveness + database readiness probe used by Docker and operators."""
    if not check_database():
        return JSONResponse(
            status_code=503,
            content={"status": "degraded", "db": "unavailable"},
        )
    return JSONResponse(status_code=200, content={"status": "ok", "db": "ok"})


@router.get("/api/v1/ping")
def ping() -> JSONResponse:
    """Small frontend-friendly payload describing backend + database state."""
    db_ok = check_database()
    return JSONResponse(
        status_code=200,
        content={
            "service": "eldenos-api",
            "version": settings.app_version,
            "status": "ok" if db_ok else "degraded",
            "db": "ok" if db_ok else "unavailable",
        },
    )
