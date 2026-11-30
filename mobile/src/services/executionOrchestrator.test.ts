import { describe, expect, it, vi } from "vitest";

import type { ActionRecord, PlanExecutionResponse } from "../api/client";
import { executeReminderActions } from "./executionOrchestrator";

function makeAction(overrides: Partial<ActionRecord> = {}): ActionRecord {
  return {
    id: "action-1",
    plan_id: "plan-1",
    position: 0,
    action_type: "reminder",
    title: "Take medicine",
    payload: {},
    missing_fields: [],
    status: "awaiting_device_execution",
    result: null,
    error_message: null,
    created_at: "2026-11-29T00:00:00Z",
    updated_at: "2026-11-29T00:00:00Z",
    ...overrides,
  };
}

function makePlanResponse(): PlanExecutionResponse {
  return {
    plan_id: "plan-1",
    status: "executing",
    actions: [],
    message: "ok",
  };
}

describe("executeReminderActions", () => {
  it("schedules a reminder and reports success", async () => {
    const schedule = vi.fn().mockResolvedValue({
      scheduled: true,
      notificationId: "notif-1",
      reused: false,
      triggerDate: "2099-11-30T14:30:00.000Z",
      exactAlarm: true,
      message: "Reminder scheduled.",
    });
    const report = vi.fn().mockResolvedValue(makePlanResponse());

    const outcome = await executeReminderActions([makeAction()], {
      schedule,
      report,
    });

    expect(outcome.scheduled).toBe(1);
    expect(outcome.failed).toBe(0);
    expect(outcome.reportError).toBeNull();
    expect(report).toHaveBeenCalledWith(
      "action-1",
      expect.objectContaining({
        status: "succeeded",
        result: expect.objectContaining({
          operation: "notification_scheduled",
          reference_id: "notif-1",
        }),
      })
    );
  });

  it("reports a scheduling failure", async () => {
    const schedule = vi.fn().mockResolvedValue({
      scheduled: false,
      reason: "past_time",
      message: "This reminder time has already passed.",
    });
    const report = vi.fn().mockResolvedValue(makePlanResponse());

    const outcome = await executeReminderActions([makeAction()], {
      schedule,
      report,
    });

    expect(outcome.failed).toBe(1);
    expect(report).toHaveBeenCalledWith(
      "action-1",
      expect.objectContaining({
        status: "failed",
        error_message: "This reminder time has already passed.",
      })
    );
  });

  it("keeps the scheduled notification when reporting fails", async () => {
    const schedule = vi.fn().mockResolvedValue({
      scheduled: true,
      notificationId: "notif-1",
      reused: false,
      triggerDate: "2099-11-30T14:30:00.000Z",
      exactAlarm: false,
      message: "Reminder scheduled.",
    });
    const report = vi.fn().mockRejectedValue(new Error("network"));

    const outcome = await executeReminderActions([makeAction()], {
      schedule,
      report,
    });

    expect(outcome.scheduled).toBe(1);
    expect(outcome.reportError).toContain("could not record");
  });

  it("skips calendar and WhatsApp actions", async () => {
    const schedule = vi.fn();
    const report = vi.fn();

    const outcome = await executeReminderActions(
      [
        makeAction({ id: "calendar-1", action_type: "calendar_event" }),
        makeAction({ id: "whatsapp-1", action_type: "whatsapp_message" }),
      ],
      { schedule, report }
    );

    expect(schedule).not.toHaveBeenCalled();
    expect(report).not.toHaveBeenCalled();
    expect(outcome.scheduled).toBe(0);
    expect(outcome.failed).toBe(0);
  });

  it("retries reporting without scheduling a duplicate", async () => {
    const schedule = vi.fn().mockResolvedValue({
      scheduled: true,
      notificationId: "notif-1",
      reused: true,
      triggerDate: "2099-11-30T14:30:00.000Z",
      exactAlarm: false,
      message: "This reminder is already scheduled.",
    });
    const report = vi.fn().mockResolvedValue(makePlanResponse());

    const outcome = await executeReminderActions([makeAction()], {
      schedule,
      report,
    });

    expect(outcome.scheduled).toBe(1);
    expect(report).toHaveBeenCalledTimes(1);
  });
});
