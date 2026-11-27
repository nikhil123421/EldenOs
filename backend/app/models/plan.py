"""Plan ORM model."""

from __future__ import annotations

import uuid
from typing import TYPE_CHECKING, Any

from sqlalchemy import JSON, String, Text, Uuid
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base
from app.models.enums import PlanStatus
from app.models.mixins import TimestampMixin

if TYPE_CHECKING:
    from app.models.action import Action


class Plan(TimestampMixin, Base):
    """One user instruction and the actions proposed for it."""

    __tablename__ = "plans"

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    source_text: Mapped[str] = mapped_column(Text, nullable=False)
    summary: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
        default=PlanStatus.PENDING_CONFIRMATION.value,
        index=True,
    )
    clarifications: Mapped[list[Any]] = mapped_column(
        JSON,
        nullable=False,
        default=list,
    )

    actions: Mapped[list["Action"]] = relationship(
        back_populates="plan",
        cascade="all, delete-orphan",
        order_by="Action.position",
        lazy="selectin",
    )
