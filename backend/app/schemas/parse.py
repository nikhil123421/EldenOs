"""Request schema for the deterministic parser."""

from datetime import datetime

from pydantic import BaseModel, Field, field_validator


class ParseRequest(BaseModel):
    source_text: str = Field(min_length=1, max_length=4000)
    reference_datetime: datetime | None = Field(
        default=None,
        description=(
            "Optional reference time for deterministic parsing. "
            "Defaults to the current time in Asia/Kolkata."
        ),
    )

    @field_validator("source_text")
    @classmethod
    def source_text_not_blank(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("source_text must not be blank")
        return value
