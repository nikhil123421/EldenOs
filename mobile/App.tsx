import { Ionicons } from "@expo/vector-icons";
import { StatusBar } from "expo-status-bar";
import { type ComponentRef, useRef, useState } from "react";
import {
  ActivityIndicator,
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

import type { ActionDraft, ActionRecord } from "./src/api/client";
import { ActionCard } from "./src/components/ActionCard";
import { ClarificationPanel } from "./src/components/ClarificationPanel";
import { ContactsPanel } from "./src/components/ContactsPanel";
import { PrimaryButton } from "./src/components/PrimaryButton";
import { SpeechControls } from "./src/components/SpeechControls";
import { StatusBanner } from "./src/components/StatusBanner";
import { TasksPanel } from "./src/components/TasksPanel";
import { WhatsAppPanel } from "./src/components/WhatsAppPanel";
import {
  type ConnectionState,
  MAX_SAVED_TASKS,
  useEldenFlow,
} from "./src/hooks/useEldenFlow";
import { useSpeech } from "./src/hooks/useSpeech";
import {
  buildConfirmationSpeech,
  buildExecutionSpeech,
  buildPlanSpeech,
} from "./src/services/speechSummary";
import { colors, radius, spacing, typography } from "./src/theme";
import { getResponsiveLayout } from "./src/utils/layout";

type ActiveTab = "home" | "tasks" | "contacts";

const WEB_NO_OUTLINE = (
  Platform.OS === "web" ? { outlineStyle: "none" } : {}
) as Record<string, unknown>;

function connectionDotColor(
  connection: ConnectionState,
  bridgeConnected: boolean
): string {
  if (connection.kind === "error" || connection.kind === "unconfigured") {
    return colors.danger;
  }
  if (connection.kind === "checking") {
    return colors.textMuted;
  }
  return bridgeConnected ? colors.success : "#F59E0B";
}

function EmptyWorkspaceCard() {
  return (
    <View style={styles.emptyCard}>
      <View style={styles.emptyHeader}>
        <View style={styles.emptyBadge}>
          <Ionicons
            name="layers-outline"
            size={20}
            color={colors.lavenderText}
            accessibilityElementsHidden
          />
        </View>
        <View style={styles.emptyHeaderText}>
          <Text style={styles.emptyTitle}>Ready when you are</Text>
          <Text style={styles.emptySubtitle}>
            Tell me what you need and review every step before it runs.
          </Text>
        </View>
      </View>

      <View style={styles.capabilityList}>
        <View style={styles.capabilityRow}>
          <View
            style={[styles.capabilityIcon, { backgroundColor: colors.lavender }]}
          >
            <Ionicons
              name="alarm-outline"
              size={20}
              color={colors.lavenderText}
              accessibilityElementsHidden
            />
          </View>
          <View style={styles.capabilityCopy}>
            <Text style={styles.capabilityTitle}>Reminders</Text>
            <Text style={styles.capabilityDesc}>
              Medicine, calls, and daily tasks on time.
            </Text>
          </View>
        </View>

        <View style={styles.capabilityRow}>
          <View
            style={[styles.capabilityIcon, { backgroundColor: colors.butter }]}
          >
            <Ionicons
              name="calendar-outline"
              size={20}
              color={colors.butterText}
              accessibilityElementsHidden
            />
          </View>
          <View style={styles.capabilityCopy}>
            <Text style={styles.capabilityTitle}>Calendar</Text>
            <Text style={styles.capabilityDesc}>
              Appointments and events organized for you.
            </Text>
          </View>
        </View>

        <View style={styles.capabilityRow}>
          <View
            style={[styles.capabilityIcon, { backgroundColor: colors.accent }]}
          >
            <Ionicons
              name="logo-whatsapp"
              size={20}
              color={colors.onAccent}
              accessibilityElementsHidden
            />
          </View>
          <View style={styles.capabilityCopy}>
            <Text style={styles.capabilityTitle}>WhatsApp</Text>
            <Text style={styles.capabilityDesc}>
              Messages prepared for the people you care about.
            </Text>
          </View>
        </View>
      </View>
    </View>
  );
}

export default function App() {
  const flow = useEldenFlow();
  const speech = useSpeech();
  const { width } = useWindowDimensions();
  const layout = getResponsiveLayout(width);
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const [activeTab, setActiveTab] = useState<ActiveTab>("home");

  const hasDraft = flow.draftPlan !== null;
  const isConfirmed = flow.confirmationResult !== null;
  const isBusy = flow.isParsing || flow.isConfirming || flow.isExecuting;
  const canSubmit = !isBusy && flow.inputText.trim().length > 0;

  const focusTextboxForDictation = () => {
    setActiveTab("home");
    inputRef.current?.focus();
  };

  const handleSubmit = async () => {
    if (!canSubmit) {
      return;
    }
    setActiveTab("home");
    await flow.parseAndRun();
  };

  const isActionRecord = (
    action: ActionDraft | ActionRecord
  ): action is ActionRecord => "id" in action && typeof action.id === "string";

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
            ? "Calendar opened."
            : `${createdCalendars.length} calendars opened.`
          : null,
        openedWhatsApp.length > 0
          ? openedWhatsApp.length === 1
            ? "WhatsApp opened."
            : `${openedWhatsApp.length} WhatsApp chats opened.`
          : null,
        pendingActions.length > 0
          ? `${pendingActions.length} waiting for your input.`
          : null,
        failedActions.length > 0
          ? `${failedActions.length} could not be completed.`
          : null,
      ]
        .filter(Boolean)
        .join(" ") || "Done."
    : null;

  const statusDot = connectionDotColor(flow.connection, flow.bridgeConnected);

  const activePlanActions = flow.executionResult
    ? flow.executionResult.actions
    : flow.confirmationResult
      ? flow.confirmationResult.plan.actions
      : flow.draftPlan?.actions ?? [];

  const planThread = flow.draftPlan ? (
    <View style={layout.isDesktop ? styles.desktopResults : styles.mobileResults}>
      {flow.inputText.trim().length > 0 ? (
        <View style={styles.userBubbleWrap}>
          <View style={styles.userBubble}>
            <Text style={styles.userBubbleText}>{flow.inputText.trim()}</Text>
          </View>
        </View>
      ) : null}

      <View style={styles.summaryCard}>
        <View style={styles.assistantHeader}>
          <View style={styles.assistantBadge}>
            <Ionicons
              name="sparkles"
              size={13}
              color={colors.onAccent}
              accessibilityElementsHidden
            />
          </View>
          <Text style={styles.sectionEyebrow}>
            {flow.executionResult
              ? "Done"
              : isBusy
                ? "Running…"
                : flow.isIncomplete
                  ? "Needs info"
                  : "Plan"}
          </Text>
          <View style={styles.summaryMetaPill}>
            <Text style={styles.summaryMeta}>
              {activePlanActions.length}
            </Text>
          </View>
        </View>
        <Text style={styles.summaryText}>
          {executionSummary ?? flow.draftPlan.summary}
        </Text>

        {flow.confirmationError ? (
          <View style={styles.inlineActionWrap}>
            <StatusBanner
              tone="warning"
              title="Needs attention"
              message={flow.confirmationError}
            />
            <PrimaryButton
              label="Retry"
              onPress={() => void flow.parseAndRun()}
              loading={isBusy}
            />
          </View>
        ) : null}

        {flow.executionError ? (
          <View style={styles.inlineActionWrap}>
            <StatusBanner
              tone="warning"
              title="Needs attention"
              message={flow.executionError}
            />
            <PrimaryButton
              label="Retry"
              onPress={() => void flow.execute()}
              loading={flow.isExecuting}
            />
          </View>
        ) : null}

        {flow.executionResult && !flow.executionError ? (
          <View style={styles.inlineActionWrap}>
            <PrimaryButton
              label="New request"
              onPress={() => {
                flow.reset();
                setActiveTab("home");
              }}
              variant="secondary"
            />
          </View>
        ) : null}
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
          flow.executionResult
            ? "Listen to results"
            : isConfirmed
              ? "Listen to confirmation"
              : flow.isIncomplete
                ? "Listen"
                : "Listen to plan"
        }
        onListen={() => {
          if (flow.executionResult) {
            void speech.speakExecution(flow.executionResult);
          } else if (isConfirmed && flow.confirmationResult) {
            void speech.speakConfirmation(
              flow.confirmationResult.plan.actions.length
            );
          } else {
            void speech.speakPlan(flow.draftPlan!);
          }
        }}
        spokenText={
          flow.executionResult
            ? executionSpeechText
            : isConfirmed
              ? confirmationSpeechText
              : planSpeechText
        }
      />

      <View style={styles.actionList}>
        {activePlanActions.map((action, index) => {
          const record = isActionRecord(action) ? action : null;
          return (
            <View key={record ? record.id : `${action.action_type}-${index}`}>
              <ActionCard
                action={action}
                index={index}
                status={record?.status}
                onEdit={(updates) => flow.updateTask(index, updates)}
                onDelete={() => flow.deleteTask(index)}
              />
              {record &&
              record.action_type === "whatsapp_message" &&
              (record.status === "awaiting_device_execution" ||
                (record.status === "succeeded" &&
                  flow.whatsappOpenedActionId === record.id)) ? (
                <WhatsAppPanel
                  action={record}
                  selection={
                    flow.whatsappSelection?.actionId === record.id
                      ? flow.whatsappSelection
                      : null
                  }
                  error={
                    flow.whatsappErrorActionId === record.id
                      ? flow.whatsappError
                      : null
                  }
                  isPreparing={flow.isPreparingWhatsApp}
                  opened={flow.whatsappOpenedActionId === record.id}
                  onChooseRecipient={() =>
                    void flow.chooseWhatsAppRecipient(record)
                  }
                  onSelectPhone={flow.selectWhatsAppPhone}
                  onCountryCodeChange={flow.setWhatsAppCountryCode}
                  onConfirmName={flow.confirmWhatsAppName}
                  onOpen={() => void flow.openWhatsApp(record)}
                  onOpenWithPhone={(phone, code) =>
                    void flow.openWhatsAppWithPhone(record, phone, code)
                  }
                  onOpenManual={() => void flow.openWhatsAppManual(record)}
                  onCancel={flow.cancelWhatsAppSelection}
                  onRetrySync={() => void flow.retryWhatsAppReport(record)}
                />
              ) : null}
            </View>
          );
        })}
      </View>
    </View>
  ) : null;

  const rightContent =
    activeTab === "contacts" ? (
      <ContactsPanel
        contacts={flow.contacts}
        bridgeConnected={flow.bridgeConnected}
        onAddContact={flow.addContact}
        onRemoveContact={flow.removeContact}
        onBack={() => setActiveTab("home")}
      />
    ) : activeTab === "tasks" ? (
      <TasksPanel
        tasks={flow.savedTasks}
        maxTasks={MAX_SAVED_TASKS}
        whatsappSelection={flow.whatsappSelection}
        whatsappError={flow.whatsappError}
        whatsappErrorActionId={flow.whatsappErrorActionId}
        isPreparingWhatsApp={flow.isPreparingWhatsApp}
        whatsappOpenedActionId={flow.whatsappOpenedActionId}
        onEditTask={flow.updateSavedTask}
        onDeleteTask={flow.deleteSavedTask}
        onChooseWhatsAppRecipient={(action) =>
          void flow.chooseWhatsAppRecipient(action)
        }
        onSelectWhatsAppPhone={flow.selectWhatsAppPhone}
        onCountryCodeChange={flow.setWhatsAppCountryCode}
        onConfirmWhatsAppName={flow.confirmWhatsAppName}
        onOpenWhatsApp={(action) => void flow.openWhatsApp(action)}
        onOpenWhatsAppWithPhone={(action, phone, code) =>
          void flow.openWhatsAppWithPhone(action, phone, code)
        }
        onOpenWhatsAppManual={(action) => void flow.openWhatsAppManual(action)}
        onCancelWhatsApp={flow.cancelWhatsAppSelection}
        onRetryWhatsAppReport={(action) =>
          void flow.retryWhatsAppReport(action)
        }
        onCreateNew={() => {
          flow.reset();
          focusTextboxForDictation();
        }}
      />
    ) : planThread ? (
      planThread
    ) : layout.isDesktop ? (
      <EmptyWorkspaceCard />
    ) : null;

  const showMobileComposer = layout.isDesktop || activeTab === "home";

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar style="dark" />
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          contentContainerStyle={[
            styles.scrollContent,
            {
              paddingHorizontal: layout.horizontalPadding,
              paddingTop: layout.topPadding,
            },
          ]}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
        >
          <View style={[styles.container, { maxWidth: layout.maxWidth }]}>
            {/* Top iOS Header */}
            <View style={styles.topBar}>
              <View>
                <Text
                  style={[styles.brand, layout.isPhone && styles.brandCompact]}
                  accessibilityRole="header"
                >
                  EldenOS
                </Text>
                <Text style={styles.subtitle}>Namaste! Ready to help.</Text>
              </View>

              <View style={styles.topActions}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Connection and laptop bridge status"
                  onPress={() => void flow.checkConnection()}
                  style={styles.iconCircle}
                >
                  <Ionicons
                    name={
                      flow.bridgeConnected ? "laptop-outline" : "cloud-outline"
                    }
                    size={20}
                    color={colors.text}
                  />
                  <View
                    style={[styles.topBadgeDot, { backgroundColor: statusDot }]}
                  />
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Saved contacts"
                  onPress={() =>
                    setActiveTab((prev) =>
                      prev === "contacts" ? "home" : "contacts"
                    )
                  }
                  style={[
                    styles.iconCircle,
                    activeTab === "contacts" && styles.iconCircleActive,
                  ]}
                >
                  <Ionicons
                    name="people-outline"
                    size={20}
                    color={
                      activeTab === "contacts" ? colors.onAccent : colors.text
                    }
                  />
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={hasDraft ? "Reset plan" : "Focus input"}
                  onPress={() => {
                    if (hasDraft || flow.inputText.trim().length > 0) {
                      flow.reset();
                      setActiveTab("home");
                    } else {
                      focusTextboxForDictation();
                    }
                  }}
                  style={styles.iconCircleDark}
                >
                  <Ionicons
                    name={
                      hasDraft || flow.inputText.trim().length > 0
                        ? "refresh"
                        : "sparkles"
                    }
                    size={19}
                    color={colors.onAccent}
                  />
                </Pressable>
              </View>
            </View>

            {/* Horizontal iOS Filter / Quick Preset Pills */}
            <View style={styles.pillRow}>
              <Pressable
                accessibilityRole="button"
                onPress={focusTextboxForDictation}
                style={[styles.filterPill, styles.filterPillLavender]}
              >
                <Ionicons
                  name="mic-outline"
                  size={16}
                  color={colors.lavenderText}
                />
                <Text style={styles.filterPillLavenderText}>
                  Hold Down Caps
                </Text>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  flow.fillSample();
                  setActiveTab("home");
                }}
                style={styles.filterPill}
              >
                <Text style={styles.filterPillText}>English</Text>
                <View style={styles.countBadge}>
                  <Text style={styles.countBadgeText}>3</Text>
                </View>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  flow.fillHindiSample();
                  setActiveTab("home");
                }}
                style={styles.filterPill}
              >
                <Text style={styles.filterPillText}>हिन्दी</Text>
                <View style={styles.countBadge}>
                  <Text style={styles.countBadgeText}>3</Text>
                </View>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                onPress={() =>
                  setActiveTab((prev) => (prev === "tasks" ? "home" : "tasks"))
                }
                style={[
                  styles.filterPill,
                  activeTab === "tasks" && styles.filterPillActive,
                ]}
              >
                <Text
                  style={[
                    styles.filterPillText,
                    activeTab === "tasks" && styles.filterPillTextActive,
                  ]}
                >
                  Tasks
                </Text>
                <View style={styles.countBadge}>
                  <Text style={styles.countBadgeText}>
                    {flow.savedTasks.length}
                  </Text>
                </View>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                onPress={() =>
                  setActiveTab((prev) =>
                    prev === "contacts" ? "home" : "contacts"
                  )
                }
                style={[
                  styles.filterPill,
                  activeTab === "contacts" && styles.filterPillActive,
                ]}
              >
                <Text
                  style={[
                    styles.filterPillText,
                    activeTab === "contacts" && styles.filterPillTextActive,
                  ]}
                >
                  Contacts
                </Text>
                <View style={styles.countBadge}>
                  <Text style={styles.countBadgeText}>
                    {flow.contacts.length}
                  </Text>
                </View>
              </Pressable>
            </View>

            {/* Main Workspace */}
            <View
              style={layout.isDesktop ? styles.desktopSplit : styles.stackFlow}
            >
              {showMobileComposer ? (
                <View style={layout.isDesktop ? styles.leftPane : undefined}>
                  {/* Layered Hero Composer Card */}
                  <View style={styles.heroStack}>
                    <View style={styles.heroLayerBackTwo} />
                    <View style={styles.heroLayerBackOne} />

                    <View style={styles.heroCard}>
                      <View style={styles.heroTopRow}>
                        <View style={styles.heroStatusChip}>
                          <View
                            style={[
                              styles.heroStatusDot,
                              { backgroundColor: statusDot },
                            ]}
                          />
                          <Text style={styles.heroStatusLabel}>
                            {flow.connection.kind === "ok"
                              ? "Connected"
                              : flow.connection.kind === "checking"
                                ? "Connecting…"
                                : "Offline"}
                          </Text>
                        </View>

                        <Pressable
                          accessibilityRole="button"
                          onPress={focusTextboxForDictation}
                          style={styles.shortcutPill}
                        >
                          <Ionicons
                            name="mic-outline"
                            size={14}
                            color={colors.text}
                          />
                          <Text style={styles.shortcutPillText}>
                            Hold Down Caps
                          </Text>
                        </Pressable>
                      </View>

                      <TextInput
                        ref={inputRef}
                        style={[
                          styles.composerInput,
                          layout.isPhone && styles.composerInputCompact,
                          WEB_NO_OUTLINE,
                        ]}
                        multiline
                        value={flow.inputText}
                        onChangeText={flow.setInputText}
                        onKeyPress={(e) => {
                          if (Platform.OS !== "web") {
                            return;
                          }
                          const native = e.nativeEvent as {
                            key?: string;
                            shiftKey?: boolean;
                          };
                          if (native.key === "Enter" && !native.shiftKey) {
                            (
                              e as unknown as { preventDefault?: () => void }
                            ).preventDefault?.();
                            void handleSubmit();
                          }
                        }}
                        placeholder="Hold Down Caps to dictate, or type here..."
                        placeholderTextColor={colors.textMuted}
                        accessibilityLabel="Your instruction"
                        textAlignVertical="top"
                        autoCapitalize="sentences"
                        maxLength={4000}
                        editable={!isBusy}
                      />

                      <View style={styles.heroBottomRow}>
                        <View style={styles.heroTitleWrap}>
                          <Text style={styles.heroTitle}>New Task</Text>
                          <Text style={styles.heroSub}>
                            Hindi · Hinglish · English
                          </Text>
                        </View>

                        <View style={styles.heroButtonsRight}>
                          {flow.inputText.trim().length > 0 && !isBusy ? (
                            <Pressable
                              accessibilityRole="button"
                              accessibilityLabel="Clear text"
                              onPress={() => {
                                flow.reset();
                                setActiveTab("home");
                              }}
                              style={styles.heroClearButton}
                            >
                              <Ionicons
                                name="close"
                                size={18}
                                color={colors.textMuted}
                              />
                            </Pressable>
                          ) : null}

                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel="Run instruction"
                            disabled={!canSubmit}
                            onPress={() => void handleSubmit()}
                            style={({ pressed }) => [
                              styles.heroPlayButton,
                              !canSubmit && styles.heroPlayDisabled,
                              pressed && canSubmit && styles.heroPlayPressed,
                            ]}
                          >
                            {isBusy ? (
                              <ActivityIndicator color={colors.onAccent} />
                            ) : (
                              <Ionicons
                                name="arrow-forward"
                                size={24}
                                color={
                                  canSubmit ? colors.onAccent : colors.textMuted
                                }
                              />
                            )}
                          </Pressable>
                        </View>
                      </View>
                    </View>
                  </View>

                  {flow.errorMessage ? (
                    <StatusBanner
                      tone="error"
                      title="Could not understand"
                      message={flow.errorMessage}
                    />
                  ) : null}
                </View>
              ) : null}

              {(layout.isDesktop ||
                activeTab === "contacts" ||
                activeTab === "tasks" ||
                (activeTab === "home" && hasDraft)) &&
              rightContent ? (
                <View style={layout.isDesktop ? styles.rightPane : undefined}>
                  {rightContent}
                </View>
              ) : null}
            </View>
          </View>
        </ScrollView>

        {/* Floating iOS Bottom Dock */}
        <View style={styles.dockWrap}>
          <View style={styles.dockGroup}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Home"
              onPress={() => setActiveTab("home")}
              style={[
                styles.dockCircle,
                activeTab === "home" && styles.dockCircleActive,
              ]}
            >
              <Ionicons
                name="home-outline"
                size={21}
                color={activeTab === "home" ? colors.onAccent : colors.text}
              />
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="All tasks"
              onPress={() => {
                void flow.refreshTasks();
                setActiveTab("tasks");
              }}
              style={[
                styles.dockCircle,
                activeTab === "tasks" && styles.dockCircleActive,
              ]}
            >
              <Ionicons
                name="layers-outline"
                size={21}
                color={activeTab === "tasks" ? colors.onAccent : colors.text}
              />
              {flow.savedTasks.length > 0 && activeTab !== "tasks" ? (
                <View style={styles.dockBadgeDot} />
              ) : null}
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Contacts"
              onPress={() => setActiveTab("contacts")}
              style={[
                styles.dockCircle,
                activeTab === "contacts" && styles.dockCircleActive,
              ]}
            >
              <Ionicons
                name="people-outline"
                size={21}
                color={activeTab === "contacts" ? colors.onAccent : colors.text}
              />
            </Pressable>
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={canSubmit ? "Run instruction" : "Focus input"}
            onPress={() => {
              if (canSubmit) {
                void handleSubmit();
              } else {
                focusTextboxForDictation();
              }
            }}
            style={styles.dockActionCircle}
          >
            <Ionicons
              name={canSubmit ? "arrow-forward" : "mic-outline"}
              size={20}
              color={colors.text}
            />
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: "#FBFBFC",
  },
  flex: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    alignItems: "center",
    paddingBottom: 112,
  },
  container: {
    width: "100%",
  },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  brand: {
    fontSize: 38,
    fontWeight: "800",
    color: colors.text,
    letterSpacing: -1,
  },
  brandCompact: {
    fontSize: 32,
  },
  subtitle: {
    fontSize: 16,
    color: colors.textMuted,
    marginTop: 2,
  },
  topActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  iconCircle: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: "#E8E6F0",
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
  iconCircleActive: {
    backgroundColor: colors.accent,
    borderColor: colors.accent,
  },
  iconCircleDark: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: colors.accent,
    alignItems: "center",
    justifyContent: "center",
  },
  topBadgeDot: {
    position: "absolute",
    top: 4,
    left: 4,
    width: 10,
    height: 10,
    borderRadius: 5,
    borderWidth: 2,
    borderColor: colors.surface,
  },
  pillRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
    marginBottom: spacing.lg,
  },
  filterPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: "#E8E6F0",
    borderRadius: radius.pill,
    paddingHorizontal: 14,
    minHeight: 42,
  },
  filterPillActive: {
    backgroundColor: colors.accent,
    borderColor: colors.accent,
  },
  filterPillLavender: {
    backgroundColor: colors.lavenderSoft,
    borderColor: colors.lavender,
  },
  filterPillText: {
    fontSize: 15,
    fontWeight: "600",
    color: colors.text,
  },
  filterPillTextActive: {
    color: colors.onAccent,
  },
  filterPillLavenderText: {
    fontSize: 15,
    fontWeight: "700",
    color: colors.lavenderText,
  },
  countBadge: {
    minWidth: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: "#EFEAF8",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 6,
  },
  countBadgeText: {
    fontSize: 13,
    fontWeight: "700",
    color: colors.lavenderText,
  },
  stackFlow: {
    width: "100%",
  },
  desktopSplit: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 32,
  },
  leftPane: {
    flex: 0.94,
  },
  rightPane: {
    flex: 1.06,
  },
  heroStack: {
    position: "relative",
    paddingBottom: 20,
  },
  heroLayerBackTwo: {
    position: "absolute",
    left: 22,
    right: 22,
    bottom: 2,
    height: 44,
    borderRadius: 28,
    backgroundColor: "#FDF0C2",
    borderWidth: 1,
    borderColor: "#F6E2A0",
  },
  heroLayerBackOne: {
    position: "absolute",
    left: 11,
    right: 11,
    bottom: 10,
    height: 44,
    borderRadius: 28,
    backgroundColor: "#EFE6FE",
    borderWidth: 1,
    borderColor: "#E0D3FA",
  },
  heroCard: {
    backgroundColor: colors.surface,
    borderRadius: 30,
    borderWidth: 1,
    borderColor: "#ECEAF3",
    padding: spacing.lg,
    shadowColor: "#14151A",
    shadowOpacity: 0.06,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 12 },
    elevation: 4,
  },
  heroTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: spacing.sm,
  },
  heroStatusChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "#F6F5FA",
    borderRadius: radius.pill,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  heroStatusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  heroStatusLabel: {
    fontSize: 13,
    fontWeight: "700",
    color: colors.textMuted,
  },
  shortcutPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "#F6F5FA",
    borderRadius: radius.pill,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  shortcutPillText: {
    fontSize: 13,
    fontWeight: "700",
    color: colors.text,
  },
  composerInput: {
    minHeight: 150,
    maxHeight: 260,
    fontSize: 21,
    lineHeight: 30,
    color: colors.text,
    paddingVertical: spacing.xs,
    borderWidth: 0,
  },
  composerInputCompact: {
    minHeight: 132,
  },
  heroBottomRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-between",
    marginTop: spacing.md,
    paddingTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: "#F1EFF7",
  },
  heroTitleWrap: {
    flex: 1,
    paddingRight: spacing.sm,
  },
  heroTitle: {
    fontSize: 22,
    fontWeight: "800",
    color: colors.text,
  },
  heroSub: {
    fontSize: 14,
    color: colors.textMuted,
    marginTop: 2,
  },
  heroPlayButton: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.accent,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#14151A",
    shadowOpacity: 0.18,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 4,
  },
  heroPlayDisabled: {
    backgroundColor: "#ECEAF3",
    shadowOpacity: 0,
    elevation: 0,
  },
  heroPlayPressed: {
    backgroundColor: colors.accentPressed,
    transform: [{ scale: 0.96 }],
  },
  heroButtonsRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  heroClearButton: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: "#F3F2F8",
    alignItems: "center",
    justifyContent: "center",
  },
  inlineActionWrap: {
    marginTop: spacing.md,
    gap: spacing.sm,
  },
  mobileResults: {
    marginTop: spacing.md,
  },
  desktopResults: {
    marginTop: 0,
  },
  emptyCard: {
    backgroundColor: colors.surface,
    borderRadius: 30,
    borderWidth: 1,
    borderColor: "#ECEAF3",
    padding: spacing.lg,
    shadowColor: "#14151A",
    shadowOpacity: 0.04,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 2,
  },
  emptyHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.sm,
    marginBottom: spacing.lg,
  },
  emptyBadge: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.lavenderSoft,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyHeaderText: {
    flex: 1,
  },
  emptyTitle: {
    fontSize: 22,
    fontWeight: "800",
    color: colors.text,
  },
  emptySubtitle: {
    fontSize: 15,
    lineHeight: 22,
    color: colors.textMuted,
    marginTop: 4,
  },
  capabilityList: {
    gap: spacing.sm,
  },
  capabilityRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    backgroundColor: "#F8F7FB",
    borderRadius: radius.md,
    padding: spacing.sm,
  },
  capabilityIcon: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: "center",
    justifyContent: "center",
  },
  capabilityCopy: {
    flex: 1,
  },
  capabilityTitle: {
    fontSize: 16,
    fontWeight: "700",
    color: colors.text,
  },
  capabilityDesc: {
    fontSize: 14,
    lineHeight: 20,
    color: colors.textMuted,
    marginTop: 2,
  },
  userBubbleWrap: {
    alignItems: "flex-end",
    marginBottom: spacing.sm,
  },
  userBubble: {
    maxWidth: "88%",
    backgroundColor: colors.lavender,
    borderRadius: 22,
    borderTopRightRadius: 6,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  userBubbleText: {
    fontSize: 18,
    lineHeight: 26,
    color: colors.lavenderText,
    fontWeight: "600",
  },
  summaryCard: {
    backgroundColor: colors.surface,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: "#ECEAF3",
    padding: spacing.md,
  },
  assistantHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
  },
  assistantBadge: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: colors.accent,
    alignItems: "center",
    justifyContent: "center",
  },
  sectionEyebrow: {
    fontSize: 14,
    fontWeight: "800",
    color: colors.textMuted,
    letterSpacing: 0.6,
    textTransform: "uppercase",
  },
  summaryText: {
    fontSize: 20,
    lineHeight: 28,
    fontWeight: "700",
    color: colors.text,
    marginTop: spacing.xs,
  },
  summaryMetaPill: {
    backgroundColor: colors.lavenderSoft,
    borderRadius: radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 2,
  },
  summaryMeta: {
    fontSize: 13,
    fontWeight: "800",
    color: colors.lavenderText,
  },
  actionList: {
    marginTop: spacing.xs,
  },
  confirmCard: {
    backgroundColor: colors.surface,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: "#ECEAF3",
    padding: spacing.md,
    marginTop: spacing.md,
  },
  successCard: {
    backgroundColor: colors.surface,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: "#ECEAF3",
    padding: spacing.md,
    marginTop: spacing.md,
  },
  executeButtonWrap: {
    marginTop: spacing.md,
  },
  resetWrap: {
    marginTop: spacing.md,
  },
  dockWrap: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 18,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
    paddingHorizontal: spacing.md,
  },
  dockGroup: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "rgba(255, 255, 255, 0.94)",
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: "#E8E6F0",
    padding: 6,
    shadowColor: "#14151A",
    shadowOpacity: 0.08,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 8 },
    elevation: 6,
  },
  dockCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
  dockCircleActive: {
    backgroundColor: colors.accent,
  },
  dockBadgeDot: {
    position: "absolute",
    top: 10,
    right: 10,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.badgeCoral,
  },
  dockActionCircle: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: "rgba(255, 255, 255, 0.96)",
    borderWidth: 1,
    borderColor: "#E8E6F0",
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#14151A",
    shadowOpacity: 0.08,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 5,
  },
});
