"""Service-level transaction tests."""

import pytest
from sqlalchemy.orm import Session

from app.models import Plan
from app.schemas.plan import PlanCreate
from app.services import plan_service


def test_create_plan_rolls_back_when_commit_fails(
    db_session: Session,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    payload = PlanCreate.model_validate(
        {
            "source_text": "Remind me to take my medicine tomorrow at 8.",
            "summary": "One medicine reminder.",
            "actions": [
                {
                    "action_type": "reminder",
                    "title": "Take medicine",
                    "payload": {"time": "08:00"},
                    "missing_fields": [],
                }
            ],
            "clarifications": [],
        }
    )

    rollback_called = {"value": False}
    original_rollback = db_session.rollback

    def tracking_rollback() -> None:
        rollback_called["value"] = True
        original_rollback()

    def failing_commit() -> None:
        raise RuntimeError("simulated commit failure")

    monkeypatch.setattr(db_session, "commit", failing_commit)
    monkeypatch.setattr(db_session, "rollback", tracking_rollback)

    with pytest.raises(RuntimeError, match="simulated commit failure"):
        plan_service.create_plan(db_session, payload)

    assert rollback_called["value"] is True
    assert db_session.query(Plan).count() == 0
