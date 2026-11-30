/**
 * Android local calendar event creation with Expo Calendar SDK 58.
 *
 * Uses the class-based Expo Calendar API.
 * The action ID is the stable identity of a calendar event. Before creating a
 * new event, the service checks both an AsyncStorage mapping and existing events
 * around the target date for the persistent action marker in notes. A retry
 * reuses the existing event instead of creating a duplicate.
 */

import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Calendar from "expo-calendar";
import { Platform } from "react-native";

import type { ActionRecord } from "../api/client";
import {
  calendarStorageKey,
  computeCalendarDates,
  makeActionMarker,
  parseCalendarPayload,
  type CalendarPermissionResult,
  type CalendarScheduleResult,
} from "./calendarTypes";

export type {
  CalendarPermissionResult,
  CalendarScheduleResult,
} from "./calendarTypes";

export async function ensureCalendarPermissions(): Promise<CalendarPermissionResult> {
  if (Platform.OS === "web") {
    return {
      granted: false,
      canAskAgain: false,
      message: "Calendar events can only be created in the Android app.",
    };
  }

  let permissions = await Calendar.getCalendarPermissions();
  if (!permissions.granted) {
    permissions = await Calendar.requestCalendarPermissions();
  }

  if (!permissions.granted) {
    return {
      granted: false,
      canAskAgain: permissions.canAskAgain,
      message: permissions.canAskAgain
        ? "Calendar permission is needed to add your appointment to your phone's calendar. Please allow calendar access and try again."
        : "Calendar access is blocked. Open Android settings, allow calendar permission for EldenOS, then try again.",
    };
  }

  return {
    granted: true,
    canAskAgain: permissions.canAskAgain,
    message: "Calendar permission granted.",
  };
}

export function selectWritableCalendar(
  calendars: Calendar.ExpoCalendar[]
): Calendar.ExpoCalendar | null {
  const readOnlyLevels: string[] = [
    Calendar.CalendarAccessLevel.READ,
    Calendar.CalendarAccessLevel.NONE,
    Calendar.CalendarAccessLevel.FREEBUSY,
  ];

  const writable = calendars.filter((cal) => {
    if (!cal.allowsModifications) {
      return false;
    }
    if (cal.accessLevel && readOnlyLevels.includes(cal.accessLevel)) {
      return false;
    }
    return true;
  });

  if (writable.length === 0) {
    return null;
  }

  // 1. Primary and synced
  const primaryAndSynced = writable.find((cal) => cal.isPrimary && cal.isSynced);
  if (primaryAndSynced) {
    return primaryAndSynced;
  }

  // 2. Primary
  const primary = writable.find((cal) => cal.isPrimary);
  if (primary) {
    return primary;
  }

  // 3. Synced
  const synced = writable.find((cal) => cal.isSynced);
  if (synced) {
    return synced;
  }

  // 4. Any writable
  return writable[0];
}

export async function findExistingCalendarEvent(
  actionId: string,
  targetDate: Date,
  calendars: Calendar.ExpoCalendar[]
): Promise<{ eventId: string; calendarTitle: string } | null> {
  if (Platform.OS === "web") {
    return null;
  }

  const marker = makeActionMarker(actionId);

  // 1. Check AsyncStorage mapping
  const storedEventId = await AsyncStorage.getItem(calendarStorageKey(actionId));
  if (storedEventId) {
    try {
      const existingEvent = await Calendar.ExpoCalendarEvent.get(storedEventId);
      if (existingEvent && existingEvent.id) {
        const cal = calendars.find((c) => c.id === existingEvent.calendarId);
        return {
          eventId: existingEvent.id,
          calendarTitle: cal?.title ?? "Device Calendar",
        };
      }
    } catch {
      // Stored event was removed from device, remove stale mapping
      await AsyncStorage.removeItem(calendarStorageKey(actionId));
    }
  }

  // 2. Search around target date (-24h to +24h) for the action marker in notes
  const searchStart = new Date(targetDate.getTime() - 24 * 60 * 60 * 1000);
  const searchEnd = new Date(targetDate.getTime() + 24 * 60 * 60 * 1000);

  try {
    let foundEvent: Calendar.ExpoCalendarEvent | null = null;
    let eventCal: Calendar.ExpoCalendar | null = null;

    for (const cal of calendars) {
      const events = await cal.listEvents(searchStart, searchEnd);
      const match = events.find(
        (ev) => typeof ev.notes === "string" && ev.notes.includes(marker)
      );
      if (match) {
        foundEvent = match;
        eventCal = cal;
        break;
      }
    }

    if (foundEvent && eventCal) {
      await AsyncStorage.setItem(calendarStorageKey(actionId), foundEvent.id);
      return {
        eventId: foundEvent.id,
        calendarTitle: eventCal.title,
      };
    }
  } catch {
    // If listing fails, fall through to create
  }

  return null;
}

export async function scheduleCalendarEvent(
  action: ActionRecord
): Promise<CalendarScheduleResult> {
  if (Platform.OS === "web") {
    return {
      scheduled: false,
      reason: "unsupported_platform",
      message: "Calendar events can only be created in the Android app.",
    };
  }

  if (action.action_type !== "calendar_event") {
    return {
      scheduled: false,
      reason: "invalid_payload",
      message: "This action is not a calendar event.",
    };
  }

  const payload = parseCalendarPayload(action);
  if (!payload) {
    return {
      scheduled: false,
      reason: "invalid_payload",
      message: "This calendar event is missing its title, date or time.",
    };
  }

  const computed = computeCalendarDates(
    payload.date,
    payload.time,
    payload.timezone
  );
  if (!computed.ok) {
    return {
      scheduled: false,
      reason: "invalid_payload",
      message: computed.message,
    };
  }

  if (computed.startDate.getTime() <= Date.now()) {
    return {
      scheduled: false,
      reason: "past_time",
      message:
        "This calendar event time has already passed. Please update the plan with a future time.",
    };
  }

  const permission = await ensureCalendarPermissions();
  if (!permission.granted) {
    return {
      scheduled: false,
      reason: "permission_denied",
      message: permission.message,
    };
  }

  let calendars: Calendar.ExpoCalendar[] = [];
  try {
    calendars = await Calendar.getCalendars();
  } catch {
    return {
      scheduled: false,
      reason: "schedule_failed",
      message: "Could not retrieve calendars from your device.",
    };
  }

  const calendar = selectWritableCalendar(calendars);
  if (!calendar) {
    return {
      scheduled: false,
      reason: "no_writable_calendar",
      message: "Your phone does not currently provide a writable calendar.",
    };
  }

  // Idempotency check: see if event already exists
  const existing = await findExistingCalendarEvent(
    action.id,
    computed.startDate,
    calendars
  );
  if (existing) {
    return {
      scheduled: true,
      eventId: existing.eventId,
      reused: true,
      calendarTitle: existing.calendarTitle || calendar.title,
      startDate: computed.startDate.toISOString(),
      endDate: computed.endDate.toISOString(),
      message: "This calendar event is already created.",
    };
  }

  try {
    const marker = makeActionMarker(action.id);
    const notes = marker;

    const createdEvent = await calendar.createEvent({
      title: payload.title,
      startDate: computed.startDate,
      endDate: computed.endDate,
      timeZone: payload.timezone,
      location: payload.location,
      notes,
    });

    await AsyncStorage.setItem(calendarStorageKey(action.id), createdEvent.id);

    return {
      scheduled: true,
      eventId: createdEvent.id,
      reused: false,
      calendarTitle: calendar.title,
      startDate: computed.startDate.toISOString(),
      endDate: computed.endDate.toISOString(),
      message: "Calendar event created.",
    };
  } catch {
    return {
      scheduled: false,
      reason: "schedule_failed",
      message: "Android could not create this calendar event. Please try again.",
    };
  }
}

export async function deleteCalendarEvent(actionId: string): Promise<void> {
  if (Platform.OS === "web") {
    return;
  }

  const storedEventId = await AsyncStorage.getItem(calendarStorageKey(actionId));
  if (storedEventId) {
    try {
      const event = await Calendar.ExpoCalendarEvent.get(storedEventId);
      if (event) {
        await event.delete();
      }
    } catch {
      // Event may have already been deleted
    }
    await AsyncStorage.removeItem(calendarStorageKey(actionId));
  }
}
