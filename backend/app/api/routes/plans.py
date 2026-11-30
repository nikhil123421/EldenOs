"""Plan lifecycle and execution endpoints.

Confirmation records the user's decision. Execution dispatches approved actions
to the client; the backend does not perform device operations itself.
"""

from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.models import Plan
from app.schemas.execution import ActionResultRequest, PlanExecutionResponse
from app.schemas.plan import (
    ActionResponse,
    ActionUpdate,
    PlanConfirmResponse,
    PlanCreate,
    PlanResponse,
)
from app.services import executor, plan_service
from app.services.plan_service import PlanStateError

router = APIRouter(prefix="/api/v1/plans", tags=["plans"])


@router.get("", response_model=list[PlanResponse])
def list_plans(
    limit: int = Query(default=50, ge=1, le=50),
    db: Session = Depends(get_db),
) -> list[Plan]:
    return plan_service.list_plans(db, limit=limit)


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


@router.post("/{plan_id}/execute", response_model=PlanExecutionResponse)
def execute_plan(
    plan_id: UUID,
    db: Session = Depends(get_db),
) -> PlanExecutionResponse:
    try:
        plan, message = executor.start_execution(db, plan_id)
    except executor.PlanNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc
    except executor.ExecutionStateError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=str(exc),
        ) from exc

    return PlanExecutionResponse(
        plan_id=plan.id,
        status=plan.status,
        actions=[ActionResponse.model_validate(action) for action in plan.actions],
        message=message,
    )


@router.post(
    "/{plan_id}/actions/{action_id}/result",
    response_model=PlanExecutionResponse,
)
def record_action_result(
    plan_id: UUID,
    action_id: UUID,
    payload: ActionResultRequest,
    db: Session = Depends(get_db),
) -> PlanExecutionResponse:
    try:
        plan, message = executor.record_action_result(
            db,
            plan_id,
            action_id,
            payload,
        )
    except executor.PlanNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc
    except executor.ActionNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc
    except executor.ResultConflictError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=str(exc),
        ) from exc
    except executor.ExecutionStateError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=str(exc),
        ) from exc

    return PlanExecutionResponse(
        plan_id=plan.id,
        status=plan.status,
        actions=[ActionResponse.model_validate(action) for action in plan.actions],
        message=message,
    )


@router.patch("/{plan_id}/actions/{action_id}", response_model=PlanResponse)
def update_plan_action(
    plan_id: UUID,
    action_id: UUID,
    payload: ActionUpdate,
    db: Session = Depends(get_db),
) -> Plan:
    plan = plan_service.get_plan(db, plan_id)
    if plan is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Plan not found.",
        )
    try:
        return plan_service.update_action(db, plan, action_id, payload)
    except KeyError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc


@router.delete("/{plan_id}/actions/{action_id}", response_model=PlanResponse)
def delete_plan_action(
    plan_id: UUID,
    action_id: UUID,
    db: Session = Depends(get_db),
) -> Plan:
    plan = plan_service.get_plan(db, plan_id)
    if plan is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Plan not found.",
        )
    try:
        return plan_service.delete_action(db, plan, action_id)
    except KeyError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc
