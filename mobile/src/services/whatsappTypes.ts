/**
 * Shared WhatsApp types and pure helpers.
 *
 * This module has no native imports so it can be unit-tested and reused by the
 * Android contact resolver, the web stub and the execution orchestrator.
 */

import type { ActionRecord } from "../api/client";

export type WhatsAppPhone = {
  id?: string;
  label?: string;
  number: string;
};

export type WhatsAppPayload = {
  recipientName: string;
  messageBody: string;
};

export type ContactPickResult =
  | { status: "cancelled" }
  | { status: "unsupported" }
  | { status: "permission_denied"; message: string }
  | { status: "no_phone"; name: string }
  | { status: "selected"; name: string; phones: WhatsAppPhone[] };

export type PhoneNormalizationResult =
  | {
      ok: true;
      e164: string;
      digits: string;
      needsCountryCodeConfirmation: boolean;
      message: string;
    }
  | { ok: false; message: string };

export type WhatsAppUrlResult =
  | { ok: true; url: string }
  | { ok: false; message: string };

export function parseWhatsAppPayload(
  action: ActionRecord
): WhatsAppPayload | null {
  const payload = action.payload ?? {};
  const recipientName =
    typeof payload.recipient_name === "string"
      ? payload.recipient_name.trim()
      : "";
  const messageBody =
    typeof payload.message_body === "string" ? payload.message_body : "";

  if (!recipientName || !messageBody.trim()) {
    return null;
  }

  return { recipientName, messageBody };
}

/**
 * Normalize a contact phone number for WhatsApp Click to Chat.
 *
 * - A leading `+` or `00` is treated as an international number.
 * - A 10-digit number (or 0 + 10 digits) is treated as an Indian number and
 *   suggests `+91`, but the caller must show the result and require explicit
 *   confirmation before opening WhatsApp.
 * - Other lengths without a country code are rejected rather than guessed.
 */
export function normalizePhoneNumber(
  raw: string,
  countryCode = "+91"
): PhoneNormalizationResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, message: "Please choose a phone number." };
  }

  if (!/^[+\d\s().\-/]+$/.test(trimmed)) {
    return {
      ok: false,
      message: "This phone number contains characters we cannot use.",
    };
  }

  const hasPlus = trimmed.startsWith("+");
  const hasDoubleZero = trimmed.startsWith("00");
  let digits = trimmed.replace(/\D/g, "");

  if (hasDoubleZero) {
    digits = digits.slice(2);
  }

  if (!digits) {
    return { ok: false, message: "This phone number has no digits." };
  }

  if (hasPlus || hasDoubleZero) {
    if (digits.length < 8 || digits.length > 15) {
      return {
        ok: false,
        message: "Please enter a valid international phone number.",
      };
    }
    return {
      ok: true,
      e164: `+${digits}`,
      digits,
      needsCountryCodeConfirmation: false,
      message: "International number.",
    };
  }

  if (digits.length === 11 && digits.startsWith("0")) {
    digits = digits.slice(1);
  }

  if (digits.length === 10) {
    const codeDigits = countryCode.replace(/\D/g, "");
    if (!codeDigits) {
      return { ok: false, message: "Please enter a country code." };
    }

    const fullDigits = `${codeDigits}${digits}`;
    if (fullDigits.length < 8 || fullDigits.length > 15) {
      return {
        ok: false,
        message: "Please enter a valid country code and phone number.",
      };
    }

    return {
      ok: true,
      e164: `+${fullDigits}`,
      digits: fullDigits,
      needsCountryCodeConfirmation: true,
      message: `Suggested number: +${fullDigits}. Please confirm the country code.`,
    };
  }

  return {
    ok: false,
    message:
      "Please enter a full international number, including the country code.",
  };
}

export function maskPhoneNumber(e164: string): string {
  const digits = e164.replace(/\D/g, "");
  if (digits.length <= 4) {
    return e164;
  }
  const last4 = digits.slice(-4);
  const prefix = e164.startsWith("+") ? "+" : "";
  return `${prefix}${"•".repeat(Math.max(0, digits.length - 4))}${last4}`;
}

export function buildWhatsAppUrl(
  phone: string | null,
  message: string
): WhatsAppUrlResult {
  if (!message.trim()) {
    return { ok: false, message: "The message is empty." };
  }

  const encoded = encodeURIComponent(message);

  if (phone) {
    const digits = phone.replace(/\D/g, "");
    if (digits.length < 8 || digits.length > 15) {
      return { ok: false, message: "The phone number is not valid." };
    }
    return { ok: true, url: `https://wa.me/${digits}?text=${encoded}` };
  }

  return { ok: true, url: `https://wa.me/?text=${encoded}` };
}

/**
 * A selected contact whose name is not exactly the requested recipient still
 * requires explicit confirmation. A matching first name is not proof of
 * identity.
 */
export function isRecipientNameMismatch(
  requested: string,
  selected: string
): boolean {
  const normalize = (value: string) =>
    value.trim().toLowerCase().replace(/\s+/g, " ");
  const req = normalize(requested);
  const sel = normalize(selected);
  if (!req || !sel) {
    return false;
  }
  return req !== sel;
}
