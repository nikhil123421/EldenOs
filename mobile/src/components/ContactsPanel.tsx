import { Ionicons } from "@expo/vector-icons";
import { useState } from "react";
import {
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import type { SavedContact } from "../services/contactsBook";
import { maskPhoneNumber } from "../services/whatsappTypes";
import { bridgeTestReminder } from "../services/windowsBridgeClient";
import { colors, radius, spacing, typography } from "../theme";
import { PrimaryButton } from "./PrimaryButton";

type Props = {
  contacts: SavedContact[];
  bridgeConnected: boolean;
  onAddContact: (
    name: string,
    phone: string,
    countryCode?: string
  ) => Promise<{ ok: true; contact: SavedContact } | { ok: false; message: string }>;
  onRemoveContact: (id: string) => Promise<void>;
  onBack?: () => void;
};

const WEB_NO_OUTLINE = (
  Platform.OS === "web" ? { outlineStyle: "none" } : {}
) as Record<string, unknown>;

export function ContactsPanel({
  contacts,
  bridgeConnected,
  onAddContact,
  onRemoveContact,
  onBack,
}: Props) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [toastTested, setToastTested] = useState(false);

  const handleAdd = async () => {
    setError(null);
    const res = await onAddContact(name, phone, "+91");
    if (!res.ok) {
      setError(res.message);
      return;
    }
    setName("");
    setPhone("");
  };

  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <View>
          <Text style={styles.title}>Saved Contacts</Text>
          <Text style={styles.subtitle}>
            Used to open WhatsApp directly with one tap.
          </Text>
        </View>
        {onBack ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back to assistant"
            onPress={onBack}
            style={styles.closePill}
          >
            <Ionicons name="close" size={18} color={colors.text} />
          </Pressable>
        ) : null}
      </View>

      <View style={styles.form}>
        <TextInput
          style={[styles.input, WEB_NO_OUTLINE]}
          value={name}
          onChangeText={setName}
          placeholder="Name (e.g. Rahul)"
          placeholderTextColor={colors.textMuted}
          accessibilityLabel="Contact name"
        />
        <View style={styles.phoneRow}>
          <View style={styles.prefixPill}>
            <Text style={styles.prefixText}>+91</Text>
          </View>
          <TextInput
            style={[styles.phoneInput, WEB_NO_OUTLINE]}
            value={phone}
            onChangeText={setPhone}
            keyboardType="phone-pad"
            placeholder="10-digit mobile number"
            placeholderTextColor={colors.textMuted}
            accessibilityLabel="Contact phone number"
          />
        </View>
        {error ? <Text style={styles.errorText}>{error}</Text> : null}
        <PrimaryButton label="Save contact" onPress={() => void handleAdd()} />
      </View>

      {contacts.length > 0 ? (
        <View style={styles.list}>
          {contacts.map((contact) => (
            <View key={contact.id} style={styles.contactRow}>
              <View style={styles.avatar}>
                <Text style={styles.avatarText}>
                  {contact.name.slice(0, 1).toUpperCase()}
                </Text>
              </View>
              <View style={styles.contactInfo}>
                <Text style={styles.contactName}>{contact.name}</Text>
                <Text style={styles.contactPhone}>
                  {maskPhoneNumber(contact.phoneE164)}
                </Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Remove ${contact.name}`}
                onPress={() => void onRemoveContact(contact.id)}
                style={styles.deleteButton}
              >
                <Ionicons
                  name="trash-outline"
                  size={18}
                  color={colors.textMuted}
                />
              </Pressable>
            </View>
          ))}
        </View>
      ) : (
        <View style={styles.emptyBox}>
          <Text style={styles.emptyText}>
            No contacts saved yet. Add Rahul above to jump straight into chat.
          </Text>
        </View>
      )}

      {bridgeConnected ? (
        <View style={styles.bridgeBox}>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              void bridgeTestReminder().then((ok) => {
                if (ok) {
                  setToastTested(true);
                  setTimeout(() => setToastTested(false), 3000);
                }
              });
            }}
            style={styles.testChip}
          >
            <Ionicons
              name={toastTested ? "checkmark-outline" : "notifications-outline"}
              size={16}
              color={colors.text}
            />
            <Text style={styles.testChipText}>
              {toastTested ? "Notification sent!" : "Test reminder alert"}
            </Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: 28,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    shadowColor: "#14151A",
    shadowOpacity: 0.05,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 3,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  title: {
    fontSize: 22,
    fontWeight: "800",
    color: colors.text,
  },
  subtitle: {
    fontSize: 15,
    color: colors.textMuted,
    marginTop: 2,
  },
  closePill: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: "center",
    justifyContent: "center",
  },
  form: {
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  input: {
    minHeight: 50,
    backgroundColor: colors.background,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    fontSize: typography.label,
    color: colors.text,
  },
  phoneRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
  },
  prefixPill: {
    minHeight: 50,
    paddingHorizontal: 14,
    borderRadius: radius.md,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: "center",
    justifyContent: "center",
  },
  prefixText: {
    fontSize: 17,
    fontWeight: "700",
    color: colors.text,
  },
  phoneInput: {
    flex: 1,
    minHeight: 50,
    backgroundColor: colors.background,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    fontSize: typography.label,
    color: colors.text,
  },
  errorText: {
    fontSize: 14,
    fontWeight: "600",
    color: colors.danger,
  },
  list: {
    marginTop: spacing.md,
    gap: spacing.xs,
  },
  contactRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    backgroundColor: colors.background,
    borderRadius: radius.md,
    padding: spacing.sm,
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.lavender,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: {
    fontSize: 17,
    fontWeight: "800",
    color: colors.lavenderText,
  },
  contactInfo: {
    flex: 1,
  },
  contactName: {
    fontSize: 17,
    fontWeight: "700",
    color: colors.text,
  },
  contactPhone: {
    fontSize: 14,
    color: colors.textMuted,
  },
  deleteButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyBox: {
    marginTop: spacing.md,
    backgroundColor: colors.background,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  emptyText: {
    fontSize: 15,
    color: colors.textMuted,
    lineHeight: 22,
  },
  bridgeBox: {
    marginTop: spacing.md,
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    gap: spacing.xs,
  },
  bridgeStatusRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  bridgeDot: {
    width: 9,
    height: 9,
    borderRadius: 5,
  },
  bridgeTitle: {
    fontSize: 15,
    fontWeight: "700",
    color: colors.text,
  },
  bridgeHint: {
    fontSize: 14,
    color: colors.textMuted,
  },
  testChip: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: colors.butterSoft,
    borderWidth: 1,
    borderColor: colors.butter,
    borderRadius: radius.pill,
    paddingHorizontal: 14,
    minHeight: 40,
    marginTop: 4,
  },
  testChipText: {
    fontSize: 14,
    fontWeight: "700",
    color: colors.butterText,
  },
});
