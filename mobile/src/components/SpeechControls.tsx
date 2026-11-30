import { Ionicons } from "@expo/vector-icons";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import type { SpeechController } from "../hooks/useSpeech";
import { SPEECH_LANGUAGES } from "../services/speechSummary";
import { colors, radius, spacing } from "../theme";

type Props = {
  speech: SpeechController;
  listenLabel: string;
  onListen: () => void;
  spokenText: string;
  summaryTitle?: string;
  disabled?: boolean;
};

/**
 * Compact iOS-style spoken summary bar with expandable transcript.
 */
export function SpeechControls({
  speech,
  listenLabel,
  onListen,
  spokenText,
  disabled = false,
}: Props) {
  const [expanded, setExpanded] = useState(false);
  const hindi = speech.availability?.["hi-IN"];
  const english = speech.availability?.["en-IN"];
  const noVoices = speech.availability
    ? !english?.available && !hindi?.available
    : false;

  return (
    <View style={styles.card}>
      <View style={styles.topRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={speech.isSpeaking ? "Stop speaking" : listenLabel}
          accessibilityState={{ disabled: disabled || noVoices }}
          onPress={() => {
            if (speech.isSpeaking) {
              void speech.stop();
            } else if (!disabled && !noVoices) {
              onListen();
            }
          }}
          style={({ pressed }) => [
            styles.listenPill,
            speech.isSpeaking && styles.listenPillActive,
            pressed && styles.pressed,
            (disabled || noVoices) && styles.disabled,
          ]}
        >
          <Ionicons
            name={speech.isSpeaking ? "stop" : "volume-high-outline"}
            size={17}
            color={colors.onAccent}
            accessibilityElementsHidden
          />
          <Text style={styles.listenText}>
            {speech.isSpeaking ? "Stop" : listenLabel}
          </Text>
        </Pressable>

        <View style={styles.rightControls}>
          <View style={styles.langSwitch}>
            {SPEECH_LANGUAGES.map((option) => {
              const selected = speech.language === option.code;
              return (
                <Pressable
                  key={option.code}
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                  onPress={() => void speech.changeLanguage(option.code)}
                  style={[
                    styles.langChip,
                    selected && styles.langChipSelected,
                  ]}
                >
                  <Text
                    style={[
                      styles.langChipText,
                      selected && styles.langChipTextSelected,
                    ]}
                  >
                    {option.code === "hi-IN" ? "हिं" : "EN"}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={expanded ? "Hide transcript" : "Show transcript"}
            onPress={() => setExpanded((prev) => !prev)}
            style={styles.expandBtn}
          >
            <Ionicons
              name={expanded ? "chevron-up" : "chevron-down"}
              size={16}
              color={colors.textMuted}
            />
          </Pressable>
        </View>
      </View>

      {speech.notice ? (
        <Text style={styles.notice}>{speech.notice}</Text>
      ) : null}

      {expanded ? <Text style={styles.transcript}>{spokenText}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: "#ECEAF3",
    borderRadius: 20,
    padding: 12,
    marginTop: spacing.sm,
  },
  topRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.xs,
    flexWrap: "wrap",
  },
  listenPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    backgroundColor: colors.accent,
    borderRadius: radius.pill,
    paddingHorizontal: 14,
    minHeight: 40,
  },
  listenPillActive: {
    backgroundColor: colors.danger,
  },
  pressed: {
    opacity: 0.9,
  },
  disabled: {
    opacity: 0.45,
  },
  listenText: {
    fontSize: 14,
    fontWeight: "700",
    color: colors.onAccent,
  },
  rightControls: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  langSwitch: {
    flexDirection: "row",
    backgroundColor: "#F3F2F8",
    borderRadius: radius.pill,
    padding: 3,
    gap: 2,
  },
  langChip: {
    borderRadius: radius.pill,
    paddingHorizontal: 10,
    minHeight: 32,
    alignItems: "center",
    justifyContent: "center",
  },
  langChipSelected: {
    backgroundColor: colors.lavender,
  },
  langChipText: {
    fontSize: 13,
    fontWeight: "700",
    color: colors.textMuted,
  },
  langChipTextSelected: {
    color: colors.lavenderText,
  },
  expandBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: "#F3F2F8",
    alignItems: "center",
    justifyContent: "center",
  },
  notice: {
    fontSize: 13,
    color: colors.warning,
    marginTop: 8,
  },
  transcript: {
    fontSize: 15,
    lineHeight: 22,
    color: colors.textMuted,
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: "#F1EFF7",
  },
});
