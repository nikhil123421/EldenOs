"""Execution orchestration for confirmed plans.

The backend is a coordinator, not a device executor. It dispatches approved
actions to the client, records the results the client reports after performing
device operations, and aggregates the plan state. It never schedules a
notification, creates a calendar event or sends a WhatsApp message itself.
"""

from __future__ import annotations

import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Action, Plan
from app.models.enums import ActionStatus, PlanStatus
from app.schemas.execution import ActionResultRequest


class ExecutionError(Exception):
    """Base class for execution orchestration errors."""


class PlanNotFoundError(ExecutionError):
    """Raised when the plan does not exist."""


class ActionNotFoundError(ExecutionError):
    """Raised when the action does not belong to the plan."""


class ExecutionStateError(ExecutionError):
    """Raised when the plan or action is not in an executable state."""


class ResultConflictError(ExecutionError):
    """Raised when a different result was already recorded."""


_TERMINAL_PLAN_STATUSES = {
    PlanStatus.COMPLETED.value,
    PlanStatus.PARTIALLY_COMPLETED.value,
    PlanStatus.FAILED.value,
}

_PENDING_ACTION_STATUSES = {
    ActionStatus.APPROVED.value,
    ActionStatus.AWAITING_DEVICE_EXECUTION.value,
    ActionStatus.EXECUTING.value,
    ActionStatus.NEEDS_CLARIFICATION.value,
    ActionStatus.PENDING_CONFIRMATION.value,
}

_TERMINAL_ACTION_STATUSES = {
    ActionStatus.SUCCEEDED.value,
    ActionStatus.FAILED.value,
}


def _get_plan_for_update(db: Session, plan_id: uuid.UUID) -> Plan | None:
    """Load a plan, locking its row on PostgreSQL for the transaction."""
    statement = select(Plan).where(Plan.id == plan_id)
    bind = db.get_bind()
    if bind is not None and bind.dialect.name == "postgresql":
        statement = statement.with_for_update()
    return db.execute(statement).scalar_one_or_none()


def _aggregate_plan_status(plan: Plan) -> str:
    """Derive the plan status from its action statuses.

    A plan stays ``executing`` while any action is still pending. It becomes
    ``completed`` only when every action succeeded, ``failed`` when none
    succeeded, and ``partially_completed`` otherwise. ``skipped`` counts as not
    succeeded.
    """
    statuses = [action.status for action in plan.actions]

    if any(status in _PENDING_ACTION_STATUSES for status in statuses):
        return PlanStatus.EXECUTING.value

    total = len(statuses)
    succeeded = sum(
        1 for status in statuses if status == ActionStatus.SUCCEEDED.value
    )

    if total > 0 and succeeded == total:
        return PlanStatus.COMPLETED.value
    if succeeded == 0:
        return PlanStatus.FAILED.value
    return PlanStatus.PARTIALLY_COMPLETED.value


def _same_result(action: Action, payload: ActionResultRequest) -> bool:
    return (
        action.status == payload.status
        and action.result == payload.result
        and action.error_message == payload.error_message
    )


def start_execution(db: Session, plan_id: uuid.UUID) -> tuple[Plan, str]:
    """Dispatch approved actions to the client.

    Repeated calls are safe: an executing plan returns its existing jobs, and a
    terminal plan returns its final state without re-executing anything.
    """
    plan = _get_plan_for_update(db, plan_id)
    if plan is None:
        raise PlanNotFoundError("Plan not found.")

    if plan.status == PlanStatus.EXECUTING.value:
        return plan, "Execution is already in progress."

    if plan.status in _TERMINAL_PLAN_STATUSES:
        return plan, "Plan execution has already finished."

    if plan.status != PlanStatus.CONFIRMED.value:
        raise ExecutionStateError(
            "Plan must be confirmed before execution can start."
        )

    approved = [
        action
        for action in plan.actions
        if action.status == ActionStatus.APPROVED.value
    ]
    if not approved:
        raise ExecutionStateError("Plan has no approved actions to execute.")

    for action in approved:
        action.status = ActionStatus.AWAITING_DEVICE_EXECUTION.value
    plan.status = PlanStatus.EXECUTING.value

    try:
        db.commit()
    except Exception:
        db.rollback()
        raise

    db.refresh(plan)
    return plan, "Execution started. Actions are awaiting device execution."


def record_action_result(
    db: Session,
    plan_id: uuid.UUID,
    action_id: uuid.UUID,
    payload: ActionResultRequest,
) -> tuple[Plan, str]:
    """Record a device execution result and re-aggregate the plan.

    Identical repeated submissions are idempotent. A conflicting submission for
    an already terminal action is rejected.
    """
    plan = _get_plan_for_update(db, plan_id)
    if plan is None:
        raise PlanNotFoundError("Plan not found.")

    action = next(
        (candidate for candidate in plan.actions if candidate.id == action_id),
        None,
    )
    if action is None:
        raise ActionNotFoundError("Action not found in this plan.")

    if action.status in _TERMINAL_ACTION_STATUSES:
        if _same_result(action, payload):
            return plan, "Result already recorded."
        raise ResultConflictError(
            "A different result has already been recorded for this action."
        )

    if plan.status != PlanStatus.EXECUTING.value:
        raise ExecutionStateError(
            "Plan is not executing. Start execution before recording results."
        )

    if action.status not in {
        ActionStatus.AWAITING_DEVICE_EXECUTION.value,
        ActionStatus.EXECUTING.value,
    }:
        raise ExecutionStateError(
            f"Action cannot accept a result from status '{action.status}'."
        )

    action.status = payload.status
    action.result = payload.result
    action.error_message = payload.error_message
    plan.status = _aggregate_plan_status(plan)

    try:
        db.commit()
    except Exception:
        db.rollback()
        raise

    db.refresh(plan)
    return plan, "Action result recorded."
