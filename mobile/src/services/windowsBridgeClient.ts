import type { ActionRecord } from "../api/client";
import { parseCalendarPayload } from "./calendarTypes";
import { parseReminderPayload } from "./reminderTypes";

export const WINDOWS_BRIDGE_URL = "http://127.0.0.1:8765";

async function bridgeFetch<T>(
  path: string,
  options: RequestInit = {},
  timeoutMs = 3000
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${WINDOWS_BRIDGE_URL}${path}`, {
      ...options,
      headers: {
        Accept: "application/json",
        ...(options.body ? { "Content-Type": "application/json" } : {}),
        ...(options.headers ?? {}),
      },
      signal: controller.signal,
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(
        typeof data?.detail === "string"
          ? data.detail
          : `Bridge returned ${response.status}`
      );
    }
    return data as T;
  } finally {
    clearTimeout(timer);
  }
}

export async function checkBridgeHealth(): Promise<boolean> {
  try {
    const data = await bridgeFetch<{ status?: string }>("/health", {
      method: "GET",
    }, 1500);
    return data?.status === "ok";
  } catch {
    return false;
  }
}

export async function bridgeScheduleReminder(
  action: ActionRecord,
  reschedule = false
): Promise<
  | { ok: true; referenceId: string; triggerAt: string }
  | { ok: false; message: string }
> {
  const payload = parseReminderPayload(action);
  if (!payload) {
    return { ok: false, message: "Reminder date or time is missing." };
  }
  try {
    const res = await bridgeFetch<{
      ok: boolean;
      reference_id: string;
      trigger_at: string;
    }>("/reminder/schedule", {
      method: "POST",
      body: JSON.stringify({
        action_id: action.id,
        description: payload.description,
        date: payload.date,
        time: payload.time,
        timezone: payload.timezone,
        reschedule,
      }),
    });
    return {
      ok: true,
      referenceId: res.reference_id,
      triggerAt: res.trigger_at,
    };
  } catch (error) {
    return {
      ok: false,
      message:
        error instanceof Error
          ? error.message
          : "Could not schedule reminder on laptop.",
    };
  }
}

export async function bridgeCancelReminder(actionId: string): Promise<boolean> {
  try {
    await bridgeFetch(`/reminder/${encodeURIComponent(actionId)}`, {
      method: "DELETE",
    });
    return true;
  } catch {
    return false;
  }
}

export async function bridgeOpenCalendar(action: ActionRecord): Promise<
  | { ok: true; operation: string; url?: string }
  | { ok: false; message: string }
> {
  const payload = parseCalendarPayload(action);
  if (!payload) {
    return { ok: false, message: "Calendar date or time is missing." };
  }
  try {
    const res = await bridgeFetch<{
      ok: boolean;
      operation: string;
      url?: string;
    }>("/calendar/open", {
      method: "POST",
      body: JSON.stringify({
        title: payload.title,
        date: payload.date,
        time: payload.time,
        timezone: payload.timezone,
        location: payload.location ?? "",
        mode: "google",
      }),
    });
    return { ok: true, operation: res.operation, url: res.url };
  } catch (error) {
    return {
      ok: false,
      message:
        error instanceof Error
          ? error.message
          : "Could not open calendar on laptop.",
    };
  }
}

export async function bridgeOpenWhatsApp(options: {
  phone: string | null;
  recipientName: string;
  message: string;
}): Promise<{ ok: true; method: string } | { ok: false; message: string }> {
  try {
    const res = await bridgeFetch<{ ok: boolean; method: string }>(
      "/whatsapp/open",
      {
        method: "POST",
        body: JSON.stringify({
          phone: options.phone,
          recipient_name: options.recipientName,
          message: options.message,
          mode: "desktop",
        }),
      }
    );
    return { ok: true, method: res.method };
  } catch (error) {
    return {
      ok: false,
      message:
        error instanceof Error
          ? error.message
          : "Could not open WhatsApp on laptop.",
    };
  }
}

export async function bridgeTestReminder(
  description = "Take your medicine — EldenOS is ready!"
): Promise<boolean> {
  try {
    await bridgeFetch("/reminder/test", {
      method: "POST",
      body: JSON.stringify({ description }),
    });
    return true;
  } catch {
    return false;
  }
}
