/**
 * Shared reminder types and pure date/time validation.
 *
 * This module has no native imports so it can be unit-tested and reused by both
 * the Android scheduler and the web stub.
 */

import type { ActionRecord } from "../api/client";

export type ReminderPermissionResult = {
  granted: boolean;
  exactAlarm: boolean;
  canAskAgain: boolean;
  message: string;
};

export type ReminderScheduleResult =
  | {
      scheduled: true;
      notificationId: string;
      reused: boolean;
      triggerDate: string;
      exactAlarm: boolean;
      message: string;
    }
  | {
      scheduled: false;
      reason:
        | "unsupported_platform"
        | "permission_denied"
        | "invalid_payload"
        | "past_time"
        | "schedule_failed";
      message: string;
    };

export type ReminderPayload = {
  description: string;
  date: string;
  time: string;
  timezone: string;
};

export type ReminderDateResult =
  | { ok: true; date: Date }
  | { ok: false; message: string };

export function parseReminderPayload(
  action: ActionRecord
): ReminderPayload | null {
  const payload = action.payload ?? {};
  const description =
    typeof payload.description === "string" ? payload.description.trim() : "";
  const date = typeof payload.date === "string" ? payload.date.trim() : "";
  const time = typeof payload.time === "string" ? payload.time.trim() : "";
  const timezone =
    typeof payload.timezone === "string" && payload.timezone.trim()
      ? payload.timezone.trim()
      : "Asia/Kolkata";

  if (!description || !date || !time) {
    return null;
  }

  return { description, date, time, timezone };
}

/**
 * Convert a wall-clock date/time in a supported timezone to an absolute Date.
 *
 * Asia/Kolkata has used a fixed +05:30 offset with no DST since 1945, so a
 * fixed offset is exact for this application. UTC is also supported. Other
 * timezones are rejected rather than guessed.
 */
export function computeReminderDate(
  dateValue: string,
  timeValue: string,
  timezone: string
): ReminderDateResult {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateValue);
  if (!dateMatch) {
    return { ok: false, message: "The reminder date is not valid." };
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
    return { ok: false, message: "The reminder date is not valid." };
  }

  const timeMatch = /^(\d{2}):(\d{2})$/.exec(timeValue);
  if (!timeMatch) {
    return { ok: false, message: "The reminder time is not valid." };
  }

  const hour = Number(timeMatch[1]);
  const minute = Number(timeMatch[2]);
  if (hour > 23 || minute > 59) {
    return { ok: false, message: "The reminder time is not valid." };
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
  return { ok: true, date: new Date(utcMs - offsetMs) };
}

function formatIcsUtc(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}` +
    `T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`
  );
}

/**
 * Build an RFC 5545 `.ics` file for a reminder so browser PWA users can
 * optionally import it into their calendar/reminders app. Downloading this does
 * not schedule a native alarm or mark the action as completed.
 */
export function buildReminderIcs(action: ActionRecord): string | null {
  const payload = parseReminderPayload(action);
  if (!payload) {
    return null;
  }

  const computed = computeReminderDate(
    payload.date,
    payload.time,
    payload.timezone
  );
  if (!computed.ok) {
    return null;
  }

  const start = computed.date;
  const end = new Date(start.getTime() + 15 * 60 * 1000);
  const escapedSummary = payload.description
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");

  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//EldenOS//PWA Reminder//EN",
    "BEGIN:VEVENT",
    `UID:eldenos-${action.id}@eldenos.local`,
    `DTSTAMP:${formatIcsUtc(new Date())}`,
    `DTSTART:${formatIcsUtc(start)}`,
    `DTEND:${formatIcsUtc(end)}`,
    `SUMMARY:${escapedSummary}`,
    `DESCRIPTION:EldenOS reminder (action ID: ${action.id})`,
    "BEGIN:VALARM",
    "TRIGGER:-PT0M",
    "ACTION:DISPLAY",
    `DESCRIPTION:${escapedSummary}`,
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
}
