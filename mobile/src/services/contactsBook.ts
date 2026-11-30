import AsyncStorage from "@react-native-async-storage/async-storage";
import { Platform } from "react-native";

import { normalizePhoneNumber } from "./whatsappTypes";

const STORAGE_KEY = "eldenos:saved_contacts:v1";

export type SavedContact = {
  id: string;
  name: string;
  phoneE164: string;
};

function readRawWeb(): string | null {
  if (typeof window === "undefined" || !window.localStorage) {
    return null;
  }
  return window.localStorage.getItem(STORAGE_KEY);
}

function writeRawWeb(value: string): void {
  if (typeof window === "undefined" || !window.localStorage) {
    return;
  }
  window.localStorage.setItem(STORAGE_KEY, value);
}

export async function loadSavedContacts(): Promise<SavedContact[]> {
  try {
    const raw =
      Platform.OS === "web"
        ? readRawWeb()
        : await AsyncStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return [];
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter(
      (item): item is SavedContact =>
        Boolean(item) &&
        typeof item.id === "string" &&
        typeof item.name === "string" &&
        typeof item.phoneE164 === "string"
    );
  } catch {
    return [];
  }
}

export async function persistSavedContacts(
  contacts: SavedContact[]
): Promise<void> {
  const encoded = JSON.stringify(contacts);
  if (Platform.OS === "web") {
    writeRawWeb(encoded);
  } else {
    await AsyncStorage.setItem(STORAGE_KEY, encoded);
  }
}

export function createSavedContact(
  name: string,
  rawPhone: string,
  countryCode = "+91"
): { ok: true; contact: SavedContact } | { ok: false; message: string } {
  const trimmedName = name.trim();
  if (!trimmedName) {
    return { ok: false, message: "Please enter a contact name." };
  }
  const normalized = normalizePhoneNumber(rawPhone, countryCode);
  if (!normalized.ok) {
    return { ok: false, message: normalized.message };
  }
  return {
    ok: true,
    contact: {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      name: trimmedName,
      phoneE164: normalized.e164,
    },
  };
}

export function findContactByName(
  contacts: SavedContact[],
  requestedName: string
): SavedContact | null {
  const target = requestedName.trim().toLowerCase();
  if (!target) {
    return null;
  }

  const exact = contacts.find(
    (c) => c.name.trim().toLowerCase() === target
  );
  if (exact) {
    return exact;
  }

  const firstWordMatches = contacts.filter((c) => {
    const first = c.name.trim().toLowerCase().split(/\s+/)[0];
    return first === target;
  });
  if (firstWordMatches.length === 1) {
    return firstWordMatches[0];
  }

  return null;
}
