import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getUserMedia: vi.fn(),
  decodeAudioData: vi.fn(),
  close: vi.fn(),
  start: vi.fn(),
  stop: vi.fn(),
  trackStop: vi.fn(),
}));

class FakeMediaRecorder {
  static isTypeSupported = (type: string) => type === "audio/webm;codecs=opus";
  state = "inactive";
  mimeType = "audio/webm;codecs=opus";
  ondataavailable: ((event: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  onerror: (() => void) | null = null;

  constructor(_stream: unknown, _options?: unknown) {}

  start() {
    this.state = "recording";
    mocks.start();
  }

  stop() {
    this.state = "inactive";
    mocks.stop();
    this.ondataavailable?.({ data: new Blob([new Uint8Array([1, 2, 3])]) });
    this.onstop?.();
  }
}

class FakeAudioContext {
  decodeAudioData = mocks.decodeAudioData;
  close = mocks.close;
}

function installBrowserGlobals() {
  const track = { stop: mocks.trackStop };
  const stream = { getTracks: () => [track] };
  mocks.getUserMedia.mockResolvedValue(stream);

  vi.stubGlobal("navigator", {
    mediaDevices: { getUserMedia: mocks.getUserMedia },
  });
  vi.stubGlobal("MediaRecorder", FakeMediaRecorder);
  vi.stubGlobal("window", { AudioContext: FakeAudioContext });
}

function removeBrowserGlobals() {
  vi.unstubAllGlobals();
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  mocks.decodeAudioData.mockResolvedValue({
    numberOfChannels: 1,
    sampleRate: 16000,
    getChannelData: () => new Float32Array(16000).fill(0.1),
  });
  mocks.close.mockResolvedValue(undefined);
});

afterEach(() => {
  vi.useRealTimers();
  removeBrowserGlobals();
});

describe("browser recorder", () => {
  it("reports unsupported when getUserMedia is missing", async () => {
    const { detectRecorderSupport, cancelRecording } = await import(
      "./browserRecorder.web"
    );
    cancelRecording();
    vi.stubGlobal("navigator", {});
    const support = detectRecorderSupport();
    expect(support.supported).toBe(false);
  });

  it("reports unsupported when MediaRecorder is missing", async () => {
    const { detectRecorderSupport, cancelRecording } = await import(
      "./browserRecorder.web"
    );
    cancelRecording();
    vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: vi.fn() } });
    expect(detectRecorderSupport().supported).toBe(false);
  });

  it("requests permission only when startRecording is called", async () => {
    installBrowserGlobals();
    const { startRecording } = await import("./browserRecorder.web");
    expect(mocks.getUserMedia).not.toHaveBeenCalled();
    const result = await startRecording();
    expect(result.ok).toBe(true);
    expect(mocks.getUserMedia).toHaveBeenCalledTimes(1);
  });

  it("returns permission_denied when the user blocks the microphone", async () => {
    installBrowserGlobals();
    mocks.getUserMedia.mockRejectedValue(new Error("NotAllowedError"));
    const { startRecording, cancelRecording } = await import(
      "./browserRecorder.web"
    );
    cancelRecording();
    const result = await startRecording();
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe("permission_denied");
    }
  });

  it("stops the microphone track after stopping", async () => {
    installBrowserGlobals();
    const { startRecording, stopRecording } = await import(
      "./browserRecorder.web"
    );
    await startRecording();
    const blob = await stopRecording();
    expect(blob).not.toBeNull();
    expect(mocks.trackStop).toHaveBeenCalled();
  });

  it("prevents a second concurrent recording", async () => {
    installBrowserGlobals();
    const { startRecording, stopRecording } = await import(
      "./browserRecorder.web"
    );
    await startRecording();
    const second = await startRecording();
    expect(second.ok).toBe(false);
    await stopRecording();
  });

  it("auto-stops at the 60 second limit", async () => {
    installBrowserGlobals();
    const { startRecording } = await import("./browserRecorder.web");
    await startRecording();
    vi.advanceTimersByTime(60_000);
    expect(mocks.stop).toHaveBeenCalled();
  });

  it("converts a recorded blob to a 16 kHz mono WAV", async () => {
    installBrowserGlobals();
    const { blobToWisprWav } = await import("./browserRecorder.web");
    const blob = new Blob([new Uint8Array([1, 2, 3])]);
    const result = await blobToWisprWav(blob);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.base64.length).toBeGreaterThan(0);
      expect(result.durationSeconds).toBeCloseTo(1, 1);
    }
    expect(mocks.close).toHaveBeenCalled();
  });

  it("rejects an empty recording", async () => {
    installBrowserGlobals();
    const { blobToWisprWav } = await import("./browserRecorder.web");
    const result = await blobToWisprWav(new Blob([]));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe("empty");
    }
  });

  it("handles decode failures gracefully", async () => {
    installBrowserGlobals();
    mocks.decodeAudioData.mockRejectedValue(new Error("bad audio"));
    const { blobToWisprWav } = await import("./browserRecorder.web");
    const result = await blobToWisprWav(new Blob([new Uint8Array([1])]));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe("decode_failed");
    }
    expect(mocks.close).toHaveBeenCalled();
  });
});
