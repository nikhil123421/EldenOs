"""Execution request and response schemas.

The backend dispatches approved actions to the client and records the results
the client reports after performing device operations. It never schedules a
notification, creates a calendar event or sends a WhatsApp message itself.
"""

from __future__ import annotations

import json
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, Field, field_validator, model_validator

from app.models.enums import PlanStatus
from app.schemas.plan import ActionResponse

MAX_RESULT_BYTES = 20_000


class ActionResultRequest(BaseModel):
    status: Literal["succeeded", "failed"]
    result: dict[str, Any] | None = None
    error_message: str | None = Field(default=None, max_length=1000)

    @field_validator("result")
    @classmethod
    def result_is_json_object(
        cls, value: dict[str, Any] | None
    ) -> dict[str, Any] | None:
        if value is None:
            return None
        try:
            encoded = json.dumps(value)
        except (TypeError, ValueError) as exc:
            raise ValueError("result must be JSON-serializable") from exc
        if len(encoded.encode("utf-8")) > MAX_RESULT_BYTES:
            raise ValueError(f"result must be at most {MAX_RESULT_BYTES} bytes")
        return value

    @field_validator("error_message")
    @classmethod
    def clean_error_message(cls, value: str | None) -> str | None:
        if value is None:
            return None
        value = value.strip()
        return value or None

    @model_validator(mode="after")
    def validate_outcome(self) -> "ActionResultRequest":
        if self.status == "succeeded":
            if not self.result:
                raise ValueError("A successful result must include result data.")
            operation = self.result.get("operation")
            if not isinstance(operation, str) or not operation.strip():
                raise ValueError("A successful result must include an operation.")
            if self.error_message:
                raise ValueError(
                    "A successful result must not include an error message."
                )
        else:
            if not self.error_message:
                raise ValueError("A failed result must include an error message.")
        return self


class PlanExecutionResponse(BaseModel):
    plan_id: UUID
    status: PlanStatus
    actions: list[ActionResponse]
    message: str
