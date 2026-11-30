"""EldenOS FastAPI application entry point."""

import logging

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes.health import router as system_router
from app.api.routes.parse import router as parse_router
from app.api.routes.plans import router as plans_router
from app.api.routes.transcription import router as transcription_router
from app.core.config import get_settings

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(name)s %(message)s",
)

settings = get_settings()

app = FastAPI(
    title=settings.app_name,
    version=settings.app_version,
    description=(
        "EldenOS backend: health, connectivity, instruction parsing and "
        "plan lifecycle."
    ),
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(system_router)
app.include_router(parse_router)
app.include_router(plans_router)
app.include_router(transcription_router)


@app.get("/", include_in_schema=False)
def root() -> dict[str, str]:
    return {"service": "eldenos-api", "docs": "/docs", "health": "/health"}
