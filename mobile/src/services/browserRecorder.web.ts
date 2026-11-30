/**
 * Browser microphone recording for the EldenOS PWA.
 *
 * Uses `navigator.mediaDevices.getUserMedia` + `MediaRecorder`, then decodes the
 * recording with `AudioContext` and converts it to a Wispr-ready WAV.
 *
 * This file is web-only. It is imported from a `.web.ts` module so native
 * builds never touch browser globals.
 *
 * Rules:
 * - Permission is requested only when `startRecording` is called.
 * - Every track is stopped on stop, cancel, timeout and error.
 * - Audio contexts are closed when finished.
 * - Only one recording may be active at a time.
 */

import {
  convertDecodedToWisprWav,
  downmixToMono,
  type ConvertResult,
} from "./audioConversion";

export const MAX_RECORDING_MS = 60_000;

export type RecorderSupport =
  | { supported: true }
  | { supported: false; message: string };

export type RecordingResult =
  | { ok: true; base64: string; wav: Uint8Array; durationSeconds: number }
  | { ok: false; reason: RecordingFailure; message: string };

export type RecordingFailure =
  | "unsupported"
  | "permission_denied"
  | "empty"
  | "too_short"
  | "decode_failed"
  | "cancelled";

type ActiveRecording = {
  recorder: MediaRecorder;
  stream: MediaStream;
  chunks: Blob[];
  startedAt: number;
  timeoutId: ReturnType<typeof setTimeout> | null;
  resolve: (blob: Blob) => void;
  reject: (error: Error) => void;
};

let active: ActiveRecording | null = null;

const PREFERRED_MIME_TYPES = [
  "audio/webm;codecs=opus",
  "audio/webm",
  "audio/ogg;codecs=opus",
  "audio/mp4",
  "audio/mpeg",
];

export function detectRecorderSupport(): RecorderSupport {
  if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
    return {
      supported: false,
      message:
        "This browser cannot access the microphone. Try Chrome on Android or a recent desktop browser over HTTPS.",
    };
  }
  if (typeof MediaRecorder === "undefined") {
    return {
      supported: false,
      message: "This browser does not support audio recording.",
    };
  }
  return { supported: true };
}

export function pickMimeType(): string | undefined {
  if (typeof MediaRecorder === "undefined") {
    return undefined;
  }
  if (typeof MediaRecorder.isTypeSupported !== "function") {
    return undefined;
  }
  return PREFERRED_MIME_TYPES.find((type) => MediaRecorder.isTypeSupported(type));
}

export function isRecording(): boolean {
  return active !== null;
}

function cleanup(): void {
  if (!active) {
    return;
  }
  if (active.timeoutId) {
    clearTimeout(active.timeoutId);
  }
  active.stream.getTracks().forEach((track) => track.stop());
  active = null;
}

/**
 * Start recording. Resolves once the recorder is running.
 * Rejects if a recording is already active or permission is denied.
 */
export async function startRecording(): Promise<
  { ok: true } | { ok: false; reason: RecordingFailure; message: string }
> {
  const support = detectRecorderSupport();
  if (!support.supported) {
    return { ok: false, reason: "unsupported", message: support.message };
  }
  if (active) {
    return {
      ok: false,
      reason: "unsupported",
      message: "A recording is already in progress.",
    };
  }

  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
      },
    });
  } catch {
    return {
      ok: false,
      reason: "permission_denied",
      message:
        "Microphone access was blocked. Allow the microphone in your browser settings and try again.",
    };
  }

  const mimeType = pickMimeType();
  let recorder: MediaRecorder;
  try {
    recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
  } catch {
    stream.getTracks().forEach((track) => track.stop());
    return {
      ok: false,
      reason: "unsupported",
      message: "This browser could not start audio recording.",
    };
  }

  const chunks: Blob[] = [];
  let resolveBlob: (blob: Blob) => void = () => {};
  let rejectBlob: (error: Error) => void = () => {};
  const blobPromise = new Promise<Blob>((resolve, reject) => {
    resolveBlob = resolve;
    rejectBlob = reject;
  });

  recorder.ondataavailable = (event) => {
    if (event.data && event.data.size > 0) {
      chunks.push(event.data);
    }
  };
  recorder.onerror = () => {
    rejectBlob(new Error("recording_error"));
  };
  recorder.onstop = () => {
    resolveBlob(new Blob(chunks, { type: recorder.mimeType || "audio/webm" }));
  };

  active = {
    recorder,
    stream,
    chunks,
    startedAt: Date.now(),
    timeoutId: null,
    resolve: resolveBlob,
    reject: rejectBlob,
  };

  recorder.start();

  active.timeoutId = setTimeout(() => {
    if (active) {
      try {
        active.recorder.stop();
      } catch {
        // already stopped
      }
    }
  }, MAX_RECORDING_MS);

  // Store the blob promise on the active record for stopRecording.
  (active as ActiveRecording & { blobPromise: Promise<Blob> }).blobPromise =
    blobPromise;

  return { ok: true };
}

/** Stop recording and return the raw blob. */
export async function stopRecording(): Promise<Blob | null> {
  if (!active) {
    return null;
  }
  const current = active as ActiveRecording & { blobPromise: Promise<Blob> };
  const promise = current.blobPromise;
  try {
    if (current.recorder.state !== "inactive") {
      current.recorder.stop();
    }
  } catch {
    // ignore
  }
  let blob: Blob | null = null;
  try {
    blob = await promise;
  } catch {
    blob = null;
  }
  cleanup();
  return blob;
}

/** Cancel recording without producing audio. */
export function cancelRecording(): void {
  if (!active) {
    return;
  }
  try {
    if (active.recorder.state !== "inactive") {
      active.recorder.stop();
    }
  } catch {
    // ignore
  }
  cleanup();
}

/** Decode a recorded blob and convert it to a Wispr-ready WAV. */
export async function blobToWisprWav(blob: Blob): Promise<RecordingResult> {
  if (!blob || blob.size === 0) {
    return {
      ok: false,
      reason: "empty",
      message: "No audio was recorded. Please try again.",
    };
  }

  const AudioContextCtor =
    typeof window !== "undefined"
      ? window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext
      : undefined;

  if (!AudioContextCtor) {
    return {
      ok: false,
      reason: "unsupported",
      message: "This browser cannot process recorded audio.",
    };
  }

  const context = new AudioContextCtor();
  try {
    const arrayBuffer = await blob.arrayBuffer();
    const decoded = await context.decodeAudioData(arrayBuffer.slice(0));
    const channels: Float32Array[] = [];
    for (let c = 0; c < decoded.numberOfChannels; c += 1) {
      channels.push(decoded.getChannelData(c));
    }
    const mono = downmixToMono(channels);
    const converted: ConvertResult = convertDecodedToWisprWav({
      samples: mono,
      sampleRate: decoded.sampleRate,
    });
    if (!converted.ok) {
      return {
        ok: false,
        reason: "too_short",
        message: converted.message,
      };
    }
    return {
      ok: true,
      base64: converted.base64,
      wav: converted.wav,
      durationSeconds: converted.durationSeconds,
    };
  } catch {
    return {
      ok: false,
      reason: "decode_failed",
      message:
        "The recording could not be processed. Please try again in a quieter place.",
    };
  } finally {
    try {
      await context.close();
    } catch {
      // ignore
    }
  }
}
