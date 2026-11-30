/**
 * In-app voice input state for the EldenOS PWA.
 *
 * Flow: tap microphone → record → convert to 16 kHz WAV → POST to backend →
 * insert the transcript into the existing instruction input.
 *
 * The transcript is inserted, never auto-parsed or auto-executed. The user
 * reviews and edits it, then presses "Prepare my plan" as usual.
 */

import { useCallback, useEffect, useRef, useState } from "react";

import {
  transcribeWithWispr,
  TranscriptionError,
  type TranscriptionLanguage,
} from "../api/client";
import {
  blobToWisprWav,
  cancelRecording,
  detectRecorderSupport,
  isRecording,
  startRecording,
  stopRecording,
  type RecorderSupport,
} from "../services/browserRecorder";
import { mergeTranscript } from "../services/voiceText";

export { mergeTranscript } from "../services/voiceText";

export type VoiceStatus =
  | "idle"
  | "recording"
  | "processing"
  | "error"
  | "unavailable";

export type VoiceController = {
  status: VoiceStatus;
  support: RecorderSupport;
  elapsedMs: number;
  errorMessage: string | null;
  errorCode: string | null;
  language: TranscriptionLanguage;
  setLanguage: (language: TranscriptionLanguage) => void;
  start: () => Promise<void>;
  stop: () => Promise<void>;
  cancel: () => void;
  clearError: () => void;
};

type Options = {
  /** Current instruction text, used to append the transcript. */
  getCurrentText: () => string;
  /** Replace the instruction text with the merged result. */
  setText: (text: string) => void;
  /** Disable voice input while the plan is being parsed/confirmed. */
  disabled?: boolean;
};

export function useVoiceInput({
  getCurrentText,
  setText,
  disabled = false,
}: Options): VoiceController {
  const [status, setStatus] = useState<VoiceStatus>("idle");
  const [elapsedMs, setElapsedMs] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [language, setLanguage] = useState<TranscriptionLanguage>("auto");
  const [support] = useState<RecorderSupport>(() => detectRecorderSupport());

  const startedAtRef = useRef<number | null>(null);
  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const busyRef = useRef(false);

  const stopTicker = useCallback(() => {
    if (tickRef.current) {
      clearInterval(tickRef.current);
      tickRef.current = null;
    }
  }, []);

  const reset = useCallback(() => {
    stopTicker();
    startedAtRef.current = null;
    setElapsedMs(0);
    busyRef.current = false;
  }, [stopTicker]);

  // Stop any active recording if the component unmounts.
  useEffect(() => {
    return () => {
      if (isRecording()) {
        cancelRecording();
      }
      if (tickRef.current) {
        clearInterval(tickRef.current);
      }
    };
  }, []);

  const start = useCallback(async () => {
    if (disabled || busyRef.current || status === "recording") {
      return;
    }
    if (!support.supported) {
      setStatus("unavailable");
      setErrorMessage(support.message);
      return;
    }

    busyRef.current = true;
    setErrorMessage(null);
    setErrorCode(null);
    setElapsedMs(0);

    const result = await startRecording();

    if (!result.ok) {
      busyRef.current = false;
      setStatus("error");
      setErrorMessage(result.message);
      setErrorCode(result.reason);
      return;
    }

    startedAtRef.current = Date.now();
    setStatus("recording");
    tickRef.current = setInterval(() => {
      if (startedAtRef.current) {
        setElapsedMs(Date.now() - startedAtRef.current);
      }
    }, 200);
  }, [disabled, status, support]);

  const stop = useCallback(async () => {
    if (status !== "recording") {
      return;
    }
    stopTicker();
    setStatus("processing");

    const blob = await stopRecording();
    reset();

    if (!blob) {
      setStatus("error");
      setErrorMessage("No audio was recorded. Please try again.");
      setErrorCode("empty");
      return;
    }

    const converted = await blobToWisprWav(blob);
    if (!converted.ok) {
      setStatus("error");
      setErrorMessage(converted.message);
      setErrorCode(converted.reason);
      return;
    }

    try {
      const response = await transcribeWithWispr(
        converted.base64,
        language,
        getCurrentText()
      );
      const transcript = response.text.trim();
      if (!transcript) {
        setStatus("error");
        setErrorMessage(
          "Wispr did not return any words. Please try speaking again."
        );
        setErrorCode("empty_transcript");
        return;
      }
      setText(mergeTranscript(getCurrentText(), transcript));
      setStatus("idle");
    } catch (error) {
      setStatus("error");
      if (error instanceof TranscriptionError) {
        setErrorMessage(error.message);
        setErrorCode(error.code);
      } else {
        setErrorMessage("Voice transcription failed. Please try again.");
        setErrorCode("unknown");
      }
    }
  }, [status, language, getCurrentText, setText, stopTicker, reset]);

  const cancel = useCallback(() => {
    if (isRecording()) {
      cancelRecording();
    }
    reset();
    setStatus("idle");
  }, [reset]);

  const clearError = useCallback(() => {
    setErrorMessage(null);
    setErrorCode(null);
    setStatus(support.supported ? "idle" : "unavailable");
  }, [support]);

  return {
    status,
    support,
    elapsedMs,
    errorMessage,
    errorCode,
    language,
    setLanguage,
    start,
    stop,
    cancel,
    clearError,
  };
}
