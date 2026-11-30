import { describe, expect, it } from "vitest";

import {
  base64ToBytes,
  buildWavHeader,
  bytesToBase64,
  convertDecodedToWisprWav,
  downmixToMono,
  encodeWav,
  floatTo16BitPcm,
  resampleLinear,
  WISPR_SAMPLE_RATE,
} from "./audioConversion";

function readUint32(bytes: Uint8Array, offset: number): number {
  return new DataView(bytes.buffer, bytes.byteOffset).getUint32(offset, true);
}
function readUint16(bytes: Uint8Array, offset: number): number {
  return new DataView(bytes.buffer, bytes.byteOffset).getUint16(offset, true);
}
function ascii(bytes: Uint8Array, offset: number, length: number): string {
  return String.fromCharCode(...bytes.subarray(offset, offset + length));
}

describe("downmixToMono", () => {
  it("averages multiple channels", () => {
    const left = new Float32Array([1, 0, -1]);
    const right = new Float32Array([0, 1, 1]);
    const mono = downmixToMono([left, right]);
    expect(Array.from(mono)).toEqual([0.5, 0.5, 0]);
  });

  it("returns a single channel unchanged", () => {
    const only = new Float32Array([0.1, 0.2]);
    expect(downmixToMono([only])).toBe(only);
  });

  it("handles no channels", () => {
    expect(downmixToMono([]).length).toBe(0);
  });
});

describe("resampleLinear", () => {
  it("returns the input unchanged at the same rate", () => {
    const input = new Float32Array([1, 2, 3]);
    expect(resampleLinear(input, 16000, 16000)).toBe(input);
  });

  it("downsamples 48 kHz to 16 kHz to one third the length", () => {
    const input = new Float32Array(4800).fill(0.5);
    const output = resampleLinear(input, 48000, 16000);
    expect(output.length).toBe(1600);
  });

  it("upsamples 8 kHz to 16 kHz to double the length", () => {
    const input = new Float32Array(800).fill(0.25);
    const output = resampleLinear(input, 8000, 16000);
    expect(output.length).toBe(1600);
  });
});

describe("floatTo16BitPcm", () => {
  it("clamps and scales to signed 16-bit", () => {
    const pcm = floatTo16BitPcm(new Float32Array([0, 1, -1, 2, -2]));
    expect(pcm[0]).toBe(0);
    expect(pcm[1]).toBe(32767);
    expect(pcm[2]).toBe(-32768);
    expect(pcm[3]).toBe(32767);
    expect(pcm[4]).toBe(-32768);
  });
});

describe("buildWavHeader", () => {
  it("writes a valid 44-byte PCM header", () => {
    const header = new Uint8Array(buildWavHeader(3200));
    expect(header.length).toBe(44);
    expect(ascii(header, 0, 4)).toBe("RIFF");
    expect(readUint32(header, 4)).toBe(36 + 3200);
    expect(ascii(header, 8, 4)).toBe("WAVE");
    expect(ascii(header, 12, 4)).toBe("fmt ");
    expect(readUint32(header, 16)).toBe(16);
    expect(readUint16(header, 20)).toBe(1); // PCM
    expect(readUint16(header, 22)).toBe(1); // mono
    expect(readUint32(header, 24)).toBe(16000); // sample rate
    expect(readUint32(header, 28)).toBe(32000); // byte rate
    expect(readUint16(header, 32)).toBe(2); // block align
    expect(readUint16(header, 34)).toBe(16); // bits per sample
    expect(ascii(header, 36, 4)).toBe("data");
    expect(readUint32(header, 40)).toBe(3200);
  });
});

describe("encodeWav", () => {
  it("produces header + PCM with correct total length", () => {
    const pcm = new Int16Array([100, -100, 200]);
    const wav = encodeWav(pcm);
    expect(wav.length).toBe(44 + pcm.length * 2);
    expect(readUint32(wav, 40)).toBe(pcm.length * 2);
    const view = new DataView(wav.buffer, wav.byteOffset);
    expect(view.getInt16(44, true)).toBe(100);
    expect(view.getInt16(46, true)).toBe(-100);
    expect(view.getInt16(48, true)).toBe(200);
  });
});

describe("base64 round-trip", () => {
  it("encodes and decodes large buffers without stack overflow", () => {
    const bytes = new Uint8Array(200_000);
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = i % 256;
    }
    const encoded = bytesToBase64(bytes);
    const decoded = base64ToBytes(encoded);
    expect(decoded.length).toBe(bytes.length);
    expect(decoded[0]).toBe(bytes[0]);
    expect(decoded[199_999]).toBe(bytes[199_999]);
  });
});

describe("convertDecodedToWisprWav", () => {
  it("converts 48 kHz stereo-ish mono input to 16 kHz mono 16-bit WAV", () => {
    const samples = new Float32Array(48000); // 1 second at 48 kHz
    for (let i = 0; i < samples.length; i += 1) {
      samples[i] = Math.sin((i / 48000) * 2 * Math.PI * 440) * 0.5;
    }
    const result = convertDecodedToWisprWav({ samples, sampleRate: 48000 });
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.wav.length).toBe(44 + 16000 * 2);
    expect(readUint32(result.wav, 24)).toBe(WISPR_SAMPLE_RATE);
    expect(readUint16(result.wav, 22)).toBe(1);
    expect(readUint16(result.wav, 34)).toBe(16);
    expect(result.durationSeconds).toBeCloseTo(1, 1);
    expect(result.base64.length).toBeGreaterThan(0);
  });

  it("rejects audio that is too short", () => {
    const result = convertDecodedToWisprWav({
      samples: new Float32Array(10),
      sampleRate: 16000,
    });
    expect(result.ok).toBe(false);
  });
});
