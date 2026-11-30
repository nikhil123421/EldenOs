/**
 * Expo Speech text-to-speech wrapper.
 *
 * Responsibilities:
 * - Speak a supplied string with a calm rate.
 * - Stop any current utterance before starting a new one (no overlap).
 * - Discover the device voices and pick an Indian English or Hindi voice when
 *   one is installed, without hardcoding platform voice identifiers.
 * - Degrade gracefully: a missing voice, a missing engine or a runtime error
 *   returns a result object instead of throwing.
 *
 * Speech is always optional. Every spoken sentence is also rendered in the UI,
 * and the user can stop speech at any time.
 */

import * as Speech from "expo-speech";

import {
  buildVoiceUnavailableMessage,
  type SpeechLanguage,
} from "./speechSummary";

export type { SpeechLanguage } from "./speechSummary";

export type SpeechVoiceInfo = {
  identifier: string;
  name: string;
  language: string;
};

export type SpeechAvailability = {
  /** A speech engine answered the voice query. */
  available: boolean;
  /** At least one voice matches the requested language. */
  languageAvailable: boolean;
  /** Identifier of the chosen voice, or null when none matched. */
  voiceIdentifier: string | null;
  /** Language tag passed to the engine. */
  language: string;
  message: string | null;
};

export type SpeakResult =
  | { spoken: true; language: string; voiceIdentifier: string | null }
  | {
      spoken: false;
      reason:
        | "empty_text"
        | "unsupported_language"
        | "speech_unavailable"
        | "speech_error";
      message: string;
    };

/** Calm rate for elderly listeners; 1.0 is the engine default. */
export const SPEECH_RATE = 0.9;
export const SPEECH_PITCH = 1.0;

const VOICE_CACHE_TTL_MS = 60_000;

let cachedVoices: SpeechVoiceInfo[] | null = null;
let cachedVoicesAt = 0;
let voicesPromise: Promise<SpeechVoiceInfo[]> | null = null;
let utteranceCounter = 0;
let activeUtteranceId: number | null = null;

function normalizeLanguage(value: string | undefined): string {
  return (value ?? "").trim().replace(/_/g, "-").toLowerCase();
}

/**
 * Rank voices for a language.
 *
 * Exact regional match (`en-IN`) wins, then another regional variant of the
 * same language (`en-GB`), then a bare language tag (`en`). A Hindi voice is
 * never substituted for English or the reverse.
 */
export function scoreVoice(
  voiceLanguage: string,
  requested: SpeechLanguage
): number {
  const voice = normalizeLanguage(voiceLanguage);
  const wanted = normalizeLanguage(requested);
  if (!voice) {
    return 0;
  }
  if (voice === wanted) {
    return 100;
  }
  const wantedBase = wanted.split("-")[0];
  const voiceBase = voice.split("-")[0];
  if (voiceBase !== wantedBase) {
    return 0;
  }
  if (voice.startsWith(`${wantedBase}-`)) {
    return 50;
  }
  return 10;
}

export function selectVoice(
  voices: SpeechVoiceInfo[],
  language: SpeechLanguage
): SpeechVoiceInfo | null {
  let best: SpeechVoiceInfo | null = null;
  let bestScore = 0;
  for (const voice of voices) {
    const score = scoreVoice(voice.language, language);
    if (score > bestScore) {
      best = voice;
      bestScore = score;
    }
  }
  return best;
}

export async function getAvailableSpeechVoices(): Promise<SpeechVoiceInfo[]> {
  const now = Date.now();
  if (cachedVoices && now - cachedVoicesAt < VOICE_CACHE_TTL_MS) {
    return cachedVoices;
  }
  if (voicesPromise) {
    return voicesPromise;
  }

  voicesPromise = (async () => {
    try {
      const voices = await Speech.getAvailableVoicesAsync();
      const mapped = (voices ?? []).map((voice) => ({
        identifier: voice.identifier,
        name: voice.name,
        language: voice.language,
      }));
      cachedVoices = mapped;
      cachedVoicesAt = Date.now();
      return mapped;
    } catch {
      // A device without a TTS engine, or a web browser that blocks the
      // query, must not crash the app.
      cachedVoices = [];
      cachedVoicesAt = Date.now();
      return [];
    } finally {
      voicesPromise = null;
    }
  })();

  return voicesPromise;
}

/** Test hook: forget cached voices and reset overlap tracking. */
export function resetSpeechState(): void {
  cachedVoices = null;
  cachedVoicesAt = 0;
  voicesPromise = null;
  activeUtteranceId = null;
}

export async function isSpeechAvailable(
  language: SpeechLanguage = "en-IN"
): Promise<boolean> {
  const voices = await getAvailableSpeechVoices();
  return voices.length > 0 && selectVoice(voices, language) !== null;
}

export async function getSpeechAvailability(
  language: SpeechLanguage
): Promise<SpeechAvailability> {
  const voices = await getAvailableSpeechVoices();
  if (voices.length === 0) {
    return {
      available: false,
      languageAvailable: false,
      voiceIdentifier: null,
      language,
      message:
        "No speech voices were found on this device. The written summary is still available.",
    };
  }

  const voice = selectVoice(voices, language);
  if (!voice) {
    return {
      available: true,
      languageAvailable: false,
      voiceIdentifier: null,
      language,
      message: buildVoiceUnavailableMessage(language),
    };
  }

  return {
    available: true,
    languageAvailable: true,
    voiceIdentifier: voice.identifier || null,
    language: voice.language || language,
    message: null,
  };
}

export async function stopSpeaking(): Promise<void> {
  activeUtteranceId = null;
  try {
    await Speech.stop();
  } catch {
    // Stopping speech that is not running is harmless.
  }
}

export async function isSpeaking(): Promise<boolean> {
  try {
    return await Speech.isSpeakingAsync();
  } catch {
    return false;
  }
}

/**
 * Speak `text` in `language`.
 *
 * Any current utterance is stopped first so two summaries never overlap. The
 * returned promise resolves once the utterance has been handed to the engine,
 * not when it finishes.
 */
export async function speakText(
  text: string,
  language: SpeechLanguage = "en-IN"
): Promise<SpeakResult> {
  const trimmed = (text ?? "").trim();
  if (!trimmed) {
    return {
      spoken: false,
      reason: "empty_text",
      message: "There is nothing to read aloud.",
    };
  }

  const availability = await getSpeechAvailability(language);
  if (!availability.available) {
    return {
      spoken: false,
      reason: "speech_unavailable",
      message: availability.message ?? "Speech is not available.",
    };
  }
  if (!availability.languageAvailable) {
    return {
      spoken: false,
      reason: "unsupported_language",
      message: availability.message ?? buildVoiceUnavailableMessage(language),
    };
  }

  await stopSpeaking();

  const utteranceId = ++utteranceCounter;
  activeUtteranceId = utteranceId;

  const finish = () => {
    if (activeUtteranceId === utteranceId) {
      activeUtteranceId = null;
    }
  };

  try {
    Speech.speak(trimmed, {
      language: availability.language,
      voice: availability.voiceIdentifier ?? undefined,
      rate: SPEECH_RATE,
      pitch: SPEECH_PITCH,
      onDone: finish,
      onStopped: finish,
      onError: finish,
    });
  } catch {
    finish();
    return {
      spoken: false,
      reason: "speech_error",
      message:
        "The device could not start speech. The written summary is still available.",
    };
  }

  return {
    spoken: true,
    language: availability.language,
    voiceIdentifier: availability.voiceIdentifier,
  };
}
