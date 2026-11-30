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

import type { ActionRecord } from "../api/client";
import type { WhatsAppSelection } from "../hooks/useEldenFlow";
import {
  isRecipientNameMismatch,
  maskPhoneNumber,
  normalizePhoneNumber,
  parseWhatsAppPayload,
} from "../services/whatsappTypes";
import { colors, radius, spacing, typography } from "../theme";
import { PrimaryButton } from "./PrimaryButton";

type Props = {
  action: ActionRecord;
  selection: WhatsAppSelection | null;
  error: string | null;
  isPreparing: boolean;
  opened: boolean;
  onChooseRecipient: () => void;
  onSelectPhone: (phone: string) => void;
  onCountryCodeChange: (code: string) => void;
  onConfirmName: () => void;
  onOpen: () => void;
  onOpenWithPhone: (phone: string, countryCode?: string) => void;
  onOpenManual: () => void;
  onCancel: () => void;
  onRetrySync: () => void;
};

const WEB_NO_OUTLINE = (
  Platform.OS === "web" ? { outlineStyle: "none" } : {}
) as Record<string, unknown>;

export function WhatsAppPanel({
  action,
  selection,
  error,
  isPreparing,
  opened,
  onChooseRecipient,
  onSelectPhone,
  onCountryCodeChange,
  onConfirmName,
  onOpen,
  onOpenWithPhone,
  onOpenManual,
  onCancel,
  onRetrySync,
}: Props) {
  const payload = parseWhatsAppPayload(action);
  const [webPhone, setWebPhone] = useState("");
  const [copied, setCopied] = useState(false);

  if (!payload) {
    return null;
  }

  const mismatch = selection
    ? isRecipientNameMismatch(
        selection.requestedName,
        selection.contactName
      )
    : false;
  const normalized = selection?.normalizedPhone ?? null;
  const webNormalized =
    Platform.OS === "web" && webPhone.trim().length > 0
      ? normalizePhoneNumber(webPhone, "+91")
      : null;

  const handleCopy = async () => {
    try {
      if (
        typeof navigator !== "undefined" &&
        navigator.clipboard &&
        typeof navigator.clipboard.writeText === "function"
      ) {
        await navigator.clipboard.writeText(payload.messageBody);
        setCopied(true);
        setTimeout(() => setCopied(false), 2500);
      }
    } catch {
      // Ignore clipboard failures.
    }
  };

  if (opened) {
    return (
      <View style={styles.openedBar}>
        <View style={styles.openedLeft}>
          <Ionicons
            name="checkmark-circle"
            size={18}
            color="#166534"
            accessibilityElementsHidden
          />
          <Text style={styles.openedText}>
            WhatsApp opened for {payload.recipientName} — press Send in chat.
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Copy WhatsApp message"
          onPress={() => void handleCopy()}
          style={styles.utilityChip}
        >
          <Ionicons
            name={copied ? "checkmark-outline" : "copy-outline"}
            size={15}
            color={colors.text}
          />
          <Text style={styles.utilityChipText}>
            {copied ? "Copied" : "Copy"}
          </Text>
        </Pressable>
        {error ? (
          <View style={styles.retryRow}>
            <Text style={styles.errorText}>{error}</Text>
            <PrimaryButton
              label="Retry sync"
              onPress={onRetrySync}
              loading={isPreparing}
              variant="secondary"
            />
          </View>
        ) : null}
      </View>
    );
  }

  return (
    <View style={styles.panel}>
      {selection ? (
        <>
          <Text style={styles.label}>Selected contact</Text>
          <Text style={styles.value}>{selection.contactName}</Text>

          {mismatch && !selection.nameConfirmed ? (
            <View style={styles.warningBox}>
              <Text style={styles.warningTitle}>Confirm recipient</Text>
              <Text style={styles.warningText}>
                Use {selection.contactName} for {selection.requestedName}?
              </Text>
              <View style={styles.actions}>
                <PrimaryButton
                  label="Yes, use this contact"
                  onPress={onConfirmName}
                  variant="secondary"
                />
              </View>
            </View>
          ) : null}

          {selection.phones.length > 1 ? (
            <View style={styles.phoneList}>
              {selection.phones.map((phone) => {
                const isSelected = selection.selectedPhone === phone.number;
                return (
                  <Pressable
                    key={phone.id ?? phone.number}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: isSelected }}
                    onPress={() => onSelectPhone(phone.number)}
                    style={[
                      styles.phoneOption,
                      isSelected && styles.phoneOptionSelected,
                    ]}
                  >
                    <Text style={styles.phoneLabel}>
                      {phone.label ?? "Phone"}
                    </Text>
                    <Text style={styles.phoneNumber}>
                      {maskPhoneNumber(phone.number)}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          ) : null}

          {selection.needsCountryCodeConfirmation ? (
            <TextInput
              style={[styles.countryInput, WEB_NO_OUTLINE]}
              value={selection.countryCode}
              onChangeText={onCountryCodeChange}
              keyboardType="phone-pad"
              maxLength={5}
              accessibilityLabel="Country code"
              placeholder="+91"
              placeholderTextColor={colors.textMuted}
            />
          ) : null}

          <View style={styles.actions}>
            <PrimaryButton
              label="Open WhatsApp"
              onPress={onOpen}
              loading={isPreparing}
              disabled={
                !normalized || (mismatch && !selection.nameConfirmed)
              }
            />
            <PrimaryButton
              label="Cancel"
              onPress={onCancel}
              variant="secondary"
            />
          </View>
        </>
      ) : Platform.OS === "web" ? (
        <>
          <Text style={styles.label}>
            {payload.recipientName}&apos;s number
          </Text>
          <View style={styles.webPhoneRow}>
            <View style={styles.prefixPill}>
              <Text style={styles.prefixText}>+91</Text>
            </View>
            <TextInput
              style={[styles.webPhoneInput, WEB_NO_OUTLINE]}
              value={webPhone}
              onChangeText={setWebPhone}
              keyboardType="phone-pad"
              maxLength={18}
              accessibilityLabel={`Phone number for ${payload.recipientName}`}
              placeholder={`Enter ${payload.recipientName}'s mobile`}
              placeholderTextColor={colors.textMuted}
            />
          </View>

          {webNormalized && !webNormalized.ok ? (
            <Text style={styles.invalidPhoneHint}>{webNormalized.message}</Text>
          ) : null}

          <View style={styles.actions}>
            {webNormalized?.ok ? (
              <PrimaryButton
                label={`Save & open ${payload.recipientName}'s chat`}
                onPress={() => void onOpenWithPhone(webPhone, "+91")}
                loading={isPreparing}
              />
            ) : (
              <PrimaryButton
                label="Open WhatsApp"
                onPress={onOpenManual}
                loading={isPreparing}
              />
            )}

            <View style={styles.utilityRow}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Copy WhatsApp message"
                onPress={() => void handleCopy()}
                style={styles.utilityChip}
              >
                <Ionicons
                  name={copied ? "checkmark-outline" : "copy-outline"}
                  size={15}
                  color={colors.text}
                />
                <Text style={styles.utilityChipText}>
                  {copied ? "Copied!" : "Copy message"}
                </Text>
              </Pressable>
            </View>
          </View>
        </>
      ) : (
        <View style={styles.actions}>
          <PrimaryButton
            label="Choose recipient"
            onPress={onChooseRecipient}
            loading={isPreparing}
          />
          <PrimaryButton
            label="Open WhatsApp"
            onPress={onOpenManual}
            loading={isPreparing}
            variant="secondary"
          />
        </View>
      )}

      {error ? (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: {
    backgroundColor: colors.lavenderSoft,
    borderWidth: 1,
    borderColor: colors.lavender,
    borderRadius: radius.lg,
    padding: spacing.md,
    marginTop: spacing.xs,
  },
  openedBar: {
    backgroundColor: "#ECFDF3",
    borderWidth: 1,
    borderColor: "#BBF7D0",
    borderRadius: radius.md,
    padding: spacing.sm,
    marginTop: spacing.xs,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: spacing.xs,
  },
  openedLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flexShrink: 1,
  },
  openedText: {
    fontSize: 15,
    fontWeight: "700",
    color: "#166534",
    flexShrink: 1,
  },
  retryRow: {
    width: "100%",
    gap: spacing.xs,
    marginTop: spacing.xs,
  },
  label: {
    fontSize: 13,
    fontWeight: "800",
    color: colors.lavenderText,
    letterSpacing: 0.6,
    textTransform: "uppercase",
  },
  value: {
    fontSize: typography.body,
    color: colors.text,
    marginTop: 2,
  },
  webPhoneRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
    marginTop: spacing.xs,
  },
  prefixPill: {
    minHeight: 48,
    paddingHorizontal: 14,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    justifyContent: "center",
    alignItems: "center",
  },
  prefixText: {
    fontSize: 16,
    fontWeight: "700",
    color: colors.text,
  },
  webPhoneInput: {
    flex: 1,
    minHeight: 48,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    fontSize: 17,
    color: colors.text,
  },
  invalidPhoneHint: {
    fontSize: 14,
    fontWeight: "600",
    color: colors.warning,
    marginTop: spacing.xs,
  },
  utilityRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.xs,
  },
  utilityChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.pill,
    paddingHorizontal: 12,
    minHeight: 38,
  },
  utilityChipText: {
    fontSize: 14,
    fontWeight: "700",
    color: colors.text,
  },
  warningBox: {
    backgroundColor: colors.butterSoft,
    borderWidth: 1,
    borderColor: colors.butter,
    borderRadius: radius.md,
    padding: spacing.md,
    marginTop: spacing.sm,
  },
  warningTitle: {
    fontSize: typography.label,
    fontWeight: "800",
    color: colors.butterText,
  },
  warningText: {
    fontSize: 16,
    color: colors.text,
    marginTop: 4,
  },
  phoneList: {
    marginTop: spacing.xs,
  },
  phoneOption: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.sm,
    marginTop: spacing.xs,
  },
  phoneOptionSelected: {
    borderColor: colors.accent,
    borderWidth: 2,
  },
  phoneLabel: {
    fontSize: 15,
    fontWeight: "700",
    color: colors.text,
  },
  phoneNumber: {
    fontSize: 16,
    color: colors.textMuted,
  },
  countryInput: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    minHeight: 48,
    marginTop: spacing.xs,
  },
  actions: {
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  errorBox: {
    backgroundColor: "#FEECEC",
    borderWidth: 1,
    borderColor: "#FECACA",
    borderRadius: radius.md,
    padding: spacing.sm,
    marginTop: spacing.sm,
  },
  errorText: {
    fontSize: 15,
    color: "#991B1B",
  },
});
