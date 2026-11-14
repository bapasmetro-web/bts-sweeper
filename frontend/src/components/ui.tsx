import MaterialDesignIcons, { type MaterialDesignIconsIconName } from "@react-native-vector-icons/material-design-icons";
import React from "react";
import { ActivityIndicator, Pressable, Text, View, type StyleProp, type ViewStyle } from "react-native";

import { colorForMnc, operatorByMnc } from "@/src/lib/operators";
import { fonts, makeStyles, useTheme } from "@/src/theme";

export type IconName = MaterialDesignIconsIconName;

export function Icon({ name, size = 20, color }: { name: IconName; size?: number; color: string }) {
  return <MaterialDesignIcons name={name} size={size} color={color} />;
}

export function OperatorBadge({ mnc, size = 36 }: { mnc?: number | null; size?: number }) {
  const styles = useStyles();
  const op = operatorByMnc(mnc);
  const color = colorForMnc(mnc);
  return (
    <View style={[styles.badge, { width: size, height: size, backgroundColor: color + "26", borderColor: color }]}>
      <Text style={[styles.badgeText, { color, fontSize: size * 0.33 }]}>{op?.short ?? "?"}</Text>
    </View>
  );
}

type BtnProps = {
  label: string;
  onPress?: () => void;
  icon?: IconName;
  variant?: "primary" | "secondary" | "ghost" | "danger";
  loading?: boolean;
  disabled?: boolean;
  testID: string;
  style?: StyleProp<ViewStyle>;
  compact?: boolean;
};

export function Button({ label, onPress, icon, variant = "primary", loading, disabled, testID, style, compact }: BtnProps) {
  const styles = useStyles();
  const { colors } = useTheme();
  const bg = variant === "primary" ? colors.brandPrimary : variant === "secondary" ? colors.surfaceTertiary : "transparent";
  const fg = variant === "primary" ? colors.onBrandPrimary : variant === "danger" ? colors.error : variant === "ghost" ? colors.brandSecondary : colors.onSurface;
  const border = variant === "primary" ? colors.brandPrimary : variant === "danger" ? colors.error : variant === "ghost" ? colors.brandSecondary : colors.border;
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        styles.btn, compact && styles.btnCompact,
        { backgroundColor: bg, borderColor: border, opacity: disabled ? 0.45 : pressed ? 0.8 : 1, transform: [{ scale: pressed ? 0.98 : 1 }] },
        style,
      ]}
    >
      {loading ? <ActivityIndicator size="small" color={fg} /> : icon ? <Icon name={icon} size={18} color={fg} /> : null}
      <Text style={[styles.btnText, { color: fg }]} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

export function Chip({ label, active, onPress, color, testID }: { label: string; active: boolean; onPress: () => void; color?: string; testID: string }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const accent = color ?? colors.brandPrimary;
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      style={({ pressed }) => [styles.chip, { borderColor: active ? accent : colors.border, backgroundColor: active ? accent + "22" : colors.surfaceSecondary, opacity: pressed ? 0.8 : 1 }]}
    >
      {color ? <View style={[styles.chipDot, { backgroundColor: color }]} /> : null}
      <Text style={[styles.chipText, { color: active ? colors.onSurface : colors.onSurfaceSecondary }]}>{label}</Text>
    </Pressable>
  );
}

export function Card({ children, style, accent, testID }: { children: React.ReactNode; style?: StyleProp<ViewStyle>; accent?: string; testID?: string }) {
  const styles = useStyles();
  return (
    <View testID={testID} style={[styles.card, accent ? { borderLeftWidth: 3, borderLeftColor: accent } : null, style]}>
      {children}
    </View>
  );
}

export function SectionTitle({ children, right }: { children: string; right?: React.ReactNode }) {
  const styles = useStyles();
  return (
    <View style={styles.sectionRow}>
      <Text style={styles.section}>{children}</Text>
      {right}
    </View>
  );
}

export function Metric({ label, value, unit, color, testID }: { label: string; value: string; unit?: string; color?: string; testID: string }) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View style={styles.metric} testID={testID}>
      <Text style={styles.metricLabel}>{label}</Text>
      <View style={styles.metricValueRow}>
        <Text style={[styles.metricValue, { color: color ?? colors.onSurface }]} numberOfLines={1}>{value}</Text>
        {unit ? <Text style={styles.metricUnit}>{unit}</Text> : null}
      </View>
    </View>
  );
}

export function KV({ label, value, testID }: { label: string; value: string; testID?: string }) {
  const styles = useStyles();
  return (
    <View style={styles.kv}>
      <Text style={styles.kvLabel}>{label}</Text>
      <Text style={styles.kvValue} testID={testID} numberOfLines={1}>{value}</Text>
    </View>
  );
}

export function StatusPill({ label, color, testID }: { label: string; color: string; testID?: string }) {
  const styles = useStyles();
  return (
    <View style={[styles.pill, { borderColor: color, backgroundColor: color + "1A" }]} testID={testID}>
      <View style={[styles.pillDot, { backgroundColor: color }]} />
      <Text style={[styles.pillText, { color }]}>{label}</Text>
    </View>
  );
}

export const fmt = (v: number | null | undefined, digits = 0) => (v == null || !isFinite(v) ? "—" : v.toFixed(digits));

export function rsrpColor(rsrp: number | null | undefined, c: { success: string; warning: string; error: string; muted: string; brandSecondary: string }) {
  if (rsrp == null) return c.muted;
  if (rsrp >= -85) return c.success;
  if (rsrp >= -100) return c.brandSecondary;
  if (rsrp >= -115) return c.warning;
  return c.error;
}

const useStyles = makeStyles((c) => ({
  badge: { borderWidth: 1, borderRadius: 4, alignItems: "center", justifyContent: "center" },
  badgeText: { fontFamily: fonts.display, letterSpacing: 0.5 },
  btn: {
    minHeight: 48, borderRadius: 8, borderWidth: 1, flexDirection: "row", alignItems: "center",
    justifyContent: "center", gap: 8, paddingHorizontal: 16,
  },
  btnCompact: { minHeight: 44, paddingHorizontal: 12 },
  btnText: { fontFamily: fonts.display, fontSize: 16, letterSpacing: 1, textTransform: "uppercase" },
  chip: {
    height: 36, flexShrink: 0, borderRadius: 999, borderWidth: 1, paddingHorizontal: 14,
    flexDirection: "row", alignItems: "center", gap: 6,
  },
  chipDot: { width: 8, height: 8, borderRadius: 4 },
  chipText: { fontFamily: fonts.textMed, fontSize: 13 },
  card: { backgroundColor: c.surfaceSecondary, borderRadius: 8, borderWidth: 1, borderColor: c.border, padding: 12 },
  sectionRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 24, marginBottom: 8 },
  section: { fontFamily: fonts.display, fontSize: 14, letterSpacing: 2, color: c.muted, textTransform: "uppercase" },
  metric: { flex: 1, backgroundColor: c.surfaceSecondary, borderRadius: 8, borderWidth: 1, borderColor: c.border, padding: 12, minWidth: 0 },
  metricLabel: { fontFamily: fonts.textMed, fontSize: 11, color: c.muted, letterSpacing: 1, textTransform: "uppercase" },
  metricValueRow: { flexDirection: "row", alignItems: "baseline", gap: 4, marginTop: 2 },
  metricValue: { fontFamily: fonts.display, fontSize: 34, lineHeight: 38 },
  metricUnit: { fontFamily: fonts.textMed, fontSize: 12, color: c.onSurfaceSecondary },
  kv: { flex: 1, minWidth: 0 },
  kvLabel: { fontFamily: fonts.text, fontSize: 11, color: c.muted, textTransform: "uppercase", letterSpacing: 0.8 },
  kvValue: { fontFamily: fonts.displaySemi, fontSize: 18, color: c.onSurface },
  pill: { flexDirection: "row", alignItems: "center", gap: 6, borderWidth: 1, borderRadius: 999, paddingHorizontal: 10, height: 26 },
  pillDot: { width: 6, height: 6, borderRadius: 3 },
  pillText: { fontFamily: fonts.display, fontSize: 12, letterSpacing: 1 },
}));
