/**
 * Web stub for WhatsApp contact resolution.
 *
 * Expo Contacts is a native module. The browser must never import or call
 * native contact APIs, so the web UI uses WhatsApp's generic recipient
 * selection link instead.
 */

import type { ContactPickResult } from "./whatsappTypes";

export type { ContactPickResult } from "./whatsappTypes";

export async function pickWhatsAppContact(): Promise<ContactPickResult> {
  return { status: "unsupported" };
}
