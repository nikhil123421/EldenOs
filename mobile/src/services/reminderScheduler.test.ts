import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  scheduleNotificationAsync: vi.fn(),
  getAllScheduledNotificationsAsync: vi.fn(),
  cancelScheduledNotificationAsync: vi.fn(),
  setNotificationChannelAsync: vi.fn(),
  getPermissionsAsync: vi.fn(),
  requestPermissionsAsync: vi.fn(),
  getExactAlarmPermissionsAsync: vi.fn(),
  requestExactAlarmPermissionsAsync: vi.fn(),
  setNotificationHandler: vi.fn(),
  getItem: vi.fn(),
  setItem: vi.fn(),
  removeItem: vi.fn(),
}));

vi.mock("react-native", () => ({
  Platform: { OS: "android" },
}));

vi.mock("expo-notifications", () => ({
  AndroidImportance: { HIGH: 6 },
  SchedulableTriggerInputTypes: { DATE: "date" },
  setNotificationHandler: mocks.setNotificationHandler,
  setNotificationChannelAsync: mocks.setNotificationChannelAsync,
  getPermissionsAsync: mocks.getPermissionsAsync,
  requestPermissionsAsync: mocks.requestPermissionsAsync,
  getExactAlarmPermissionsAsync: mocks.getExactAlarmPermissionsAsync,
  requestExactAlarmPermissionsAsync: mocks.requestExactAlarmPermissionsAsync,
  getAllScheduledNotificationsAsync: mocks.getAllScheduledNotificationsAsync,
  scheduleNotificationAsync: mocks.scheduleNotificationAsync,
  cancelScheduledNotificationAsync: mocks.cancelScheduledNotificationAsync,
}));

vi.mock("@react-native-async-storage/async-storage", () => ({
  default: {
    getItem: mocks.getItem,
    setItem: mocks.setItem,
    removeItem: mocks.removeItem,
  },
}));

import type { ActionRecord } from "../api/client";
import {
  cancelReminder,
  ensureReminderPermissions,
  getScheduledReminder,
  scheduleReminder,
} from "./reminderScheduler";

function makeAction(overrides: Partial<ActionRecord> = {}): ActionRecord {
  return {
    id: "action-1",
    plan_id: "plan-1",
    position: 0,
    action_type: "reminder",
    title: "Take medicine",
    payload: {
      description: "Take medicine",
      date: "2099-11-30",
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

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getItem.mockResolvedValue(null);
  mocks.setItem.mockResolvedValue(undefined);
  mocks.removeItem.mockResolvedValue(undefined);
  mocks.getAllScheduledNotificationsAsync.mockResolvedValue([]);
  mocks.getPermissionsAsync.mockResolvedValue({
    granted: true,
    canAskAgain: true,
  });
  mocks.requestPermissionsAsync.mockResolvedValue({
    granted: true,
    canAskAgain: true,
  });
  mocks.getExactAlarmPermissionsAsync.mockResolvedValue({ granted: true });
  mocks.requestExactAlarmPermissionsAsync.mockResolvedValue({ granted: true });
  mocks.scheduleNotificationAsync.mockResolvedValue("notif-1");
});

describe("ensureReminderPermissions", () => {
  it("creates the channel and returns granted", async () => {
    const result = await ensureReminderPermissions();

    expect(result.granted).toBe(true);
    expect(result.exactAlarm).toBe(true);
    expect(mocks.setNotificationChannelAsync).toHaveBeenCalledWith(
      "reminders",
      expect.objectContaining({ name: "EldenOS Reminders" })
    );
  });

  it("returns a clear denial when permission is refused", async () => {
    mocks.getPermissionsAsync.mockResolvedValue({
      granted: false,
      canAskAgain: true,
    });
    mocks.requestPermissionsAsync.mockResolvedValue({
      granted: false,
      canAskAgain: true,
    });

    const result = await ensureReminderPermissions();

    expect(result.granted).toBe(false);
    expect(result.message).toContain("Notification permission");
  });
});

describe("scheduleReminder", () => {
  it("schedules a valid future reminder", async () => {
    const result = await scheduleReminder(makeAction(), true);

    expect(result.scheduled).toBe(true);
    if (result.scheduled) {
      expect(result.notificationId).toBe("notif-1");
      expect(result.reused).toBe(false);
      expect(result.exactAlarm).toBe(true);
    }
    expect(mocks.scheduleNotificationAsync).toHaveBeenCalledTimes(1);
    expect(mocks.setItem).toHaveBeenCalledWith(
      "eldenos:reminder:action-1",
      "notif-1"
    );
  });

  it("reuses an existing scheduled notification", async () => {
    mocks.getAllScheduledNotificationsAsync.mockResolvedValue([
      {
        identifier: "notif-existing",
        content: { data: { eldenosActionId: "action-1" } },
      },
    ]);

    const result = await scheduleReminder(makeAction());

    expect(result.scheduled).toBe(true);
    if (result.scheduled) {
      expect(result.notificationId).toBe("notif-existing");
      expect(result.reused).toBe(true);
    }
    expect(mocks.scheduleNotificationAsync).not.toHaveBeenCalled();
  });

  it("does not schedule a past reminder", async () => {
    const result = await scheduleReminder(
      makeAction({
        payload: {
          description: "Take medicine",
          date: "2020-01-01",
          time: "08:00",
          timezone: "Asia/Kolkata",
        },
      })
    );

    expect(result.scheduled).toBe(false);
    if (!result.scheduled) {
      expect(result.reason).toBe("past_time");
    }
    expect(mocks.scheduleNotificationAsync).not.toHaveBeenCalled();
  });

  it("rejects a missing payload field", async () => {
    const result = await scheduleReminder(
      makeAction({ payload: { description: "Take medicine" } })
    );

    expect(result.scheduled).toBe(false);
    if (!result.scheduled) {
      expect(result.reason).toBe("invalid_payload");
    }
  });

  it("rejects a missing description", async () => {
    const result = await scheduleReminder(
      makeAction({
        payload: {
          date: "2099-11-30",
          time: "20:00",
          timezone: "Asia/Kolkata",
        },
      })
    );

    expect(result.scheduled).toBe(false);
    if (!result.scheduled) {
      expect(result.reason).toBe("invalid_payload");
    }
  });

  it("reports a native scheduling failure", async () => {
    mocks.scheduleNotificationAsync.mockRejectedValue(
      new Error("native failure")
    );

    const result = await scheduleReminder(makeAction());

    expect(result.scheduled).toBe(false);
    if (!result.scheduled) {
      expect(result.reason).toBe("schedule_failed");
    }
  });

  it("does not duplicate a reminder on a second call", async () => {
    const scheduled: Array<{ identifier: string; content: unknown }> = [];
    mocks.scheduleNotificationAsync.mockImplementation(
      async (request: { identifier?: string; content: unknown }) => {
        const id = request.identifier ?? "notif-1";
        scheduled.push({ identifier: id, content: request.content });
        return id;
      }
    );
    mocks.getAllScheduledNotificationsAsync.mockImplementation(
      async () => scheduled
    );

    const first = await scheduleReminder(makeAction());
    const second = await scheduleReminder(makeAction());

    expect(first.scheduled).toBe(true);
    expect(second.scheduled).toBe(true);
    if (second.scheduled) {
      expect(second.reused).toBe(true);
    }
    expect(mocks.scheduleNotificationAsync).toHaveBeenCalledTimes(1);
  });
});

describe("getScheduledReminder and cancelReminder", () => {
  it("finds a scheduled notification by action ID", async () => {
    mocks.getAllScheduledNotificationsAsync.mockResolvedValue([
      {
        identifier: "notif-existing",
        content: { data: { eldenosActionId: "action-1" } },
      },
    ]);

    await expect(getScheduledReminder("action-1")).resolves.toBe(
      "notif-existing"
    );
  });

  it("cancels the scheduled notification and clears storage", async () => {
    mocks.getAllScheduledNotificationsAsync.mockResolvedValue([
      {
        identifier: "notif-existing",
        content: { data: { eldenosActionId: "action-1" } },
      },
    ]);

    await cancelReminder("action-1");

    expect(mocks.cancelScheduledNotificationAsync).toHaveBeenCalledWith(
      "notif-existing"
    );
    expect(mocks.removeItem).toHaveBeenCalledWith(
      "eldenos:reminder:action-1"
    );
  });
});
