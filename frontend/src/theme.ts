// Design tokens for this app — Dark-First Utility (tactical command center).
// Keys match the "color" block of /app/design_guidelines.json.
// Build styles with makeStyles; read useTheme().colors for non-style color props.

import { useMemo } from "react";
import { Appearance, StyleSheet, useColorScheme } from "react-native";

export type ColorScheme = "light" | "dark";

const dark = {
  surface: "#050505",
  onSurface: "#F5F7FA",
  surfaceSecondary: "#111318",
  onSurfaceSecondary: "#A3ADC2",
  surfaceTertiary: "#1C1F26",
  onSurfaceTertiary: "#E2E8F0",
  surfaceInverse: "#F5F7FA",
  onSurfaceInverse: "#050505",
  muted: "#64748B",

  brand: "#39FF14",
  onBrand: "#050505",
  brandPrimary: "#39FF14",
  onBrandPrimary: "#050505",
  brandSecondary: "#00E5FF",
  onBrandSecondary: "#050505",
  brandTertiary: "#1B3B22",
  onBrandTertiary: "#39FF14",

  telkomsel: "#E1142B",
  indosat: "#FFC400",
  xl: "#0055A5",
  smartfren: "#E6007E",

  success: "#39FF14",
  onSuccess: "#050505",
  warning: "#FFC400",
  onWarning: "#050505",
  error: "#E1142B",
  onError: "#F5F7FA",
  info: "#00E5FF",
  onInfo: "#050505",

  border: "#2C3240",
  borderStrong: "#39FF14",
  divider: "#1C1F26",
};

export type ThemeColors = typeof dark;

export const defaultScheme = "dark" satisfies ColorScheme;

// Dark-only app: both schemes resolve to the same tactical palette.
export const themes: { light: ThemeColors; dark?: ThemeColors } = { light: dark, dark };

export const colors = dark;

export function setColorScheme(scheme: ColorScheme | null) {
  Appearance.setColorScheme?.(scheme ?? "unspecified");
}

setColorScheme?.("dark");

export function useTheme(): { scheme: ColorScheme; colors: ThemeColors } {
  const system = useColorScheme();
  const scheme: ColorScheme = (system === "light" || system === "dark") && themes[system] ? system : defaultScheme;
  return { scheme, colors: themes[scheme] ?? dark };
}

export function makeStyles<T extends StyleSheet.NamedStyles<T> | StyleSheet.NamedStyles<any>>(
  factory: (colors: ThemeColors) => T & StyleSheet.NamedStyles<any>,
): () => T {
  return function useStyles(): T {
    const { colors } = useTheme();
    return useMemo(() => StyleSheet.create(factory(colors)), [colors]);
  };
}

export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, "2xl": 32, "3xl": 48 };
export const radius = { sm: 4, md: 8, lg: 12, pill: 999 };
export const fonts = {
  display: "Rajdhani-Bold",
  displaySemi: "Rajdhani-SemiBold",
  text: "IBMPlexSans-Regular",
  textMed: "IBMPlexSans-Medium",
  textSemi: "IBMPlexSans-SemiBold",
};
