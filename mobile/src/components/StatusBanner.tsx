import { StyleSheet, Text, View } from "react-native";

import { radius, spacing, typography } from "../theme";

type Tone = "info" | "success" | "warning" | "error";

const PALETTES: Record<
  Tone,
  { background: string; border: string; title: string; message: string }
> = {
  info: {
    background: "#EFF6FF",
    border: "#BFDBFE",
    title: "#1E3A8A",
    message: "#1F2937",
  },
  success: {
    background: "#F0FDF4",
    border: "#BBF7D0",
    title: "#166534",
    message: "#1F2937",
  },
  warning: {
    background: "#FFFBEB",
    border: "#FDE68A",
    title: "#92400E",
    message: "#1F2937",
  },
  error: {
    background: "#FEF2F2",
    border: "#FECACA",
    title: "#991B1B",
    message: "#1F2937",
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
