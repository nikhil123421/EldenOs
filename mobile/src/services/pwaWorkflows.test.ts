import { describe, expect, it, vi } from "vitest";

vi.mock("react-native", () => ({
  Platform: { OS: "web" },
  Linking: { openURL: vi.fn() },
}));

vi.mock("@react-native-async-storage/async-storage", () => ({
  default: {
    getItem: vi.fn().mockResolvedValue(null),
    setItem: vi.fn().mockResolvedValue(undefined),
  },
}));

import type { ActionRecord } from "../api/client";
import { getWebCalendarDraftUrl, scheduleCalendarEvent } from "./calendarScheduler.web";
import { createSavedContact, findContactByName } from "./contactsBook";
import { executeWhatsAppActions } from "./executionOrchestrator";
import { scheduleReminder } from "./reminderScheduler.web";
import { buildReminderIcs } from "./reminderTypes";
import { buildWhatsAppUrl, normalizePhoneNumber } from "./whatsappTypes";

function makeAction(
  overrides: Partial<ActionRecord> & { action_type: ActionRecord["action_type"] }
): ActionRecord {
  return {
    id: "act-123",
    plan_id: "plan-456",
    position: 0,
    title: "Test action",
    payload: {},
    missing_fields: [],
    status: "awaiting_device_execution",
    result: null,
    error_message: null,
    created_at: "2026-11-30T09:00:00Z",
    updated_at: "2026-11-30T09:00:00Z",
    ...overrides,
  };
}

describe("PWA honest workflows", () => {
  it("builds a valid .ics reminder without claiming native scheduling", async () => {
    const reminder = makeAction({
      action_type: "reminder",
      title: "दवाई लेना",
      payload: {
        description: "दवाई लेना",
        date: "2026-12-01",
        time: "08:00",
        timezone: "Asia/Kolkata",
      },
    });

    const webResult = await scheduleReminder(reminder);
    expect(webResult.scheduled).toBe(false);
    if (!webResult.scheduled) {
      expect(webResult.reason).toBe("unsupported_platform");
    }

    const ics = buildReminderIcs(reminder);
    expect(ics).not.toBeNull();
    expect(ics).toContain("BEGIN:VCALENDAR");
    expect(ics).toContain("SUMMARY:दवाई लेना");
    expect(ics).toContain("BEGIN:VALARM");
    expect(ics).toContain("UID:eldenos-act-123@eldenos.local");
  });

  it("calendar web stub returns unsupported_platform and generates valid Google Calendar draft URL", async () => {
    const calendarAction = makeAction({
      action_type: "calendar_event",
      title: "Doctor appointment",
      payload: {
        title: "Doctor appointment",
        date: "2026-12-01",
        time: "10:00",
        timezone: "Asia/Kolkata",
        location: "Apollo Clinic",
      },
    });

    const webResult = await scheduleCalendarEvent(calendarAction);
    expect(webResult.scheduled).toBe(false);
    if (!webResult.scheduled) {
      expect(webResult.reason).toBe("unsupported_platform");
    }

    const url = getWebCalendarDraftUrl(calendarAction);
    expect(url).toContain("https://calendar.google.com/calendar/render?");
    expect(url).toContain("Doctor+appointment");
    expect(url).toContain("Apollo+Clinic");
  });

  it("supports WhatsApp web phone normalization and preserves Hindi/Hinglish message body", async () => {
    const normalized = normalizePhoneNumber("9876543210", "+91");
    expect(normalized.ok).toBe(true);
    if (!normalized.ok) return;

    const urlResult = buildWhatsAppUrl(
      normalized.e164,
      "मैं appointment के बाद मिलूंगा"
    );
    expect(urlResult.ok).toBe(true);
    if (!urlResult.ok) return;
    expect(urlResult.url).toContain("https://wa.me/919876543210?text=");
    expect(urlResult.url).toContain(
      encodeURIComponent("मैं appointment के बाद मिलूंगा")
    );

    const whatsappAction = makeAction({
      action_type: "whatsapp_message",
      title: "Message Rahul",
      payload: {
        recipient_name: "Rahul",
        message_body: "मैं appointment के बाद मिलूंगा",
      },
    });

    const report = vi.fn().mockResolvedValue({
      plan_id: "plan-456",
      status: "completed",
      actions: [{ ...whatsappAction, status: "succeeded" }],
      message: "Updated",
    });

    const outcome = await executeWhatsAppActions([whatsappAction], {
      platform: "web",
      prepare: async () => ({
        status: "opened",
        recipientSelection: "confirmed",
        url: urlResult.url,
      }),
      report,
    });

    expect(outcome.opened).toBe(1);
    expect(report).toHaveBeenCalledWith("act-123", {
      status: "succeeded",
      result: {
        platform: "web",
        operation: "whatsapp_composer_opened",
        recipient_selection: "confirmed",
        send_method: "click_to_chat",
      },
    });
  });

  it("matches saved contacts for zero-prompt WhatsApp launch", () => {
    const rahul = createSavedContact("Rahul Sharma", "9876543210", "+91");
    expect(rahul.ok).toBe(true);
    if (!rahul.ok) return;

    const matched = findContactByName([rahul.contact], "Rahul");
    expect(matched?.phoneE164).toBe("+919876543210");
  });
});
