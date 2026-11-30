import { useCallback, useEffect, useRef, useState } from "react";
import { Platform } from "react-native";

import {
  ApiConfigError,
  ApiError,
  confirmPlan,
  createPlan,
  deletePlanAction,
  executePlan,
  fetchPing,
  isApiConfigured,
  listPlans,
  parseInstruction,
  recordActionResult,
  updatePlanAction,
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
import {
  createSavedContact,
  findContactByName,
  loadSavedContacts,
  persistSavedContacts,
  type SavedContact,
} from "../services/contactsBook";
import {
  bridgeCancelReminder,
  bridgeOpenCalendar,
  bridgeOpenWhatsApp,
  bridgeScheduleReminder,
  checkBridgeHealth,
} from "../services/windowsBridgeClient";
import { pickWhatsAppContact } from "../services/whatsappContactResolver";
import { openWhatsAppComposer } from "../services/whatsappService";
import {
  isRecipientNameMismatch,
  normalizePhoneNumber,
  parseWhatsAppPayload,
  type WhatsAppPhone,
} from "../services/whatsappTypes";

export const MAX_SAVED_TASKS = 50;

export const SAMPLE_INSTRUCTION =
  "Remind me to take my medicine tomorrow at 8 AM, add my doctor's appointment tomorrow at 10 AM to my calendar, and prepare a WhatsApp message for Rahul saying I will meet him after the appointment.";

export const SAMPLE_HINDI_INSTRUCTION =
  "कल सुबह 8 बजे दवाई लेने की याद दिलाना, 10 बजे डॉक्टर का appointment calendar में डालना और राहुल को WhatsApp पर message तैयार करना कि मैं appointment के बाद मिलूंगा।";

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
  const [bridgeConnected, setBridgeConnected] = useState(false);
  const [contacts, setContacts] = useState<SavedContact[]>([]);
  const [savedTasks, setSavedTasks] = useState<ActionRecord[]>([]);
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
    if (Platform.OS === "web") {
      void checkBridgeHealth().then(setBridgeConnected);
    }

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

  const refreshTasks = useCallback(async () => {
    if (!isApiConfigured()) {
      return;
    }
    try {
      const plans = await listPlans(MAX_SAVED_TASKS);
      const flattened = plans
        .flatMap((p) => p.actions)
        .slice(0, MAX_SAVED_TASKS);
      setSavedTasks(flattened);
    } catch {
      // Ignore transient refresh errors on startup.
    }
  }, []);

  useEffect(() => {
    void checkConnection();
    void loadSavedContacts().then(setContacts);
    void refreshTasks();
  }, [checkConnection, refreshTasks]);

  const addContact = useCallback(
    async (
      name: string,
      rawPhone: string,
      countryCode = "+91"
    ): Promise<{ ok: true; contact: SavedContact } | { ok: false; message: string }> => {
      const created = createSavedContact(name, rawPhone, countryCode);
      if (!created.ok) {
        return created;
      }
      const next = [
        ...contacts.filter(
          (c) => c.name.trim().toLowerCase() !== created.contact.name.trim().toLowerCase()
        ),
        created.contact,
      ];
      setContacts(next);
      await persistSavedContacts(next);
      return created;
    },
    [contacts]
  );

  const removeContact = useCallback(
    async (contactId: string) => {
      const next = contacts.filter((c) => c.id !== contactId);
      setContacts(next);
      await persistSavedContacts(next);
    },
    [contacts]
  );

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

  const runExecution = useCallback(
    async (planId: string, planRecord: { actions: ActionRecord[] }) => {
      if (executingRef.current) {
        return;
      }

      executingRef.current = true;
      setIsExecuting(true);
      setExecutionError(null);
      setExecutionNotice(null);

      try {
        const reminderActions = planRecord.actions.filter(
          (action) => action.action_type === "reminder"
        );
        const calendarActions = planRecord.actions.filter(
          (action) => action.action_type === "calendar_event"
        );
        const whatsappActions = planRecord.actions.filter(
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

        let latest = await executePlan(planId);

        if (Platform.OS === "web") {
          const bridgeAlive = await checkBridgeHealth();
          setBridgeConnected(bridgeAlive);

          if (bridgeAlive) {
            let scheduledReminders = 0;
            let openedCalendars = 0;
            let openedWhatsApps = 0;
            let pendingWhatsApps = 0;

            for (const action of latest.actions) {
              if (action.status !== "awaiting_device_execution") {
                continue;
              }

              if (action.action_type === "reminder") {
                const res = await bridgeScheduleReminder(action, true);
                if (res.ok) {
                  scheduledReminders += 1;
                  latest = await recordActionResult(planId, action.id, {
                    status: "succeeded",
                    result: {
                      platform: "windows",
                      operation: "windows_toast_scheduled",
                      reference_id: res.referenceId,
                      trigger_at: res.triggerAt,
                    },
                  });
                } else {
                  latest = await recordActionResult(planId, action.id, {
                    status: "failed",
                    error_message: res.message,
                  });
                }
              } else if (action.action_type === "calendar_event") {
                const res = await bridgeOpenCalendar(action);
                if (res.ok) {
                  openedCalendars += 1;
                  latest = await recordActionResult(planId, action.id, {
                    status: "succeeded",
                    result: {
                      platform: "windows",
                      operation: res.operation,
                      url: res.url ?? null,
                    },
                  });
                } else {
                  latest = await recordActionResult(planId, action.id, {
                    status: "failed",
                    error_message: res.message,
                  });
                }
              } else if (action.action_type === "whatsapp_message") {
                const waPayload = parseWhatsAppPayload(action);
                const matched = waPayload
                  ? findContactByName(contacts, waPayload.recipientName)
                  : null;
                if (waPayload && matched) {
                  const res = await bridgeOpenWhatsApp({
                    phone: matched.phoneE164,
                    recipientName: matched.name,
                    message: waPayload.messageBody,
                  });
                  if (res.ok) {
                    openedWhatsApps += 1;
                    setWhatsappOpenedActionId(action.id);
                    latest = await recordActionResult(planId, action.id, {
                      status: "succeeded",
                      result: {
                        platform: "windows",
                        operation: "whatsapp_composer_opened",
                        recipient_selection: "confirmed",
                        send_method: res.method,
                      },
                    });
                  } else {
                    pendingWhatsApps += 1;
                  }
                } else {
                  pendingWhatsApps += 1;
                }
              }
            }

            setExecutionResult(latest);
            const doneNotes: string[] = [];
            if (scheduledReminders > 0) {
              doneNotes.push("Reminder scheduled.");
            }
            if (openedCalendars > 0) {
              doneNotes.push("Calendar opened.");
            }
            if (openedWhatsApps > 0) {
              doneNotes.push("WhatsApp opened.");
            }
            if (pendingWhatsApps > 0) {
              doneNotes.push("Add a phone number below to open WhatsApp.");
            }
            setExecutionNotice(doneNotes.join(" ") || null);
            return;
          }

          setExecutionResult(latest);
          const webNotes: string[] = [];
          if (whatsappActions.length > 0) {
            webNotes.push("Open WhatsApp below.");
          }
          if (calendarActions.length > 0) {
            webNotes.push("Open Calendar below.");
          }
          if (reminderActions.length > 0) {
            webNotes.push("Reminder saved in plan.");
          }
          setExecutionNotice(webNotes.join(" ") || null);
          return;
        }

        const outcome = await executePlanActions(latest.actions, {
          scheduleReminder: (action) => scheduleReminder(action, exactAlarm),
          scheduleCalendar: (action) => scheduleCalendarEvent(action),
          report: (actionId, payload) =>
            recordActionResult(planId, actionId, payload),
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
        void refreshTasks();
      }
    },
    [contacts, refreshTasks]
  );

  const parseAndRun = useCallback(async () => {
    const text = inputText.trim();
    if (!text) {
      setErrorMessage("Please tell me what you would like help with.");
      return;
    }
    if (parsingRef.current || confirmingRef.current || executingRef.current) {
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

    let draft: PlanDraft;
    try {
      draft = await parseInstruction(text);
      setDraftPlan(draft);
    } catch (error) {
      setErrorMessage(friendlyError(error));
      parsingRef.current = false;
      setIsParsing(false);
      return;
    } finally {
      parsingRef.current = false;
      setIsParsing(false);
    }

    const draftIncomplete =
      draft.clarifications.length > 0 ||
      draft.actions.some((action) => action.missing_fields.length > 0);
    if (draftIncomplete) {
      return;
    }

    confirmingRef.current = true;
    setIsConfirming(true);
    let planId: string | null = null;
    try {
      const created = await createPlan(draft);
      planId = created.id;
      setPersistedPlanId(planId);
      const confirmed = await confirmPlan(planId);
      setConfirmationResult(confirmed);
      confirmingRef.current = false;
      setIsConfirming(false);

      await runExecution(planId, confirmed.plan);
    } catch (error) {
      if (planId) {
        setConfirmationError(friendlyError(error));
      } else {
        setErrorMessage(friendlyError(error));
      }
    } finally {
      confirmingRef.current = false;
      setIsConfirming(false);
    }
  }, [inputText, runExecution]);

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
    await runExecution(persistedPlanId, confirmationResult.plan);
  }, [persistedPlanId, confirmationResult, runExecution]);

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
            if (Platform.OS === "web" && bridgeConnected) {
              const bridgeRes = await bridgeOpenWhatsApp({
                phone: null,
                recipientName: payload.recipientName,
                message: payload.messageBody,
              });
              if (bridgeRes.ok) {
                return {
                  status: "opened",
                  recipientSelection: "manual_in_whatsapp",
                  url: "whatsapp://send",
                };
              }
            }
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
    [persistedPlanId, bridgeConnected, addContact]
  );

  const openWhatsAppWithPhone = useCallback(
    async (
      action: ActionRecord,
      rawPhone: string,
      countryCode = "+91",
      saveForFuture = true
    ) => {
      const payload = parseWhatsAppPayload(action);
      if (!payload || !persistedPlanId) {
        return;
      }

      const normalized = normalizePhoneNumber(rawPhone, countryCode);
      if (!normalized.ok) {
        setWhatsappError(normalized.message);
        setWhatsappErrorActionId(action.id);
        return;
      }

      if (saveForFuture) {
        await addContact(payload.recipientName, normalized.e164, countryCode);
      }

      setIsPreparingWhatsApp(true);
      setWhatsappError(null);
      setWhatsappErrorActionId(null);

      try {
        const outcome = await executeWhatsAppActions([action], {
          platform: Platform.OS === "web" ? "web" : "android",
          prepare: async () => {
            if (Platform.OS === "web" && bridgeConnected) {
              const bridgeRes = await bridgeOpenWhatsApp({
                phone: normalized.e164,
                recipientName: payload.recipientName,
                message: payload.messageBody,
              });
              if (bridgeRes.ok) {
                return {
                  status: "opened",
                  recipientSelection: "confirmed",
                  url: `whatsapp://send?phone=${normalized.digits}`,
                };
              }
            }
            const openResult = await openWhatsAppComposer({
              phone: normalized.e164,
              message: payload.messageBody,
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
          report: (actionId, reportPayload) =>
            recordActionResult(persistedPlanId, actionId, reportPayload),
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
            "WhatsApp could not be opened. Check your browser popup settings or try again."
          );
          setWhatsappErrorActionId(action.id);
        }
      } catch {
        setWhatsappError(
          "WhatsApp could not be opened. Check your browser popup settings or try again."
        );
        setWhatsappErrorActionId(action.id);
      } finally {
        setIsPreparingWhatsApp(false);
      }
    },
    [persistedPlanId, bridgeConnected, addContact]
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

  const updateTask = useCallback(
    async (
      index: number,
      updates: { title?: string; payload: Record<string, unknown> }
    ) => {
      if (!draftPlan) {
        return;
      }

      if (persistedPlanId) {
        const currentActions =
          executionResult?.actions ??
          confirmationResult?.plan.actions ??
          [];
        const target = currentActions[index];
        if (!target) {
          return;
        }

        setErrorMessage(null);
        setExecutionError(null);
        try {
          const updatedPlan = await updatePlanAction(
            persistedPlanId,
            target.id,
            updates
          );
          setDraftPlan({
            source_text: updatedPlan.source_text,
            summary: updatedPlan.summary,
            actions: updatedPlan.actions,
            clarifications: updatedPlan.clarifications,
          });
          setConfirmationResult((prev) =>
            prev ? { ...prev, plan: updatedPlan } : prev
          );
          if (executionResult) {
            setExecutionResult({
              plan_id: updatedPlan.id,
              status: updatedPlan.status,
              actions: updatedPlan.actions,
              message: "Task updated.",
            });
          }

          if (updatedPlan.status !== "needs_clarification") {
            await runExecution(persistedPlanId, updatedPlan);
          }
        } catch (error) {
          setErrorMessage(friendlyError(error));
        }
        return;
      }

      // Draft-only edit (e.g. filling missing fields before persistence)
      const nextActions = draftPlan.actions.map((item, idx) => {
        if (idx !== index) {
          return item;
        }
        const mergedPayload = { ...item.payload, ...updates.payload };
        const missing: string[] = [];
        if (item.action_type === "reminder") {
          if (!String(mergedPayload.description ?? "").trim()) missing.push("description");
          if (!String(mergedPayload.date ?? "").trim()) missing.push("date");
          if (!String(mergedPayload.time ?? "").trim()) missing.push("time");
        } else if (item.action_type === "calendar_event") {
          if (!String(mergedPayload.title ?? "").trim()) missing.push("title");
          if (!String(mergedPayload.date ?? "").trim()) missing.push("date");
          if (!String(mergedPayload.time ?? "").trim()) missing.push("time");
        } else {
          if (!String(mergedPayload.recipient_name ?? "").trim()) missing.push("recipient_name");
          if (!String(mergedPayload.message_body ?? "").trim()) missing.push("message_body");
        }
        return {
          ...item,
          title: updates.title ?? item.title,
          payload: mergedPayload,
          missing_fields: missing,
        };
      });

      const nextClarifications = nextActions.some(
        (a) => a.missing_fields.length > 0
      )
        ? draftPlan.clarifications
        : [];
      const nextDraft: PlanDraft = {
        ...draftPlan,
        actions: nextActions,
        clarifications: nextClarifications,
      };
      setDraftPlan(nextDraft);

      if (nextClarifications.length === 0) {
        confirmingRef.current = true;
        setIsConfirming(true);
        try {
          const created = await createPlan(nextDraft);
          setPersistedPlanId(created.id);
          const confirmed = await confirmPlan(created.id);
          setConfirmationResult(confirmed);
          confirmingRef.current = false;
          setIsConfirming(false);
          await runExecution(created.id, confirmed.plan);
        } catch (error) {
          setErrorMessage(friendlyError(error));
        } finally {
          confirmingRef.current = false;
          setIsConfirming(false);
        }
      }
    },
    [draftPlan, persistedPlanId, executionResult, confirmationResult, runExecution]
  );

  const deleteTask = useCallback(
    async (index: number) => {
      if (!draftPlan) {
        return;
      }

      if (persistedPlanId) {
        const currentActions =
          executionResult?.actions ??
          confirmationResult?.plan.actions ??
          [];
        const target = currentActions[index];
        if (!target) {
          return;
        }

        if (target.action_type === "reminder" && Platform.OS === "web") {
          void bridgeCancelReminder(target.id);
        }

        try {
          const updatedPlan = await deletePlanAction(persistedPlanId, target.id);
          if (updatedPlan.actions.length === 0) {
            reset();
            void refreshTasks();
            return;
          }
          setDraftPlan({
            source_text: updatedPlan.source_text,
            summary: updatedPlan.summary,
            actions: updatedPlan.actions,
            clarifications: updatedPlan.clarifications,
          });
          setConfirmationResult((prev) =>
            prev ? { ...prev, plan: updatedPlan } : prev
          );
          if (executionResult) {
            setExecutionResult({
              plan_id: updatedPlan.id,
              status: updatedPlan.status,
              actions: updatedPlan.actions,
              message: "Task deleted.",
            });
          }
          void refreshTasks();
        } catch (error) {
          setErrorMessage(friendlyError(error));
        }
        return;
      }

      const nextActions = draftPlan.actions.filter((_, idx) => idx !== index);
      if (nextActions.length === 0) {
        reset();
        return;
      }
      setDraftPlan({
        ...draftPlan,
        actions: nextActions,
        clarifications: nextActions.some((a) => a.missing_fields.length > 0)
          ? draftPlan.clarifications
          : [],
      });
    },
    [draftPlan, persistedPlanId, executionResult, confirmationResult, reset, refreshTasks]
  );

  const updateSavedTask = useCallback(
    async (
      action: ActionRecord,
      updates: { title?: string; payload: Record<string, unknown> }
    ) => {
      try {
        const updatedPlan = await updatePlanAction(
          action.plan_id,
          action.id,
          updates
        );
        if (updatedPlan.id === persistedPlanId) {
          setDraftPlan({
            source_text: updatedPlan.source_text,
            summary: updatedPlan.summary,
            actions: updatedPlan.actions,
            clarifications: updatedPlan.clarifications,
          });
          setConfirmationResult((prev) =>
            prev ? { ...prev, plan: updatedPlan } : prev
          );
        }
        if (updatedPlan.status !== "needs_clarification") {
          await runExecution(updatedPlan.id, updatedPlan);
        } else {
          await refreshTasks();
        }
      } catch (error) {
        setErrorMessage(friendlyError(error));
      }
    },
    [persistedPlanId, runExecution, refreshTasks]
  );

  const deleteSavedTask = useCallback(
    async (action: ActionRecord) => {
      if (action.action_type === "reminder" && Platform.OS === "web") {
        void bridgeCancelReminder(action.id);
      }
      try {
        const updatedPlan = await deletePlanAction(action.plan_id, action.id);
        if (updatedPlan.id === persistedPlanId) {
          if (updatedPlan.actions.length === 0) {
            reset();
          } else {
            setDraftPlan({
              source_text: updatedPlan.source_text,
              summary: updatedPlan.summary,
              actions: updatedPlan.actions,
              clarifications: updatedPlan.clarifications,
            });
            setConfirmationResult((prev) =>
              prev ? { ...prev, plan: updatedPlan } : prev
            );
            if (executionResult) {
              setExecutionResult({
                plan_id: updatedPlan.id,
                status: updatedPlan.status,
                actions: updatedPlan.actions,
                message: "Task deleted.",
              });
            }
          }
        }
        await refreshTasks();
      } catch (error) {
        setErrorMessage(friendlyError(error));
      }
    },
    [persistedPlanId, executionResult, reset, refreshTasks]
  );

  const fillSampleText = useCallback((sample: string) => {
    setInputText(sample);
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
    fillSampleText(SAMPLE_INSTRUCTION);
  }, [fillSampleText]);

  const fillHindiSample = useCallback(() => {
    fillSampleText(SAMPLE_HINDI_INSTRUCTION);
  }, [fillSampleText]);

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
    bridgeConnected,
    contacts,
    savedTasks,
    refreshTasks,
    addContact,
    removeContact,
    isIncomplete,
    checkConnection,
    parse,
    parseAndRun,
    confirm,
    execute,
    chooseWhatsAppRecipient,
    selectWhatsAppPhone,
    setWhatsAppCountryCode,
    confirmWhatsAppName,
    openWhatsApp,
    openWhatsAppWithPhone,
    openWhatsAppManual,
    retryWhatsAppReport,
    cancelWhatsAppSelection,
    updateTask,
    deleteTask,
    updateSavedTask,
    deleteSavedTask,
    reset,
    fillSample,
    fillHindiSample,
  };
}
