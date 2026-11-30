/**
 * Native Android/iOS contact resolution for WhatsApp.
 *
 * The user explicitly selects a contact through the system picker. The app
 * reads only the selected contact's name and phone numbers, and never scans the
 * full address book.
 */

import {
  Contact,
  getPermissionsAsync,
  requestPermissionsAsync,
} from "expo-contacts";
import { Platform } from "react-native";

import type { ContactPickResult, WhatsAppPhone } from "./whatsappTypes";

export type { ContactPickResult } from "./whatsappTypes";

export async function pickWhatsAppContact(): Promise<ContactPickResult> {
  if (Platform.OS === "web") {
    return { status: "unsupported" };
  }

  let permission = await getPermissionsAsync();
  if (!permission.granted) {
    permission = await requestPermissionsAsync();
  }

  if (!permission.granted) {
    return {
      status: "permission_denied",
      message: permission.canAskAgain
        ? "Contact permission is needed so you can choose who to message. Please allow access and try again."
        : "Contact access is blocked. Open Android settings, allow contacts for EldenOS, then try again.",
    };
  }

  const contact = await Contact.presentPicker();
  if (!contact) {
    return { status: "cancelled" };
  }

  const name = (await contact.getFullName()) || "Selected contact";
  const phones = await contact.getPhones();

  const usable: WhatsAppPhone[] = phones
    .filter(
      (phone) =>
        typeof phone.number === "string" && phone.number.trim().length > 0
    )
    .map((phone) => ({
      id: phone.id,
      label: phone.label,
      number: (phone.number as string).trim(),
    }));

  if (usable.length === 0) {
    return { status: "no_phone", name };
  }

  return { status: "selected", name, phones: usable };
}
