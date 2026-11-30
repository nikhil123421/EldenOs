import { useCallback, useEffect, useRef, useState } from "react";
import { Platform } from "react-native";

import {
  ApiConfigError,
  ApiError,
  confirmPlan,
  createPlan,
  executePlan,
  fetchPing,
  isApiConfigured,
  parseInstruction,
  recordActionResult,
  type PlanConfirmResponse,
  type PlanDraft,
  type PlanExecutionResponse,
} from "../api/client";
import {
  executePlanActions,
  executeReminderActions,
} from "../services/executionOrchestrator";
import {
  ensureReminderPermissions,
  scheduleReminder,
} from "../services/reminderScheduler";
import {
  ensureCalendarPermissions,
  scheduleCalendarEvent,
} from "../services/calendarScheduler";

export const SAMPLE_INSTRUCTION =
  "Remind me to take my medicine tomorrow at 8 AM, add my doctor's appointment tomorrow at 10 AM to my calendar, and prepare a WhatsApp message for Rahul saying I will meet him after the appointment.";

export type ConnectionState =
  | { kind: "checking" }
  | { kind: "ok" }
  | { kind: "degraded" }
  | { kind: "error"; message: string }
  | { kind: "unconfigured" };

function friendlyError(error: unknown): string {
  if (error instanceof ApiConfigError || error instanceof ApiError) {
    return error.message;
  }
  return "Something went wrong. Please try again.";
}

export function useEldenFlow() {
  const [inputText, setInputText] = useState("");
  const [draftPlan, setDraftPlan] = useState<PlanDraft | null>(null);
  const [isParsing, setIsParsing] = useState(false);
  const [isConfirming, setIsConfirming] = useState(false);
  const [persistedPlanId, setPersistedPlanId] = useState<string | null>(null);
  const [confirmationResult, setConfirmationResult] =
    useState<PlanConfirmResponse | null>(null);
  const [executionResult, setExecutionResult] =
    useState<PlanExecutionResponse | null>(null);
  const [isExecuting, setIsExecuting] = useState(false);
  const [executionError, setExecutionError] = useState<string | null>(null);
  const [executionNotice, setExecutionNotice] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [confirmationError, setConfirmationError] = useState<string | null>(
    null
  );
  const [connection, setConnection] = useState<ConnectionState>({
    kind: "checking",
  });
  const parsingRef = useRef(false);
  const confirmingRef = useRef(false);
  const executingRef = useRef(false);

  const checkConnection = useCallback(async () => {
    if (!isApiConfigured()) {
      setConnection({ kind: "unconfigured" });
      return;
    }

    setConnection({ kind: "checking" });
    try {
      const ping = await fetchPing();
      setConnection(ping.db === "ok" ? { kind: "ok" } : { kind: "degraded" });
    } catch (error) {
      setConnection({ kind: "error", message: friendlyError(error) });
    }
  }, []);

  useEffect(() => {
    void checkConnection();
  }, [checkConnection]);

  const isIncomplete = Boolean(
    draftPlan &&
      (draftPlan.clarifications.length > 0 ||
        draftPlan.actions.some((action) => action.missing_fields.length > 0))
  );

  const parse = useCallback(async () => {
    const text = inputText.trim();
    if (!text) {
      setErrorMessage("Please tell me what you would like help with.");
      return;
    }
    if (parsingRef.current || confirmingRef.current) {
      return;
    }

    parsingRef.current = true;
    setIsParsing(true);
    setErrorMessage(null);
    setConfirmationError(null);
    setConfirmationResult(null);
    setExecutionResult(null);
    setExecutionError(null);
    setExecutionNotice(null);
    setPersistedPlanId(null);

    try {
      const draft = await parseInstruction(text);
      setDraftPlan(draft);
    } catch (error) {
      setErrorMessage(friendlyError(error));
    } finally {
      parsingRef.current = false;
      setIsParsing(false);
    }
  }, [inputText]);

  const confirm = useCallback(async () => {
    if (!draftPlan || parsingRef.current || confirmingRef.current) {
      return;
    }
    if (isIncomplete) {
      setErrorMessage("Please add the missing details before confirming.");
      return;
    }

    confirmingRef.current = true;
    setIsConfirming(true);
    setErrorMessage(null);
    setConfirmationError(null);
    setExecutionResult(null);
    setExecutionError(null);
    setExecutionNotice(null);

    let planId = persistedPlanId;

    try {
      if (!planId) {
        const plan = await createPlan(draftPlan);
        planId = plan.id;
        setPersistedPlanId(planId);
      }

      const result = await confirmPlan(planId);
      setConfirmationResult(result);
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) {
        setPersistedPlanId(null);
        setErrorMessage(
          "We could not find the saved plan. Please prepare it again."
        );
      } else if (error instanceof ApiError && error.status === 409) {
        setConfirmationError(error.message);
      } else if (planId) {
        setConfirmationError(
          "Your plan was saved, but confirmation could not be completed. Please retry."
        );
      } else {
        setErrorMessage(friendlyError(error));
      }
    } finally {
      confirmingRef.current = false;
      setIsConfirming(false);
    }
  }, [draftPlan, isIncomplete, persistedPlanId]);

  const execute = useCallback(async () => {
    if (
      !persistedPlanId ||
      !confirmationResult ||
      parsingRef.current ||
      confirmingRef.current ||
      executingRef.current
    ) {
      return;
    }

    executingRef.current = true;
    setIsExecuting(true);
    setExecutionError(null);
    setExecutionNotice(null);

    try {
      const reminderActions = confirmationResult.plan.actions.filter(
        (action) => action.action_type === "reminder"
      );
      const calendarActions = confirmationResult.plan.actions.filter(
        (action) => action.action_type === "calendar_event"
      );

      let exactAlarm = false;
      let notice: string | null = null;

      if (reminderActions.length > 0 && Platform.OS !== "web") {
        const permission = await ensureReminderPermissions();
        if (!permission.granted && calendarActions.length === 0) {
          setExecutionError(permission.message);
          return;
        }
        exactAlarm = permission.exactAlarm;
        if (!exactAlarm && permission.granted) {
          notice =
            "Android may deliver this reminder approximately because exact-alarm permission is unavailable.";
        }
      }

      let latest = await executePlan(persistedPlanId);

      if (Platform.OS === "web") {
        setExecutionResult(latest);
        setExecutionNotice(
          "Reminders and calendar events can only be scheduled in the Android app. This browser cannot access device notifications or calendars."
        );
        return;
      }

      const outcome = await executePlanActions(latest.actions, {
        scheduleReminder: (action) => scheduleReminder(action, exactAlarm),
        scheduleCalendar: (action) => scheduleCalendarEvent(action),
        report: (actionId, payload) =>
          recordActionResult(persistedPlanId, actionId, payload),
      });

      if (outcome.latest) {
        latest = outcome.latest;
      }
      setExecutionResult(latest);

      if (outcome.reportError) {
        setExecutionError(outcome.reportError);
      }

      const notes: string[] = [];
      if (notice) {
        notes.push(notice);
      }
      if (outcome.scheduledReminders > 0) {
        notes.push(
          outcome.scheduledReminders === 1
            ? "Reminder scheduled."
            : `${outcome.scheduledReminders} reminders scheduled.`
        );
      }
      if (outcome.scheduledCalendars > 0) {
        notes.push(
          outcome.scheduledCalendars === 1
            ? "Calendar event created."
            : `${outcome.scheduledCalendars} calendar events created.`
        );
      }
      if (outcome.failedReminders > 0 || outcome.failedCalendars > 0) {
        notes.push(
          "Some actions could not be completed on your device. Review the action cards."
        );
      } else if (
        outcome.scheduledReminders > 0 ||
        outcome.scheduledCalendars > 0
      ) {
        notes.push(
          "WhatsApp actions remain awaiting their integrations."
        );
      }

      setExecutionNotice(notes.length > 0 ? notes.join(" ") : null);
    } catch (error) {
      setExecutionError(friendlyError(error));
    } finally {
      executingRef.current = false;
      setIsExecuting(false);
    }
  }, [persistedPlanId, confirmationResult]);

  const reset = useCallback(() => {
    setInputText("");
    setDraftPlan(null);
    setPersistedPlanId(null);
    setConfirmationResult(null);
    setExecutionResult(null);
    setExecutionError(null);
    setExecutionNotice(null);
    setErrorMessage(null);
    setConfirmationError(null);
  }, []);

  const fillSample = useCallback(() => {
    setInputText(SAMPLE_INSTRUCTION);
    setDraftPlan(null);
    setPersistedPlanId(null);
    setConfirmationResult(null);
    setExecutionResult(null);
    setExecutionError(null);
    setExecutionNotice(null);
    setErrorMessage(null);
    setConfirmationError(null);
  }, []);

  return {
    inputText,
    setInputText,
    draftPlan,
    isParsing,
    isConfirming,
    persistedPlanId,
    confirmationResult,
    executionResult,
    isExecuting,
    executionError,
    executionNotice,
    errorMessage,
    confirmationError,
    connection,
    isIncomplete,
    checkConnection,
    parse,
    confirm,
    execute,
    reset,
    fillSample,
  };
}
