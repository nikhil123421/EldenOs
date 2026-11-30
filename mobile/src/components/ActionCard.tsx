import { Ionicons } from "@expo/vector-icons";
import { useEffect, useState } from "react";
import {
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import type { ActionDraft, ActionRecord } from "../api/client";
import { getWebCalendarDraftUrl } from "../services/calendarTypes";
import { buildReminderIcs } from "../services/reminderTypes";
import { colors, radius, spacing, typography } from "../theme";
import { formatDate, formatTime } from "../utils/format";

const WEB_NO_OUTLINE = (
  Platform.OS === "web" ? { outlineStyle: "none" } : {}
) as Record<string, unknown>;

const CATEGORY: Record<
  string,
  {
    label: string;
    color: string;
    background: string;
    icon: keyof typeof Ionicons.glyphMap;
  }
> = {
  reminder: {
    label: "Reminder",
    color: colors.lavenderText,
    background: colors.lavender,
    icon: "alarm-outline",
  },
  calendar_event: {
    label: "Calendar event",
    color: colors.butterText,
    background: colors.butter,
    icon: "calendar-outline",
  },
  whatsapp_message: {
    label: "WhatsApp message",
    color: colors.onAccent,
    background: colors.accent,
    icon: "chatbubble-ellipses-outline",
  },
};

const FIELD_LABELS: Record<string, string> = {
  description: "reminder description",
  title: "event title",
  date: "date",
  time: "time",
  time_period: "morning or evening",
  recipient_name: "recipient",
  message_body: "message",
  location: "location",
};

function asString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function detailRows(action: ActionCardAction): { label: string; value: string }[] {
  const payload = action.payload ?? {};
  const rows: { label: string; value: string }[] = [];

  if (action.action_type === "reminder") {
    const description = asString(payload.description);
    if (description) {
      rows.push({ label: "Reminder", value: description });
    }
    const when = [
      formatDate(asString(payload.date)),
      formatTime(asString(payload.time)),
    ]
      .filter(Boolean)
      .join(" · ");
    if (when) {
      rows.push({ label: "When", value: when });
    }
    const timezone = asString(payload.timezone);
    if (timezone) {
      rows.push({ label: "Time zone", value: timezone });
    }
  } else if (action.action_type === "calendar_event") {
    const title = asString(payload.title);
    if (title) {
      rows.push({ label: "Event", value: title });
    }
    const when = [
      formatDate(asString(payload.date)),
      formatTime(asString(payload.time)),
    ]
      .filter(Boolean)
      .join(" · ");
    if (when) {
      rows.push({ label: "When", value: when });
    }
    const location = asString(payload.location);
    if (location) {
      rows.push({ label: "Where", value: location });
    }
    const timezone = asString(payload.timezone);
    if (timezone) {
      rows.push({ label: "Time zone", value: timezone });
    }
    const result = action.result as Record<string, unknown> | undefined;
    const calendarTitle = asString(result?.calendar_title);
    if (calendarTitle) {
      rows.push({ label: "Calendar", value: calendarTitle });
    }
  } else {
    const recipient = asString(payload.recipient_name);
    if (recipient) {
      rows.push({ label: "To", value: recipient });
    }
    const body = asString(payload.message_body);
    if (body) {
      rows.push({ label: "Message", value: body });
    }
  }

  return rows;
}

function statusMeta(
  status: string | undefined
): { label: string; color: string; background: string } | null {
  switch (status) {
    case "approved":
      return { label: "Approved", color: "#166534", background: "#DCFCE7" };
    case "needs_clarification":
      return {
        label: "Needs more information",
        color: "#92400E",
        background: "#FEF3C7",
      };
    case "pending_confirmation":
      return {
        label: "Waiting for confirmation",
        color: "#1E3A8A",
        background: "#DBEAFE",
      };
    case "awaiting_device_execution":
      return {
        label: "Pending",
        color: "#1E3A8A",
        background: "#DBEAFE",
      };
    case "executing":
      return { label: "In progress", color: "#1E3A8A", background: "#DBEAFE" };
    case "succeeded":
      return { label: "Completed", color: "#166534", background: "#DCFCE7" };
    case "failed":
      return { label: "Failed", color: "#991B1B", background: "#FEE2E2" };
    case "skipped":
      return { label: "Skipped", color: "#4B5563", background: "#E5E7EB" };
    default:
      return null;
  }
}

type ActionCardAction = ActionDraft & {
  error_message?: string | null;
  result?: Record<string, unknown> | null;
};

type TaskUpdates = {
  title?: string;
  payload: Record<string, unknown>;
};

type Props = {
  action: ActionCardAction;
  index: number;
  status?: string;
  onEdit?: (updates: TaskUpdates) => void | Promise<void>;
  onDelete?: () => void | Promise<void>;
};

function triggerWebIcsDownload(icsContent: string, filename: string): void {
  if (typeof document === "undefined" || typeof Blob === "undefined") {
    return;
  }
  const blob = new Blob([icsContent], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function ActionCard({
  action,
  index,
  status,
  onEdit,
  onDelete,
}: Props) {
  const payload = action.payload ?? {};
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [textPrimary, setTextPrimary] = useState("");
  const [dateVal, setDateVal] = useState("");
  const [timeVal, setTimeVal] = useState("");
  const [locationVal, setLocationVal] = useState("");
  const [messageVal, setMessageVal] = useState("");

  useEffect(() => {
    const p = action.payload ?? {};
    if (action.action_type === "reminder") {
      setTextPrimary(asString(p.description) ?? action.title ?? "");
      setDateVal(asString(p.date) ?? "");
      setTimeVal(asString(p.time) ?? "");
    } else if (action.action_type === "calendar_event") {
      setTextPrimary(asString(p.title) ?? action.title ?? "");
      setDateVal(asString(p.date) ?? "");
      setTimeVal(asString(p.time) ?? "");
      setLocationVal(asString(p.location) ?? "");
    } else {
      setTextPrimary(asString(p.recipient_name) ?? "");
      setMessageVal(asString(p.message_body) ?? "");
    }
  }, [action]);

  const category = CATEGORY[action.action_type] ?? {
    label: "Action",
    color: colors.text,
    background: colors.surfaceMuted,
    icon: "flash-outline" as keyof typeof Ionicons.glyphMap,
  };
  const rows = detailRows(action);
  const missing = action.missing_fields ?? [];
  const baseStatusInfo = statusMeta(status);
  let statusInfo = baseStatusInfo;

  const resultObj = (action.result ?? null) as Record<string, unknown> | null;
  const resultOp = asString(resultObj?.operation);

  if (action.action_type === "reminder" && status === "succeeded") {
    statusInfo = {
      label: "Reminder scheduled",
      color: "#166534",
      background: "#DCFCE7",
    };
  } else if (action.action_type === "calendar_event" && status === "succeeded") {
    statusInfo = {
      label:
        resultOp === "calendar_draft_opened" || resultOp === "calendar_app_opened"
          ? "Calendar opened"
          : "Calendar event created",
      color: "#065F46",
      background: "#ECFDF5",
    };
  } else if (action.action_type === "calendar_event" && status === "approved") {
    statusInfo = {
      label: "Ready for calendar",
      color: "#065F46",
      background: "#ECFDF5",
    };
  } else if (
    action.action_type === "whatsapp_message" &&
    status === "succeeded"
  ) {
    statusInfo = {
      label: "WhatsApp chat opened",
      color: "#5B21B6",
      background: "#EDE9FE",
    };
  } else if (
    action.action_type === "whatsapp_message" &&
    status === "approved"
  ) {
    statusInfo = {
      label: "Ready for WhatsApp",
      color: "#5B21B6",
      background: "#EDE9FE",
    };
  } else if (
    Platform.OS === "web" &&
    status === "awaiting_device_execution" &&
    action.action_type === "whatsapp_message"
  ) {
    statusInfo = {
      label: "Pending",
      color: colors.lavenderText,
      background: colors.lavender,
    };
  } else if (
    Platform.OS === "web" &&
    status === "awaiting_device_execution" &&
    action.action_type === "calendar_event"
  ) {
    statusInfo = {
      label: "Pending",
      color: colors.butterText,
      background: colors.butter,
    };
  } else if (
    Platform.OS === "web" &&
    status === "awaiting_device_execution" &&
    action.action_type === "reminder"
  ) {
    statusInfo = {
      label: "Pending",
      color: colors.lavenderText,
      background: colors.lavenderSoft,
    };
  }

  const reminderIcs =
    action.action_type === "reminder" &&
    Platform.OS === "web" &&
    status === "awaiting_device_execution"
      ? buildReminderIcs(action as ActionRecord)
      : null;

  const handleSaveEdit = async () => {
    if (!onEdit) {
      return;
    }
    setSaving(true);
    try {
      if (action.action_type === "reminder") {
        const desc = textPrimary.trim();
        await onEdit({
          title: desc || "Reminder",
          payload: {
            ...payload,
            description: desc,
            date: dateVal.trim(),
            time: timeVal.trim(),
            timezone: asString(payload.timezone) ?? "Asia/Kolkata",
          },
        });
      } else if (action.action_type === "calendar_event") {
        const evtTitle = textPrimary.trim();
        await onEdit({
          title: evtTitle || "Calendar event",
          payload: {
            ...payload,
            title: evtTitle,
            date: dateVal.trim(),
            time: timeVal.trim(),
            location: locationVal.trim() || undefined,
            timezone: asString(payload.timezone) ?? "Asia/Kolkata",
          },
        });
      } else {
        const recipient = textPrimary.trim();
        const body = messageVal.trim();
        await onEdit({
          title: recipient ? `Message ${recipient}` : "WhatsApp message",
          payload: {
            ...payload,
            recipient_name: recipient,
            message_body: body,
          },
        });
      }
      setEditing(false);
    } finally {
      setSaving(false);
    }
  };

  const accessibilityLabel = [
    `Action ${index + 1}. ${category.label}. ${action.title}.`,
    ...rows.map((row) => `${row.label}: ${row.value}.`),
    missing.length > 0
      ? `Needs more information: ${missing
          .map((field) => FIELD_LABELS[field] ?? field)
          .join(", ")}.`
      : "",
    statusInfo ? `Status: ${statusInfo.label}.` : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <View accessible accessibilityLabel={accessibilityLabel} style={styles.card}>
      <View style={styles.headerRow}>
        <View style={[styles.pill, { backgroundColor: category.background }]}>
          <Ionicons
            name={category.icon}
            size={16}
            color={category.color}
            style={styles.pillIcon}
            accessibilityElementsHidden
          />
          <Text style={[styles.pillText, { color: category.color }]}>
            {category.label}
          </Text>
        </View>

        <View style={styles.headerActions}>
          {onEdit ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Edit ${action.title}`}
              onPress={() => setEditing((prev) => !prev)}
              style={styles.cardActionCircle}
            >
              <Ionicons
                name={editing ? "close" : "create-outline"}
                size={16}
                color={colors.text}
              />
            </Pressable>
          ) : null}
          {onDelete ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Delete ${action.title}`}
              onPress={() => void onDelete()}
              style={styles.cardActionCircle}
            >
              <Ionicons
                name="trash-outline"
                size={16}
                color={colors.danger}
              />
            </Pressable>
          ) : null}
        </View>
      </View>

      {editing ? (
        <View style={styles.editForm}>
          {action.action_type === "whatsapp_message" ? (
            <>
              <Text style={styles.editLabel}>Recipient</Text>
              <TextInput
                style={[styles.editInput, WEB_NO_OUTLINE]}
                value={textPrimary}
                onChangeText={setTextPrimary}
                placeholder="Name"
                placeholderTextColor={colors.textMuted}
              />
              <Text style={styles.editLabel}>Message</Text>
              <TextInput
                style={[styles.editInput, styles.editInputMulti, WEB_NO_OUTLINE]}
                multiline
                value={messageVal}
                onChangeText={setMessageVal}
                placeholder="Message text"
                placeholderTextColor={colors.textMuted}
              />
            </>
          ) : (
            <>
              <Text style={styles.editLabel}>
                {action.action_type === "reminder" ? "Reminder" : "Event"}
              </Text>
              <TextInput
                style={[styles.editInput, WEB_NO_OUTLINE]}
                value={textPrimary}
                onChangeText={setTextPrimary}
                placeholder="Title"
                placeholderTextColor={colors.textMuted}
              />
              <View style={styles.editTwoCol}>
                <View style={styles.editCol}>
                  <Text style={styles.editLabel}>Date (YYYY-MM-DD)</Text>
                  <TextInput
                    style={[styles.editInput, WEB_NO_OUTLINE]}
                    value={dateVal}
                    onChangeText={setDateVal}
                    placeholder="2026-12-01"
                    placeholderTextColor={colors.textMuted}
                  />
                </View>
                <View style={styles.editCol}>
                  <Text style={styles.editLabel}>Time (HH:MM)</Text>
                  <TextInput
                    style={[styles.editInput, WEB_NO_OUTLINE]}
                    value={timeVal}
                    onChangeText={setTimeVal}
                    placeholder="08:00"
                    placeholderTextColor={colors.textMuted}
                  />
                </View>
              </View>
              {action.action_type === "calendar_event" ? (
                <>
                  <Text style={styles.editLabel}>Location (optional)</Text>
                  <TextInput
                    style={[styles.editInput, WEB_NO_OUTLINE]}
                    value={locationVal}
                    onChangeText={setLocationVal}
                    placeholder="Location"
                    placeholderTextColor={colors.textMuted}
                  />
                </>
              ) : null}
            </>
          )}

          <View style={styles.editButtons}>
            <Pressable
              accessibilityRole="button"
              onPress={() => setEditing(false)}
              style={styles.cancelEditPill}
            >
              <Text style={styles.cancelEditText}>Cancel</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              disabled={saving}
              onPress={() => void handleSaveEdit()}
              style={styles.saveEditPill}
            >
              <Text style={styles.saveEditText}>
                {saving ? "Saving…" : "Save"}
              </Text>
            </Pressable>
          </View>
        </View>
      ) : (
        <>
          <Text style={styles.title}>{action.title}</Text>

          {rows.map((row) => (
            <View key={row.label} style={styles.row}>
              <Text style={styles.rowLabel}>{row.label}</Text>
              <Text style={styles.rowValue}>{row.value}</Text>
            </View>
          ))}
        </>
      )}

      {action.action_type === "whatsapp_message" && status !== "succeeded" ? (
        <Text style={styles.note}>Ready to open in WhatsApp (not sent).</Text>
      ) : null}

      {action.action_type === "calendar_event" && status === "approved" ? (
        <Text style={styles.calendarNote}>Ready to add to your calendar.</Text>
      ) : null}

      {action.action_type === "calendar_event" &&
      Platform.OS === "web" &&
      status === "awaiting_device_execution" ? (
        <View style={styles.webActionsRow}>
          {getWebCalendarDraftUrl(action) ? (
            <Pressable
              accessibilityRole="link"
              accessibilityLabel="Open calendar draft in external Google Calendar"
              onPress={() => {
                const url = getWebCalendarDraftUrl(action);
                if (url) {
                  void Linking.openURL(url);
                }
              }}
              style={styles.webPrimaryButton}
            >
              <Ionicons
                name="calendar-outline"
                size={16}
                color={colors.onAccent}
                accessibilityElementsHidden
              />
              <Text style={styles.webPrimaryButtonText}>
                Open Google Calendar
              </Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {action.action_type === "reminder" &&
      Platform.OS === "web" &&
      status === "awaiting_device_execution" &&
      reminderIcs ? (
        <View style={styles.webActionsRow}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Download reminder as calendar file"
            onPress={() =>
              triggerWebIcsDownload(
                reminderIcs,
                `eldenos-reminder-${index + 1}.ics`
              )
            }
            style={styles.webDraftButton}
          >
            <Ionicons
              name="download-outline"
              size={16}
              color={colors.accent}
              accessibilityElementsHidden
            />
            <Text style={styles.webDraftButtonText}>Save reminder (.ics)</Text>
          </Pressable>
        </View>
      ) : null}

      {missing.length > 0 ? (
        <View style={styles.missingBox}>
          <Text style={styles.missingTitle}>Needs more information</Text>
          <Text style={styles.missingText}>
            {missing.map((field) => FIELD_LABELS[field] ?? field).join(", ")}
          </Text>
        </View>
      ) : null}

      {action.error_message ? (
        <View style={styles.errorBox}>
          <Text style={styles.errorTitle}>Could not complete</Text>
          <Text style={styles.errorText}>{action.error_message}</Text>
        </View>
      ) : null}

      {statusInfo ? (
        <View
          style={[styles.statusPill, { backgroundColor: statusInfo.background }]}
        >
          <Text style={[styles.statusText, { color: statusInfo.color }]}>
            {statusInfo.label}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    marginTop: spacing.md,
    shadowColor: "#000000",
    shadowOpacity: 0.05,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 2,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  headerActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  cardActionCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: "#F6F5FA",
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: "center",
    justifyContent: "center",
  },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: radius.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
  },
  pillIcon: {
    marginRight: 6,
  },
  pillText: {
    fontSize: typography.caption,
    fontWeight: "800",
    letterSpacing: 0.5,
    textTransform: "uppercase",
  },
  title: {
    fontSize: 24,
    lineHeight: 32,
    fontWeight: "800",
    color: colors.text,
    marginTop: spacing.sm,
  },
  row: {
    marginTop: spacing.sm,
  },
  rowLabel: {
    fontSize: typography.caption,
    color: colors.textMuted,
    fontWeight: "700",
    letterSpacing: 0.5,
    textTransform: "uppercase",
  },
  rowValue: {
    fontSize: typography.body,
    lineHeight: 28,
    color: colors.text,
    marginTop: 2,
  },
  editForm: {
    marginTop: spacing.sm,
    gap: 8,
  },
  editLabel: {
    fontSize: 12,
    fontWeight: "700",
    color: colors.textMuted,
    textTransform: "uppercase",
    letterSpacing: 0.5,
    marginTop: 4,
  },
  editInput: {
    minHeight: 44,
    backgroundColor: "#F7F6FA",
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 16,
    color: colors.text,
  },
  editInputMulti: {
    minHeight: 76,
  },
  editTwoCol: {
    flexDirection: "row",
    gap: 8,
  },
  editCol: {
    flex: 1,
  },
  editButtons: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: 8,
    marginTop: 8,
  },
  cancelEditPill: {
    paddingHorizontal: 16,
    minHeight: 40,
    borderRadius: radius.pill,
    backgroundColor: "#F3F2F8",
    justifyContent: "center",
    alignItems: "center",
  },
  cancelEditText: {
    fontSize: 14,
    fontWeight: "700",
    color: colors.text,
  },
  saveEditPill: {
    paddingHorizontal: 20,
    minHeight: 40,
    borderRadius: radius.pill,
    backgroundColor: colors.accent,
    justifyContent: "center",
    alignItems: "center",
  },
  saveEditText: {
    fontSize: 14,
    fontWeight: "700",
    color: colors.onAccent,
  },
  note: {
    fontSize: typography.caption,
    color: colors.textMuted,
    fontStyle: "italic",
    marginTop: spacing.sm,
  },
  missingBox: {
    marginTop: spacing.md,
    backgroundColor: colors.butterSoft,
    borderWidth: 1,
    borderColor: colors.butter,
    borderRadius: radius.md,
    padding: spacing.sm,
  },
  missingTitle: {
    fontSize: typography.label,
    fontWeight: "800",
    color: colors.butterText,
  },
  missingText: {
    fontSize: typography.body,
    lineHeight: 26,
    color: colors.text,
    marginTop: spacing.xs,
  },
  errorBox: {
    marginTop: spacing.md,
    backgroundColor: "#FEECEC",
    borderWidth: 1,
    borderColor: "#FECACA",
    borderRadius: radius.md,
    padding: spacing.sm,
  },
  errorTitle: {
    fontSize: typography.label,
    fontWeight: "800",
    color: "#991B1B",
  },
  errorText: {
    fontSize: typography.body,
    lineHeight: 26,
    color: colors.text,
    marginTop: spacing.xs,
  },
  statusPill: {
    alignSelf: "flex-start",
    borderRadius: radius.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    marginTop: spacing.md,
  },
  statusText: {
    fontSize: typography.caption,
    fontWeight: "800",
  },
  calendarNote: {
    fontSize: typography.body,
    color: "#065F46",
    fontWeight: "600",
    marginTop: spacing.sm,
  },
  webActionsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.xs,
    marginTop: spacing.xs,
  },
  webPrimaryButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: spacing.sm,
    paddingVertical: 10,
    paddingHorizontal: spacing.md,
    backgroundColor: colors.accent,
    borderRadius: radius.pill,
    alignSelf: "flex-start",
    minHeight: 44,
  },
  webPrimaryButtonText: {
    fontSize: 15,
    color: colors.onAccent,
    fontWeight: "700",
  },
  webDraftButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: spacing.sm,
    paddingVertical: 8,
    paddingHorizontal: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.pill,
    borderWidth: 1.5,
    borderColor: colors.border,
    alignSelf: "flex-start",
    minHeight: 42,
  },
  webDraftButtonText: {
    fontSize: typography.caption,
    color: colors.accent,
    fontWeight: "700",
  },
});
