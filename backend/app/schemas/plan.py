"""Pydantic contracts for plans and actions.

These schemas are the stable boundary between the API, the future deterministic
parser and any optional LLM planner. They are provider-agnostic.
"""

from __future__ import annotations

import json
from datetime import datetime
from typing import Any
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.models.enums import ActionStatus, ActionType, PlanStatus

MAX_PAYLOAD_BYTES = 20_000


class ActionCreate(BaseModel):
    action_type: ActionType
    title: str = Field(min_length=1, max_length=255)
    payload: dict[str, Any] = Field(default_factory=dict)
    missing_fields: list[str] = Field(default_factory=list, max_length=20)

    @field_validator("title")
    @classmethod
    def title_not_blank(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("title must not be blank")
        return value

    @field_validator("payload")
    @classmethod
    def payload_is_json_object(cls, value: dict[str, Any]) -> dict[str, Any]:
        try:
            encoded = json.dumps(value)
        except (TypeError, ValueError) as exc:
            raise ValueError("payload must be JSON-serializable") from exc
        if len(encoded.encode("utf-8")) > MAX_PAYLOAD_BYTES:
            raise ValueError(f"payload must be at most {MAX_PAYLOAD_BYTES} bytes")
        return value

    @field_validator("missing_fields")
    @classmethod
    def clean_missing_fields(cls, value: list[str]) -> list[str]:
        cleaned: list[str] = []
        for field in value:
            field = field.strip()
            if not field:
                raise ValueError("missing_fields entries must not be blank")
            if len(field) > 100:
                raise ValueError(
                    "missing_fields entries must be at most 100 characters"
                )
            cleaned.append(field)
        return cleaned


class PlanCreate(BaseModel):
    source_text: str = Field(min_length=1, max_length=4000)
    summary: str = Field(min_length=1, max_length=1000)
    actions: list[ActionCreate] = Field(min_length=1, max_length=20)
    clarifications: list[str] = Field(default_factory=list, max_length=20)

    @field_validator("source_text", "summary")
    @classmethod
    def text_not_blank(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("must not be blank")
        return value

    @field_validator("clarifications")
    @classmethod
    def clean_clarifications(cls, value: list[str]) -> list[str]:
        cleaned: list[str] = []
        for question in value:
            question = question.strip()
            if not question:
                raise ValueError("clarifications entries must not be blank")
            if len(question) > 500:
                raise ValueError(
                    "clarifications entries must be at most 500 characters"
                )
            cleaned.append(question)
        return cleaned


class ActionResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    plan_id: UUID
    position: int
    action_type: ActionType
    title: str
    payload: dict[str, Any]
    missing_fields: list[str]
    status: ActionStatus
    result: dict[str, Any] | None
    error_message: str | None
    created_at: datetime
    updated_at: datetime


class PlanResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    source_text: str
    summary: str
    status: PlanStatus
    clarifications: list[str]
    actions: list[ActionResponse]
    created_at: datetime
    updated_at: datetime


class PlanConfirmResponse(BaseModel):
    plan: PlanResponse
    message: str


class ActionUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=255)
    payload: dict[str, Any] | None = None

    @field_validator("title")
    @classmethod
    def update_title_not_blank(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("title must not be blank")
        return cleaned

    @field_validator("payload")
    @classmethod
    def update_payload_is_json_object(
        cls, value: dict[str, Any] | None
    ) -> dict[str, Any] | None:
        if value is None:
            return None
        try:
            encoded = json.dumps(value)
        except (TypeError, ValueError) as exc:
            raise ValueError("payload must be JSON-serializable") from exc
        if len(encoded.encode("utf-8")) > MAX_PAYLOAD_BYTES:
            raise ValueError(f"payload must be at most {MAX_PAYLOAD_BYTES} bytes")
        return value
