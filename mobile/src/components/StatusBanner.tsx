import { StyleSheet, Text, View } from "react-native";

import { radius, spacing, typography } from "../theme";

type Tone = "info" | "success" | "warning" | "error";

const PALETTES: Record<
  Tone,
  { background: string; border: string; title: string; message: string }
> = {
  info: {
    background: "#EFEAFF",
    border: "#D8CEFF",
    title: "#231B4B",
    message: "#14151A",
  },
  success: {
    background: "#ECFDF3",
    border: "#BBF7D0",
    title: "#14532D",
    message: "#14151A",
  },
  warning: {
    background: "#FFF6DC",
    border: "#FDE9A8",
    title: "#4A3800",
    message: "#14151A",
  },
  error: {
    background: "#FEECEC",
    border: "#FECACA",
    title: "#991B1B",
    message: "#14151A",
  },
};

type Props = {
  tone: Tone;
  title: string;
  message?: string;
};

export function StatusBanner({ tone, title, message }: Props) {
  const palette = PALETTES[tone];

  return (
    <View
      accessibilityLiveRegion="polite"
      style={[
        styles.banner,
        { backgroundColor: palette.background, borderColor: palette.border },
      ]}
    >
      <Text style={[styles.title, { color: palette.title }]}>{title}</Text>
      {message ? (
        <Text style={[styles.message, { color: palette.message }]}>{message}</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    width: "100%",
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.md,
    marginTop: spacing.md,
  },
  title: {
    fontSize: typography.label,
    fontWeight: "800",
  },
  message: {
    fontSize: typography.body,
    lineHeight: 28,
    marginTop: spacing.xs,
  },
});
