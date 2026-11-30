import { useCallback, useEffect, useRef, useState } from "react";

import {
  ApiConfigError,
  ApiError,
  confirmPlan,
  createPlan,
  fetchPing,
  isApiConfigured,
  parseInstruction,
  type PlanConfirmResponse,
  type PlanDraft,
} from "../api/client";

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
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [confirmationError, setConfirmationError] = useState<string | null>(
    null
  );
  const [connection, setConnection] = useState<ConnectionState>({
    kind: "checking",
  });
  const parsingRef = useRef(false);
  const confirmingRef = useRef(false);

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

  const reset = useCallback(() => {
    setInputText("");
    setDraftPlan(null);
    setPersistedPlanId(null);
    setConfirmationResult(null);
    setErrorMessage(null);
    setConfirmationError(null);
  }, []);

  const fillSample = useCallback(() => {
    setInputText(SAMPLE_INSTRUCTION);
    setDraftPlan(null);
    setPersistedPlanId(null);
    setConfirmationResult(null);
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
    errorMessage,
    confirmationError,
    connection,
    isIncomplete,
    checkConnection,
    parse,
    confirm,
    reset,
    fillSample,
  };
}
