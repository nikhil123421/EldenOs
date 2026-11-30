import { Ionicons } from "@expo/vector-icons";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import type { ActionRecord, ActionType } from "../api/client";
import type { WhatsAppSelection } from "../hooks/useEldenFlow";
import { colors, radius, spacing } from "../theme";
import { ActionCard } from "./ActionCard";
import { PrimaryButton } from "./PrimaryButton";
import { WhatsAppPanel } from "./WhatsAppPanel";

type FilterKind = "all" | ActionType;

type Props = {
  tasks: ActionRecord[];
  maxTasks: number;
  whatsappSelection: WhatsAppSelection | null;
  whatsappError: string | null;
  whatsappErrorActionId: string | null;
  isPreparingWhatsApp: boolean;
  whatsappOpenedActionId: string | null;
  onEditTask: (
    action: ActionRecord,
    updates: { title?: string; payload: Record<string, unknown> }
  ) => Promise<void>;
  onDeleteTask: (action: ActionRecord) => Promise<void>;
  onChooseWhatsAppRecipient: (action: ActionRecord) => void;
  onSelectWhatsAppPhone: (phone: string) => void;
  onCountryCodeChange: (code: string) => void;
  onConfirmWhatsAppName: () => void;
  onOpenWhatsApp: (action: ActionRecord) => void;
  onOpenWhatsAppWithPhone: (
    action: ActionRecord,
    phone: string,
    code?: string
  ) => void;
  onOpenWhatsAppManual: (action: ActionRecord) => void;
  onCancelWhatsApp: () => void;
  onRetryWhatsAppReport: (action: ActionRecord) => void;
  onCreateNew: () => void;
};

const FILTERS: { key: FilterKind; label: string }[] = [
  { key: "all", label: "All" },
  { key: "reminder", label: "Reminders" },
  { key: "calendar_event", label: "Calendar" },
  { key: "whatsapp_message", label: "WhatsApp" },
];

export function TasksPanel({
  tasks,
  maxTasks,
  whatsappSelection,
  whatsappError,
  whatsappErrorActionId,
  isPreparingWhatsApp,
  whatsappOpenedActionId,
  onEditTask,
  onDeleteTask,
  onChooseWhatsAppRecipient,
  onSelectWhatsAppPhone,
  onCountryCodeChange,
  onConfirmWhatsAppName,
  onOpenWhatsApp,
  onOpenWhatsAppWithPhone,
  onOpenWhatsAppManual,
  onCancelWhatsApp,
  onRetryWhatsAppReport,
  onCreateNew,
}: Props) {
  const [filter, setFilter] = useState<FilterKind>("all");

  const filtered =
    filter === "all"
      ? tasks
      : tasks.filter((item) => item.action_type === filter);

  return (
    <View style={styles.wrapper}>
      <View style={styles.headerCard}>
        <View style={styles.headerTop}>
          <View style={styles.titleGroup}>
            <Text style={styles.title}>Tasks</Text>
            <View style={styles.limitBadge}>
              <Text style={styles.limitBadgeText}>
                {tasks.length} / {maxTasks}
              </Text>
            </View>
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Add new task"
            onPress={onCreateNew}
            style={styles.newTaskPill}
          >
            <Ionicons name="add" size={17} color={colors.onAccent} />
            <Text style={styles.newTaskPillText}>New</Text>
          </Pressable>
        </View>

        <View style={styles.filterRow}>
          {FILTERS.map((item) => {
            const active = filter === item.key;
            const count =
              item.key === "all"
                ? tasks.length
                : tasks.filter((t) => t.action_type === item.key).length;
            return (
              <Pressable
                key={item.key}
                accessibilityRole="button"
                onPress={() => setFilter(item.key)}
                style={[styles.filterChip, active && styles.filterChipActive]}
              >
                <Text
                  style={[
                    styles.filterText,
                    active && styles.filterTextActive,
                  ]}
                >
                  {item.label}
                </Text>
                <View
                  style={[styles.filterCount, active && styles.filterCountActive]}
                >
                  <Text
                    style={[
                      styles.filterCountText,
                      active && styles.filterCountTextActive,
                    ]}
                  >
                    {count}
                  </Text>
                </View>
              </Pressable>
            );
          })}
        </View>
      </View>

      {filtered.length === 0 ? (
        <View style={styles.emptyCard}>
          <Text style={styles.emptyTitle}>
            {tasks.length === 0 ? "No tasks yet" : "No matching tasks"}
          </Text>
          <Text style={styles.emptySub}>
            Speak or type an instruction to add reminders, calendar events, or
            WhatsApp messages.
          </Text>
          <View style={styles.emptyAction}>
            <PrimaryButton label="Add a task" onPress={onCreateNew} />
          </View>
        </View>
      ) : (
        <View style={styles.list}>
          {filtered.map((action, index) => (
            <View key={action.id}>
              <ActionCard
                action={action}
                index={index}
                status={action.status}
                onEdit={(updates) => onEditTask(action, updates)}
                onDelete={() => onDeleteTask(action)}
              />
              {action.action_type === "whatsapp_message" &&
              (action.status === "awaiting_device_execution" ||
                (action.status === "succeeded" &&
                  whatsappOpenedActionId === action.id)) ? (
                <WhatsAppPanel
                  action={action}
                  selection={
                    whatsappSelection?.actionId === action.id
                      ? whatsappSelection
                      : null
                  }
                  error={
                    whatsappErrorActionId === action.id ? whatsappError : null
                  }
                  isPreparing={isPreparingWhatsApp}
                  opened={whatsappOpenedActionId === action.id}
                  onChooseRecipient={() => onChooseWhatsAppRecipient(action)}
                  onSelectPhone={onSelectWhatsAppPhone}
                  onCountryCodeChange={onCountryCodeChange}
                  onConfirmName={onConfirmWhatsAppName}
                  onOpen={() => onOpenWhatsApp(action)}
                  onOpenWithPhone={(phone, code) =>
                    onOpenWhatsAppWithPhone(action, phone, code)
                  }
                  onOpenManual={() => onOpenWhatsAppManual(action)}
                  onCancel={onCancelWhatsApp}
                  onRetrySync={() => onRetryWhatsAppReport(action)}
                />
              ) : null}
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    width: "100%",
  },
  headerCard: {
    backgroundColor: colors.surface,
    borderRadius: 26,
    borderWidth: 1,
    borderColor: "#ECEAF3",
    padding: spacing.md,
  },
  headerTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  titleGroup: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  title: {
    fontSize: 24,
    fontWeight: "800",
    color: colors.text,
  },
  limitBadge: {
    backgroundColor: colors.lavenderSoft,
    borderRadius: radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  limitBadgeText: {
    fontSize: 13,
    fontWeight: "800",
    color: colors.lavenderText,
  },
  newTaskPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: colors.accent,
    borderRadius: radius.pill,
    paddingHorizontal: 14,
    minHeight: 38,
  },
  newTaskPillText: {
    fontSize: 14,
    fontWeight: "700",
    color: colors.onAccent,
  },
  filterRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginTop: spacing.sm,
  },
  filterChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "#F6F5FA",
    borderRadius: radius.pill,
    paddingHorizontal: 12,
    minHeight: 36,
  },
  filterChipActive: {
    backgroundColor: colors.accent,
  },
  filterText: {
    fontSize: 14,
    fontWeight: "600",
    color: colors.text,
  },
  filterTextActive: {
    color: colors.onAccent,
  },
  filterCount: {
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: "#E8E6F2",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 5,
  },
  filterCountActive: {
    backgroundColor: "rgba(255,255,255,0.18)",
  },
  filterCountText: {
    fontSize: 12,
    fontWeight: "700",
    color: colors.text,
  },
  filterCountTextActive: {
    color: colors.onAccent,
  },
  emptyCard: {
    backgroundColor: colors.surface,
    borderRadius: 26,
    borderWidth: 1,
    borderColor: "#ECEAF3",
    padding: spacing.lg,
    marginTop: spacing.md,
  },
  emptyTitle: {
    fontSize: 20,
    fontWeight: "800",
    color: colors.text,
  },
  emptySub: {
    fontSize: 15,
    lineHeight: 22,
    color: colors.textMuted,
    marginTop: 6,
  },
  emptyAction: {
    marginTop: spacing.md,
  },
  list: {
    marginTop: spacing.xs,
  },
});
