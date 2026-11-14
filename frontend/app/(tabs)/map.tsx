import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import React, { useMemo, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Circle, Line, Path } from "react-native-svg";

import TacticalMap from "@/src/components/map/TacticalMap";
import type { MapCommand, MapData } from "@/src/components/map/mapHtml";
import { Button, Chip, Icon, OperatorBadge, StatusPill, type IconName } from "@/src/components/ui";
import { usesNativeTabs } from "@/src/navigation";
import { apiJson, type TeamMember } from "@/src/lib/api";
import { bearing, cardinal, clampBeamwidth, distanceM, formatDistance, insideSector, sectorCone } from "@/src/lib/geo";
import { colorForMnc, operatorByKey } from "@/src/lib/operators";
import { useRf } from "@/src/state/rf";
import { fonts, makeStyles, useTheme } from "@/src/theme";

function Fab({ icon, onPress, active, testID }: { icon: IconName; onPress: () => void; active?: boolean; testID: string }) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <Pressable testID={testID} onPress={onPress} style={({ pressed }) => [styles.fab, active && styles.fabActive, { opacity: pressed ? 0.8 : 1 }]}>
      <Icon name={icon} size={22} color={active ? colors.onBrandPrimary : colors.onSurface} />
    </Pressable>
  );
}

function Compass({ rotation }: { rotation: number }) {
  const { colors } = useTheme();
  return (
    <View style={{ width: 72, height: 72, transform: [{ rotate: `${rotation}deg` }] }} testID="direction-compass">
      <Svg width={72} height={72} viewBox="0 0 72 72">
        <Circle cx={36} cy={36} r={33} stroke={colors.border} strokeWidth={2} fill={colors.surface} />
        <Line x1={36} y1={6} x2={36} y2={12} stroke={colors.muted} strokeWidth={2} />
        <Path d="M36 10 L48 46 L36 38 L24 46 Z" fill={colors.brandPrimary} />
      </Svg>
    </View>
  );
}

export default function LiveMap() {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const bottomChrome = usesNativeTabs ? insets.bottom : 0;
  const { device, fix, target, setTarget, queue, settings } = useRf();
  const [showHeat, setShowHeat] = useState(true);
  const [command, setCommand] = useState<MapCommand>(null);
  const filterOp = operatorByKey(settings.operator);

  const team = useQuery({ queryKey: ["team"], queryFn: () => apiJson<TeamMember[]>("/team"), refetchInterval: 10000 });
  const heat = useQuery({
    queryKey: ["heat", filterOp?.key ?? "all"],
    queryFn: () => apiJson<{ lat: number; lng: number; rsrp: number | null; mnc: number }[]>("/telemetry/heatmap?limit=1500"),
    refetchInterval: 30000,
  });

  const others = (team.data ?? []).filter((m) => m.id !== device?.device_id && m.last);
  const onlineCount = (team.data ?? []).filter((m) => m.online).length;

  const nav = useMemo(() => {
    if (!target || !fix) return null;
    const me = { lat: fix.lat, lng: fix.lng };
    const site = { lat: target.lat, lng: target.lng };
    const brg = bearing(me, site);
    return {
      bearing: brg,
      distance: distanceM(me, site),
      inside: insideSector(me, site, target.azimuth ?? 0, target.beamwidth, target.range_m),
      rotation: brg - (fix.heading ?? 0),
    };
  }, [target, fix]);

  const data: MapData = useMemo(() => {
    const pts = [...(heat.data ?? []), ...queue.slice(-300)]
      .filter((p) => !filterOp || filterOp.mncs.includes(p.mnc))
      .map((p) => ({ lat: p.lat, lng: p.lng, rsrp: p.rsrp }));
    return {
      me: fix ? { lat: fix.lat, lng: fix.lng, accuracy: fix.accuracy, name: device?.name ?? "Saya" } : null,
      team: others.map((m) => ({
        id: m.id, name: m.name, lat: m.last!.lat, lng: m.last!.lng, color: colorForMnc(m.last!.mnc), online: m.online,
        sub: `${m.last!.speed != null ? (m.last!.speed * 3.6).toFixed(0) : 0} km/j · ${m.last!.battery ?? "—"}%`,
      })),
      heat: pts,
      showHeat,
      cone: target ? sectorCone({ lat: target.lat, lng: target.lng }, target.azimuth ?? 0, target.beamwidth, target.range_m) : null,
      tower: target ? { lat: target.lat, lng: target.lng, color: colorForMnc(target.mnc), label: `CID ${target.cid}` } : null,
    };
  }, [fix, others, heat.data, queue, showHeat, target, device?.name, filterOp]);

  return (
    <View style={styles.root}>
      <TacticalMap data={data} command={command} />

      <View style={[styles.topBar, { top: insets.top + 8 }]} pointerEvents="box-none">
        <View style={styles.topCard}>
          <Icon name="radar" size={18} color={colors.brandPrimary} />
          <Text style={styles.topTitle}>PETA LIVE</Text>
          <StatusPill testID="team-online-pill" label={`${onlineCount} UNIT ONLINE`} color={colors.success} />
        </View>
      </View>

      <View style={[styles.fabCol, { top: insets.top + 64 }]}>
        <Fab testID="map-center-btn" icon="crosshairs-gps" onPress={() => setCommand({ type: "center", n: Date.now() })} />
        <Fab testID="map-heat-toggle" icon="fire" active={showHeat} onPress={() => setShowHeat((v) => !v)} />
        {target ? <Fab testID="map-fit-target-btn" icon="radio-tower" onPress={() => setCommand({ type: "fit", n: Date.now() })} /> : null}
      </View>

      <View style={[styles.sheet, { bottom: bottomChrome + 16 }]} testID="target-panel">
        {target ? (
          <>
            <View style={styles.sheetRow}>
              <OperatorBadge mnc={target.mnc} size={40} />
              <View style={styles.flex1}>
                <Text style={styles.sheetLabel}>TARGET BTS</Text>
                <Text style={styles.sheetTitle} numberOfLines={1} testID="target-title">{target.label || `CID ${target.cid}`}</Text>
                <Text style={styles.sheetSub} numberOfLines={1}>LAC {target.lac} · CID {target.cid} · AZ {target.azimuth ?? 0}°</Text>
              </View>
              <Pressable testID="target-clear-btn" onPress={() => setTarget(null)} hitSlop={12} style={styles.close}>
                <Icon name="close" size={20} color={colors.onSurfaceSecondary} />
              </Pressable>
            </View>
            {nav ? (
              <View style={styles.navRow}>
                <Compass rotation={nav.rotation} />
                <View style={styles.flex1}>
                  <Text style={styles.navBig} testID="target-distance">{formatDistance(nav.distance)}</Text>
                  <Text style={styles.navSub} testID="target-bearing">Arah {nav.bearing.toFixed(0)}° {cardinal(nav.bearing)}</Text>
                </View>
                <StatusPill testID="sector-status" label={nav.inside ? "DALAM SEKTOR" : "LUAR SEKTOR"} color={nav.inside ? colors.success : colors.warning} />
              </View>
            ) : (
              <Text style={styles.navSub}>Menunggu GPS untuk panduan arah…</Text>
            )}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.bwRow}>
              {[60, 90, 120].map((bw) => (
                <Chip key={bw} testID={`beamwidth-chip-${bw}`} label={`Bukaan ${bw}°`} active={target.beamwidth === bw} onPress={() => setTarget({ ...target, beamwidth: bw })} />
              ))}
              <Chip testID="beamwidth-chip-auto" label={`HBW ${clampBeamwidth(target.hbw)}°`} active={target.beamwidth === clampBeamwidth(target.hbw) && ![60, 90, 120].includes(target.beamwidth)} onPress={() => setTarget({ ...target, beamwidth: clampBeamwidth(target.hbw) })} />
            </ScrollView>
          </>
        ) : (
          <View style={styles.sheetRow}>
            <Icon name="radio-tower" size={28} color={colors.muted} />
            <View style={styles.flex1}>
              <Text style={styles.sheetTitle}>Belum ada target BTS</Text>
              <Text style={styles.sheetSub}>Cari menara berdasarkan LAC, CID & koordinat.</Text>
            </View>
            <Button compact testID="map-find-target-btn" label="Cari BTS" icon="magnify" onPress={() => router.push("/target")} />
          </View>
        )}
      </View>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  flex1: { flex: 1, minWidth: 0 },
  topBar: { position: "absolute", left: 16, right: 16, flexDirection: "row" },
  topCard: { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: c.surfaceSecondary + "EE", borderWidth: 1, borderColor: c.border, borderRadius: 8, paddingHorizontal: 12, height: 44 },
  topTitle: { fontFamily: fonts.display, fontSize: 18, color: c.onSurface, letterSpacing: 2, marginRight: 4 },
  fabCol: { position: "absolute", right: 16, gap: 8 },
  fab: { width: 48, height: 48, borderRadius: 8, backgroundColor: c.surfaceSecondary, borderWidth: 1, borderColor: c.border, alignItems: "center", justifyContent: "center" },
  fabActive: { backgroundColor: c.brandPrimary, borderColor: c.brandPrimary },
  sheet: { position: "absolute", left: 16, right: 16, backgroundColor: c.surfaceSecondary, borderRadius: 12, borderWidth: 1, borderColor: c.border, padding: 12, gap: 12 },
  sheetRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  sheetLabel: { fontFamily: fonts.display, fontSize: 11, color: c.brandPrimary, letterSpacing: 1.5 },
  sheetTitle: { fontFamily: fonts.display, fontSize: 20, color: c.onSurface },
  sheetSub: { fontFamily: fonts.text, fontSize: 12, color: c.onSurfaceSecondary },
  close: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
  navRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  navBig: { fontFamily: fonts.display, fontSize: 32, color: c.brandPrimary, lineHeight: 34 },
  navSub: { fontFamily: fonts.textMed, fontSize: 13, color: c.onSurfaceSecondary },
  bwRow: { gap: 8 },
}));
