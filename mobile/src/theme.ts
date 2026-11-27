/**
 * Design tokens for the EldenOS interface.
 *
 * The product targets elderly users in India, so the defaults favour large
 * type, high contrast, generous spacing and calm colours.
 */

export const colors = {
  background: "#F7F4EE",
  surface: "#FFFFFF",
  surfaceMuted: "#EFEAE1",
  text: "#14181F",
  textMuted: "#4B5563",
  border: "#D6D3CB",
  accent: "#1D4ED8",
  accentPressed: "#1E40AF",
  success: "#15803D",
  warning: "#B45309",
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
  md: 16,
  lg: 24,
  pill: 999,
} as const;

export const typography = {
  brand: 46,
  subtitle: 22,
  headline: 30,
  body: 20,
  label: 18,
  button: 22,
  caption: 16,
} as const;
