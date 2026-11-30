import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  openURL: vi.fn(),
}));

vi.mock("react-native", () => ({
  Linking: { openURL: mocks.openURL },
}));

import { openWhatsAppComposer } from "./whatsappService";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.openURL.mockResolvedValue(undefined);
});

describe("openWhatsAppComposer", () => {
  it("opens a number-specific link", async () => {
    const result = await openWhatsAppComposer({
      phone: "+919876543210",
      message: "Hello",
    });

    expect(result.opened).toBe(true);
    if (result.opened) {
      expect(result.url).toBe("https://wa.me/919876543210?text=Hello");
      expect(result.recipientSelection).toBe("confirmed");
    }
    expect(mocks.openURL).toHaveBeenCalledWith(
      "https://wa.me/919876543210?text=Hello"
    );
  });

  it("opens the generic link when no phone is available", async () => {
    const result = await openWhatsAppComposer({
      phone: null,
      message: "Hello",
    });

    expect(result.opened).toBe(true);
    if (result.opened) {
      expect(result.url).toBe("https://wa.me/?text=Hello");
      expect(result.recipientSelection).toBe("manual_in_whatsapp");
    }
  });

  it("handles a Linking failure", async () => {
    mocks.openURL.mockRejectedValue(new Error("no handler"));

    const result = await openWhatsAppComposer({
      phone: null,
      message: "Hello",
    });

    expect(result.opened).toBe(false);
    if (!result.opened) {
      expect(result.message).toContain("could not be opened");
    }
  });

  it("rejects an empty message without opening anything", async () => {
    const result = await openWhatsAppComposer({
      phone: null,
      message: "   ",
    });

    expect(result.opened).toBe(false);
    expect(mocks.openURL).not.toHaveBeenCalled();
  });
});
