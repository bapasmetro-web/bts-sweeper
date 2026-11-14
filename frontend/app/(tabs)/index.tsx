import React from "react";
import { ActivityIndicator, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button, Card, Chip, Icon, KV, Metric, OperatorBadge, SectionTitle, StatusPill, fmt, rsrpColor } from "@/src/components/ui";
import { usesNativeTabs } from "@/src/navigation";
import { OPERATORS, colorForMnc, operatorByKey, operatorByMnc } from "@/src/lib/operators";
import { checkStable, nativeAvailable, operatorLabel, type Cell } from "@/src/lib/telemetry";
import { useRf } from "@/src/state/rf";
import { fonts, makeStyles, useTheme } from "@/src/theme";

function NeighborRow({ cell, index }: { cell: Cell; index: number }) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <Card accent={colorForMnc(cell.mnc)} style={styles.neighbor} testID={`neighbor-cell-${index}`}>
      <OperatorBadge mnc={cell.mnc} size={32} />
      <View style={styles.flex1}>
        <Text style={styles.nTitle} numberOfLines={1}>{operatorByMnc(cell.mnc)?.name ?? "Sel tidak dikenal"} · {cell.rat}</Text>
        <Text style={styles.nSub} numberOfLines={1}>TAC {cell.lac ?? "—"} · CID {cell.cid ?? "—"} · PCI {cell.pci ?? "—"} · B{cell.band ?? "—"}</Text>
      </View>
      <View style={styles.nRight}>
        <Text style={[styles.nRsrp, { color: rsrpColor(cell.rsrp, colors) }]}>{fmt(cell.rsrp)}</Text>
        <Text style={styles.nUnit}>dBm · {fmt(cell.sinr, 1)} dB</Text>
      </View>
    </Card>
  );
}

function FilterRow({ ok, label, detail, testID }: { ok: boolean; label: string; detail: string; testID: string }) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View style={styles.filterRow} testID={testID}>
      <Icon name={ok ? "check-circle" : "close-circle"} size={20} color={ok ? colors.success : colors.error} />
      <Text style={styles.filterLabel}>{label}</Text>
      <Text style={styles.filterDetail}>{detail}</Text>
    </View>
  );
}

export default function SignalDashboard() {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const bottomChrome = usesNativeTabs ? insets.bottom : 0;
  const { device, snapshot, snapError, fix, battery, settings, updateSettings, tracking, trackingMode } = useRf();

  const s = snapshot?.serving ?? null;
  const filterKey = settings.operator;
  const filterOp = operatorByKey(filterKey);
  const neighbors = (snapshot?.neighbors ?? []).filter((n) => !filterOp || filterOp.mncs.includes(n.mnc ?? -1));
  const check = checkStable({ mcc: s?.mcc, lac: s?.lac, cid: s?.cid, rsrp: s?.rsrp, sinr: s?.sinr, gps_accuracy: fix?.accuracy, lat: fix?.lat, lng: fix?.lng });
  const pass = check.identity && check.signal && check.gps;
  const simOp = operatorByMnc(snapshot?.simMnc);

  return (
    <View style={styles.root}>
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <View style={styles.headerRow}>
          <View style={styles.flex1}>
            <Text style={styles.title} numberOfLines={1} adjustsFontSizeToFit>TELEMETRI SINYAL</Text>
            <Text style={styles.subtitle} numberOfLines={1}>{device?.name} · SIM: {simOp?.name ?? "—"}</Text>
          </View>
          <View style={styles.pills}>
            <StatusPill testID="source-pill" label={snapshot?.source === "native" ? "NATIVE" : "SIMULASI"} color={snapshot?.source === "native" ? colors.success : colors.brandSecondary} />
            <StatusPill testID="tracking-pill" label={tracking ? (trackingMode === "background" ? "LIVE·BG" : "LIVE") : "OFF"} color={tracking ? colors.success : colors.muted} />
          </View>
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipRow} contentContainerStyle={styles.chipRowContent}>
          <Chip testID="operator-chip-auto" label="Auto (SIM)" active={filterKey === "auto"} onPress={() => updateSettings({ operator: "auto" })} />
          {OPERATORS.map((o) => (
            <Chip key={o.key} testID={`operator-chip-${o.key}`} label={o.name.split(" ")[0]} color={o.color} active={filterKey === o.key} onPress={() => updateSettings({ operator: o.key })} />
          ))}
        </ScrollView>
      </View>

      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: bottomChrome + 24 }]}>
        {snapError && !s ? (
          <Card style={styles.center} testID="telemetry-error">
            <Icon name="alert-octagon" size={32} color={colors.error} />
            <Text style={styles.emptyTitle}>Akses Telemetri Gagal</Text>
            <Text style={styles.emptyText}>{snapError}. Pastikan izin lokasi aktif.</Text>
            <Button testID="telemetry-use-sim-btn" label="Gunakan Simulasi" variant="secondary" onPress={() => updateSettings({ simulate: true })} />
          </Card>
        ) : !s ? (
          <Card style={styles.center} testID="telemetry-waiting">
            <ActivityIndicator color={colors.brandPrimary} />
            <Text style={styles.emptyTitle}>Menunggu pembacaan sinyal...</Text>
          </Card>
        ) : (
          <>
            <Card accent={colorForMnc(s.mnc)} testID="serving-cell-card">
              <View style={styles.servingRow}>
                <OperatorBadge mnc={s.mnc} size={44} />
                <View style={styles.flex1}>
                  <Text style={styles.servLabel}>SEL LAYANAN · {s.rat}</Text>
                  <Text style={styles.servName} numberOfLines={1} testID="serving-operator">{operatorLabel(s.mnc)}</Text>
                </View>
              </View>
              <View style={styles.kvRow}>
                <KV label="MCC" value={String(s.mcc ?? "—")} testID="serving-mcc" />
                <KV label="MNC" value={s.mnc != null ? String(s.mnc).padStart(2, "0") : "—"} testID="serving-mnc" />
                <KV label="LAC/TAC" value={String(s.lac ?? "—")} testID="serving-lac" />
                <KV label="CID" value={String(s.cid ?? "—")} testID="serving-cid" />
              </View>
            </Card>

            <View style={styles.grid}>
              <Metric testID="metric-rsrp" label="RSRP" value={fmt(s.rsrp)} unit="dBm" color={rsrpColor(s.rsrp, colors)} />
              <Metric testID="metric-sinr" label="SINR" value={fmt(s.sinr, 1)} unit="dB" color={s.sinr != null && s.sinr > -3 ? colors.brandSecondary : colors.error} />
            </View>
            <View style={styles.grid}>
              <Metric testID="metric-rsrq" label="RSRQ" value={fmt(s.rsrq, 1)} unit="dB" />
              <Metric testID="metric-rssi" label="RSSI" value={fmt(s.rssi)} unit="dBm" />
            </View>
            <View style={styles.grid}>
              <Metric testID="metric-band" label="BAND" value={s.band != null ? `B${s.band}` : "—"} />
              <Metric testID="metric-earfcn" label="EARFCN" value={fmt(s.earfcn)} />
            </View>
            <View style={styles.grid}>
              <Metric testID="metric-pci" label="PCI" value={fmt(s.pci)} />
              <Metric testID="metric-rxlev" label="RxLev" value={fmt(s.rxlev)} />
            </View>

            <SectionTitle right={<StatusPill testID="filter-verdict" label={pass ? "LOLOS" : "DITOLAK"} color={pass ? colors.success : colors.error} />}>Filter Data Stabil</SectionTitle>
            <Card>
              <FilterRow testID="filter-identity" ok={check.identity} label="Identitas sel" detail={`MCC ${s.mcc ?? "—"} · LAC ${s.lac ?? 0} · CID ${s.cid ?? 0}`} />
              <FilterRow testID="filter-signal" ok={check.signal} label="RSRP > -115 & SINR > -3" detail={`${fmt(s.rsrp)} / ${fmt(s.sinr, 1)}`} />
              <FilterRow testID="filter-gps" ok={check.gps} label="Akurasi GPS ≤ 25 m" detail={fix ? `${fmt(fix.accuracy, 1)} m` : "—"} />
            </Card>
          </>
        )}

        <SectionTitle right={fix?.simulated ? <StatusPill label="GPS SIMULASI" color={colors.brandSecondary} /> : undefined}>Posisi Unit</SectionTitle>
        <Card testID="gps-card">
          {fix ? (
            <>
              <View style={styles.kvRow}>
                <KV label="Lintang" value={fix.lat.toFixed(6)} testID="gps-lat" />
                <KV label="Bujur" value={fix.lng.toFixed(6)} testID="gps-lng" />
              </View>
              <View style={[styles.kvRow, styles.mt]}>
                <KV label="Akurasi" value={`${fmt(fix.accuracy, 1)} m`} testID="gps-accuracy" />
                <KV label="Kecepatan" value={`${fix.speed != null ? (fix.speed * 3.6).toFixed(1) : "—"} km/j`} testID="gps-speed" />
                <KV label="Baterai" value={battery != null ? `${battery}%` : "—"} testID="gps-battery" />
              </View>
            </>
          ) : (
            <Text style={styles.emptyText}>Menunggu GPS... aktifkan izin lokasi di tab Log.</Text>
          )}
        </Card>

        <SectionTitle right={<Text style={styles.count}>{neighbors.length} sel</Text>}>Sel Tetangga</SectionTitle>
        {neighbors.length === 0 ? (
          <Text style={styles.emptyText}>Tidak ada sel tetangga untuk filter ini.</Text>
        ) : (
          <View style={styles.list}>
            {neighbors.map((n, i) => <NeighborRow key={`${n.mnc}-${n.cid}-${i}`} cell={n} index={i} />)}
          </View>
        )}
        {!nativeAvailable ? (
          <Text style={styles.footNote}>Modul native pembaca radio tidak tersedia di Expo Go/Web — data sinyal disimulasikan. Pasang build Android untuk pembacaan asli.</Text>
        ) : null}
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  header: { backgroundColor: c.surface, borderBottomWidth: 1, borderBottomColor: c.divider },
  headerRow: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, gap: 8 },
  title: { fontFamily: fonts.display, fontSize: 22, color: c.onSurface, letterSpacing: 1.5 },
  subtitle: { fontFamily: fonts.text, fontSize: 12, color: c.onSurfaceSecondary },
  pills: { flexDirection: "row", gap: 6 },
  chipRow: { height: 56, flexGrow: 0 },
  chipRowContent: { gap: 8, paddingHorizontal: 16, alignItems: "center" },
  content: { padding: 16, gap: 8 },
  flex1: { flex: 1, minWidth: 0 },
  center: { alignItems: "center", gap: 12, paddingVertical: 32 },
  emptyTitle: { fontFamily: fonts.display, fontSize: 18, color: c.onSurface },
  emptyText: { fontFamily: fonts.text, fontSize: 13, color: c.onSurfaceSecondary, textAlign: "center" },
  servingRow: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 12 },
  servLabel: { fontFamily: fonts.display, fontSize: 12, color: c.brandPrimary, letterSpacing: 1.5 },
  servName: { fontFamily: fonts.display, fontSize: 22, color: c.onSurface },
  kvRow: { flexDirection: "row", gap: 8 },
  mt: { marginTop: 12 },
  grid: { flexDirection: "row", gap: 8 },
  filterRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 6 },
  filterLabel: { flex: 1, fontFamily: fonts.textMed, fontSize: 13, color: c.onSurface },
  filterDetail: { fontFamily: fonts.displaySemi, fontSize: 15, color: c.onSurfaceSecondary },
  count: { fontFamily: fonts.displaySemi, fontSize: 13, color: c.onSurfaceSecondary },
  list: { gap: 8 },
  neighbor: { flexDirection: "row", alignItems: "center", gap: 12 },
  nTitle: { fontFamily: fonts.textSemi, fontSize: 13, color: c.onSurface },
  nSub: { fontFamily: fonts.text, fontSize: 11, color: c.onSurfaceSecondary, marginTop: 2 },
  nRight: { alignItems: "flex-end" },
  nRsrp: { fontFamily: fonts.display, fontSize: 24, lineHeight: 26 },
  nUnit: { fontFamily: fonts.text, fontSize: 10, color: c.muted },
  footNote: { fontFamily: fonts.text, fontSize: 11, color: c.muted, marginTop: 16, lineHeight: 16 },
}));
