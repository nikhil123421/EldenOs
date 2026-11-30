/**
 * Web stub for the calendar scheduler.
 *
 * Expo Calendar is a native module. The browser must never import or call
 * native calendar APIs, so this module returns an explicit unsupported result
 * and leaves calendar actions awaiting device execution.
 */

import type { ActionRecord } from "../api/client";
import {
  buildGoogleCalendarWebUrl,
  computeCalendarDates,
  parseCalendarPayload,
  type CalendarPermissionResult,
  type CalendarScheduleResult,
} from "./calendarTypes";

export type {
  CalendarPermissionResult,
  CalendarScheduleResult,
} from "./calendarTypes";

export async function ensureCalendarPermissions(): Promise<CalendarPermissionResult> {
  return {
    granted: false,
    canAskAgain: false,
    message:
      "Calendar events can only be created in the Android app. This browser cannot access your device calendar.",
  };
}

export async function scheduleCalendarEvent(
  _action: ActionRecord
): Promise<CalendarScheduleResult> {
  return {
    scheduled: false,
    reason: "unsupported_platform",
    message:
      "Calendar events can only be created in the Android app. This browser cannot access your device calendar.",
  };
}

export async function findExistingCalendarEvent(
  _actionId: string,
  _targetDate: Date,
  _calendars: unknown[]
): Promise<{ eventId: string; calendarTitle: string } | null> {
  return null;
}

export async function deleteCalendarEvent(_actionId: string): Promise<void> {
  return;
}

/**
 * Returns a web Google Calendar draft URL for user convenience.
 * Opening this URL does NOT execute or create the event in EldenOS.
 */
export function getWebCalendarDraftUrl(action: ActionRecord): string | null {
  const payload = parseCalendarPayload(action);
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
  return buildGoogleCalendarWebUrl(payload, computed.startDate, computed.endDate);
}
