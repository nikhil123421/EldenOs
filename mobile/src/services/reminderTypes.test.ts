import { describe, expect, it } from "vitest";

import type { ActionRecord } from "../api/client";
import { computeReminderDate, parseReminderPayload } from "./reminderTypes";

function makeAction(overrides: Partial<ActionRecord> = {}): ActionRecord {
  return {
    id: "action-1",
    plan_id: "plan-1",
    position: 0,
    action_type: "reminder",
    title: "Take medicine",
    payload: {
      description: "Take medicine",
      date: "2026-11-30",
      time: "20:00",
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

describe("computeReminderDate", () => {
  it("converts Asia/Kolkata wall time to the correct UTC instant", () => {
    const result = computeReminderDate("2026-11-30", "20:00", "Asia/Kolkata");
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.date.toISOString()).toBe("2026-11-30T14:30:00.000Z");
    }
  });

  it("does not confuse 08:00 with 20:00", () => {
    const result = computeReminderDate("2026-11-30", "08:00", "Asia/Kolkata");
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.date.toISOString()).toBe("2026-11-30T02:30:00.000Z");
    }
  });

  it("rejects an invalid calendar date", () => {
    const result = computeReminderDate("2026-02-30", "08:00", "Asia/Kolkata");
    expect(result.ok).toBe(false);
  });

  it("rejects an invalid time", () => {
    const result = computeReminderDate("2026-11-30", "25:00", "Asia/Kolkata");
    expect(result.ok).toBe(false);
  });

  it("rejects an unsupported timezone", () => {
    const result = computeReminderDate(
      "2026-11-30",
      "08:00",
      "America/New_York"
    );
    expect(result.ok).toBe(false);
  });
});

describe("parseReminderPayload", () => {
  it("returns the reminder fields", () => {
    expect(parseReminderPayload(makeAction())).toEqual({
      description: "Take medicine",
      date: "2026-11-30",
      time: "20:00",
      timezone: "Asia/Kolkata",
    });
  });

  it("returns null when the description is missing", () => {
    const action = makeAction({
      payload: { date: "2026-11-30", time: "20:00" },
    });
    expect(parseReminderPayload(action)).toBeNull();
  });

  it("returns null when the date or time is missing", () => {
    const action = makeAction({ payload: { description: "Take medicine" } });
    expect(parseReminderPayload(action)).toBeNull();
  });
});
