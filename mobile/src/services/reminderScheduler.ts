/**
 * Android/iOS local reminder scheduling with Expo Notifications.
 *
 * The action ID is the stable identity of a reminder. Before scheduling, the
 * service checks both Expo's scheduled notifications and a small AsyncStorage
 * mapping so a retry after a failed result report reuses the existing
 * notification instead of scheduling a duplicate.
 */

import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";

import type { ActionRecord } from "../api/client";
import {
  computeReminderDate,
  parseReminderPayload,
  type ReminderPermissionResult,
  type ReminderScheduleResult,
} from "./reminderTypes";

export type {
  ReminderPermissionResult,
  ReminderScheduleResult,
} from "./reminderTypes";

const CHANNEL_ID = "reminders";
const STORAGE_PREFIX = "eldenos:reminder:";

if (Platform.OS !== "web") {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

function storageKey(actionId: string): string {
  return `${STORAGE_PREFIX}${actionId}`;
}

async function ensureChannel(): Promise<void> {
  if (Platform.OS !== "android") {
    return;
  }

  await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
    name: "EldenOS Reminders",
    importance: Notifications.AndroidImportance.HIGH,
    vibrationPattern: [0, 250, 250, 250],
    enableVibrate: true,
    sound: "default",
    showBadge: true,
    description: "Reminders scheduled by EldenOS",
  });
}

export async function ensureReminderPermissions(): Promise<ReminderPermissionResult> {
  if (Platform.OS === "web") {
    return {
      granted: false,
      exactAlarm: false,
      canAskAgain: false,
      message: "Reminders can only be scheduled in the Android app.",
    };
  }

  await ensureChannel();

  let permissions = await Notifications.getPermissionsAsync();
  if (!permissions.granted) {
    permissions = await Notifications.requestPermissionsAsync();
  }

  if (!permissions.granted) {
    return {
      granted: false,
      exactAlarm: false,
      canAskAgain: permissions.canAskAgain,
      message: permissions.canAskAgain
        ? "Notification permission is needed to schedule reminders. Please allow notifications and try again."
        : "Notifications are blocked. Open Android settings, allow notifications for EldenOS, then try again.",
    };
  }

  let exactAlarm = false;
  if (Platform.OS === "android") {
    try {
      const exact = await Notifications.getExactAlarmPermissionsAsync();
      exactAlarm = exact.granted;
      if (!exactAlarm) {
        const requested = await Notifications.requestExactAlarmPermissionsAsync();
        exactAlarm = requested.granted;
      }
    } catch {
      exactAlarm = false;
    }
  }

  return {
    granted: true,
    exactAlarm,
    canAskAgain: permissions.canAskAgain,
    message: exactAlarm
      ? "Notifications are ready."
      : "Notifications are ready. Android may deliver this reminder approximately because exact-alarm permission is unavailable.",
  };
}

export async function getScheduledReminder(
  actionId: string
): Promise<string | null> {
  if (Platform.OS === "web") {
    return null;
  }

  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  const match = scheduled.find(
    (item) => item.content.data?.eldenosActionId === actionId
  );
  if (match) {
    await AsyncStorage.setItem(storageKey(actionId), match.identifier);
    return match.identifier;
  }

  const stored = await AsyncStorage.getItem(storageKey(actionId));
  if (stored) {
    const stillExists = scheduled.some((item) => item.identifier === stored);
    if (stillExists) {
      return stored;
    }
    await AsyncStorage.removeItem(storageKey(actionId));
  }

  return null;
}

export async function scheduleReminder(
  action: ActionRecord,
  exactAlarm = false
): Promise<ReminderScheduleResult> {
  if (Platform.OS === "web") {
    return {
      scheduled: false,
      reason: "unsupported_platform",
      message: "Reminders can only be scheduled in the Android app.",
    };
  }

  if (action.action_type !== "reminder") {
    return {
      scheduled: false,
      reason: "invalid_payload",
      message: "This action is not a reminder.",
    };
  }

  const payload = parseReminderPayload(action);
  if (!payload) {
    return {
      scheduled: false,
      reason: "invalid_payload",
      message: "This reminder is missing its description, date or time.",
    };
  }

  const computed = computeReminderDate(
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

  if (computed.date.getTime() <= Date.now()) {
    return {
      scheduled: false,
      reason: "past_time",
      message:
        "This reminder time has already passed. Please update the plan with a future time.",
    };
  }

  const existing = await getScheduledReminder(action.id);
  if (existing) {
    return {
      scheduled: true,
      notificationId: existing,
      reused: true,
      triggerDate: computed.date.toISOString(),
      exactAlarm,
      message: "This reminder is already scheduled.",
    };
  }

  try {
    const notificationId = await Notifications.scheduleNotificationAsync({
      identifier: action.id,
      content: {
        title: "EldenOS reminder",
        body: payload.description,
        sound: "default",
        data: {
          eldenosActionId: action.id,
          type: "medicine_reminder",
        },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: computed.date,
        channelId: CHANNEL_ID,
      },
    });

    await AsyncStorage.setItem(storageKey(action.id), notificationId);

    return {
      scheduled: true,
      notificationId,
      reused: false,
      triggerDate: computed.date.toISOString(),
      exactAlarm,
      message: "Reminder scheduled.",
    };
  } catch {
    return {
      scheduled: false,
      reason: "schedule_failed",
      message: "Android could not schedule this reminder. Please try again.",
    };
  }
}

export async function cancelReminder(actionId: string): Promise<void> {
  if (Platform.OS === "web") {
    return;
  }

  const notificationId = await getScheduledReminder(actionId);
  if (notificationId) {
    await Notifications.cancelScheduledNotificationAsync(notificationId);
  }
  await AsyncStorage.removeItem(storageKey(actionId));
}
