import { StatusBar } from "expo-status-bar";
import { useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";

import { ActionCard } from "./src/components/ActionCard";
import { ClarificationPanel } from "./src/components/ClarificationPanel";
import { PrimaryButton } from "./src/components/PrimaryButton";
import { SpeechControls } from "./src/components/SpeechControls";
import { StatusBanner } from "./src/components/StatusBanner";
import { VoiceInput } from "./src/components/VoiceInput";
import { WhatsAppPanel } from "./src/components/WhatsAppPanel";
import {
  type ConnectionState,
  useEldenFlow,
} from "./src/hooks/useEldenFlow";
import { useSpeech } from "./src/hooks/useSpeech";
import { useVoiceInput } from "./src/hooks/useVoiceInput";
import {
  buildConfirmationSpeech,
  buildExecutionSpeech,
  buildPlanSpeech,
} from "./src/services/speechSummary";
import { colors, radius, spacing, typography } from "./src/theme";

function connectionMeta(connection: ConnectionState): {
  color: string;
  label: string;
  canRetry: boolean;
} {
  switch (connection.kind) {
    case "ok":
      return { color: colors.success, label: "Connected", canRetry: false };
    case "degraded":
      return {
        color: colors.warning,
        label: "Service running, database unavailable",
        canRetry: true,
      };
    case "checking":
      return { color: colors.textMuted, label: "Checking connection…", canRetry: false };
    case "unconfigured":
      return {
        color: colors.warning,
        label: "Backend not configured",
        canRetry: true,
      };
    case "error":
      return {
        color: colors.danger,
        label: connection.message
          ? `Cannot reach EldenOS: ${connection.message}`
          : "Cannot reach the EldenOS service",
        canRetry: true,
      };
    default:
      return { color: colors.danger, label: "Cannot reach the EldenOS service", canRetry: true };
  }
}

function ConnectionIndicator({
  connection,
  onRetry,
}: {
  connection: ConnectionState;
  onRetry: () => void;
}) {
  const meta = connectionMeta(connection);

  return (
    <View style={styles.connectionRow}>
      <View style={[styles.connectionDot, { backgroundColor: meta.color }]} />
      <Text style={styles.connectionText}>{meta.label}</Text>
      {meta.canRetry ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Retry connection"
          onPress={onRetry}
          style={styles.connectionRetry}
        >
          <Text style={styles.connectionRetryText}>Retry</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export default function App() {
  const flow = useEldenFlow();
  const speech = useSpeech();
  const voice = useVoiceInput({
    getCurrentText: () => flow.inputText,
    setText: flow.setInputText,
    disabled: flow.isParsing || flow.isConfirming,
  });
  const { width } = useWindowDimensions();
  const [isFocused, setIsFocused] = useState(false);
  const isWide = width >= 760;

  const hasDraft = flow.draftPlan !== null;
  const isConfirmed = flow.confirmationResult !== null;
  const prepareLabel = hasDraft ? "Update plan" : "Prepare my plan";

  const planSpeechText = flow.draftPlan
    ? buildPlanSpeech(flow.draftPlan, speech.language)
    : "";
  const confirmationSpeechText = flow.confirmationResult
    ? buildConfirmationSpeech(
        flow.confirmationResult.plan.actions.length,
        speech.language
      )
    : "";
  const executionSpeechText = flow.executionResult
    ? buildExecutionSpeech(flow.executionResult, speech.language)
    : "";

  const executionActions = flow.executionResult?.actions ?? [];
  const scheduledReminders = executionActions.filter(
    (action) =>
      action.action_type === "reminder" && action.status === "succeeded"
  );
  const createdCalendars = executionActions.filter(
    (action) =>
      action.action_type === "calendar_event" && action.status === "succeeded"
  );
  const openedWhatsApp = executionActions.filter(
    (action) =>
      action.action_type === "whatsapp_message" && action.status === "succeeded"
  );
  const pendingActions = executionActions.filter(
    (action) => action.status === "awaiting_device_execution"
  );
  const failedActions = executionActions.filter(
    (action) => action.status === "failed"
  );
  const executionSummary = flow.executionResult
    ? [
        scheduledReminders.length > 0
          ? scheduledReminders.length === 1
            ? "Reminder scheduled."
            : `${scheduledReminders.length} reminders scheduled.`
          : null,
        createdCalendars.length > 0
          ? createdCalendars.length === 1
            ? "Calendar event created."
            : `${createdCalendars.length} calendar events created.`
          : null,
        openedWhatsApp.length > 0
          ? openedWhatsApp.length === 1
            ? "WhatsApp message ready."
            : `${openedWhatsApp.length} WhatsApp messages ready.`
          : null,
        pendingActions.length > 0
          ? `${pendingActions.length} ${
              pendingActions.length === 1 ? "action is" : "actions are"
            } awaiting device execution.`
          : null,
        failedActions.length > 0
          ? `${failedActions.length} ${
              failedActions.length === 1 ? "action" : "actions"
            } could not be completed.`
          : null,
      ]
        .filter(Boolean)
        .join(" ") || "All actions are complete."
    : null;

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar style="dark" />
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
        >
          <View style={[styles.container, isWide && styles.containerWide]}>
            <View style={styles.header}>
              <Text style={styles.brand} accessibilityRole="header">
                EldenOS
              </Text>
              <Text style={styles.subtitle}>Your everyday assistant.</Text>
              <Text style={styles.welcome}>
                Namaste! What would you like me to help you with today?
              </Text>
            </View>

            <ConnectionIndicator
              connection={flow.connection}
              onRetry={() => void flow.checkConnection()}
            />

            <View style={styles.inputCard}>
              <Text style={styles.inputLabel}>Tell me what you need to do</Text>
              <TextInput
                style={[styles.input, isFocused && styles.inputFocused]}
                multiline
                value={flow.inputText}
                onChangeText={flow.setInputText}
                onFocus={() => setIsFocused(true)}
                onBlur={() => setIsFocused(false)}
                placeholder="Tell me what you need to do. For example, remind me about my medicine and prepare a message for Rahul..."
                placeholderTextColor={colors.textMuted}
                accessibilityLabel="Your instruction"
                accessibilityHint="Type or dictate what you would like EldenOS to do."
                textAlignVertical="top"
                autoCapitalize="sentences"
                maxLength={4000}
                editable={!flow.isParsing && !flow.isConfirming}
              />
              <Text style={styles.inputHint}>
                Tap the microphone to speak, or type your instruction. You can
                review and edit the text before preparing your plan.
              </Text>

              <VoiceInput
                voice={voice}
                disabled={flow.isParsing || flow.isConfirming}
              />

              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Fill in an example instruction"
                onPress={flow.fillSample}
                style={styles.sampleButton}
              >
                <Text style={styles.sampleButtonText}>Try an example</Text>
              </Pressable>

              <PrimaryButton
                label={prepareLabel}
                onPress={() => void flow.parse()}
                loading={flow.isParsing}
                disabled={
                  flow.isConfirming || flow.inputText.trim().length === 0
                }
                accessibilityHint="Sends your instruction to EldenOS and shows the actions it understood."
              />
            </View>

            {flow.errorMessage ? (
              <StatusBanner
                tone="error"
                title="Something needs attention"
                message={flow.errorMessage}
              />
            ) : null}

            {flow.draftPlan ? (
              <View style={styles.draftSection}>
                <View style={styles.summaryCard}>
                  <Text style={styles.sectionEyebrow}>
                    Here's what I understood
                  </Text>
                  <Text style={styles.summaryText}>
                    {flow.draftPlan.summary}
                  </Text>
                  <Text style={styles.summaryMeta}>
                    {flow.draftPlan.actions.length}{" "}
                    {flow.draftPlan.actions.length === 1 ? "action" : "actions"}
                  </Text>
                </View>

                {flow.isIncomplete ? (
                  <ClarificationPanel
                    clarifications={flow.draftPlan.clarifications}
                    actions={flow.draftPlan.actions}
                  />
                ) : null}

                <SpeechControls
                  speech={speech}
                  listenLabel={
                    flow.isIncomplete
                      ? "Listen to what I need"
                      : "Listen to my plan"
                  }
                  onListen={() => void speech.speakPlan(flow.draftPlan!)}
                  spokenText={planSpeechText}
                  summaryTitle={
                    flow.isIncomplete
                      ? "What I will say about the missing details"
                      : "What I will say about your plan"
                  }
                />

                <View style={styles.actionList}>
                  {flow.draftPlan.actions.map((action, index) => (
                    <ActionCard
                      key={`${action.action_type}-${index}`}
                      action={action}
                      index={index}
                    />
                  ))}
                </View>

                {!flow.isIncomplete && !isConfirmed ? (
                  <View style={styles.confirmCard}>
                    <Text style={styles.sectionEyebrow}>
                      Here's what I'll do.
                    </Text>
                    <Text style={styles.confirmText}>
                      Please check the actions above. Confirming approves them,
                      but they are not carried out yet.
                    </Text>

                    {flow.confirmationError ? (
                      <StatusBanner
                        tone="warning"
                        title="Confirmation not completed"
                        message={flow.confirmationError}
                      />
                    ) : null}

                    <PrimaryButton
                      label={
                        flow.persistedPlanId
                          ? "Retry confirmation"
                          : "Confirm these actions"
                      }
                      onPress={() => void flow.confirm()}
                      loading={flow.isConfirming}
                      disabled={flow.isParsing}
                      accessibilityHint="Saves the plan and records your confirmation."
                    />
                  </View>
                ) : null}

                {isConfirmed && flow.confirmationResult ? (
                  <View style={styles.successCard}>
                    <StatusBanner
                      tone="success"
                      title="Your plan is confirmed."
                      message={flow.confirmationResult.message}
                    />

                    <Text style={styles.successText}>
                      {executionSummary ??
                        (flow.confirmationResult.plan.actions.length === 1
                          ? "Your action is approved and waiting to be carried out."
                          : `All ${flow.confirmationResult.plan.actions.length} actions are approved and waiting to be carried out.`)}
                    </Text>

                    <Text style={styles.successNote}>
                      {flow.executionResult
                        ? openedWhatsApp.length > 0
                          ? "WhatsApp messages are ready in the composer. Press Send in WhatsApp to send them."
                          : scheduledReminders.length > 0 ||
                              createdCalendars.length > 0
                            ? "Reminders and calendar events are scheduled on this device. WhatsApp actions are not executed yet."
                            : "Nothing has been sent or scheduled yet. Device execution arrives in the next milestones."
                        : "Nothing has been sent or scheduled yet. This milestone records your approval only."}
                    </Text>

                    <SpeechControls
                      speech={speech}
                      listenLabel={
                        flow.executionResult
                          ? "Listen to the results"
                          : "Listen to my confirmation"
                      }
                      onListen={() => {
                        if (flow.executionResult) {
                          void speech.speakExecution(flow.executionResult);
                        } else {
                          void speech.speakConfirmation(
                            flow.confirmationResult!.plan.actions.length
                          );
                        }
                      }}
                      spokenText={
                        flow.executionResult
                          ? executionSpeechText
                          : confirmationSpeechText
                      }
                      summaryTitle={
                        flow.executionResult
                          ? "What I will say about the results"
                          : "What I will say about your confirmation"
                      }
                    />

                    {flow.executionNotice ? (
                      <StatusBanner
                        tone="info"
                        title="Device execution"
                        message={flow.executionNotice}
                      />
                    ) : null}

                    {flow.executionError ? (
                      <StatusBanner
                        tone="warning"
                        title="Execution needs attention"
                        message={flow.executionError}
                      />
                    ) : null}

                    {!flow.executionResult || flow.executionError ? (
                      <PrimaryButton
                        label={
                          flow.executionError
                            ? "Retry execution"
                            : "Execute approved actions"
                        }
                        onPress={() => void flow.execute()}
                        loading={flow.isExecuting}
                        disabled={flow.isConfirming}
                        accessibilityHint="Sends the approved actions to your device for execution."
                      />
                    ) : null}

                    <View style={styles.actionList}>
                      {(flow.executionResult
                        ? flow.executionResult.actions
                        : flow.confirmationResult.plan.actions
                      ).map((action, index) => (
                        <View key={action.id}>
                          <ActionCard
                            action={action}
                            index={index}
                            status={action.status}
                          />
                          {action.action_type === "whatsapp_message" &&
                          (action.status === "awaiting_device_execution" ||
                            (action.status === "succeeded" &&
                              flow.whatsappOpenedActionId ===
                                action.id)) ? (
                            <WhatsAppPanel
                              action={action}
                              selection={
                                flow.whatsappSelection?.actionId === action.id
                                  ? flow.whatsappSelection
                                  : null
                              }
                              error={
                                flow.whatsappErrorActionId === action.id
                                  ? flow.whatsappError
                                  : null
                              }
                              isPreparing={flow.isPreparingWhatsApp}
                              opened={
                                flow.whatsappOpenedActionId === action.id
                              }
                              onChooseRecipient={() =>
                                void flow.chooseWhatsAppRecipient(action)
                              }
                              onSelectPhone={flow.selectWhatsAppPhone}
                              onCountryCodeChange={flow.setWhatsAppCountryCode}
                              onConfirmName={flow.confirmWhatsAppName}
                              onOpen={() => void flow.openWhatsApp(action)}
                              onOpenManual={() =>
                                void flow.openWhatsAppManual(action)
                              }
                              onCancel={flow.cancelWhatsAppSelection}
                              onRetrySync={() =>
                                void flow.retryWhatsAppReport(action)
                              }
                            />
                          ) : null}
                        </View>
                      ))}
                    </View>

                    <PrimaryButton
                      label="Start a new request"
                      onPress={flow.reset}
                      variant="secondary"
                    />
                  </View>
                ) : null}
              </View>
            ) : null}

            <Text style={styles.footer}>
              EldenOS prepares and confirms plans. On Android, reminders and
              calendar events are created on your device. WhatsApp messages open
              in the composer for you to review and send manually.
            </Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.background,
  },
  flex: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    alignItems: "center",
    paddingHorizontal: spacing.md,
    paddingTop: spacing.xl,
    paddingBottom: spacing.xxl,
  },
  container: {
    width: "100%",
    maxWidth: 760,
  },
  containerWide: {
    maxWidth: 820,
  },
  header: {
    marginBottom: spacing.md,
  },
  brand: {
    fontSize: typography.brand,
    fontWeight: "800",
    color: colors.text,
    letterSpacing: -1,
  },
  subtitle: {
    fontSize: typography.subtitle,
    color: colors.textMuted,
    marginTop: spacing.xs,
  },
  welcome: {
    fontSize: 24,
    lineHeight: 34,
    fontWeight: "600",
    color: colors.text,
    marginTop: spacing.md,
  },
  connectionRow: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 44,
    marginBottom: spacing.sm,
  },
  connectionDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    marginRight: spacing.xs,
  },
  connectionText: {
    flex: 1,
    fontSize: typography.caption,
    color: colors.textMuted,
  },
  connectionRetry: {
    minHeight: 44,
    justifyContent: "center",
    paddingHorizontal: spacing.sm,
  },
  connectionRetryText: {
    fontSize: typography.caption,
    color: colors.accent,
    fontWeight: "700",
  },
  inputCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    shadowColor: "#000000",
    shadowOpacity: 0.06,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 3,
  },
  inputLabel: {
    fontSize: 24,
    lineHeight: 32,
    fontWeight: "800",
    color: colors.text,
  },
  input: {
    marginTop: spacing.sm,
    minHeight: 150,
    maxHeight: 260,
    borderWidth: 2,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.md,
    fontSize: typography.body,
    lineHeight: 28,
    color: colors.text,
    backgroundColor: colors.surface,
  },
  inputFocused: {
    borderColor: colors.accent,
  },
  inputHint: {
    fontSize: typography.caption,
    lineHeight: 24,
    color: colors.textMuted,
    marginTop: spacing.sm,
  },
  sampleButton: {
    alignSelf: "flex-start",
    minHeight: 48,
    justifyContent: "center",
    paddingHorizontal: spacing.sm,
    marginTop: spacing.xs,
  },
  sampleButtonText: {
    fontSize: typography.label,
    color: colors.accent,
    fontWeight: "700",
    textDecorationLine: "underline",
  },
  draftSection: {
    marginTop: spacing.lg,
  },
  summaryCard: {
    backgroundColor: colors.surfaceMuted,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
  },
  sectionEyebrow: {
    fontSize: typography.caption,
    fontWeight: "800",
    color: colors.textMuted,
    letterSpacing: 1,
    textTransform: "uppercase",
  },
  summaryText: {
    fontSize: 24,
    lineHeight: 34,
    fontWeight: "700",
    color: colors.text,
    marginTop: spacing.xs,
  },
  summaryMeta: {
    fontSize: typography.caption,
    color: colors.textMuted,
    marginTop: spacing.xs,
  },
  actionList: {
    marginTop: spacing.sm,
  },
  confirmCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 2,
    borderColor: colors.accent,
    padding: spacing.lg,
    marginTop: spacing.lg,
  },
  confirmText: {
    fontSize: typography.body,
    lineHeight: 28,
    color: colors.textMuted,
    marginTop: spacing.xs,
    marginBottom: spacing.sm,
  },
  successCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    marginTop: spacing.lg,
  },
  successText: {
    fontSize: 24,
    lineHeight: 34,
    fontWeight: "700",
    color: colors.text,
    marginTop: spacing.md,
  },
  successNote: {
    fontSize: typography.caption,
    lineHeight: 24,
    color: colors.textMuted,
    marginTop: spacing.sm,
    marginBottom: spacing.sm,
  },
  footer: {
    marginTop: spacing.xl,
    fontSize: typography.caption,
    lineHeight: 24,
    color: colors.textMuted,
    textAlign: "center",
  },
});
