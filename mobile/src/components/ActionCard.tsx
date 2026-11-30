import {
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";

import type { ActionDraft } from "../api/client";
import { getWebCalendarDraftUrl } from "../services/calendarTypes";
import { colors, radius, spacing, typography } from "../theme";
import { formatDate, formatTime } from "../utils/format";

const CATEGORY: Record<
  string,
  { label: string; color: string; background: string }
> = {
  reminder: { label: "Reminder", color: "#1E3A8A", background: "#EFF6FF" },
  calendar_event: {
    label: "Calendar event",
    color: "#065F46",
    background: "#ECFDF5",
  },
  whatsapp_message: {
    label: "WhatsApp message",
    color: "#5B21B6",
    background: "#F5F3FF",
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
        label: "Awaiting device execution",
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

type Props = {
  action: ActionCardAction;
  index: number;
  status?: string;
};

export function ActionCard({ action, index, status }: Props) {
  const category = CATEGORY[action.action_type] ?? {
    label: "Action",
    color: colors.text,
    background: colors.surfaceMuted,
  };
  const rows = detailRows(action);
  const missing = action.missing_fields ?? [];
  const baseStatusInfo = statusMeta(status);
  let statusInfo = baseStatusInfo;

  if (action.action_type === "reminder" && status === "succeeded") {
    statusInfo = {
      label: "Reminder scheduled",
      color: "#166534",
      background: "#DCFCE7",
    };
  } else if (action.action_type === "calendar_event" && status === "succeeded") {
    statusInfo = {
      label: "Calendar event created",
      color: "#065F46",
      background: "#ECFDF5",
    };
  } else if (action.action_type === "calendar_event" && status === "approved") {
    statusInfo = {
      label: "Ready to add to your calendar",
      color: "#065F46",
      background: "#ECFDF5",
    };
  } else if (
    action.action_type === "whatsapp_message" &&
    status === "succeeded"
  ) {
    statusInfo = {
      label: "WhatsApp composer opened",
      color: "#5B21B6",
      background: "#EDE9FE",
    };
  } else if (
    action.action_type === "whatsapp_message" &&
    status === "approved"
  ) {
    statusInfo = {
      label: "Ready to prepare message",
      color: "#5B21B6",
      background: "#EDE9FE",
    };
  }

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
          <Text style={[styles.pillText, { color: category.color }]}>
            {category.label}
          </Text>
        </View>
        <Text style={styles.index}>Action {index + 1}</Text>
      </View>

      <Text style={styles.title}>{action.title}</Text>

      {rows.map((row) => (
        <View key={row.label} style={styles.row}>
          <Text style={styles.rowLabel}>{row.label}</Text>
          <Text style={styles.rowValue}>{row.value}</Text>
        </View>
      ))}

      {action.action_type === "whatsapp_message" ? (
        <Text style={styles.note}>Prepared message - not sent.</Text>
      ) : null}

      {action.action_type === "calendar_event" && status === "approved" ? (
        <Text style={styles.calendarNote}>Ready to add to your calendar.</Text>
      ) : null}

      {action.action_type === "calendar_event" &&
      Platform.OS === "web" &&
      status === "awaiting_device_execution" ? (
        <View style={styles.webNoticeBox}>
          <Text style={styles.webNoticeText}>
            Calendar events can be created from the Android app. This browser
            cannot access your device calendar.
          </Text>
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
              style={styles.webDraftButton}
            >
              <Text style={styles.webDraftButtonText}>
                Open draft in Google Calendar
              </Text>
            </Pressable>
          ) : null}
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
  pill: {
    borderRadius: radius.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
  },
  pillText: {
    fontSize: typography.caption,
    fontWeight: "800",
    letterSpacing: 0.5,
    textTransform: "uppercase",
  },
  index: {
    fontSize: typography.caption,
    color: colors.textMuted,
    fontWeight: "600",
  },
  title: {
    fontSize: 26,
    lineHeight: 34,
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
  note: {
    fontSize: typography.caption,
    color: colors.textMuted,
    fontStyle: "italic",
    marginTop: spacing.sm,
  },
  missingBox: {
    marginTop: spacing.md,
    backgroundColor: "#FFFBEB",
    borderWidth: 1,
    borderColor: "#FDE68A",
    borderRadius: radius.md,
    padding: spacing.sm,
  },
  missingTitle: {
    fontSize: typography.label,
    fontWeight: "800",
    color: "#92400E",
  },
  missingText: {
    fontSize: typography.body,
    lineHeight: 26,
    color: colors.text,
    marginTop: spacing.xs,
  },
  errorBox: {
    marginTop: spacing.md,
    backgroundColor: "#FEF2F2",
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
  webNoticeBox: {
    backgroundColor: "#F3F4F6",
    borderRadius: radius.md,
    padding: spacing.sm,
    marginTop: spacing.sm,
  },
  webNoticeText: {
    fontSize: typography.caption,
    color: colors.textMuted,
    lineHeight: 20,
  },
  webDraftButton: {
    marginTop: spacing.xs,
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.sm,
    backgroundColor: "#FFFFFF",
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    alignSelf: "flex-start",
  },
  webDraftButtonText: {
    fontSize: typography.caption,
    color: colors.accent,
    fontWeight: "700",
  },
});
