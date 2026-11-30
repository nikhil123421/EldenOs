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
  type ActionRecord,
  type ActionResultRequest,
  type PlanConfirmResponse,
  type PlanDraft,
  type PlanExecutionResponse,
} from "../api/client";
import {
  executePlanActions,
  executeWhatsAppActions,
} from "../services/executionOrchestrator";
import {
  ensureReminderPermissions,
  scheduleReminder,
} from "../services/reminderScheduler";
import { scheduleCalendarEvent } from "../services/calendarScheduler";
import { pickWhatsAppContact } from "../services/whatsappContactResolver";
import { openWhatsAppComposer } from "../services/whatsappService";
import {
  isRecipientNameMismatch,
  normalizePhoneNumber,
  parseWhatsAppPayload,
  type WhatsAppPhone,
} from "../services/whatsappTypes";

export const SAMPLE_INSTRUCTION =
  "Remind me to take my medicine tomorrow at 8 AM, add my doctor's appointment tomorrow at 10 AM to my calendar, and prepare a WhatsApp message for Rahul saying I will meet him after the appointment.";

export type ConnectionState =
  | { kind: "checking" }
  | { kind: "ok" }
  | { kind: "degraded" }
  | { kind: "error"; message: string }
  | { kind: "unconfigured" };

export type WhatsAppSelection = {
  actionId: string;
  requestedName: string;
  contactName: string;
  phones: WhatsAppPhone[];
  selectedPhone: string | null;
  countryCode: string;
  normalizedPhone: string | null;
  needsCountryCodeConfirmation: boolean;
  nameConfirmed: boolean;
  message: string;
};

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
  const [whatsappSelection, setWhatsappSelection] =
    useState<WhatsAppSelection | null>(null);
  const [whatsappError, setWhatsappError] = useState<string | null>(null);
  const [whatsappErrorActionId, setWhatsappErrorActionId] = useState<
    string | null
  >(null);
  const [isPreparingWhatsApp, setIsPreparingWhatsApp] = useState(false);
  const [whatsappOpenedActionId, setWhatsappOpenedActionId] = useState<
    string | null
  >(null);
  const [whatsappPendingReport, setWhatsappPendingReport] = useState<{
    actionId: string;
    payload: ActionResultRequest;
  } | null>(null);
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
    setWhatsappSelection(null);
    setWhatsappError(null);
    setWhatsappErrorActionId(null);
    setWhatsappOpenedActionId(null);
    setWhatsappPendingReport(null);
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
    setWhatsappSelection(null);
    setWhatsappError(null);
    setWhatsappErrorActionId(null);
    setWhatsappOpenedActionId(null);
    setWhatsappPendingReport(null);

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
      const whatsappActions = confirmationResult.plan.actions.filter(
        (action) => action.action_type === "whatsapp_message"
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
      }
      if (whatsappActions.length > 0) {
        notes.push(
          "Review the WhatsApp message below and choose a recipient."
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

  const chooseWhatsAppRecipient = useCallback(async (action: ActionRecord) => {
    const payload = parseWhatsAppPayload(action);
    if (!payload) {
      setWhatsappError(
        "This WhatsApp action is missing its recipient or message."
      );
      setWhatsappErrorActionId(action.id);
      return;
    }

    setIsPreparingWhatsApp(true);
    setWhatsappError(null);
    setWhatsappErrorActionId(null);

    try {
      const result = await pickWhatsAppContact();

      if (result.status === "cancelled") {
        setWhatsappError("Recipient selection cancelled. You can try again.");
        setWhatsappErrorActionId(action.id);
        return;
      }

      if (result.status === "unsupported") {
        setWhatsappError(
          "Contact selection is only available in the Android app. You can open WhatsApp without a contact."
        );
        setWhatsappErrorActionId(action.id);
        return;
      }

      if (result.status === "permission_denied") {
        setWhatsappError(result.message);
        setWhatsappErrorActionId(action.id);
        return;
      }

      if (result.status === "no_phone") {
        setWhatsappSelection({
          actionId: action.id,
          requestedName: payload.recipientName,
          contactName: result.name,
          phones: [],
          selectedPhone: null,
          countryCode: "+91",
          normalizedPhone: null,
          needsCountryCodeConfirmation: false,
          nameConfirmed: false,
          message: payload.messageBody,
        });
        setWhatsappError(
          "This contact has no phone number. You can open WhatsApp and choose a recipient there."
        );
        setWhatsappErrorActionId(action.id);
        return;
      }

      const firstPhone =
        result.phones.length === 1 ? result.phones[0].number : null;
      const normalized = firstPhone
        ? normalizePhoneNumber(firstPhone)
        : null;

      setWhatsappSelection({
        actionId: action.id,
        requestedName: payload.recipientName,
        contactName: result.name,
        phones: result.phones,
        selectedPhone: firstPhone,
        countryCode:
          normalized?.ok && normalized.needsCountryCodeConfirmation
            ? "+91"
            : "",
        normalizedPhone: normalized?.ok ? normalized.e164 : null,
        needsCountryCodeConfirmation: normalized?.ok
          ? normalized.needsCountryCodeConfirmation
          : false,
        nameConfirmed: false,
        message: payload.messageBody,
      });

      if (normalized && !normalized.ok) {
        setWhatsappError(normalized.message);
        setWhatsappErrorActionId(action.id);
      }
    } catch {
      setWhatsappError("Could not open the contact picker. Please try again.");
      setWhatsappErrorActionId(action.id);
    } finally {
      setIsPreparingWhatsApp(false);
    }
  }, []);

  const selectWhatsAppPhone = useCallback(
    (phone: string) => {
      const current = whatsappSelection;
      if (!current) {
        return;
      }

      const normalized = normalizePhoneNumber(
        phone,
        current.countryCode || "+91"
      );

      setWhatsappSelection({
        ...current,
        selectedPhone: phone,
        countryCode:
          normalized.ok && normalized.needsCountryCodeConfirmation
            ? current.countryCode || "+91"
            : "",
        normalizedPhone: normalized.ok ? normalized.e164 : null,
        needsCountryCodeConfirmation: normalized.ok
          ? normalized.needsCountryCodeConfirmation
          : false,
      });
      setWhatsappError(normalized.ok ? null : normalized.message);
      setWhatsappErrorActionId(normalized.ok ? null : current.actionId);
    },
    [whatsappSelection]
  );

  const setWhatsAppCountryCode = useCallback(
    (code: string) => {
      const current = whatsappSelection;
      if (!current || !current.selectedPhone) {
        return;
      }

      const normalized = normalizePhoneNumber(
        current.selectedPhone,
        code || "+91"
      );

      setWhatsappSelection({
        ...current,
        countryCode: code,
        normalizedPhone: normalized.ok ? normalized.e164 : null,
        needsCountryCodeConfirmation: normalized.ok
          ? normalized.needsCountryCodeConfirmation
          : false,
      });
      setWhatsappError(normalized.ok ? null : normalized.message);
      setWhatsappErrorActionId(normalized.ok ? null : current.actionId);
    },
    [whatsappSelection]
  );

  const confirmWhatsAppName = useCallback(() => {
    setWhatsappSelection((current) =>
      current ? { ...current, nameConfirmed: true } : current
    );
  }, []);

  const openWhatsApp = useCallback(
    async (action: ActionRecord) => {
      const current = whatsappSelection;
      if (!current || current.actionId !== action.id || !persistedPlanId) {
        return;
      }

      if (!current.normalizedPhone) {
        setWhatsappError("Choose a valid phone number first.");
        setWhatsappErrorActionId(action.id);
        return;
      }

      if (
        isRecipientNameMismatch(current.requestedName, current.contactName) &&
        !current.nameConfirmed
      ) {
        setWhatsappError("Please confirm that this is the right person.");
        setWhatsappErrorActionId(action.id);
        return;
      }

      setIsPreparingWhatsApp(true);
      setWhatsappError(null);
      setWhatsappErrorActionId(null);

      try {
        const outcome = await executeWhatsAppActions([action], {
          platform: Platform.OS === "web" ? "web" : "android",
          prepare: async () => {
            const openResult = await openWhatsAppComposer({
              phone: current.normalizedPhone,
              message: current.message,
            });
            if (!openResult.opened) {
              return { status: "failed", message: openResult.message };
            }
            return {
              status: "opened",
              recipientSelection: "confirmed",
              url: openResult.url,
            };
          },
          report: (actionId, payload) =>
            recordActionResult(persistedPlanId, actionId, payload),
        });

        if (outcome.latest) {
          setExecutionResult(outcome.latest);
        }

        if (outcome.reportError) {
          setWhatsappPendingReport({
            actionId: action.id,
            payload: {
              status: "succeeded",
              result: {
                platform: Platform.OS === "web" ? "web" : "android",
                operation: "whatsapp_composer_opened",
                recipient_selection: "confirmed",
                send_method: "click_to_chat",
              },
            },
          });
          setWhatsappError(outcome.reportError);
          setWhatsappErrorActionId(action.id);
        } else if (outcome.opened > 0) {
          setWhatsappOpenedActionId(action.id);
          setWhatsappSelection(null);
        } else if (outcome.failed > 0) {
          setWhatsappError(
            "WhatsApp could not be opened. Check that it is installed or try opening the link in your browser."
          );
          setWhatsappErrorActionId(action.id);
        }
      } catch {
        setWhatsappError(
          "WhatsApp could not be opened. Check that it is installed or try opening the link in your browser."
        );
        setWhatsappErrorActionId(action.id);
      } finally {
        setIsPreparingWhatsApp(false);
      }
    },
    [whatsappSelection, persistedPlanId]
  );

  const openWhatsAppManual = useCallback(
    async (action: ActionRecord) => {
      const payload = parseWhatsAppPayload(action);
      if (!payload || !persistedPlanId) {
        return;
      }

      setIsPreparingWhatsApp(true);
      setWhatsappError(null);
      setWhatsappErrorActionId(null);

      try {
        const outcome = await executeWhatsAppActions([action], {
          platform: Platform.OS === "web" ? "web" : "android",
          prepare: async () => {
            const openResult = await openWhatsAppComposer({
              phone: null,
              message: payload.messageBody,
            });
            if (!openResult.opened) {
              return { status: "failed", message: openResult.message };
            }
            return {
              status: "opened",
              recipientSelection: "manual_in_whatsapp",
              url: openResult.url,
            };
          },
          report: (actionId, payload) =>
            recordActionResult(persistedPlanId, actionId, payload),
        });

        if (outcome.latest) {
          setExecutionResult(outcome.latest);
        }

        if (outcome.reportError) {
          setWhatsappPendingReport({
            actionId: action.id,
            payload: {
              status: "succeeded",
              result: {
                platform: Platform.OS === "web" ? "web" : "android",
                operation: "whatsapp_composer_opened",
                recipient_selection: "manual_in_whatsapp",
                send_method: "click_to_chat",
              },
            },
          });
          setWhatsappError(outcome.reportError);
          setWhatsappErrorActionId(action.id);
        } else if (outcome.opened > 0) {
          setWhatsappOpenedActionId(action.id);
          setWhatsappSelection(null);
        } else if (outcome.failed > 0) {
          setWhatsappError(
            "WhatsApp could not be opened. Check that it is installed or try opening the link in your browser."
          );
          setWhatsappErrorActionId(action.id);
        }
      } catch {
        setWhatsappError(
          "WhatsApp could not be opened. Check that it is installed or try opening the link in your browser."
        );
        setWhatsappErrorActionId(action.id);
      } finally {
        setIsPreparingWhatsApp(false);
      }
    },
    [persistedPlanId]
  );

  const retryWhatsAppReport = useCallback(
    async (action: ActionRecord) => {
      if (
        !whatsappPendingReport ||
        whatsappPendingReport.actionId !== action.id ||
        !persistedPlanId
      ) {
        return;
      }

      setIsPreparingWhatsApp(true);
      setWhatsappError(null);

      try {
        const latest = await recordActionResult(
          persistedPlanId,
          action.id,
          whatsappPendingReport.payload
        );
        setExecutionResult(latest);
        setWhatsappPendingReport(null);
        setWhatsappOpenedActionId(action.id);
        setWhatsappError(null);
        setWhatsappErrorActionId(null);
      } catch {
        setWhatsappError(
          "EldenOS still could not record the WhatsApp result. Please retry."
        );
        setWhatsappErrorActionId(action.id);
      } finally {
        setIsPreparingWhatsApp(false);
      }
    },
    [whatsappPendingReport, persistedPlanId]
  );

  const cancelWhatsAppSelection = useCallback(() => {
    setWhatsappSelection(null);
    setWhatsappError(null);
    setWhatsappErrorActionId(null);
  }, []);

  const reset = useCallback(() => {
    setInputText("");
    setDraftPlan(null);
    setPersistedPlanId(null);
    setConfirmationResult(null);
    setExecutionResult(null);
    setExecutionError(null);
    setExecutionNotice(null);
    setWhatsappSelection(null);
    setWhatsappError(null);
    setWhatsappErrorActionId(null);
    setWhatsappOpenedActionId(null);
    setWhatsappPendingReport(null);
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
    setWhatsappSelection(null);
    setWhatsappError(null);
    setWhatsappErrorActionId(null);
    setWhatsappOpenedActionId(null);
    setWhatsappPendingReport(null);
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
    whatsappSelection,
    whatsappError,
    whatsappErrorActionId,
    isPreparingWhatsApp,
    whatsappOpenedActionId,
    errorMessage,
    confirmationError,
    connection,
    isIncomplete,
    checkConnection,
    parse,
    confirm,
    execute,
    chooseWhatsAppRecipient,
    selectWhatsAppPhone,
    setWhatsAppCountryCode,
    confirmWhatsAppName,
    openWhatsApp,
    openWhatsAppManual,
    retryWhatsAppReport,
    cancelWhatsAppSelection,
    reset,
    fillSample,
  };
}
