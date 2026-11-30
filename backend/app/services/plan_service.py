"""Plan creation, retrieval and confirmation transitions."""

from __future__ import annotations

import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Action, Plan
from app.models.enums import ActionStatus, ActionType, PlanStatus
from app.schemas.plan import ActionUpdate, PlanCreate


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


def list_plans(db: Session, limit: int = 50) -> list[Plan]:
    """Return recent plans ordered newest-first."""
    bounded = max(1, min(limit, 50))
    statement = select(Plan).order_by(Plan.created_at.desc()).limit(bounded)
    return list(db.execute(statement).scalars().all())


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


def _compute_missing_fields(action_type: str, payload: dict) -> list[str]:
    missing: list[str] = []
    if action_type == ActionType.REMINDER.value:
        if not str(payload.get("description") or "").strip():
            missing.append("description")
        if not str(payload.get("date") or "").strip():
            missing.append("date")
        if not str(payload.get("time") or "").strip():
            missing.append("time")
    elif action_type == ActionType.CALENDAR_EVENT.value:
        if not str(payload.get("title") or "").strip():
            missing.append("title")
        if not str(payload.get("date") or "").strip():
            missing.append("date")
        if not str(payload.get("time") or "").strip():
            missing.append("time")
    elif action_type == ActionType.WHATSAPP_MESSAGE.value:
        if not str(payload.get("recipient_name") or "").strip():
            missing.append("recipient_name")
        if not str(payload.get("message_body") or "").strip():
            missing.append("message_body")
    return missing


def _derive_plan_status(plan: Plan) -> str:
    if not plan.actions:
        return PlanStatus.CANCELLED.value

    statuses = [a.status for a in plan.actions]
    if any(s == ActionStatus.NEEDS_CLARIFICATION.value for s in statuses):
        return PlanStatus.NEEDS_CLARIFICATION.value
    if all(s == ActionStatus.PENDING_CONFIRMATION.value for s in statuses):
        return PlanStatus.PENDING_CONFIRMATION.value
    if all(s == ActionStatus.APPROVED.value for s in statuses):
        return PlanStatus.CONFIRMED.value
    if any(
        s in {ActionStatus.APPROVED.value, ActionStatus.AWAITING_DEVICE_EXECUTION.value, ActionStatus.EXECUTING.value}
        for s in statuses
    ):
        return PlanStatus.EXECUTING.value

    succeeded = sum(1 for s in statuses if s == ActionStatus.SUCCEEDED.value)
    if succeeded == len(statuses):
        return PlanStatus.COMPLETED.value
    if succeeded == 0:
        return PlanStatus.FAILED.value
    return PlanStatus.PARTIALLY_COMPLETED.value


def update_action(
    db: Session,
    plan: Plan,
    action_id: uuid.UUID,
    data: ActionUpdate,
) -> Plan:
    """Edit an action's title/payload and recompute missing fields & statuses."""
    target = next((a for a in plan.actions if a.id == action_id), None)
    if target is None:
        raise KeyError("Action not found.")

    if data.payload is not None:
        merged = dict(target.payload or {})
        merged.update(data.payload)
        target.payload = merged

    if data.title is not None:
        target.title = data.title
    elif data.payload is not None:
        if target.action_type == ActionType.REMINDER.value and str(target.payload.get("description") or "").strip():
            target.title = str(target.payload["description"]).strip()[:255]
        elif target.action_type == ActionType.CALENDAR_EVENT.value and str(target.payload.get("title") or "").strip():
            target.title = str(target.payload["title"]).strip()[:255]
        elif target.action_type == ActionType.WHATSAPP_MESSAGE.value and str(target.payload.get("recipient_name") or "").strip():
            target.title = f"Message {str(target.payload['recipient_name']).strip()}"[:255]

    missing = _compute_missing_fields(target.action_type, target.payload or {})
    target.missing_fields = missing
    target.error_message = None
    target.result = None

    if missing:
        target.status = ActionStatus.NEEDS_CLARIFICATION.value
    elif plan.status in {
        PlanStatus.CONFIRMED.value,
        PlanStatus.EXECUTING.value,
        PlanStatus.COMPLETED.value,
        PlanStatus.PARTIALLY_COMPLETED.value,
        PlanStatus.FAILED.value,
    }:
        target.status = ActionStatus.AWAITING_DEVICE_EXECUTION.value
    else:
        target.status = ActionStatus.PENDING_CONFIRMATION.value

    if not any(a.missing_fields for a in plan.actions):
        plan.clarifications = []
    plan.status = _derive_plan_status(plan)

    try:
        db.commit()
    except Exception:
        db.rollback()
        raise

    db.refresh(plan)
    return plan


def delete_action(
    db: Session,
    plan: Plan,
    action_id: uuid.UUID,
) -> Plan:
    """Delete an action from a plan and re-aggregate the plan status."""
    target = next((a for a in plan.actions if a.id == action_id), None)
    if target is None:
        raise KeyError("Action not found.")

    plan.actions.remove(target)
    if not any(a.missing_fields for a in plan.actions):
        plan.clarifications = []
    plan.status = _derive_plan_status(plan)

    try:
        db.commit()
    except Exception:
        db.rollback()
        raise

    db.refresh(plan)
    return plan
