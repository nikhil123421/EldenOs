/**
 * Web stub for the reminder scheduler.
 *
 * Expo Notifications is a native module. The browser must never call native
 * notification APIs, so this module returns an explicit unsupported result and
 * leaves reminder actions awaiting device execution.
 */

import type { ActionRecord } from "../api/client";
import type {
  ReminderPermissionResult,
  ReminderScheduleResult,
} from "./reminderTypes";

export type {
  ReminderPermissionResult,
  ReminderScheduleResult,
} from "./reminderTypes";

export async function ensureReminderPermissions(): Promise<ReminderPermissionResult> {
  return {
    granted: false,
    exactAlarm: false,
    canAskAgain: false,
    message: "Reminders can only be scheduled in the Android app.",
  };
}

export async function scheduleReminder(
  _action: ActionRecord,
  _exactAlarm = false
): Promise<ReminderScheduleResult> {
  return {
    scheduled: false,
    reason: "unsupported_platform",
    message: "Reminders can only be scheduled in the Android app.",
  };
}

export async function getScheduledReminder(
  _actionId: string
): Promise<string | null> {
  return null;
}

export async function cancelReminder(_actionId: string): Promise<void> {
  return;
}
