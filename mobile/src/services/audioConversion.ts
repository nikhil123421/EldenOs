/**
 * Audio conversion for Wispr Flow.
 *
 * Wispr requires base64-encoded WAV: 16,000 Hz, mono, signed 16-bit PCM.
 * Browsers record WebM/MP4, so we decode the recording, downmix to mono,
 * resample to exactly 16 kHz, convert to Int16 PCM and build a real WAV header.
 *
 * This module is pure (no React, no DOM globals beyond the passed-in
 * AudioContext factory) so it can be unit-tested.
 */

export const WISPR_SAMPLE_RATE = 16_000;
export const WISPR_CHANNELS = 1;
export const WISPR_BITS_PER_SAMPLE = 16;

export type DecodedAudio = {
  /** Mono samples at the source sample rate. */
  samples: Float32Array;
  sampleRate: number;
};

/** Downmix every channel to a single mono track. */
export function downmixToMono(channels: Float32Array[]): Float32Array {
  if (channels.length === 0) {
    return new Float32Array(0);
  }
  if (channels.length === 1) {
    return channels[0];
  }
  const length = channels[0].length;
  const mono = new Float32Array(length);
  for (let i = 0; i < length; i += 1) {
    let sum = 0;
    for (let c = 0; c < channels.length; c += 1) {
      sum += channels[c][i] ?? 0;
    }
    mono[i] = sum / channels.length;
  }
  return mono;
}

/**
 * Linear-interpolation resampler.
 *
 * Good enough for speech at 16 kHz and dependency-free. For equal rates it
 * returns the input unchanged.
 */
export function resampleLinear(
  input: Float32Array,
  fromRate: number,
  toRate: number
): Float32Array {
  if (fromRate === toRate || input.length === 0) {
    return input;
  }
  const ratio = fromRate / toRate;
  const outLength = Math.max(1, Math.round(input.length / ratio));
  const output = new Float32Array(outLength);
  for (let i = 0; i < outLength; i += 1) {
    const position = i * ratio;
    const index = Math.floor(position);
    const next = Math.min(index + 1, input.length - 1);
    const fraction = position - index;
    output[i] = input[index] * (1 - fraction) + input[next] * fraction;
  }
  return output;
}

/** Convert float samples in [-1, 1] to signed 16-bit PCM. */
export function floatTo16BitPcm(input: Float32Array): Int16Array {
  const output = new Int16Array(input.length);
  for (let i = 0; i < input.length; i += 1) {
    const sample = Math.max(-1, Math.min(1, input[i]));
    output[i] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
  }
  return output;
}

/** Build a canonical 44-byte PCM WAV header for the given PCM payload. */
export function buildWavHeader(
  dataByteLength: number,
  sampleRate: number = WISPR_SAMPLE_RATE,
  channels: number = WISPR_CHANNELS,
  bitsPerSample: number = WISPR_BITS_PER_SAMPLE
): ArrayBuffer {
  const blockAlign = (channels * bitsPerSample) / 8;
  const byteRate = sampleRate * blockAlign;
  const buffer = new ArrayBuffer(44);
  const view = new DataView(buffer);

  writeAscii(view, 0, "RIFF");
  view.setUint32(4, 36 + dataByteLength, true);
  writeAscii(view, 8, "WAVE");
  writeAscii(view, 12, "fmt ");
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeAscii(view, 36, "data");
  view.setUint32(40, dataByteLength, true);

  return buffer;
}

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i += 1) {
    view.setUint8(offset + i, text.charCodeAt(i));
  }
}

/** Assemble a complete WAV file from 16-bit PCM samples. */
export function encodeWav(pcm: Int16Array): Uint8Array {
  const dataBytes = pcm.length * 2;
  const header = new Uint8Array(buildWavHeader(dataBytes));
  const output = new Uint8Array(header.length + dataBytes);
  output.set(header, 0);
  const view = new DataView(output.buffer, header.length);
  for (let i = 0; i < pcm.length; i += 1) {
    view.setInt16(i * 2, pcm[i], true);
  }
  return output;
}

/**
 * Convert base64 to bytes without spreading a huge array into
 * `String.fromCharCode(...)` (which overflows the call stack).
 */
export function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/** Convert bytes to base64 in chunks to avoid call-stack overflow. */
export function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode.apply(null, Array.from(chunk));
  }
  return btoa(binary);
}

export type ConvertResult =
  | { ok: true; wav: Uint8Array; base64: string; durationSeconds: number }
  | { ok: false; message: string };

/**
 * Convert a decoded mono buffer into a Wispr-ready WAV + base64 payload.
 * Returns a friendly error for empty audio.
 */
export function convertDecodedToWisprWav(
  decoded: DecodedAudio,
  minSamples = 1600
): ConvertResult {
  if (!decoded.samples || decoded.samples.length < minSamples) {
    return {
      ok: false,
      message: "The recording was too short. Please try again.",
    };
  }
  const resampled = resampleLinear(
    decoded.samples,
    decoded.sampleRate,
    WISPR_SAMPLE_RATE
  );
  const pcm = floatTo16BitPcm(resampled);
  const wav = encodeWav(pcm);
  return {
    ok: true,
    wav,
    base64: bytesToBase64(wav),
    durationSeconds: resampled.length / WISPR_SAMPLE_RATE,
  };
}
