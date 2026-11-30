import { StyleSheet, Text, View } from "react-native";

import type { ActionDraft } from "../api/client";
import { colors, radius, spacing, typography } from "../theme";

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

type Props = {
  clarifications: string[];
  actions: ActionDraft[];
};

export function ClarificationPanel({ clarifications, actions }: Props) {
  const missing = Array.from(
    new Set(actions.flatMap((action) => action.missing_fields))
  );
  const questions =
    clarifications.length > 0
      ? clarifications
      : missing.map(
          (field) => `Please provide the ${FIELD_LABELS[field] ?? field}.`
        );
  const title =
    questions.length === 1
      ? "I need one more detail."
      : "I need a few more details.";

  return (
    <View style={styles.panel} accessibilityLiveRegion="polite">
      <Text style={styles.title}>{title}</Text>
      {questions.map((question, index) => (
        <Text key={`${question}-${index}`} style={styles.question}>
          • {question}
        </Text>
      ))}
      <Text style={styles.hint}>
        Edit your instruction above, then press "Update plan".
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: {
    backgroundColor: colors.butterSoft,
    borderWidth: 1.5,
    borderColor: colors.butter,
    borderRadius: radius.lg,
    padding: spacing.lg,
    marginTop: spacing.md,
  },
  title: {
    fontSize: 24,
    lineHeight: 32,
    fontWeight: "800",
    color: colors.butterText,
  },
  question: {
    fontSize: typography.body,
    lineHeight: 28,
    color: colors.text,
    marginTop: spacing.sm,
  },
  hint: {
    fontSize: typography.caption,
    lineHeight: 24,
    color: colors.textMuted,
    marginTop: spacing.md,
  },
});
