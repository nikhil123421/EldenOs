import { describe, expect, it } from "vitest";

import type { ActionRecord } from "../api/client";
import {
  buildWhatsAppUrl,
  isRecipientNameMismatch,
  maskPhoneNumber,
  normalizePhoneNumber,
  parseWhatsAppPayload,
} from "./whatsappTypes";

function makeAction(overrides: Partial<ActionRecord> = {}): ActionRecord {
  return {
    id: "wa-1",
    plan_id: "plan-1",
    position: 0,
    action_type: "whatsapp_message",
    title: "Message Rahul",
    payload: {
      recipient_name: "Rahul",
      message_body: "I will meet him after the appointment.",
    },
    missing_fields: [],
    status: "awaiting_device_execution",
    result: null,
    error_message: null,
    created_at: "2026-11-29T00:00:00Z",
    updated_at: "2026-11-29T00:00:00Z",
    ...overrides,
  };
}

describe("normalizePhoneNumber", () => {
  it("accepts an international number with a plus sign", () => {
    const result = normalizePhoneNumber("+91 98765 43210");
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.e164).toBe("+919876543210");
      expect(result.needsCountryCodeConfirmation).toBe(false);
    }
  });

  it("accepts an international number with spaces and hyphens", () => {
    const result = normalizePhoneNumber("+91-98765-43210");
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.e164).toBe("+919876543210");
    }
  });

  it("suggests +91 for a 10-digit Indian number and requires confirmation", () => {
    const result = normalizePhoneNumber("9876543210");
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.e164).toBe("+919876543210");
      expect(result.needsCountryCodeConfirmation).toBe(true);
    }
  });

  it("strips an Indian trunk prefix before suggesting +91", () => {
    const result = normalizePhoneNumber("09876543210");
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.e164).toBe("+919876543210");
      expect(result.needsCountryCodeConfirmation).toBe(true);
    }
  });

  it("rejects an invalid short number", () => {
    expect(normalizePhoneNumber("12345").ok).toBe(false);
  });

  it("rejects malformed input", () => {
    expect(normalizePhoneNumber("call me maybe").ok).toBe(false);
  });

  it("never invents a number for empty input", () => {
    expect(normalizePhoneNumber("   ").ok).toBe(false);
  });
});

describe("maskPhoneNumber", () => {
  it("keeps the last four digits and hides the rest", () => {
    const masked = maskPhoneNumber("+919876543210");
    expect(masked).toContain("3210");
    expect(masked).not.toContain("98765");
  });
});

describe("buildWhatsAppUrl", () => {
  it("builds a number-specific link", () => {
    const result = buildWhatsAppUrl("+919876543210", "Hello");
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.url).toBe("https://wa.me/919876543210?text=Hello");
    }
  });

  it("builds a generic recipient-selection link", () => {
    const result = buildWhatsAppUrl(null, "Hello");
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.url).toBe("https://wa.me/?text=Hello");
    }
  });

  it("encodes spaces, punctuation and newlines", () => {
    const result = buildWhatsAppUrl(null, "I will meet him.\nThanks!");
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.url).toBe(
        "https://wa.me/?text=I%20will%20meet%20him.%0AThanks!"
      );
    }
  });

  it("encodes Hindi/Hinglish text", () => {
    const result = buildWhatsAppUrl(null, "मैं आ रहा हूँ");
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.url).toContain("%E0%A4%AE");
    }
  });

  it("rejects an empty message", () => {
    expect(buildWhatsAppUrl(null, "   ").ok).toBe(false);
  });
});

describe("parseWhatsAppPayload", () => {
  it("returns the recipient and message", () => {
    expect(parseWhatsAppPayload(makeAction())).toEqual({
      recipientName: "Rahul",
      messageBody: "I will meet him after the appointment.",
    });
  });

  it("returns null when the message is missing", () => {
    expect(
      parseWhatsAppPayload(
        makeAction({ payload: { recipient_name: "Rahul" } })
      )
    ).toBeNull();
  });

  it("returns null when the recipient is missing", () => {
    expect(
      parseWhatsAppPayload(
        makeAction({ payload: { message_body: "Hello" } })
      )
    ).toBeNull();
  });
});

describe("isRecipientNameMismatch", () => {
  it("flags a different full name", () => {
    expect(isRecipientNameMismatch("Rahul", "Rahul Patil")).toBe(true);
  });

  it("accepts an exact name ignoring case", () => {
    expect(isRecipientNameMismatch("Rahul", "rahul")).toBe(false);
  });
});
