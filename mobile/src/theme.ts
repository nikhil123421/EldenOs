/**
 * Design tokens for the EldenOS interface.
 *
 * The product targets elderly users in India, so the defaults favour large
 * type, high contrast, generous spacing, and calm pastel-and-charcoal tones.
 */

export const colors = {
  background: "#F7F6FA",
  surface: "#FFFFFF",
  surfaceMuted: "#F0EEF6",
  text: "#14151A",
  textMuted: "#5E6272",
  border: "#E5E2EE",
  accent: "#16171B",
  accentPressed: "#2A2C33",
  accentLink: "#4F3CC9",
  lavender: "#D8CEFF",
  lavenderSoft: "#EFEAFF",
  lavenderText: "#231B4B",
  butter: "#FDE9A8",
  butterSoft: "#FFF6DC",
  butterText: "#4A3800",
  badgeCoral: "#EB5757",
  success: "#15803D",
  warning: "#9A5B00",
  danger: "#B91C1C",
  onAccent: "#FFFFFF",
} as const;

export const spacing = {
  xs: 8,
  sm: 12,
  md: 20,
  lg: 28,
  xl: 40,
  xxl: 56,
} as const;

export const radius = {
  md: 18,
  lg: 26,
  xl: 32,
  pill: 999,
} as const;

export const typography = {
  brand: 42,
  subtitle: 20,
  headline: 30,
  body: 20,
  label: 18,
  button: 22,
  caption: 16,
} as const;
