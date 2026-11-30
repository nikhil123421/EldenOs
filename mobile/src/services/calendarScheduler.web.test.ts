import { describe, expect, it } from "vitest";

import type { ActionRecord } from "../api/client";
import {
  deleteCalendarEvent,
  ensureCalendarPermissions,
  findExistingCalendarEvent,
  getWebCalendarDraftUrl,
  scheduleCalendarEvent,
} from "./calendarScheduler.web";

function makeAction(overrides: Partial<ActionRecord> = {}): ActionRecord {
  return {
    id: "action-cal-1",
    plan_id: "plan-1",
    position: 0,
    action_type: "calendar_event",
    title: "Doctor appointment",
    payload: {
      title: "Doctor appointment",
      date: "2099-11-30",
      time: "10:00",
      timezone: "Asia/Kolkata",
    },
    missing_fields: [],
    status: "awaiting_device_execution",
    result: null,
    error_message: null,
    created_at: "2026-11-29T00:00:00Z",
    updated_at: "2026-11-29T00:00:00Z",
    ...overrides,
  };
}

describe("calendarScheduler.web stub", () => {
  it("ensureCalendarPermissions reports that browser cannot access device calendar", async () => {
    const result = await ensureCalendarPermissions();

    expect(result.granted).toBe(false);
    expect(result.canAskAgain).toBe(false);
    expect(result.message).toContain("Android app");
  });

  it("scheduleCalendarEvent returns unsupported_platform and never creates an event", async () => {
    const result = await scheduleCalendarEvent(makeAction());

    expect(result.scheduled).toBe(false);
    if (!result.scheduled) {
      expect(result.reason).toBe("unsupported_platform");
      expect(result.message).toContain("Android app");
    }
  });

  it("findExistingCalendarEvent returns null on web", async () => {
    const result = await findExistingCalendarEvent("action-1", new Date(), []);
    expect(result).toBeNull();
  });

  it("deleteCalendarEvent resolves without error", async () => {
    await expect(deleteCalendarEvent("action-1")).resolves.toBeUndefined();
  });

  it("getWebCalendarDraftUrl produces Google Calendar external draft url", () => {
    const url = getWebCalendarDraftUrl(makeAction());
    expect(url).not.toBeNull();
    expect(url).toContain("calendar.google.com");
  });
});
