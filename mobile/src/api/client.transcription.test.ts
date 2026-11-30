import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(),
}));

vi.mock("react-native", () => ({
  Platform: { OS: "web" },
}));

import { transcribeWithWispr, TranscriptionError } from "./client";

function jsonResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(body),
  } as unknown as Response;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", mocks.fetch);
});

describe("transcribeWithWispr", () => {
  it("posts the audio and returns the transcript", async () => {
    mocks.fetch.mockResolvedValue(
      jsonResponse(200, {
        text: "Remind me to take my medicine",
        detected_language: "en",
        request_id: "abc",
      })
    );

    const result = await transcribeWithWispr("AAAA", "en", "existing");

    expect(result.text).toBe("Remind me to take my medicine");
    expect(result.detected_language).toBe("en");
    const [url, init] = mocks.fetch.mock.calls[0];
    expect(url).toBe("/api/v1/transcription/wispr");
    const body = JSON.parse(init.body);
    expect(body.audio_base64).toBe("AAAA");
    expect(body.language).toBe("en");
    expect(body.before_text).toBe("existing");
  });

  it("maps wispr_not_configured to a clear error", async () => {
    mocks.fetch.mockResolvedValue(
      jsonResponse(503, { code: "wispr_not_configured", detail: "no key" })
    );

    await expect(transcribeWithWispr("AAAA", "auto")).rejects.toMatchObject({
      code: "wispr_not_configured",
    });
    await expect(transcribeWithWispr("AAAA", "auto")).rejects.toBeInstanceOf(
      TranscriptionError
    );
  });

  it("maps upstream errors", async () => {
    mocks.fetch.mockResolvedValue(
      jsonResponse(502, { code: "wispr_upstream_error", detail: "boom" })
    );
    await expect(transcribeWithWispr("AAAA", "en")).rejects.toMatchObject({
      code: "wispr_upstream_error",
    });
  });

  it("maps timeouts", async () => {
    mocks.fetch.mockResolvedValue(
      jsonResponse(504, { code: "wispr_timeout", detail: "slow" })
    );
    await expect(transcribeWithWispr("AAAA", "en")).rejects.toMatchObject({
      code: "wispr_timeout",
    });
  });

  it("maps network failures", async () => {
    mocks.fetch.mockRejectedValue(new Error("network down"));
    await expect(transcribeWithWispr("AAAA", "en")).rejects.toMatchObject({
      code: "network",
    });
  });

  it("rejects an unexpected response shape", async () => {
    mocks.fetch.mockResolvedValue(jsonResponse(200, { nope: true }));
    await expect(transcribeWithWispr("AAAA", "en")).rejects.toMatchObject({
      code: "invalid_response",
    });
  });
});
