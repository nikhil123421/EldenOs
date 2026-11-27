"""Model persistence tests using isolated SQLite."""

import uuid

import pytest
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models import Action, Plan
from app.models.enums import ActionStatus, ActionType, PlanStatus


def make_plan(**overrides) -> Plan:
    data = {
        "source_text": "Remind me to take my medicine tomorrow at 8.",
        "summary": "One medicine reminder.",
        "status": PlanStatus.PENDING_CONFIRMATION.value,
        "clarifications": [],
    }
    data.update(overrides)
    return Plan(**data)


def make_action(position: int, **overrides) -> Action:
    data = {
        "position": position,
        "action_type": ActionType.REMINDER.value,
        "title": "Take medicine",
        "payload": {"date": "tomorrow", "time": "08:00"},
        "missing_fields": [],
        "status": ActionStatus.PENDING_CONFIRMATION.value,
    }
    data.update(overrides)
    return Action(**data)


def test_plan_with_actions_persists_and_orders(db_session: Session) -> None:
    plan = make_plan(
        actions=[
            make_action(
                1,
                title="Second",
                action_type=ActionType.CALENDAR_EVENT.value,
            ),
            make_action(0, title="First"),
        ]
    )
    db_session.add(plan)
    db_session.commit()
    db_session.refresh(plan)

    assert isinstance(plan.id, uuid.UUID)
    assert len(plan.actions) == 2
    assert [action.position for action in plan.actions] == [0, 1]
    assert [action.title for action in plan.actions] == ["First", "Second"]
    assert plan.actions[0].payload == {"date": "tomorrow", "time": "08:00"}
    assert plan.created_at is not None
    assert plan.updated_at is not None


def test_action_foreign_key_and_cascade(db_session: Session) -> None:
    plan = make_plan(actions=[make_action(0)])
    db_session.add(plan)
    db_session.commit()
    plan_id = plan.id

    assert plan.actions[0].plan_id == plan_id

    db_session.delete(plan)
    db_session.commit()

    assert db_session.get(Plan, plan_id) is None
    assert db_session.query(Action).count() == 0


def test_unique_position_per_plan(db_session: Session) -> None:
    plan = make_plan(actions=[make_action(0), make_action(0)])
    db_session.add(plan)

    with pytest.raises(IntegrityError):
        db_session.commit()
    db_session.rollback()


def test_defaults(db_session: Session) -> None:
    plan = make_plan()
    db_session.add(plan)
    db_session.commit()
    db_session.refresh(plan)

    assert plan.status == PlanStatus.PENDING_CONFIRMATION.value
    assert plan.clarifications == []
    assert plan.created_at is not None
    assert plan.updated_at is not None
