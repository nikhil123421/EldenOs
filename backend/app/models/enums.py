"""Lifecycle and action-type constants.

Values are stored as short strings rather than database enums so a new action
type can be introduced without an enum migration.
"""

from enum import StrEnum


class PlanStatus(StrEnum):
    NEEDS_CLARIFICATION = "needs_clarification"
    PENDING_CONFIRMATION = "pending_confirmation"
    CONFIRMED = "confirmed"
    EXECUTING = "executing"
    COMPLETED = "completed"
    PARTIALLY_COMPLETED = "partially_completed"
    FAILED = "failed"
    CANCELLED = "cancelled"


class ActionStatus(StrEnum):
    NEEDS_CLARIFICATION = "needs_clarification"
    PENDING_CONFIRMATION = "pending_confirmation"
    APPROVED = "approved"
    AWAITING_DEVICE_EXECUTION = "awaiting_device_execution"
    EXECUTING = "executing"
    SUCCEEDED = "succeeded"
    FAILED = "failed"
    SKIPPED = "skipped"


class ActionType(StrEnum):
    REMINDER = "reminder"
    CALENDAR_EVENT = "calendar_event"
    WHATSAPP_MESSAGE = "whatsapp_message"
