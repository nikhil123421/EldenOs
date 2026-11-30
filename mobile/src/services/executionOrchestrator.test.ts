import { describe, expect, it, vi } from "vitest";

import type { ActionRecord, PlanExecutionResponse } from "../api/client";
import {
  executeCalendarActions,
  executePlanActions,
  executeReminderActions,
  executeWhatsAppActions,
} from "./executionOrchestrator";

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

describe("executeCalendarActions", () => {
  it("schedules a calendar event and reports success with actual event ID and calendar title", async () => {
    const schedule = vi.fn().mockResolvedValue({
      scheduled: true,
      eventId: "cal-event-99",
      calendarTitle: "Personal Calendar",
      reused: false,
      startDate: "2099-11-30T04:30:00.000Z",
      endDate: "2099-11-30T05:30:00.000Z",
      message: "Calendar event created.",
    });
    const report = vi.fn().mockResolvedValue(makePlanResponse());

    const outcome = await executeCalendarActions(
      [makeAction({ id: "cal-action-1", action_type: "calendar_event" })],
      { schedule, report }
    );

    expect(outcome.scheduled).toBe(1);
    expect(outcome.failed).toBe(0);
    expect(outcome.reportError).toBeNull();
    expect(report).toHaveBeenCalledWith(
      "cal-action-1",
      expect.objectContaining({
        status: "succeeded",
        result: expect.objectContaining({
          platform: "android",
          operation: "calendar_event_created",
          reference_id: "cal-event-99",
          calendar_title: "Personal Calendar",
        }),
      })
    );
  });

  it("reports a calendar scheduling failure", async () => {
    const schedule = vi.fn().mockResolvedValue({
      scheduled: false,
      reason: "permission_denied",
      message: "Calendar permission was denied.",
    });
    const report = vi.fn().mockResolvedValue(makePlanResponse());

    const outcome = await executeCalendarActions(
      [makeAction({ id: "cal-action-1", action_type: "calendar_event" })],
      { schedule, report }
    );

    expect(outcome.failed).toBe(1);
    expect(report).toHaveBeenCalledWith(
      "cal-action-1",
      expect.objectContaining({
        status: "failed",
        error_message: "Calendar permission was denied.",
      })
    );
  });

  it("handles reporting network failure after event creation", async () => {
    const schedule = vi.fn().mockResolvedValue({
      scheduled: true,
      eventId: "cal-event-99",
      calendarTitle: "Personal Calendar",
      reused: false,
      startDate: "2099-11-30T04:30:00.000Z",
      endDate: "2099-11-30T05:30:00.000Z",
      message: "Calendar event created.",
    });
    const report = vi.fn().mockRejectedValue(new Error("Network error"));

    const outcome = await executeCalendarActions(
      [makeAction({ id: "cal-action-1", action_type: "calendar_event" })],
      { schedule, report }
    );

    expect(outcome.scheduled).toBe(1);
    expect(outcome.reportError).toContain("could not record it");
  });

  it("skips reminder and WhatsApp actions", async () => {
    const schedule = vi.fn();
    const report = vi.fn();

    const outcome = await executeCalendarActions(
      [
        makeAction({ id: "rem-1", action_type: "reminder" }),
        makeAction({ id: "wa-1", action_type: "whatsapp_message" }),
      ],
      { schedule, report }
    );

    expect(schedule).not.toHaveBeenCalled();
    expect(report).not.toHaveBeenCalled();
    expect(outcome.scheduled).toBe(0);
    expect(outcome.failed).toBe(0);
  });
});

describe("executePlanActions (mixed plans and error isolation)", () => {
  it("orchestrates mixed actions: executes reminders and calendar events while leaving WhatsApp pending", async () => {
    const scheduleReminder = vi.fn().mockResolvedValue({
      scheduled: true,
      notificationId: "notif-1",
      reused: false,
      triggerDate: "2099-11-30T14:30:00.000Z",
      exactAlarm: true,
      message: "Reminder scheduled.",
    });
    const scheduleCalendar = vi.fn().mockResolvedValue({
      scheduled: true,
      eventId: "cal-100",
      calendarTitle: "Work",
      reused: false,
      startDate: "2099-11-30T04:30:00.000Z",
      endDate: "2099-11-30T05:30:00.000Z",
      message: "Calendar event created.",
    });
    const report = vi.fn().mockResolvedValue(makePlanResponse());

    const actions: ActionRecord[] = [
      makeAction({ id: "rem-1", action_type: "reminder" }),
      makeAction({ id: "cal-1", action_type: "calendar_event" }),
      makeAction({ id: "wa-1", action_type: "whatsapp_message" }),
    ];

    const outcome = await executePlanActions(actions, {
      scheduleReminder,
      scheduleCalendar,
      report,
    });

    expect(outcome.scheduledReminders).toBe(1);
    expect(outcome.scheduledCalendars).toBe(1);
    expect(outcome.failedReminders).toBe(0);
    expect(outcome.failedCalendars).toBe(0);
    expect(outcome.reportError).toBeNull();

    expect(scheduleReminder).toHaveBeenCalledTimes(1);
    expect(scheduleCalendar).toHaveBeenCalledTimes(1);
    expect(report).toHaveBeenCalledTimes(2);
  });

  it("ensures a calendar failure does not stop an independent reminder action from executing", async () => {
    const scheduleReminder = vi.fn().mockResolvedValue({
      scheduled: true,
      notificationId: "notif-1",
      reused: false,
      triggerDate: "2099-11-30T14:30:00.000Z",
      exactAlarm: true,
      message: "Reminder scheduled.",
    });
    const scheduleCalendar = vi.fn().mockResolvedValue({
      scheduled: false,
      reason: "permission_denied",
      message: "Calendar permission was denied.",
    });
    const report = vi.fn().mockResolvedValue(makePlanResponse());

    const actions: ActionRecord[] = [
      makeAction({ id: "cal-1", action_type: "calendar_event" }),
      makeAction({ id: "rem-1", action_type: "reminder" }),
    ];

    const outcome = await executePlanActions(actions, {
      scheduleReminder,
      scheduleCalendar,
      report,
    });

    expect(outcome.failedCalendars).toBe(1);
    expect(outcome.scheduledReminders).toBe(1);
    expect(report).toHaveBeenCalledWith(
      "cal-1",
      expect.objectContaining({ status: "failed" })
    );
    expect(report).toHaveBeenCalledWith(
      "rem-1",
      expect.objectContaining({ status: "succeeded" })
    );
  });

  it("ensures a reminder failure does not stop an independent calendar action from executing", async () => {
    const scheduleReminder = vi.fn().mockResolvedValue({
      scheduled: false,
      reason: "past_time",
      message: "This reminder time has already passed.",
    });
    const scheduleCalendar = vi.fn().mockResolvedValue({
      scheduled: true,
      eventId: "cal-100",
      calendarTitle: "Personal",
      reused: false,
      startDate: "2099-11-30T04:30:00.000Z",
      endDate: "2099-11-30T05:30:00.000Z",
      message: "Calendar event created.",
    });
    const report = vi.fn().mockResolvedValue(makePlanResponse());

    const actions: ActionRecord[] = [
      makeAction({ id: "rem-1", action_type: "reminder" }),
      makeAction({ id: "cal-1", action_type: "calendar_event" }),
    ];

    const outcome = await executePlanActions(actions, {
      scheduleReminder,
      scheduleCalendar,
      report,
    });

    expect(outcome.failedReminders).toBe(1);
    expect(outcome.scheduledCalendars).toBe(1);
    expect(report).toHaveBeenCalledWith(
      "rem-1",
      expect.objectContaining({ status: "failed" })
    );
    expect(report).toHaveBeenCalledWith(
      "cal-1",
      expect.objectContaining({ status: "succeeded" })
    );
  });
});

describe("executeWhatsAppActions", () => {
  it("reports whatsapp_composer_opened after the composer opens", async () => {
    const prepare = vi.fn().mockResolvedValue({
      status: "opened",
      recipientSelection: "confirmed",
      url: "https://wa.me/919876543210?text=Hello",
    });
    const report = vi.fn().mockResolvedValue(makePlanResponse());

    const outcome = await executeWhatsAppActions(
      [makeAction({ id: "wa-1", action_type: "whatsapp_message" })],
      { prepare, report }
    );

    expect(outcome.opened).toBe(1);
    expect(outcome.failed).toBe(0);
    expect(outcome.cancelled).toBe(false);
    expect(report).toHaveBeenCalledWith(
      "wa-1",
      expect.objectContaining({
        status: "succeeded",
        result: expect.objectContaining({
          operation: "whatsapp_composer_opened",
          recipient_selection: "confirmed",
          send_method: "click_to_chat",
        }),
      })
    );
  });

  it("reports a failed result when the composer cannot open", async () => {
    const prepare = vi.fn().mockResolvedValue({
      status: "failed",
      message: "WhatsApp could not be opened.",
    });
    const report = vi.fn().mockResolvedValue(makePlanResponse());

    const outcome = await executeWhatsAppActions(
      [makeAction({ id: "wa-1", action_type: "whatsapp_message" })],
      { prepare, report }
    );

    expect(outcome.failed).toBe(1);
    expect(report).toHaveBeenCalledWith(
      "wa-1",
      expect.objectContaining({
        status: "failed",
        error_message: "WhatsApp could not be opened.",
      })
    );
  });

  it("leaves the action pending when the user cancels", async () => {
    const prepare = vi.fn().mockResolvedValue({
      status: "cancelled",
      message: "Recipient selection cancelled.",
    });
    const report = vi.fn();

    const outcome = await executeWhatsAppActions(
      [makeAction({ id: "wa-1", action_type: "whatsapp_message" })],
      { prepare, report }
    );

    expect(outcome.cancelled).toBe(true);
    expect(outcome.opened).toBe(0);
    expect(outcome.failed).toBe(0);
    expect(report).not.toHaveBeenCalled();
  });

  it("keeps the opened composer when reporting fails", async () => {
    const prepare = vi.fn().mockResolvedValue({
      status: "opened",
      recipientSelection: "manual_in_whatsapp",
      url: "https://wa.me/?text=Hello",
    });
    const report = vi.fn().mockRejectedValue(new Error("network"));

    const outcome = await executeWhatsAppActions(
      [makeAction({ id: "wa-1", action_type: "whatsapp_message" })],
      { prepare, report }
    );

    expect(outcome.opened).toBe(1);
    expect(outcome.reportError).toContain("could not record");
  });

  it("processes multiple WhatsApp actions sequentially", async () => {
    const prepare = vi
      .fn()
      .mockResolvedValueOnce({
        status: "opened",
        recipientSelection: "confirmed",
        url: "https://wa.me/1?text=A",
      })
      .mockResolvedValueOnce({
        status: "opened",
        recipientSelection: "confirmed",
        url: "https://wa.me/2?text=B",
      });
    const report = vi.fn().mockResolvedValue(makePlanResponse());

    const outcome = await executeWhatsAppActions(
      [
        makeAction({ id: "wa-1", action_type: "whatsapp_message" }),
        makeAction({ id: "wa-2", action_type: "whatsapp_message" }),
      ],
      { prepare, report }
    );

    expect(outcome.opened).toBe(2);
    expect(prepare).toHaveBeenCalledTimes(2);
    expect(report).toHaveBeenCalledTimes(2);
  });

  it("skips reminder and calendar actions", async () => {
    const prepare = vi.fn();
    const report = vi.fn();

    const outcome = await executeWhatsAppActions(
      [
        makeAction({ id: "rem-1", action_type: "reminder" }),
        makeAction({ id: "cal-1", action_type: "calendar_event" }),
      ],
      { prepare, report }
    );

    expect(prepare).not.toHaveBeenCalled();
    expect(report).not.toHaveBeenCalled();
    expect(outcome.opened).toBe(0);
  });
});
