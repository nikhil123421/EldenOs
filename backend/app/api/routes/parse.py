"""Deterministic instruction parsing endpoint.

The endpoint returns a draft ``PlanCreate`` and never persists or executes
anything. The draft can be posted directly to ``POST /api/v1/plans``.
"""

from fastapi import APIRouter, HTTPException, status

from app.schemas.parse import ParseRequest
from app.schemas.plan import PlanCreate
from app.services import parser

router = APIRouter(tags=["parse"])


@router.post("/api/v1/parse", response_model=PlanCreate)
def parse_instruction(payload: ParseRequest) -> PlanCreate:
    try:
        return parser.parse_instruction(
            payload.source_text,
            reference=payload.reference_datetime,
        )
    except parser.ParseError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=str(exc),
        ) from exc
