"""Plan creation, retrieval and confirmation transitions."""

from __future__ import annotations

import uuid

from sqlalchemy.orm import Session

from app.models import Action, Plan
from app.models.enums import ActionStatus, PlanStatus
from app.schemas.plan import PlanCreate


class PlanStateError(Exception):
    """Raised when a plan cannot move to the requested lifecycle state."""


def create_plan(db: Session, data: PlanCreate) -> Plan:
    """Persist a plan and its actions in one transaction.

    A plan needs clarification when it carries clarification questions or any
    action is missing required fields. Otherwise it is ready for confirmation.
    """
    needs_clarification = bool(data.clarifications)
    actions: list[Action] = []

    for position, action_data in enumerate(data.actions):
        missing_fields = list(action_data.missing_fields)
        action_status = (
            ActionStatus.NEEDS_CLARIFICATION
            if missing_fields
            else ActionStatus.PENDING_CONFIRMATION
        )
        if missing_fields:
            needs_clarification = True

        actions.append(
            Action(
                position=position,
                action_type=action_data.action_type.value,
                title=action_data.title,
                payload=action_data.payload,
                missing_fields=missing_fields,
                status=action_status.value,
            )
        )

    plan = Plan(
        source_text=data.source_text,
        summary=data.summary,
        status=(
            PlanStatus.NEEDS_CLARIFICATION
            if needs_clarification
            else PlanStatus.PENDING_CONFIRMATION
        ).value,
        clarifications=list(data.clarifications),
        actions=actions,
    )

    try:
        db.add(plan)
        db.commit()
    except Exception:
        db.rollback()
        raise

    db.refresh(plan)
    return plan


def get_plan(db: Session, plan_id: uuid.UUID) -> Plan | None:
    """Return a plan with its actions, or ``None`` when it does not exist."""
    return db.get(Plan, plan_id)


def confirm_plan(db: Session, plan: Plan) -> tuple[Plan, bool]:
    """Record explicit confirmation without executing anything.

    Returns ``(plan, changed)``. ``changed`` is ``False`` when the plan was
    already confirmed, which makes repeated confirmation idempotent.
    """
    if plan.status == PlanStatus.CONFIRMED.value:
        return plan, False

    if plan.status == PlanStatus.NEEDS_CLARIFICATION.value:
        raise PlanStateError(
            "Plan requires clarification before it can be confirmed."
        )

    if plan.status != PlanStatus.PENDING_CONFIRMATION.value:
        raise PlanStateError(
            f"Plan cannot be confirmed from status '{plan.status}'."
        )

    if any(
        action.status == ActionStatus.NEEDS_CLARIFICATION.value
        for action in plan.actions
    ):
        raise PlanStateError("Plan has actions that still require clarification.")

    eligible = [
        action
        for action in plan.actions
        if action.status == ActionStatus.PENDING_CONFIRMATION.value
    ]
    if not eligible:
        raise PlanStateError("Plan has no actions eligible for confirmation.")

    for action in eligible:
        action.status = ActionStatus.APPROVED.value
    plan.status = PlanStatus.CONFIRMED.value

    try:
        db.commit()
    except Exception:
        db.rollback()
        raise

    db.refresh(plan)
    return plan, True
