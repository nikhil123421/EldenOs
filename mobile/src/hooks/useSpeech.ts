/**
 * Speech state for the EldenOS screen.
 *
 * Speech is opt-in: nothing is spoken until the user presses a "Listen"
 * control. The hook never speaks from an effect, so a React rerender can never
 * restart or repeat an utterance. It exposes the exact text that will be spoken
 * so the UI can always show the same words in writing.
 */

import { useCallback, useEffect, useRef, useState } from "react";

import type { PlanDraft, PlanExecutionResponse } from "../api/client";
import {
  getSpeechAvailability,
  speakText,
  stopSpeaking,
  type SpeechAvailability,
  type SpeechLanguage,
} from "../services/speechService";
import {
  buildConfirmationSpeech,
  buildExecutionSpeech,
  buildPlanSpeech,
} from "../services/speechSummary";

export type SpeechStatus = "idle" | "speaking" | "unavailable" | "error";

export type SpeechAvailabilityMap = Record<SpeechLanguage, SpeechAvailability>;

const DEFAULT_LANGUAGE: SpeechLanguage = "en-IN";

export function useSpeech() {
  const [language, setLanguage] = useState<SpeechLanguage>(DEFAULT_LANGUAGE);
  const [status, setStatus] = useState<SpeechStatus>("idle");
  const [notice, setNotice] = useState<string | null>(null);
  const [availability, setAvailability] =
    useState<SpeechAvailabilityMap | null>(null);
  const speakingRef = useRef(false);

  const refreshAvailability = useCallback(async () => {
    try {
      const [english, hindi] = await Promise.all([
        getSpeechAvailability("en-IN"),
        getSpeechAvailability("hi-IN"),
      ]);
      setAvailability({ "en-IN": english, "hi-IN": hindi });
    } catch {
      setAvailability(null);
    }
  }, []);

  useEffect(() => {
    void refreshAvailability();
  }, [refreshAvailability]);

  const stop = useCallback(async () => {
    speakingRef.current = false;
    await stopSpeaking();
    setStatus("idle");
  }, []);

  const speak = useCallback(
    async (text: string, requestedLanguage: SpeechLanguage = language) => {
      if (speakingRef.current) {
        await stopSpeaking();
      }
      speakingRef.current = true;
      setNotice(null);
      const result = await speakText(text, requestedLanguage);
      if (result.spoken) {
        setStatus("speaking");
        return result;
      }
      speakingRef.current = false;
      setStatus(
        result.reason === "speech_error" ? "error" : "unavailable"
      );
      setNotice(result.message);
      return result;
    },
    [language]
  );

  const speakPlan = useCallback(
    (draft: PlanDraft, requestedLanguage: SpeechLanguage = language) =>
      speak(buildPlanSpeech(draft, requestedLanguage), requestedLanguage),
    [language, speak]
  );

  const speakConfirmation = useCallback(
    (actionCount: number, requestedLanguage: SpeechLanguage = language) =>
      speak(
        buildConfirmationSpeech(actionCount, requestedLanguage),
        requestedLanguage
      ),
    [language, speak]
  );

  const speakExecution = useCallback(
    (
      execution: PlanExecutionResponse,
      requestedLanguage: SpeechLanguage = language
    ) =>
      speak(
        buildExecutionSpeech(execution, requestedLanguage),
        requestedLanguage
      ),
    [language, speak]
  );

  const changeLanguage = useCallback(
    async (next: SpeechLanguage) => {
      setLanguage(next);
      setNotice(null);
      if (speakingRef.current) {
        await stop();
      }
      const current = availability?.[next];
      if (current && !current.languageAvailable) {
        setStatus("unavailable");
        setNotice(current.message);
      } else {
        setStatus("idle");
      }
    },
    [availability, stop]
  );

  return {
    language,
    status,
    notice,
    availability,
    isSpeaking: status === "speaking",
    speak,
    speakPlan,
    speakConfirmation,
    speakExecution,
    stop,
    changeLanguage,
    refreshAvailability,
  };
}

export type SpeechController = ReturnType<typeof useSpeech>;
