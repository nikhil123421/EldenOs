/**
 * Shared calendar types, pure date/time validation and formatting helpers.
 *
 * This module has no native imports so it can be unit-tested and reused by both
 * the Android scheduler and the web stub.
 */

import type { ActionRecord } from "../api/client";

export const DEFAULT_CALENDAR_EVENT_DURATION_MINUTES = 60;
export const ELDENOS_ACTION_MARKER_PREFIX = "EldenOS action ID:";
export const CALENDAR_STORAGE_PREFIX = "eldenos:calendar:";

export type CalendarPermissionResult = {
  granted: boolean;
  canAskAgain: boolean;
  message: string;
};

export type CalendarScheduleResult =
  | {
      scheduled: true;
      eventId: string;
      reused: boolean;
      calendarTitle: string;
      startDate: string;
      endDate: string;
      message: string;
    }
  | {
      scheduled: false;
      reason:
        | "unsupported_platform"
        | "permission_denied"
        | "no_writable_calendar"
        | "invalid_payload"
        | "past_time"
        | "schedule_failed";
      message: string;
    };

export type CalendarPayload = {
  title: string;
  date: string;
  time: string;
  timezone: string;
  location?: string;
};

export type CalendarDateResult =
  | { ok: true; startDate: Date; endDate: Date }
  | { ok: false; message: string };

export function calendarStorageKey(actionId: string): string {
  return `${CALENDAR_STORAGE_PREFIX}${actionId}`;
}

export function makeActionMarker(actionId: string): string {
  return `${ELDENOS_ACTION_MARKER_PREFIX} ${actionId}`;
}

export function parseCalendarPayload(
  action: ActionRecord
): CalendarPayload | null {
  const payload = action.payload ?? {};
  const title =
    typeof payload.title === "string" ? payload.title.trim() : "";
  const date = typeof payload.date === "string" ? payload.date.trim() : "";
  const time = typeof payload.time === "string" ? payload.time.trim() : "";
  const timezone =
    typeof payload.timezone === "string" && payload.timezone.trim()
      ? payload.timezone.trim()
      : "Asia/Kolkata";
  const location =
    typeof payload.location === "string" && payload.location.trim()
      ? payload.location.trim()
      : undefined;

  if (!title || !date || !time) {
    return null;
  }

  return { title, date, time, timezone, location };
}

/**
 * Convert a wall-clock date/time in a supported timezone to absolute start and end Dates.
 *
 * Asia/Kolkata has used a fixed +05:30 offset with no DST since 1945, so a
 * fixed offset is exact for this application. UTC is also supported. Other
 * timezones are rejected rather than guessed.
 *
 * Uses a documented 60-minute default duration, properly handling date rollover.
 */
export function computeCalendarDates(
  dateValue: string,
  timeValue: string,
  timezone: string,
  durationMinutes = DEFAULT_CALENDAR_EVENT_DURATION_MINUTES
): CalendarDateResult {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateValue);
  if (!dateMatch) {
    return { ok: false, message: "The calendar date is not valid." };
  }

  const year = Number(dateMatch[1]);
  const month = Number(dateMatch[2]);
  const day = Number(dateMatch[3]);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return { ok: false, message: "The calendar date is not valid." };
  }

  const timeMatch = /^(\d{2}):(\d{2})$/.exec(timeValue);
  if (!timeMatch) {
    return { ok: false, message: "The calendar time is not valid." };
  }

  const hour = Number(timeMatch[1]);
  const minute = Number(timeMatch[2]);
  if (hour > 23 || minute > 59) {
    return { ok: false, message: "The calendar time is not valid." };
  }

  const zone = timezone.trim() || "Asia/Kolkata";
  if (zone !== "Asia/Kolkata" && zone !== "Asia/Calcutta" && zone !== "UTC") {
    return {
      ok: false,
      message: `The timezone "${zone}" is not supported by this build. Please use Asia/Kolkata.`,
    };
  }

  const utcMs = Date.UTC(year, month - 1, day, hour, minute);
  const offsetMs = zone === "UTC" ? 0 : 5.5 * 60 * 60 * 1000;
  const startDate = new Date(utcMs - offsetMs);
  const endDate = new Date(startDate.getTime() + durationMinutes * 60 * 1000);

  return { ok: true, startDate, endDate };
}

function formatIsoCompactUtc(date: Date): string {
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

/**
 * Builds a web URL template for Google Calendar draft.
 * Used exclusively on web as a convenience link. It is NOT executed.
 */
export function buildGoogleCalendarWebUrl(
  payload: CalendarPayload,
  startDate: Date,
  endDate: Date
): string {
  const startCompact = formatIsoCompactUtc(startDate);
  const endCompact = formatIsoCompactUtc(endDate);

  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: payload.title,
    dates: `${startCompact}/${endCompact}`,
    details: "Created with EldenOS",
  });

  if (payload.location) {
    params.set("location", payload.location);
  }

  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

/**
 * Returns a web Google Calendar draft URL for user convenience.
 * Opening this URL does NOT execute or create the event in EldenOS.
 */
export function getWebCalendarDraftUrl(action: {
  payload?: Record<string, unknown>;
}): string | null {
  const payload = parseCalendarPayload(action as ActionRecord);
  if (!payload) {
    return null;
  }
  const computed = computeCalendarDates(
    payload.date,
    payload.time,
    payload.timezone
  );
  if (!computed.ok) {
    return null;
  }
  return buildGoogleCalendarWebUrl(
    payload,
    computed.startDate,
    computed.endDate
  );
}
