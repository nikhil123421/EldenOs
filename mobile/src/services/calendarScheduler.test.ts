import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getCalendarPermissions: vi.fn(),
  requestCalendarPermissions: vi.fn(),
  getCalendars: vi.fn(),
  eventGet: vi.fn(),
  eventDelete: vi.fn(),
  calendarCreateEvent: vi.fn(),
  calendarListEvents: vi.fn(),
  getItem: vi.fn(),
  setItem: vi.fn(),
  removeItem: vi.fn(),
}));

vi.mock("react-native", () => ({
  Platform: { OS: "android" },
}));

vi.mock("@react-native-async-storage/async-storage", () => ({
  default: {
    getItem: mocks.getItem,
    setItem: mocks.setItem,
    removeItem: mocks.removeItem,
  },
}));

vi.mock("expo-calendar", () => {
  class MockExpoCalendarEvent {
    id: string;
    calendarId: string;
    title: string;
    notes?: string;
    constructor(data: any) {
      this.id = data.id;
      this.calendarId = data.calendarId ?? "cal-1";
      this.title = data.title ?? "Event";
      this.notes = data.notes;
    }
    delete = mocks.eventDelete;
    static get = mocks.eventGet;
  }

  class MockExpoCalendar {
    id: string;
    title: string;
    allowsModifications: boolean;
    isPrimary?: boolean;
    isSynced?: boolean;
    accessLevel?: string;
    constructor(data: any) {
      this.id = data.id;
      this.title = data.title;
      this.allowsModifications = data.allowsModifications;
      this.isPrimary = data.isPrimary;
      this.isSynced = data.isSynced;
      this.accessLevel = data.accessLevel;
    }
    createEvent = mocks.calendarCreateEvent;
    listEvents = mocks.calendarListEvents;
  }

  return {
    CalendarAccessLevel: {
      CONTRIBUTOR: "contributor",
      EDITOR: "editor",
      FREEBUSY: "freebusy",
      OVERRIDE: "override",
      OWNER: "owner",
      READ: "read",
      RESPOND: "respond",
      ROOT: "root",
      NONE: "none",
    },
    getCalendarPermissions: mocks.getCalendarPermissions,
    requestCalendarPermissions: mocks.requestCalendarPermissions,
    getCalendars: mocks.getCalendars,
    ExpoCalendar: MockExpoCalendar,
    ExpoCalendarEvent: MockExpoCalendarEvent,
  };
});

import type { ActionRecord } from "../api/client";
import {
  deleteCalendarEvent,
  ensureCalendarPermissions,
  findExistingCalendarEvent,
  scheduleCalendarEvent,
  selectWritableCalendar,
} from "./calendarScheduler";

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

function makeCalendar(overrides: Record<string, any> = {}) {
  const { ExpoCalendar } = vi.importActual("expo-calendar") as any;
  return {
    id: "cal-1",
    title: "Personal",
    allowsModifications: true,
    isPrimary: true,
    isSynced: true,
    accessLevel: "owner",
    createEvent: mocks.calendarCreateEvent,
    listEvents: mocks.calendarListEvents,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getItem.mockResolvedValue(null);
  mocks.setItem.mockResolvedValue(undefined);
  mocks.removeItem.mockResolvedValue(undefined);
  mocks.getCalendarPermissions.mockResolvedValue({
    granted: true,
    canAskAgain: true,
  });
  mocks.requestCalendarPermissions.mockResolvedValue({
    granted: true,
    canAskAgain: true,
  });
  mocks.getCalendars.mockResolvedValue([makeCalendar()]);
  mocks.calendarCreateEvent.mockResolvedValue({
    id: "event-123",
    title: "Doctor appointment",
  });
  mocks.calendarListEvents.mockResolvedValue([]);
  mocks.eventGet.mockResolvedValue(null);
  mocks.eventDelete.mockResolvedValue(undefined);
});

describe("ensureCalendarPermissions", () => {
  it("returns granted when permissions are already available", async () => {
    const result = await ensureCalendarPermissions();

    expect(result.granted).toBe(true);
    expect(mocks.requestCalendarPermissions).not.toHaveBeenCalled();
  });

  it("requests permission when not initially granted", async () => {
    mocks.getCalendarPermissions.mockResolvedValue({
      granted: false,
      canAskAgain: true,
    });
    mocks.requestCalendarPermissions.mockResolvedValue({
      granted: true,
      canAskAgain: true,
    });

    const result = await ensureCalendarPermissions();

    expect(result.granted).toBe(true);
    expect(mocks.requestCalendarPermissions).toHaveBeenCalledTimes(1);
  });

  it("returns a user-friendly denial message when permission is refused", async () => {
    mocks.getCalendarPermissions.mockResolvedValue({
      granted: false,
      canAskAgain: true,
    });
    mocks.requestCalendarPermissions.mockResolvedValue({
      granted: false,
      canAskAgain: true,
    });

    const result = await ensureCalendarPermissions();

    expect(result.granted).toBe(false);
    expect(result.message).toContain("Calendar permission is needed");
  });
});

describe("selectWritableCalendar", () => {
  it("prefers primary and synced writable calendar", () => {
    const primarySynced = makeCalendar({
      id: "cal-primary-synced",
      isPrimary: true,
      isSynced: true,
      title: "Primary Synced",
    });
    const syncedOnly = makeCalendar({
      id: "cal-synced",
      isPrimary: false,
      isSynced: true,
      title: "Synced Only",
    });
    const otherWritable = makeCalendar({
      id: "cal-other",
      isPrimary: false,
      isSynced: false,
      title: "Other",
    });

    const selected = selectWritableCalendar([
      otherWritable,
      syncedOnly,
      primarySynced,
    ] as any);
    expect(selected?.id).toBe("cal-primary-synced");
  });

  it("prefers primary calendar when primary+synced is not available", () => {
    const primary = makeCalendar({
      id: "cal-primary",
      isPrimary: true,
      isSynced: false,
    });
    const other = makeCalendar({
      id: "cal-other",
      isPrimary: false,
      isSynced: false,
    });

    const selected = selectWritableCalendar([other, primary] as any);
    expect(selected?.id).toBe("cal-primary");
  });

  it("prefers synced calendar when primary is not available", () => {
    const synced = makeCalendar({
      id: "cal-synced",
      isPrimary: false,
      isSynced: true,
    });
    const other = makeCalendar({
      id: "cal-other",
      isPrimary: false,
      isSynced: false,
    });

    const selected = selectWritableCalendar([other, synced] as any);
    expect(selected?.id).toBe("cal-synced");
  });

  it("filters out calendars where allowsModifications is false", () => {
    const readOnly = makeCalendar({
      id: "cal-ro",
      allowsModifications: false,
    });

    const selected = selectWritableCalendar([readOnly] as any);
    expect(selected).toBeNull();
  });

  it("filters out calendars with read-only access levels", () => {
    const readLevel = makeCalendar({
      id: "cal-read",
      allowsModifications: true,
      accessLevel: "read",
    });

    const selected = selectWritableCalendar([readLevel] as any);
    expect(selected).toBeNull();
  });

  it("returns null when no calendars are available", () => {
    expect(selectWritableCalendar([])).toBeNull();
  });
});

describe("scheduleCalendarEvent", () => {
  it("schedules a valid future calendar event and returns actual event ID", async () => {
    const result = await scheduleCalendarEvent(makeAction());

    expect(result.scheduled).toBe(true);
    if (result.scheduled) {
      expect(result.eventId).toBe("event-123");
      expect(result.calendarTitle).toBe("Personal");
      expect(result.reused).toBe(false);
      expect(result.message).toBe("Calendar event created.");
    }
    expect(mocks.calendarCreateEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Doctor appointment",
        location: "City Clinic",
        timeZone: "Asia/Kolkata",
        notes: "EldenOS action ID: action-cal-1",
      })
    );
    expect(mocks.setItem).toHaveBeenCalledWith(
      "eldenos:calendar:action-cal-1",
      "event-123"
    );
  });

  it("rejects non-calendar_event actions", async () => {
    const result = await scheduleCalendarEvent(
      makeAction({ action_type: "reminder" })
    );

    expect(result.scheduled).toBe(false);
    if (!result.scheduled) {
      expect(result.reason).toBe("invalid_payload");
    }
  });

  it("rejects actions with missing required fields in payload", async () => {
    const result = await scheduleCalendarEvent(
      makeAction({
        payload: { title: "", date: "2099-11-30", time: "10:00" },
      })
    );

    expect(result.scheduled).toBe(false);
    if (!result.scheduled) {
      expect(result.reason).toBe("invalid_payload");
    }
  });

  it("rejects past calendar event times", async () => {
    const result = await scheduleCalendarEvent(
      makeAction({
        payload: {
          title: "Past visit",
          date: "2020-01-01",
          time: "10:00",
          timezone: "Asia/Kolkata",
        },
      })
    );

    expect(result.scheduled).toBe(false);
    if (!result.scheduled) {
      expect(result.reason).toBe("past_time");
      expect(result.message).toContain("already passed");
    }
  });

  it("fails gracefully when calendar permission is denied", async () => {
    mocks.getCalendarPermissions.mockResolvedValue({
      granted: false,
      canAskAgain: false,
    });
    mocks.requestCalendarPermissions.mockResolvedValue({
      granted: false,
      canAskAgain: false,
    });

    const result = await scheduleCalendarEvent(makeAction());

    expect(result.scheduled).toBe(false);
    if (!result.scheduled) {
      expect(result.reason).toBe("permission_denied");
    }
  });

  it("returns no_writable_calendar when device provides no writable calendar", async () => {
    mocks.getCalendars.mockResolvedValue([
      makeCalendar({ allowsModifications: false }),
    ]);

    const result = await scheduleCalendarEvent(makeAction());

    expect(result.scheduled).toBe(false);
    if (!result.scheduled) {
      expect(result.reason).toBe("no_writable_calendar");
      expect(result.message).toContain("writable calendar");
    }
  });

  it("handles calendar native createEvent failure", async () => {
    mocks.calendarCreateEvent.mockRejectedValue(new Error("Native crash"));

    const result = await scheduleCalendarEvent(makeAction());

    expect(result.scheduled).toBe(false);
    if (!result.scheduled) {
      expect(result.reason).toBe("schedule_failed");
    }
  });
});

describe("idempotency and duplicate prevention", () => {
  it("reuses existing calendar event from AsyncStorage mapping", async () => {
    mocks.getItem.mockResolvedValue("existing-event-id");
    mocks.eventGet.mockResolvedValue({
      id: "existing-event-id",
      calendarId: "cal-1",
      notes: "EldenOS action ID: action-cal-1",
    });

    const result = await scheduleCalendarEvent(makeAction());

    expect(result.scheduled).toBe(true);
    if (result.scheduled) {
      expect(result.reused).toBe(true);
      expect(result.eventId).toBe("existing-event-id");
      expect(result.message).toContain("already created");
    }
    expect(mocks.calendarCreateEvent).not.toHaveBeenCalled();
  });

  it("recovers and reuses event through notes search when AsyncStorage mapping is lost", async () => {
    mocks.getItem.mockResolvedValue(null);
    mocks.calendarListEvents.mockResolvedValue([
      {
        id: "recovered-event-id",
        title: "Doctor appointment",
        notes: "EldenOS action ID: action-cal-1",
      },
    ]);

    const result = await scheduleCalendarEvent(makeAction());

    expect(result.scheduled).toBe(true);
    if (result.scheduled) {
      expect(result.reused).toBe(true);
      expect(result.eventId).toBe("recovered-event-id");
    }
    expect(mocks.calendarCreateEvent).not.toHaveBeenCalled();
    expect(mocks.setItem).toHaveBeenCalledWith(
      "eldenos:calendar:action-cal-1",
      "recovered-event-id"
    );
  });

  it("removes stale AsyncStorage mapping and creates new event if stored event was deleted from device", async () => {
    mocks.getItem.mockResolvedValue("deleted-event-id");
    mocks.eventGet.mockRejectedValue(new Error("Event not found"));
    mocks.calendarListEvents.mockResolvedValue([]);

    const result = await scheduleCalendarEvent(makeAction());

    expect(mocks.removeItem).toHaveBeenCalledWith("eldenos:calendar:action-cal-1");
    expect(result.scheduled).toBe(true);
    if (result.scheduled) {
      expect(result.reused).toBe(false);
      expect(result.eventId).toBe("event-123");
    }
    expect(mocks.calendarCreateEvent).toHaveBeenCalledTimes(1);
  });

  it("deleteCalendarEvent deletes existing event and removes storage mapping", async () => {
    mocks.getItem.mockResolvedValue("event-to-delete");
    const mockEvent = { delete: mocks.eventDelete };
    mocks.eventGet.mockResolvedValue(mockEvent);

    await deleteCalendarEvent("action-cal-1");

    expect(mocks.eventGet).toHaveBeenCalledWith("event-to-delete");
    expect(mocks.eventDelete).toHaveBeenCalledTimes(1);
    expect(mocks.removeItem).toHaveBeenCalledWith("eldenos:calendar:action-cal-1");
  });
});
