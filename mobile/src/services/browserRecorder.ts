/**
 * Native stub for the browser recorder.
 *
 * The PWA microphone flow is web-only. Native builds must not import browser
 * globals, so this module reports the feature as unsupported.
 */

export const MAX_RECORDING_MS = 60_000;

export type RecorderSupport =
  | { supported: true }
  | { supported: false; message: string };

export type RecordingFailure =
  | "unsupported"
  | "permission_denied"
  | "empty"
  | "too_short"
  | "decode_failed"
  | "cancelled";

export type RecordingResult =
  | { ok: true; base64: string; wav: Uint8Array; durationSeconds: number }
  | { ok: false; reason: RecordingFailure; message: string };

export function detectRecorderSupport(): RecorderSupport {
  return {
    supported: false,
    message: "In-app voice recording is available in the EldenOS web app.",
  };
}

export function pickMimeType(): string | undefined {
  return undefined;
}

export function isRecording(): boolean {
  return false;
}

export async function startRecording(): Promise<
  { ok: true } | { ok: false; reason: RecordingFailure; message: string }
> {
  return {
    ok: false,
    reason: "unsupported",
    message: "In-app voice recording is available in the EldenOS web app.",
  };
}

export async function stopRecording(): Promise<Blob | null> {
  return null;
}

export function cancelRecording(): void {
  // no-op
}

export async function blobToWisprWav(_blob?: Blob): Promise<RecordingResult> {
  return {
    ok: false,
    reason: "unsupported",
    message: "In-app voice recording is available in the EldenOS web app.",
  };
}
