import { describe, expect, it } from "vitest";

import { mergeTranscript } from "./voiceText";

describe("mergeTranscript", () => {
  it("inserts the transcript into an empty input", () => {
    expect(mergeTranscript("", "Remind me to take my medicine")).toBe(
      "Remind me to take my medicine"
    );
  });

  it("preserves existing typed text and appends the transcript", () => {
    expect(mergeTranscript("Hello", "remind me tomorrow")).toBe(
      "Hello remind me tomorrow"
    );
  });

  it("trims trailing whitespace before appending", () => {
    expect(mergeTranscript("Hello   ", "world")).toBe("Hello world");
  });

  it("returns existing text unchanged for an empty transcript", () => {
    expect(mergeTranscript("Hello", "   ")).toBe("Hello");
  });
});
