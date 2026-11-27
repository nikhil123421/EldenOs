"""Plan lifecycle endpoints.

Confirmation records the user's decision only. No reminder, calendar or
WhatsApp action is executed in this milestone.
"""

from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.models import Plan
from app.schemas.plan import PlanConfirmResponse, PlanCreate, PlanResponse
from app.services import plan_service
from app.services.plan_service import PlanStateError

router = APIRouter(prefix="/api/v1/plans", tags=["plans"])


@router.post("", response_model=PlanResponse, status_code=status.HTTP_201_CREATED)
def create_plan(payload: PlanCreate, db: Session = Depends(get_db)) -> Plan:
    return plan_service.create_plan(db, payload)


@router.get("/{plan_id}", response_model=PlanResponse)
def get_plan(plan_id: UUID, db: Session = Depends(get_db)) -> Plan:
    plan = plan_service.get_plan(db, plan_id)
    if plan is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Plan not found.",
        )
    return plan


@router.post("/{plan_id}/confirm", response_model=PlanConfirmResponse)
def confirm_plan(
    plan_id: UUID,
    db: Session = Depends(get_db),
) -> PlanConfirmResponse:
    plan = plan_service.get_plan(db, plan_id)
    if plan is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Plan not found.",
        )

    try:
        plan, changed = plan_service.confirm_plan(db, plan)
    except PlanStateError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=str(exc),
        ) from exc

    message = (
        "Plan confirmed. Actions are approved and awaiting execution."
        if changed
        else "Plan is already confirmed and awaiting execution."
    )
    return PlanConfirmResponse(
        plan=PlanResponse.model_validate(plan),
        message=message,
    )
