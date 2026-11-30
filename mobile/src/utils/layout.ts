export type DeviceTier = "phone" | "tablet" | "desktop";

export type ResponsiveLayout = {
  tier: DeviceTier;
  isPhone: boolean;
  isTablet: boolean;
  isDesktop: boolean;
  maxWidth: number;
  horizontalPadding: number;
  topPadding: number;
  bentoHeroMinHeight: number;
  bentoSideMinHeight: number;
};

export function getResponsiveLayout(width: number): ResponsiveLayout {
  if (width >= 1024) {
    return {
      tier: "desktop",
      isPhone: false,
      isTablet: false,
      isDesktop: true,
      maxWidth: 1160,
      horizontalPadding: 32,
      topPadding: 28,
      bentoHeroMinHeight: 168,
      bentoSideMinHeight: 78,
    };
  }

  if (width >= 640) {
    return {
      tier: "tablet",
      isPhone: false,
      isTablet: true,
      isDesktop: false,
      maxWidth: 680,
      horizontalPadding: 24,
      topPadding: 24,
      bentoHeroMinHeight: 172,
      bentoSideMinHeight: 80,
    };
  }

  return {
    tier: "phone",
    isPhone: true,
    isTablet: false,
    isDesktop: false,
    maxWidth: 520,
    horizontalPadding: 16,
    topPadding: 14,
    bentoHeroMinHeight: 156,
    bentoSideMinHeight: 72,
  };
}
