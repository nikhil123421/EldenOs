import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";

import {
  ApiConfigError,
  fetchPing,
  isApiConfigured,
  type PingResponse,
} from "./src/api/client";
import { colors, radius, spacing, typography } from "./src/theme";

type CheckState =
  | { kind: "loading" }
  | { kind: "ok"; data: PingResponse }
  | { kind: "degraded"; data: PingResponse }
  | { kind: "error"; message: string }
  | { kind: "unconfigured" };

type Tone = "ok" | "warn" | "error" | "idle";

function toneColor(tone: Tone): string {
  switch (tone) {
    case "ok":
      return colors.success;
    case "warn":
      return colors.warning;
    case "error":
      return colors.danger;
    default:
      return colors.textMuted;
  }
}

function StatusRow({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone: Tone;
}) {
  return (
    <View style={styles.statusRow}>
      <View style={[styles.statusDot, { backgroundColor: toneColor(tone) }]} />
      <Text style={styles.statusLabel}>{label}</Text>
      <Text style={[styles.statusValue, { color: toneColor(tone) }]}>{value}</Text>
    </View>
  );
}

export default function App() {
  const [state, setState] = useState<CheckState>({ kind: "loading" });
  const { width } = useWindowDimensions();
  const isWide = width >= 760;

  const check = useCallback(async () => {
    if (!isApiConfigured()) {
      setState({ kind: "unconfigured" });
      return;
    }

    setState({ kind: "loading" });

    try {
      const data = await fetchPing();
      setState(
        data.db === "ok" ? { kind: "ok", data } : { kind: "degraded", data }
      );
    } catch (error) {
      setState({
        kind: "error",
        message:
          error instanceof ApiConfigError
            ? error.message
            : "We could not reach the EldenOS service. Check that it is running, then try again.",
      });
    }
  }, []);

  useEffect(() => {
    void check();
  }, [check]);

  const backendTone: Tone =
    state.kind === "ok"
      ? "ok"
      : state.kind === "degraded"
        ? "warn"
        : state.kind === "loading"
          ? "idle"
          : state.kind === "unconfigured"
            ? "warn"
            : "error";

  const backendValue =
    state.kind === "ok"
      ? "Connected"
      : state.kind === "degraded"
        ? "Connected"
        : state.kind === "loading"
          ? "Checking…"
          : state.kind === "unconfigured"
            ? "Not configured"
            : "Unavailable";

  const databaseTone: Tone =
    state.kind === "ok"
      ? "ok"
      : state.kind === "degraded"
        ? "warn"
        : "idle";

  const databaseValue =
    state.kind === "ok"
      ? "Connected"
      : state.kind === "degraded"
        ? "Unavailable"
        : state.kind === "loading"
          ? "Checking…"
          : "Unknown";

  let headline = "EldenOS is ready.";
  let detail = "Your assistant is connected and ready to help.";
  let headlineColor: string = colors.text;

  if (state.kind === "loading") {
    headline = "Checking your assistant…";
    detail = "This usually takes a moment.";
  } else if (state.kind === "degraded") {
    headline = "EldenOS is running.";
    detail = "The service is up, but the database is not available yet.";
    headlineColor = colors.warning;
  } else if (state.kind === "error") {
    headline = "We can't reach EldenOS.";
    detail = state.message;
    headlineColor = colors.danger;
  } else if (state.kind === "unconfigured") {
    headline = "One step to connect.";
    detail =
      "Set EXPO_PUBLIC_API_URL in a local .env file to the address of the computer running the backend, then restart Expo.";
    headlineColor = colors.warning;
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar style="dark" />
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
      >
        <View style={[styles.container, isWide && styles.containerWide]}>
          <View style={styles.header}>
            <Text style={styles.brand} accessibilityRole="header">
              EldenOS
            </Text>
            <Text style={styles.subtitle}>Your everyday assistant.</Text>
          </View>

          <View style={styles.card} accessibilityLiveRegion="polite">
            {state.kind === "loading" ? (
              <ActivityIndicator
                size="large"
                color={colors.accent}
                style={styles.spinner}
              />
            ) : (
              <View style={[styles.badge, { backgroundColor: headlineColor }]}>
                <Text style={styles.badgeMark}>
                  {state.kind === "ok" ? "✓" : "!"}
                </Text>
              </View>
            )}

            <Text style={[styles.headline, { color: headlineColor }]}>
              {headline}
            </Text>
            <Text style={styles.detail}>{detail}</Text>

            <View style={styles.statusGroup}>
              <StatusRow
                label="Backend"
                value={backendValue}
                tone={backendTone}
              />
              <StatusRow
                label="Database"
                value={databaseValue}
                tone={databaseTone}
              />
            </View>

            {state.kind !== "loading" ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Check the connection again"
                onPress={() => void check()}
                style={({ pressed }) => [
                  styles.button,
                  pressed && styles.buttonPressed,
                ]}
              >
                <Text style={styles.buttonText}>Check again</Text>
              </Pressable>
            ) : null}
          </View>

          <Text style={styles.footer}>
            Foundation build. Voice input, AI planning and reminders are not
            enabled yet.
          </Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.background,
  },
  scrollContent: {
    flexGrow: 1,
    alignItems: "center",
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xl,
  },
  container: {
    width: "100%",
    maxWidth: 720,
  },
  containerWide: {
    maxWidth: 760,
  },
  header: {
    marginBottom: spacing.lg,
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
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    alignItems: "center",
    shadowColor: "#000000",
    shadowOpacity: 0.06,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 3,
  },
  spinner: {
    marginBottom: spacing.md,
  },
  badge: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: spacing.md,
  },
  badgeMark: {
    color: colors.onAccent,
    fontSize: 34,
    fontWeight: "800",
  },
  headline: {
    fontSize: typography.headline,
    fontWeight: "800",
    textAlign: "center",
  },
  detail: {
    fontSize: typography.body,
    lineHeight: 30,
    color: colors.textMuted,
    textAlign: "center",
    marginTop: spacing.sm,
  },
  statusGroup: {
    width: "100%",
    marginTop: spacing.lg,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: spacing.md,
    gap: spacing.sm,
  },
  statusRow: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 44,
  },
  statusDot: {
    width: 14,
    height: 14,
    borderRadius: 7,
    marginRight: spacing.sm,
  },
  statusLabel: {
    flex: 1,
    fontSize: typography.label,
    color: colors.text,
    fontWeight: "600",
  },
  statusValue: {
    fontSize: typography.label,
    fontWeight: "700",
  },
  button: {
    marginTop: spacing.lg,
    width: "100%",
    minHeight: 60,
    borderRadius: radius.pill,
    backgroundColor: colors.accent,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.lg,
  },
  buttonPressed: {
    backgroundColor: colors.accentPressed,
  },
  buttonText: {
    color: colors.onAccent,
    fontSize: typography.button,
    fontWeight: "700",
  },
  footer: {
    marginTop: spacing.lg,
    fontSize: typography.caption,
    lineHeight: 24,
    color: colors.textMuted,
    textAlign: "center",
  },
});
