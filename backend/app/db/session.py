"""Synchronous SQLAlchemy engine and connectivity check.

A synchronous engine keeps this foundation simple. Models and Alembic
migrations arrive in a later milestone.
"""

import logging

from sqlalchemy import create_engine, text
from sqlalchemy.engine import Engine
from sqlalchemy.exc import SQLAlchemyError

from app.core.config import get_settings

logger = logging.getLogger(__name__)

settings = get_settings()

engine: Engine = create_engine(
    settings.database_url,
    pool_pre_ping=True,
    pool_size=5,
    max_overflow=5,
    pool_recycle=1800,
    connect_args={"connect_timeout": settings.db_connect_timeout_seconds},
)


def check_database() -> bool:
    """Run a real ``SELECT 1`` and report whether PostgreSQL answered.

    Only the exception class is logged: connection strings can contain
    credentials and must never reach logs or API responses.
    """
    try:
        with engine.connect() as connection:
            connection.execute(text("SELECT 1"))
        return True
    except SQLAlchemyError as exc:
        logger.warning("Database connectivity check failed: %s", type(exc).__name__)
        return False
