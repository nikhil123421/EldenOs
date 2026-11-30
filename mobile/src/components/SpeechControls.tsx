import { Pressable, StyleSheet, Text, View } from "react-native";

import type { SpeechController } from "../hooks/useSpeech";
import { SPEECH_LANGUAGES, type SpeechLanguage } from "../services/speechSummary";
import { colors, radius, spacing, typography } from "../theme";

type Props = {
  speech: SpeechController;
  /** Label of the primary listen button, e.g. "Listen to my plan". */
  listenLabel: string;
  onListen: () => void;
  /** The exact words that will be spoken, shown in writing. */
  spokenText: string;
  /** Optional heading above the written summary. */
  summaryTitle?: string;
  disabled?: boolean;
};

/**
 * Large, accessible speaker controls plus the written copy of the summary.
 *
 * Speech is optional: the written text is always visible, and "Stop speaking"
 * is always available while an utterance is active.
 */
export function SpeechControls({
  speech,
  listenLabel,
  onListen,
  spokenText,
  summaryTitle = "What I will say",
  disabled = false,
}: Props) {
  const hindi = speech.availability?.["hi-IN"];
  const english = speech.availability?.["en-IN"];
  const languageUnavailable =
    speech.language === "hi-IN" && hindi ? !hindi.languageAvailable : false;
  const noVoices = speech.availability
    ? !english?.available && !hindi?.available
    : false;

  return (
    <View style={styles.card}>
      <Text style={styles.eyebrow}>Spoken summary</Text>

      <View style={styles.languageRow}>
        <Text style={styles.languageLabel}>Language</Text>
        <View style={styles.languageOptions}>
          {SPEECH_LANGUAGES.map((option) => {
            const selected = speech.language === option.code;
            const available =
              speech.availability?.[option.code]?.languageAvailable ?? true;
            return (
              <Pressable
                key={option.code}
                accessibilityRole="radio"
                accessibilityState={{ selected, disabled: !available }}
                accessibilityLabel={`${option.label} spoken language${
                  available ? "" : ", not available on this device"
                }`}
                onPress={() => void speech.changeLanguage(option.code)}
                style={[
                  styles.languageOption,
                  selected && styles.languageOptionSelected,
                  !available && styles.languageOptionUnavailable,
                ]}
              >
                <Text
                  style={[
                    styles.languageOptionText,
                    selected && styles.languageOptionTextSelected,
                  ]}
                >
                  {option.nativeLabel}
                </Text>
                {!available ? (
                  <Text style={styles.languageUnavailable}>No voice</Text>
                ) : null}
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={styles.buttonRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={listenLabel}
          accessibilityHint="Reads the summary aloud. You can stop at any time."
          accessibilityState={{ disabled: disabled || noVoices }}
          onPress={disabled || noVoices ? undefined : onListen}
          style={({ pressed }) => [
            styles.listenButton,
            pressed && styles.listenButtonPressed,
            (disabled || noVoices) && styles.buttonDisabled,
          ]}
        >
          <Text style={styles.listenIcon} accessibilityElementsHidden>
            🔊
          </Text>
          <Text style={styles.listenLabel}>{listenLabel}</Text>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Stop speaking"
          accessibilityState={{ disabled: !speech.isSpeaking }}
          onPress={() => void speech.stop()}
          style={({ pressed }) => [
            styles.stopButton,
            pressed && styles.stopButtonPressed,
            !speech.isSpeaking && styles.buttonDisabled,
          ]}
        >
          <Text style={styles.stopIcon} accessibilityElementsHidden>
            ⏹
          </Text>
          <Text style={styles.stopLabel}>Stop speaking</Text>
        </Pressable>
      </View>

      {noVoices ? (
        <Text style={styles.notice}>
          No speech voices were found on this device. The written summary below
          has everything you need.
        </Text>
      ) : languageUnavailable ? (
        <Text style={styles.notice}>
          Spoken {speech.language === "hi-IN" ? "Hindi" : "English"} is not
          available on this device. The written summary below is unchanged.
        </Text>
      ) : null}

      {speech.notice && !noVoices && !languageUnavailable ? (
        <Text style={styles.notice}>{speech.notice}</Text>
      ) : null}

      <Text style={styles.summaryTitle}>{summaryTitle}</Text>
      <Text style={styles.summaryText}>{spokenText}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: "#EEF2FF",
    borderWidth: 1,
    borderColor: "#C7D2FE",
    borderRadius: radius.lg,
    padding: spacing.lg,
    marginTop: spacing.md,
  },
  eyebrow: {
    fontSize: typography.caption,
    fontWeight: "800",
    color: "#3730A3",
    letterSpacing: 1,
    textTransform: "uppercase",
  },
  languageRow: {
    marginTop: spacing.sm,
  },
  languageLabel: {
    fontSize: typography.caption,
    fontWeight: "700",
    color: colors.textMuted,
    letterSpacing: 0.5,
    textTransform: "uppercase",
  },
  languageOptions: {
    flexDirection: "row",
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  languageOption: {
    minHeight: 52,
    minWidth: 120,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    borderWidth: 2,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  languageOptionSelected: {
    borderColor: colors.accent,
    backgroundColor: "#E0E7FF",
  },
  languageOptionUnavailable: {
    opacity: 0.6,
  },
  languageOptionText: {
    fontSize: typography.label,
    fontWeight: "700",
    color: colors.text,
  },
  languageOptionTextSelected: {
    color: colors.accent,
  },
  languageUnavailable: {
    fontSize: 13,
    color: colors.textMuted,
    marginTop: 2,
  },
  buttonRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  listenButton: {
    flexGrow: 1,
    flexBasis: 220,
    minHeight: 64,
    borderRadius: radius.pill,
    backgroundColor: colors.accent,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.lg,
    gap: spacing.xs,
  },
  listenButtonPressed: {
    backgroundColor: colors.accentPressed,
  },
  listenIcon: {
    fontSize: 24,
  },
  listenLabel: {
    fontSize: typography.button,
    fontWeight: "800",
    color: colors.onAccent,
  },
  stopButton: {
    flexGrow: 1,
    flexBasis: 180,
    minHeight: 64,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 2,
    borderColor: colors.accent,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.lg,
    gap: spacing.xs,
  },
  stopButtonPressed: {
    backgroundColor: colors.surfaceMuted,
  },
  stopIcon: {
    fontSize: 20,
  },
  stopLabel: {
    fontSize: typography.label,
    fontWeight: "800",
    color: colors.accent,
  },
  buttonDisabled: {
    opacity: 0.5,
  },
  notice: {
    fontSize: typography.caption,
    lineHeight: 24,
    color: "#92400E",
    marginTop: spacing.sm,
  },
  summaryTitle: {
    fontSize: typography.caption,
    fontWeight: "700",
    color: colors.textMuted,
    letterSpacing: 0.5,
    textTransform: "uppercase",
    marginTop: spacing.md,
  },
  summaryText: {
    fontSize: typography.body,
    lineHeight: 30,
    color: colors.text,
    marginTop: spacing.xs,
  },
});
