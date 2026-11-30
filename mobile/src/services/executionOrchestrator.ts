/**
 * Pure orchestration for reminder and calendar actions.
 *
 * The hook supplies the real schedulers and result reporter. Keeping this logic
 * separate makes the reporting-failure, mixed-actions and retry behavior unit-testable
 * without a physical device or a running backend.
 */

import type {
  ActionRecord,
  ActionResultRequest,
  PlanExecutionResponse,
} from "../api/client";
import type { CalendarScheduleResult } from "./calendarTypes";
import type { ReminderScheduleResult } from "./reminderTypes";

export type ReminderExecutionDeps = {
  schedule: (action: ActionRecord) => Promise<ReminderScheduleResult>;
  report: (
    actionId: string,
    payload: ActionResultRequest
  ) => Promise<PlanExecutionResponse>;
};

export type ReminderExecutionOutcome = {
  latest: PlanExecutionResponse | null;
  scheduled: number;
  failed: number;
  reportError: string | null;
};

export type CalendarExecutionDeps = {
  schedule: (action: ActionRecord) => Promise<CalendarScheduleResult>;
  report: (
    actionId: string,
    payload: ActionResultRequest
  ) => Promise<PlanExecutionResponse>;
};

export type CalendarExecutionOutcome = {
  latest: PlanExecutionResponse | null;
  scheduled: number;
  failed: number;
  reportError: string | null;
};

export type PlanExecutionDeps = {
  scheduleReminder?: (action: ActionRecord) => Promise<ReminderScheduleResult>;
  scheduleCalendar?: (action: ActionRecord) => Promise<CalendarScheduleResult>;
  report: (
    actionId: string,
    payload: ActionResultRequest
  ) => Promise<PlanExecutionResponse>;
};

export type PlanExecutionOutcome = {
  latest: PlanExecutionResponse | null;
  scheduledReminders: number;
  failedReminders: number;
  scheduledCalendars: number;
  failedCalendars: number;
  reportError: string | null;
};

/**
 * Executes approved reminder actions. Preserved for backwards compatibility with Prompt 7.
 */
export async function executeReminderActions(
  actions: ActionRecord[],
  deps: ReminderExecutionDeps
): Promise<ReminderExecutionOutcome> {
  let latest: PlanExecutionResponse | null = null;
  let scheduled = 0;
  let failed = 0;
  let reportError: string | null = null;

  for (const action of actions) {
    if (
      action.action_type !== "reminder" ||
      action.status !== "awaiting_device_execution"
    ) {
      continue;
    }

    const result = await deps.schedule(action);

    if (result.scheduled) {
      scheduled += 1;
      try {
        latest = await deps.report(action.id, {
          status: "succeeded",
          result: {
            platform: "android",
            operation: "notification_scheduled",
            reference_id: result.notificationId,
            exact_alarm: result.exactAlarm,
            trigger_at: result.triggerDate,
          },
        });
      } catch {
        reportError =
          "The reminder was scheduled on this device, but EldenOS could not record it. Please retry to sync.";
        break;
      }
    } else {
      failed += 1;
      try {
        latest = await deps.report(action.id, {
          status: "failed",
          error_message: result.message,
        });
      } catch {
        reportError =
          "EldenOS could not record the reminder failure. Please retry.";
        break;
      }
    }
  }

  return { latest, scheduled, failed, reportError };
}

/**
 * Executes approved calendar actions.
 */
export async function executeCalendarActions(
  actions: ActionRecord[],
  deps: CalendarExecutionDeps
): Promise<CalendarExecutionOutcome> {
  let latest: PlanExecutionResponse | null = null;
  let scheduled = 0;
  let failed = 0;
  let reportError: string | null = null;

  for (const action of actions) {
    if (
      action.action_type !== "calendar_event" ||
      action.status !== "awaiting_device_execution"
    ) {
      continue;
    }

    const result = await deps.schedule(action);

    if (result.scheduled) {
      scheduled += 1;
      try {
        latest = await deps.report(action.id, {
          status: "succeeded",
          result: {
            platform: "android",
            operation: "calendar_event_created",
            reference_id: result.eventId,
            calendar_title: result.calendarTitle,
          },
        });
      } catch {
        reportError =
          "The calendar event was created on this device, but EldenOS could not record it. Please retry to sync.";
        break;
      }
    } else {
      failed += 1;
      try {
        latest = await deps.report(action.id, {
          status: "failed",
          error_message: result.message,
        });
      } catch {
        reportError =
          "EldenOS could not record the calendar failure. Please retry.";
        break;
      }
    }
  }

  return { latest, scheduled, failed, reportError };
}

/**
 * Orchestrates all supported device actions across categories in a plan.
 * An individual action failure does not stop independent actions of another category
 * from being executed.
 */
export async function executePlanActions(
  actions: ActionRecord[],
  deps: PlanExecutionDeps
): Promise<PlanExecutionOutcome> {
  let latest: PlanExecutionResponse | null = null;
  let scheduledReminders = 0;
  let failedReminders = 0;
  let scheduledCalendars = 0;
  let failedCalendars = 0;
  let reportError: string | null = null;

  for (const action of actions) {
    if (action.status !== "awaiting_device_execution") {
      continue;
    }

    if (action.action_type === "reminder" && deps.scheduleReminder) {
      const result = await deps.scheduleReminder(action);

      if (result.scheduled) {
        scheduledReminders += 1;
        try {
          latest = await deps.report(action.id, {
            status: "succeeded",
            result: {
              platform: "android",
              operation: "notification_scheduled",
              reference_id: result.notificationId,
              exact_alarm: result.exactAlarm,
              trigger_at: result.triggerDate,
            },
          });
        } catch {
          reportError =
            "The reminder was scheduled on this device, but EldenOS could not record it. Please retry to sync.";
          break;
        }
      } else {
        failedReminders += 1;
        try {
          latest = await deps.report(action.id, {
            status: "failed",
            error_message: result.message,
          });
        } catch {
          reportError =
            "EldenOS could not record the reminder failure. Please retry.";
          break;
        }
      }
    } else if (action.action_type === "calendar_event" && deps.scheduleCalendar) {
      const result = await deps.scheduleCalendar(action);

      if (result.scheduled) {
        scheduledCalendars += 1;
        try {
          latest = await deps.report(action.id, {
            status: "succeeded",
            result: {
              platform: "android",
              operation: "calendar_event_created",
              reference_id: result.eventId,
              calendar_title: result.calendarTitle,
            },
          });
        } catch {
          reportError =
            "The calendar event was created on this device, but EldenOS could not record it. Please retry to sync.";
          break;
        }
      } else {
        failedCalendars += 1;
        try {
          latest = await deps.report(action.id, {
            status: "failed",
            error_message: result.message,
          });
        } catch {
          reportError =
            "EldenOS could not record the calendar event failure. Please retry.";
          break;
        }
      }
    }
    // WhatsApp is handled interactively by the UI after the automatic actions.
  }

  return {
    latest,
    scheduledReminders,
    failedReminders,
    scheduledCalendars,
    failedCalendars,
    reportError,
  };
}

export type WhatsAppPreparationResult =
  | {
      status: "opened";
      recipientSelection: "confirmed" | "manual_in_whatsapp";
      url: string;
    }
  | { status: "cancelled"; message: string }
  | { status: "failed"; message: string };

export type WhatsAppExecutionDeps = {
  prepare: (action: ActionRecord) => Promise<WhatsAppPreparationResult>;
  report: (
    actionId: string,
    payload: ActionResultRequest
  ) => Promise<PlanExecutionResponse>;
  platform?: "android" | "web";
};

export type WhatsAppExecutionOutcome = {
  latest: PlanExecutionResponse | null;
  opened: number;
  failed: number;
  cancelled: boolean;
  reportError: string | null;
};

/**
 * Executes WhatsApp actions sequentially. The caller's `prepare` function is
 * responsible for the interactive contact selection and for opening the
 * composer. A cancellation leaves the action pending and stops the loop.
 */
export async function executeWhatsAppActions(
  actions: ActionRecord[],
  deps: WhatsAppExecutionDeps
): Promise<WhatsAppExecutionOutcome> {
  let latest: PlanExecutionResponse | null = null;
  let opened = 0;
  let failed = 0;
  let cancelled = false;
  let reportError: string | null = null;
  const platform = deps.platform ?? "android";

  for (const action of actions) {
    if (
      action.action_type !== "whatsapp_message" ||
      action.status !== "awaiting_device_execution"
    ) {
      continue;
    }

    const result = await deps.prepare(action);

    if (result.status === "cancelled") {
      cancelled = true;
      break;
    }

    if (result.status === "failed") {
      failed += 1;
      try {
        latest = await deps.report(action.id, {
          status: "failed",
          error_message: result.message,
        });
      } catch {
        reportError =
          "EldenOS could not record the WhatsApp failure. Please retry.";
        break;
      }
      continue;
    }

    opened += 1;
    try {
      latest = await deps.report(action.id, {
        status: "succeeded",
        result: {
          platform,
          operation: "whatsapp_composer_opened",
          recipient_selection: result.recipientSelection,
          send_method: "click_to_chat",
        },
      });
    } catch {
      reportError =
        "WhatsApp was opened, but EldenOS could not record it. Please retry to sync.";
      break;
    }
  }

  return { latest, opened, failed, cancelled, reportError };
}
