/**
 * Pure orchestration for reminder actions.
 *
 * The hook supplies the real scheduler and result reporter. Keeping this logic
 * separate makes the reporting-failure and retry behavior unit-testable without
 * a device or a running backend.
 */

import type {
  ActionRecord,
  ActionResultRequest,
  PlanExecutionResponse,
} from "../api/client";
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
