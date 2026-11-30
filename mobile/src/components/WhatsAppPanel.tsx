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
import { colors, radius, spacing, typography } from "../theme";
import {
  isRecipientNameMismatch,
  maskPhoneNumber,
  parseWhatsAppPayload,
} from "../services/whatsappTypes";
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
  onOpenManual: () => void;
  onCancel: () => void;
  onRetrySync: () => void;
};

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
  onOpenManual,
  onCancel,
  onRetrySync,
}: Props) {
  const payload = parseWhatsAppPayload(action);

  if (!payload) {
    return (
      <View style={styles.panel}>
        <Text style={styles.title}>Prepare WhatsApp message</Text>
        <Text style={styles.errorText}>
          This WhatsApp action is missing its recipient or message.
        </Text>
      </View>
    );
  }

  const mismatch = selection
    ? isRecipientNameMismatch(
        selection.requestedName,
        selection.contactName
      )
    : false;
  const normalized = selection?.normalizedPhone ?? null;

  return (
    <View style={styles.panel}>
      <Text style={styles.eyebrow}>WhatsApp message</Text>
      <Text style={styles.title}>Prepare WhatsApp message</Text>

      <Text style={styles.label}>Requested recipient</Text>
      <Text style={styles.value}>{payload.recipientName}</Text>

      <Text style={styles.label}>Message</Text>
      <Text style={styles.message}>{payload.messageBody}</Text>

      {opened ? (
        <View style={styles.successBox}>
          <Text style={styles.successTitle}>Message ready in WhatsApp.</Text>
          <Text style={styles.successText}>
            Please review and press Send in WhatsApp.
          </Text>
          {error ? (
            <>
              <Text style={styles.errorText}>{error}</Text>
              <View style={styles.actions}>
                <PrimaryButton
                  label="Retry sync"
                  onPress={onRetrySync}
                  loading={isPreparing}
                  variant="secondary"
                />
              </View>
            </>
          ) : null}
        </View>
      ) : selection ? (
        <>
          <Text style={styles.label}>Selected contact</Text>
          <Text style={styles.value}>{selection.contactName}</Text>

          {mismatch && !selection.nameConfirmed ? (
            <View style={styles.warningBox}>
              <Text style={styles.warningTitle}>Please check the name</Text>
              <Text style={styles.warningText}>
                You selected {selection.contactName}, but the request says{" "}
                {selection.requestedName}. Is this the right person?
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
              <Text style={styles.label}>Choose a phone number</Text>
              {selection.phones.map((phone) => {
                const isSelected = selection.selectedPhone === phone.number;
                return (
                  <Pressable
                    key={phone.id ?? phone.number}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: isSelected }}
                    accessibilityLabel={`${phone.label ?? "Phone"} ${maskPhoneNumber(
                      phone.number
                    )}`}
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
          ) : selection.phones.length === 1 ? (
            <View style={styles.phoneList}>
              <Text style={styles.label}>Phone number</Text>
              <Text style={styles.value}>
                {maskPhoneNumber(selection.phones[0].number)}
              </Text>
            </View>
          ) : (
            <Text style={styles.warningText}>
              This contact has no phone number.
            </Text>
          )}

          {selection.needsCountryCodeConfirmation ? (
            <View style={styles.countryBox}>
              <Text style={styles.label}>Country code</Text>
              <TextInput
                style={styles.countryInput}
                value={selection.countryCode}
                onChangeText={onCountryCodeChange}
                keyboardType="phone-pad"
                maxLength={5}
                accessibilityLabel="Country code"
                placeholder="+91"
                placeholderTextColor={colors.textMuted}
              />
              <Text style={styles.hint}>
                Please confirm the country code before opening WhatsApp.
              </Text>
            </View>
          ) : null}

          {normalized ? (
            <Text style={styles.normalized}>
              Number: {maskPhoneNumber(normalized)}
            </Text>
          ) : null}

          <View style={styles.actions}>
            <PrimaryButton
              label="Open WhatsApp"
              onPress={onOpen}
              loading={isPreparing}
              disabled={
                !normalized || (mismatch && !selection.nameConfirmed)
              }
              accessibilityHint="Opens WhatsApp with the message prefilled. You still press Send in WhatsApp."
            />
            {selection.phones.length === 0 ? (
              <PrimaryButton
                label="Open WhatsApp without a contact"
                onPress={onOpenManual}
                loading={isPreparing}
                variant="secondary"
              />
            ) : null}
            <PrimaryButton
              label="Cancel"
              onPress={onCancel}
              variant="secondary"
            />
          </View>
        </>
      ) : (
        <>
          {Platform.OS === "web" ? (
            <Text style={styles.hint}>
              You will choose the recipient inside WhatsApp. EldenOS cannot
              access your phone contacts in the browser.
            </Text>
          ) : (
            <PrimaryButton
              label="Choose recipient"
              onPress={onChooseRecipient}
              loading={isPreparing}
              accessibilityHint="Opens your phone's contact picker."
            />
          )}
          <View style={styles.actions}>
            <PrimaryButton
              label="Open WhatsApp without a contact"
              onPress={onOpenManual}
              loading={isPreparing}
              variant="secondary"
              accessibilityHint="Opens WhatsApp and lets you choose the recipient there."
            />
          </View>
        </>
      )}

      {error && !opened ? (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: {
    backgroundColor: "#F5F3FF",
    borderWidth: 1,
    borderColor: "#DDD6FE",
    borderRadius: radius.lg,
    padding: spacing.lg,
    marginTop: spacing.md,
  },
  eyebrow: {
    fontSize: typography.caption,
    fontWeight: "800",
    color: "#5B21B6",
    letterSpacing: 1,
    textTransform: "uppercase",
  },
  title: {
    fontSize: 24,
    lineHeight: 32,
    fontWeight: "800",
    color: colors.text,
    marginTop: spacing.xs,
  },
  label: {
    fontSize: typography.caption,
    fontWeight: "700",
    color: colors.textMuted,
    letterSpacing: 0.5,
    textTransform: "uppercase",
    marginTop: spacing.md,
  },
  value: {
    fontSize: typography.body,
    lineHeight: 28,
    color: colors.text,
    marginTop: 2,
  },
  message: {
    fontSize: typography.body,
    lineHeight: 28,
    color: colors.text,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: spacing.sm,
    marginTop: spacing.xs,
  },
  successBox: {
    backgroundColor: "#F0FDF4",
    borderWidth: 1,
    borderColor: "#BBF7D0",
    borderRadius: radius.md,
    padding: spacing.md,
    marginTop: spacing.md,
  },
  successTitle: {
    fontSize: 20,
    fontWeight: "800",
    color: "#166534",
  },
  successText: {
    fontSize: typography.body,
    lineHeight: 28,
    color: colors.text,
    marginTop: spacing.xs,
  },
  warningBox: {
    backgroundColor: "#FFFBEB",
    borderWidth: 1,
    borderColor: "#FDE68A",
    borderRadius: radius.md,
    padding: spacing.md,
    marginTop: spacing.md,
  },
  warningTitle: {
    fontSize: typography.label,
    fontWeight: "800",
    color: "#92400E",
  },
  warningText: {
    fontSize: typography.body,
    lineHeight: 28,
    color: colors.text,
    marginTop: spacing.xs,
  },
  phoneList: {
    marginTop: spacing.sm,
  },
  phoneOption: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.sm,
    marginTop: spacing.xs,
    minHeight: 56,
    justifyContent: "center",
  },
  phoneOptionSelected: {
    borderColor: colors.accent,
    borderWidth: 2,
  },
  phoneLabel: {
    fontSize: typography.label,
    fontWeight: "700",
    color: colors.text,
  },
  phoneNumber: {
    fontSize: typography.body,
    color: colors.textMuted,
    marginTop: 2,
  },
  countryBox: {
    marginTop: spacing.sm,
  },
  countryInput: {
    backgroundColor: colors.surface,
    borderWidth: 2,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    fontSize: typography.body,
    color: colors.text,
    marginTop: spacing.xs,
    minHeight: 52,
  },
  hint: {
    fontSize: typography.caption,
    lineHeight: 22,
    color: colors.textMuted,
    marginTop: spacing.xs,
  },
  normalized: {
    fontSize: typography.caption,
    color: colors.textMuted,
    marginTop: spacing.sm,
  },
  actions: {
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  errorBox: {
    backgroundColor: "#FEF2F2",
    borderWidth: 1,
    borderColor: "#FECACA",
    borderRadius: radius.md,
    padding: spacing.sm,
    marginTop: spacing.md,
  },
  errorText: {
    fontSize: typography.body,
    lineHeight: 26,
    color: "#991B1B",
    marginTop: spacing.xs,
  },
});
