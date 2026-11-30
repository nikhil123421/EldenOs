import { describe, expect, it } from "vitest";

import type { ActionRecord } from "../api/client";
import {
  buildGoogleCalendarWebUrl,
  computeCalendarDates,
  DEFAULT_CALENDAR_EVENT_DURATION_MINUTES,
  getWebCalendarDraftUrl,
  makeActionMarker,
  parseCalendarPayload,
} from "./calendarTypes";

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
      location: "City Clinic",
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

describe("calendarTypes", () => {
  describe("parseCalendarPayload", () => {
    it("parses a valid calendar payload with optional location", () => {
      const parsed = parseCalendarPayload(makeAction());

      expect(parsed).toEqual({
        title: "Doctor appointment",
        date: "2099-11-30",
        time: "10:00",
        timezone: "Asia/Kolkata",
        location: "City Clinic",
      });
    });

    it("defaults timezone to Asia/Kolkata when omitted or blank", () => {
      const parsed = parseCalendarPayload(
        makeAction({
          payload: {
            title: "Checkup",
            date: "2099-12-01",
            time: "15:00",
          },
        })
      );

      expect(parsed?.timezone).toBe("Asia/Kolkata");
      expect(parsed?.location).toBeUndefined();
    });

    it("returns null when title is missing or blank", () => {
      expect(
        parseCalendarPayload(
          makeAction({
            payload: {
              title: "  ",
              date: "2099-12-01",
              time: "15:00",
            },
          })
        )
      ).toBeNull();
    });

    it("returns null when date is missing", () => {
      expect(
        parseCalendarPayload(
          makeAction({
            payload: {
              title: "Checkup",
              time: "15:00",
            },
          })
        )
      ).toBeNull();
    });

    it("returns null when time is missing", () => {
      expect(
        parseCalendarPayload(
          makeAction({
            payload: {
              title: "Checkup",
              date: "2099-12-01",
            },
          })
        )
      ).toBeNull();
    });
  });

  describe("computeCalendarDates", () => {
    it("computes start and end dates with default 60-minute duration in Asia/Kolkata", () => {
      const result = computeCalendarDates("2099-11-30", "10:00", "Asia/Kolkata");

      expect(result.ok).toBe(true);
      if (result.ok) {
        // 10:00 IST is 04:30 UTC
        expect(result.startDate.toISOString()).toBe("2099-11-30T04:30:00.000Z");
        // End time is 60 minutes later: 11:00 IST / 05:30 UTC
        expect(result.endDate.toISOString()).toBe("2099-11-30T05:30:00.000Z");
        expect(result.endDate.getTime() - result.startDate.getTime()).toBe(
          DEFAULT_CALENDAR_EVENT_DURATION_MINUTES * 60 * 1000
        );
      }
    });

    it("handles date rollover across midnight correctly", () => {
      // 23:30 IST -> 18:00 UTC. Adding 60 min -> 00:30 IST next day (Dec 1) -> 19:00 UTC
      const result = computeCalendarDates("2099-11-30", "23:30", "Asia/Kolkata");

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.startDate.toISOString()).toBe("2099-11-30T18:00:00.000Z");
        expect(result.endDate.toISOString()).toBe("2099-11-30T19:00:00.000Z");
      }
    });

    it("handles UTC timezone", () => {
      const result = computeCalendarDates("2099-11-30", "10:00", "UTC");

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.startDate.toISOString()).toBe("2099-11-30T10:00:00.000Z");
        expect(result.endDate.toISOString()).toBe("2099-11-30T11:00:00.000Z");
      }
    });

    it("rejects invalid date format", () => {
      const result = computeCalendarDates("30-11-2099", "10:00", "Asia/Kolkata");
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.message).toContain("date is not valid");
      }
    });

    it("rejects non-existent calendar date like February 30", () => {
      const result = computeCalendarDates("2099-02-30", "10:00", "Asia/Kolkata");
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.message).toContain("date is not valid");
      }
    });

    it("rejects invalid time format and out-of-range hours/minutes", () => {
      expect(computeCalendarDates("2099-11-30", "25:00", "Asia/Kolkata").ok).toBe(
        false
      );
      expect(computeCalendarDates("2099-11-30", "10:60", "Asia/Kolkata").ok).toBe(
        false
      );
      expect(computeCalendarDates("2099-11-30", "invalid", "Asia/Kolkata").ok).toBe(
        false
      );
    });

    it("rejects unsupported timezones", () => {
      const result = computeCalendarDates("2099-11-30", "10:00", "America/New_York");
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.message).toContain("not supported by this build");
      }
    });
  });

  describe("makeActionMarker", () => {
    it("creates the exact marker required for notes idempotency", () => {
      expect(makeActionMarker("123e4567-e89b-12d3-a456-426614174000")).toBe(
        "EldenOS action ID: 123e4567-e89b-12d3-a456-426614174000"
      );
    });
  });

  describe("buildGoogleCalendarWebUrl & getWebCalendarDraftUrl", () => {
    it("builds a correctly encoded Google Calendar template URL with location", () => {
      const start = new Date("2099-11-30T04:30:00.000Z");
      const end = new Date("2099-11-30T05:30:00.000Z");
      const url = buildGoogleCalendarWebUrl(
        {
          title: "Doctor's Appointment",
          date: "2099-11-30",
          time: "10:00",
          timezone: "Asia/Kolkata",
          location: "Apollo Clinic",
        },
        start,
        end
      );

      expect(url).toContain("https://calendar.google.com/calendar/render?");
      expect(url).toContain("action=TEMPLATE");
      expect(url).toContain("text=Doctor%27s+Appointment");
      expect(url).toContain("dates=20991130T043000Z%2F20991130T053000Z");
      expect(url).toContain("location=Apollo+Clinic");
    });

    it("getWebCalendarDraftUrl returns url for valid action and null for invalid", () => {
      const url = getWebCalendarDraftUrl(makeAction());
      expect(url).not.toBeNull();
      expect(url).toContain("calendar.google.com");

      expect(getWebCalendarDraftUrl({ payload: {} })).toBeNull();
    });
  });
});
