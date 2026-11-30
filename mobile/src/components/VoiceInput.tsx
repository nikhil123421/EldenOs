import { Pressable, StyleSheet, Text, View } from "react-native";

import type { VoiceController } from "../hooks/useVoiceInput";
import type { TranscriptionLanguage } from "../api/client";
import { colors, radius, spacing, typography } from "../theme";

type Props = {
  voice: VoiceController;
  disabled?: boolean;
};

const LANGUAGE_OPTIONS: { code: TranscriptionLanguage; label: string }[] = [
  { code: "auto", label: "Auto" },
  { code: "en", label: "English" },
  { code: "hi", label: "हिन्दी" },
  { code: "en-hi", label: "English + हिन्दी" },
];

function formatDuration(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

/**
 * Large, accessible in-app microphone control for elderly users.
 *
 * Idle → tap to record. Recording → live timer + stop. Processing → spinner
 * text. Error → readable message + retry.
 */
export function VoiceInput({ voice, disabled = false }: Props) {
  const { status } = voice;
  const isRecording = status === "recording";
  const isProcessing = status === "processing";
  const isUnavailable = !voice.support.supported || status === "unavailable";

  const handlePress = () => {
    if (isProcessing) {
      return;
    }
    if (isRecording) {
      void voice.stop();
    } else {
      void voice.start();
    }
  };

  const label = isRecording
    ? "Stop recording"
    : isProcessing
      ? "Transcribing with Wispr…"
      : "Speak your instruction";

  return (
    <View style={styles.wrapper}>
      <View style={styles.row}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={label}
          accessibilityHint={
            isRecording
              ? "Stops recording and sends the audio to Wispr."
              : "Starts recording your instruction with the microphone."
          }
          accessibilityState={{
            disabled: disabled || isProcessing || isUnavailable,
            busy: isProcessing,
          }}
          onPress={
            disabled || isProcessing || isUnavailable ? undefined : handlePress
          }
          style={({ pressed }) => [
            styles.micButton,
            isRecording && styles.micButtonRecording,
            pressed && !isProcessing && styles.micButtonPressed,
            (disabled || isProcessing || isUnavailable) && styles.micButtonDisabled,
          ]}
        >
          <Text style={styles.micIcon} accessibilityElementsHidden>
            {isRecording ? "⏹" : "🎤"}
          </Text>
        </Pressable>

        <View style={styles.labelColumn}>
          <Text style={styles.label}>{label}</Text>
          {isRecording ? (
            <Text style={styles.recordingMeta} accessibilityLiveRegion="polite">
              Recording {formatDuration(voice.elapsedMs)} · tap to stop
            </Text>
          ) : isProcessing ? (
            <Text style={styles.recordingMeta} accessibilityLiveRegion="polite">
              Please wait, this takes a few seconds.
            </Text>
          ) : (
            <Text style={styles.hint}>
              Tap the microphone, speak, then review the text below.
            </Text>
          )}
        </View>
      </View>

      {isRecording ? (
        <View style={styles.recordingBar} accessibilityLiveRegion="polite">
          <View style={styles.recordingDot} />
          <Text style={styles.recordingBarText}>
            Microphone is on · {formatDuration(voice.elapsedMs)} / 1:00
          </Text>
        </View>
      ) : null}

      {!isUnavailable && !isRecording && !isProcessing ? (
        <View style={styles.languageRow}>
          <Text style={styles.languageLabel}>Language</Text>
          <View style={styles.languageOptions}>
            {LANGUAGE_OPTIONS.map((option) => {
              const selected = voice.language === option.code;
              return (
                <Pressable
                  key={option.code}
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                  accessibilityLabel={`Transcription language ${option.label}`}
                  onPress={() => voice.setLanguage(option.code)}
                  style={[
                    styles.languageOption,
                    selected && styles.languageOptionSelected,
                  ]}
                >
                  <Text
                    style={[
                      styles.languageOptionText,
                      selected && styles.languageOptionTextSelected,
                    ]}
                  >
                    {option.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      ) : null}

      {voice.errorMessage ? (
        <View style={styles.errorBox} accessibilityLiveRegion="assertive">
          <Text style={styles.errorText}>{voice.errorMessage}</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Dismiss voice error"
            onPress={voice.clearError}
            style={styles.dismissButton}
          >
            <Text style={styles.dismissText}>Dismiss</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    marginTop: spacing.md,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  micButton: {
    width: 88,
    height: 88,
    borderRadius: 44,
    backgroundColor: colors.accent,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000000",
    shadowOpacity: 0.18,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 4,
  },
  micButtonPressed: {
    backgroundColor: colors.accentPressed,
  },
  micButtonRecording: {
    backgroundColor: colors.danger,
  },
  micButtonDisabled: {
    opacity: 0.5,
  },
  micIcon: {
    fontSize: 40,
  },
  labelColumn: {
    flex: 1,
  },
  label: {
    fontSize: 24,
    lineHeight: 30,
    fontWeight: "800",
    color: colors.text,
  },
  hint: {
    fontSize: typography.caption,
    lineHeight: 22,
    color: colors.textMuted,
    marginTop: 2,
  },
  recordingMeta: {
    fontSize: typography.label,
    fontWeight: "700",
    color: colors.danger,
    marginTop: 2,
  },
  recordingBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
    marginTop: spacing.sm,
    backgroundColor: "#FEF2F2",
    borderWidth: 1,
    borderColor: "#FECACA",
    borderRadius: radius.md,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
  },
  recordingDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: colors.danger,
  },
  recordingBarText: {
    fontSize: typography.caption,
    fontWeight: "700",
    color: "#991B1B",
  },
  languageRow: {
    marginTop: spacing.md,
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
    flexWrap: "wrap",
    gap: spacing.xs,
    marginTop: spacing.xs,
  },
  languageOption: {
    minHeight: 48,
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
  languageOptionText: {
    fontSize: typography.label,
    fontWeight: "700",
    color: colors.text,
  },
  languageOptionTextSelected: {
    color: colors.accent,
  },
  errorBox: {
    marginTop: spacing.sm,
    backgroundColor: "#FEF2F2",
    borderWidth: 1,
    borderColor: "#FECACA",
    borderRadius: radius.md,
    padding: spacing.sm,
  },
  errorText: {
    fontSize: typography.body,
    lineHeight: 26,
    color: "#991B1B",
  },
  dismissButton: {
    alignSelf: "flex-start",
    marginTop: spacing.xs,
    minHeight: 44,
    justifyContent: "center",
    paddingHorizontal: spacing.sm,
  },
  dismissText: {
    fontSize: typography.label,
    fontWeight: "700",
    color: colors.accent,
  },
});
