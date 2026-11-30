/**
 * WhatsApp Click to Chat integration.
 *
 * Opening the composer is not sending a message. The result only reports that
 * the system accepted the request to open the link.
 */

import { Linking } from "react-native";

import { buildWhatsAppUrl } from "./whatsappTypes";

export type WhatsAppOpenResult =
  | {
      opened: true;
      url: string;
      recipientSelection: "confirmed" | "manual_in_whatsapp";
    }
  | { opened: false; message: string };

export async function openWhatsAppComposer(options: {
  phone: string | null;
  message: string;
}): Promise<WhatsAppOpenResult> {
  const built = buildWhatsAppUrl(options.phone, options.message);
  if (!built.ok) {
    return { opened: false, message: built.message };
  }

  try {
    await Linking.openURL(built.url);
    return {
      opened: true,
      url: built.url,
      recipientSelection: options.phone ? "confirmed" : "manual_in_whatsapp",
    };
  } catch {
    return {
      opened: false,
      message:
        "WhatsApp could not be opened. Check that it is installed or try opening the link in your browser.",
    };
  }
}
