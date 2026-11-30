import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  speak: vi.fn(),
  stop: vi.fn(),
  isSpeakingAsync: vi.fn(),
  getAvailableVoicesAsync: vi.fn(),
}));

vi.mock("expo-speech", () => ({
  speak: mocks.speak,
  stop: mocks.stop,
  isSpeakingAsync: mocks.isSpeakingAsync,
  getAvailableVoicesAsync: mocks.getAvailableVoicesAsync,
}));

import {
  getAvailableSpeechVoices,
  getSpeechAvailability,
  isSpeechAvailable,
  isSpeaking,
  resetSpeechState,
  scoreVoice,
  selectVoice,
  speakText,
  SPEECH_RATE,
  stopSpeaking,
} from "./speechService";

const ENGLISH_VOICE = {
  identifier: "en-in-x-ene-local",
  name: "English India",
  language: "en-IN",
  quality: "Default",
};
const HINDI_VOICE = {
  identifier: "hi-in-x-hin-local",
  name: "Hindi India",
  language: "hi-IN",
  quality: "Default",
};
const US_VOICE = {
  identifier: "en-us-x-sfg-local",
  name: "English United States",
  language: "en-US",
  quality: "Default",
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.resetAllMocks();
  resetSpeechState();
  mocks.stop.mockResolvedValue(undefined);
  mocks.isSpeakingAsync.mockResolvedValue(false);
  mocks.getAvailableVoicesAsync.mockResolvedValue([
    ENGLISH_VOICE,
    HINDI_VOICE,
    US_VOICE,
  ]);
});

afterEach(() => {
  resetSpeechState();
});

describe("voice selection", () => {
  it("prefers an exact Indian English voice", () => {
    const voice = selectVoice(
      [US_VOICE, ENGLISH_VOICE, HINDI_VOICE],
      "en-IN"
    );
    expect(voice?.identifier).toBe(ENGLISH_VOICE.identifier);
  });

  it("falls back to another English variant when en-IN is missing", () => {
    const voice = selectVoice([US_VOICE], "en-IN");
    expect(voice?.identifier).toBe(US_VOICE.identifier);
  });

  it("never substitutes an English voice for Hindi", () => {
    expect(selectVoice([US_VOICE, ENGLISH_VOICE], "hi-IN")).toBeNull();
  });

  it("normalizes underscore language tags", () => {
    expect(scoreVoice("hi_IN", "hi-IN")).toBe(100);
  });
});

describe("getAvailableSpeechVoices", () => {
  it("maps the runtime voices and caches them", async () => {
    const voices = await getAvailableSpeechVoices();
    expect(voices).toHaveLength(3);
    expect(voices[0]).toEqual({
      identifier: ENGLISH_VOICE.identifier,
      name: ENGLISH_VOICE.name,
      language: ENGLISH_VOICE.language,
    });

    await getAvailableSpeechVoices();
    expect(mocks.getAvailableVoicesAsync).toHaveBeenCalledTimes(1);
  });

  it("returns an empty list when the engine throws", async () => {
    mocks.getAvailableVoicesAsync.mockRejectedValue(new Error("no engine"));
    await expect(getAvailableSpeechVoices()).resolves.toEqual([]);
  });
});

describe("getSpeechAvailability", () => {
  it("reports English and Hindi as available", async () => {
    const english = await getSpeechAvailability("en-IN");
    const hindi = await getSpeechAvailability("hi-IN");
    expect(english.languageAvailable).toBe(true);
    expect(english.voiceIdentifier).toBe(ENGLISH_VOICE.identifier);
    expect(hindi.languageAvailable).toBe(true);
    expect(hindi.voiceIdentifier).toBe(HINDI_VOICE.identifier);
  });

  it("explains an unavailable Hindi voice without throwing", async () => {
    mocks.getAvailableVoicesAsync.mockResolvedValue([US_VOICE]);
    const hindi = await getSpeechAvailability("hi-IN");
    expect(hindi.available).toBe(true);
    expect(hindi.languageAvailable).toBe(false);
    expect(hindi.message).toContain("Hindi");
    expect(hindi.message).toContain("हिन्दी");
  });

  it("reports a device with no voices", async () => {
    mocks.getAvailableVoicesAsync.mockResolvedValue([]);
    const result = await getSpeechAvailability("en-IN");
    expect(result.available).toBe(false);
    expect(result.message).toContain("No speech voices");
    await expect(isSpeechAvailable("en-IN")).resolves.toBe(false);
  });
});

describe("speakText", () => {
  it("speaks English with the Indian voice and a calm rate", async () => {
    const result = await speakText("Your plan is ready.", "en-IN");

    expect(result).toEqual({
      spoken: true,
      language: "en-IN",
      voiceIdentifier: ENGLISH_VOICE.identifier,
    });
    expect(mocks.speak).toHaveBeenCalledTimes(1);
    const [text, options] = mocks.speak.mock.calls[0];
    expect(text).toBe("Your plan is ready.");
    expect(options.language).toBe("en-IN");
    expect(options.voice).toBe(ENGLISH_VOICE.identifier);
    expect(options.rate).toBe(SPEECH_RATE);
    expect(options.rate).toBeLessThan(1);
    expect(typeof options.onDone).toBe("function");
    expect(typeof options.onError).toBe("function");
  });

  it("speaks Hindi when a matching voice exists", async () => {
    const result = await speakText("आपका प्लान तैयार है।", "hi-IN");
    expect(result.spoken).toBe(true);
    const [, options] = mocks.speak.mock.calls[0];
    expect(options.language).toBe("hi-IN");
    expect(options.voice).toBe(HINDI_VOICE.identifier);
  });

  it("refuses to speak Hindi when no Hindi voice exists", async () => {
    mocks.getAvailableVoicesAsync.mockResolvedValue([US_VOICE]);
    const result = await speakText("नमस्ते", "hi-IN");

    expect(result.spoken).toBe(false);
    if (!result.spoken) {
      expect(result.reason).toBe("unsupported_language");
      expect(result.message).toContain("Hindi");
    }
    expect(mocks.speak).not.toHaveBeenCalled();
  });

  it("reports a device with no voices", async () => {
    mocks.getAvailableVoicesAsync.mockResolvedValue([]);
    const result = await speakText("Hello", "en-IN");
    expect(result.spoken).toBe(false);
    if (!result.spoken) {
      expect(result.reason).toBe("speech_unavailable");
    }
    expect(mocks.speak).not.toHaveBeenCalled();
  });

  it("rejects empty text", async () => {
    const result = await speakText("   ", "en-IN");
    expect(result.spoken).toBe(false);
    if (!result.spoken) {
      expect(result.reason).toBe("empty_text");
    }
    expect(mocks.speak).not.toHaveBeenCalled();
  });

  it("stops the previous utterance before speaking again", async () => {
    await speakText("First summary.", "en-IN");
    await speakText("Second summary.", "en-IN");

    expect(mocks.stop).toHaveBeenCalledTimes(2);
    expect(mocks.speak).toHaveBeenCalledTimes(2);
    expect(mocks.speak.mock.calls[1][0]).toBe("Second summary.");
  });

  it("returns a friendly error when the engine throws", async () => {
    mocks.speak.mockImplementation(() => {
      throw new Error("engine failure");
    });
    const result = await speakText("Hello", "en-IN");
    expect(result.spoken).toBe(false);
    if (!result.spoken) {
      expect(result.reason).toBe("speech_error");
      expect(result.message).toContain("written summary");
    }
  });
});

describe("stopSpeaking", () => {
  it("calls the engine stop and tolerates errors", async () => {
    await stopSpeaking();
    expect(mocks.stop).toHaveBeenCalledTimes(1);

    mocks.stop.mockRejectedValue(new Error("not speaking"));
    await expect(stopSpeaking()).resolves.toBeUndefined();
  });

  it("reports speaking state and tolerates errors", async () => {
    await expect(isSpeaking()).resolves.toBe(false);
    mocks.isSpeakingAsync.mockRejectedValue(new Error("unsupported"));
    await expect(isSpeaking()).resolves.toBe(false);
  });
});

describe("platform compatibility", () => {
  it("works with web-style voices that expose voiceURI identifiers", async () => {
    resetSpeechState();
    mocks.getAvailableVoicesAsync.mockResolvedValue([
      {
        identifier: "Google हिन्दी",
        name: "Google हिन्दी",
        language: "hi-IN",
        quality: "Default",
        isDefault: true,
        localService: true,
        voiceURI: "Google हिन्दी",
      },
    ]);
    const result = await speakText("नमस्ते", "hi-IN");
    expect(result.spoken).toBe(true);
    const [, options] = mocks.speak.mock.calls[0];
    expect(options.voice).toBe("Google हिन्दी");
  });

  it("does not require a voice identifier when the engine omits one", async () => {
    resetSpeechState();
    mocks.getAvailableVoicesAsync.mockResolvedValue([
      { identifier: "", name: "Generic", language: "en", quality: "Default" },
    ]);
    const result = await speakText("Hello", "en-IN");
    expect(result.spoken).toBe(true);
    const [, options] = mocks.speak.mock.calls[0];
    expect(options.voice).toBeUndefined();
  });
});
