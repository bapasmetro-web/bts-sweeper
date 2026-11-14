import { useMutation } from "@tanstack/react-query";
import * as DocumentPicker from "expo-document-picker";
import { Directory, File, Paths } from "expo-file-system";
import { Image } from "expo-image";
import * as Sharing from "expo-sharing";
import React from "react";
import { Linking, Platform, ScrollView, Switch, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { PermissionPanel } from "@/src/components/PermissionPanel";
import { useToast } from "@/src/components/Toast";
import { Button, Card, Icon, KV, SectionTitle, StatusPill, fmt, rsrpColor } from "@/src/components/ui";
import { usesNativeTabs } from "@/src/navigation";
import { API } from "@/src/lib/api";
import { colorForMnc, operatorByMnc } from "@/src/lib/operators";
import { nativeAvailable } from "@/src/lib/telemetry";
import { useRf } from "@/src/state/rf";
import { fonts, makeStyles, useTheme } from "@/src/theme";
import { uploadForm } from "@/src/utils/upload";

const EMPTY_IMG = "https://images.unsplash.com/photo-1633412802994-5c058f151b66?crop=entropy&cs=srgb&fm=jpg&q=60&w=400";

export default function LogSync() {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const bottomChrome = usesNativeTabs ? insets.bottom : 0;
  const { device, token, tracking, trackingMode, setTracking, settings, updateSettings, stats, queue, online, syncing, lastSync, syncError, syncNow } = useRf();

  const exportLog = useMutation({
    mutationFn: async (format: "csv" | "json" | "kml") => {
      const url = `${API}/telemetry/export?format=${format}`;
      if (Platform.OS === "web") {
        await Linking.openURL(url);
        return;
      }
      const file = await File.downloadFileAsync(url, new Directory(Paths.cache), { idempotent: true });
      if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(file.uri);
    },
    onSuccess: () => toast("Ekspor siap", "success"),
    onError: () => toast("Ekspor gagal", "error"),
  });

  const importLog = useMutation({
    mutationFn: async () => {
      const res = await DocumentPicker.getDocumentAsync({ type: "*/*", copyToCacheDirectory: true });
      if (res.canceled) return null;
      const a = res.assets[0];
      const r = await uploadForm(`${API}/telemetry/import`, {
        files: { file: { uri: a.uri, name: a.name, mimeType: a.mimeType ?? "text/plain" } },
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      });
      if (!r.ok) throw new Error();
      return (await r.json()) as { inserted: number; rejected: number };
    },
    onSuccess: (r) => r && toast(`Diimpor ${r.inserted}, ditolak ${r.rejected}`, "success"),
    onError: () => toast("Impor log gagal", "error"),
  });

  const pending = queue.slice(-30).reverse();
  const modeLabel = trackingMode === "background" ? "Latar belakang" : trackingMode === "foreground" ? "Layar aktif" : "Nonaktif";

  return (
    <View style={styles.root}>
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <View style={styles.flex1}>
          <Text style={styles.title}>LOG & SINKRONISASI</Text>
          <Text style={styles.subtitle} numberOfLines={1}>{device?.name}</Text>
        </View>
        <StatusPill testID="online-status" label={online ? "ONLINE" : "OFFLINE"} color={online ? colors.success : colors.error} />
      </View>

      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: bottomChrome + 24 }]}>
        {syncError && !online ? (
          <Card accent={colors.error} testID="sync-error-banner">
            <Text style={styles.err}>Sinkronisasi gagal — data disimpan di buffer offline dan dikirim otomatis saat koneksi pulih.</Text>
          </Card>
        ) : null}

        <Card testID="tracking-card">
          <View style={styles.switchRow}>
            <Icon name="map-marker-radius" size={24} color={tracking ? colors.brandPrimary : colors.muted} />
            <View style={styles.flex1}>
              <Text style={styles.cardTitle}>Pelacakan Berkelanjutan</Text>
              <Text style={styles.cardSub}>Mode: {modeLabel}</Text>
            </View>
            <Switch
              testID="tracking-switch"
              value={tracking}
              onValueChange={(v) => setTracking(v)}
              trackColor={{ false: colors.surfaceTertiary, true: colors.brandTertiary }}
              thumbColor={tracking ? colors.brandPrimary : colors.muted}
            />
          </View>
          <Text style={styles.note}>Transparansi penuh: koordinat, kecepatan, dan baterai dibagikan real-time ke tim. Tidak ada mode privasi.</Text>
          {tracking && trackingMode === "foreground" && Platform.OS !== "web" ? (
            <Text style={styles.warn}>Layanan latar belakang belum aktif. Izinkan lokasi “sepanjang waktu” (butuh build aplikasi, tidak tersedia di Expo Go).</Text>
          ) : null}
          <View style={styles.divider} />
          <View style={styles.switchRow}>
            <Icon name="flask-outline" size={24} color={settings.simulate ? colors.brandSecondary : colors.muted} />
            <View style={styles.flex1}>
              <Text style={styles.cardTitle}>Mode Simulasi Sinyal & GPS</Text>
              <Text style={styles.cardSub}>{nativeAvailable ? "Modul radio native tersedia" : "Modul native tidak tersedia (Expo Go/Web)"}</Text>
            </View>
            <Switch
              testID="simulate-switch"
              value={settings.simulate || !nativeAvailable}
              disabled={!nativeAvailable}
              onValueChange={(v) => updateSettings({ simulate: v })}
              trackColor={{ false: colors.surfaceTertiary, true: colors.brandTertiary }}
              thumbColor={settings.simulate || !nativeAvailable ? colors.brandSecondary : colors.muted}
            />
          </View>
        </Card>

        <SectionTitle>Statistik Filter</SectionTitle>
        <Card>
          <View style={styles.kvRow}>
            <KV label="Lolos" value={String(stats.passed)} testID="stat-passed" />
            <KV label="Ditolak" value={String(stats.rejected)} testID="stat-rejected" />
            <KV label="Antrean" value={String(queue.length)} testID="stat-queue" />
          </View>
          <View style={[styles.kvRow, styles.mt]}>
            <KV label="Alasan terakhir" value={stats.lastReason ?? "—"} testID="stat-last-reason" />
            <KV label="Sinkron terakhir" value={lastSync ? new Date(lastSync).toLocaleTimeString("id-ID") : "—"} testID="stat-last-sync" />
          </View>
          <Button testID="sync-now-btn" label="Sinkronkan Sekarang" icon="cloud-upload" variant="secondary" loading={syncing} onPress={syncNow} style={styles.mt} />
        </Card>

        <SectionTitle>Izin & Daya</SectionTitle>
        <PermissionPanel />

        <SectionTitle>Ekspor / Impor Log</SectionTitle>
        <View style={styles.row}>
          {(["csv", "json", "kml"] as const).map((f) => (
            <Button key={f} compact testID={`export-${f}-btn`} label={f.toUpperCase()} icon="download" onPress={() => exportLog.mutate(f)} loading={exportLog.isPending && exportLog.variables === f} style={styles.flex1} />
          ))}
        </View>
        <Button compact testID="import-log-btn" label="Impor Log (CSV/JSON)" icon="file-upload" variant="secondary" loading={importLog.isPending} onPress={() => importLog.mutate()} />

        <SectionTitle right={<Text style={styles.count}>{queue.length} tertunda</Text>}>Buffer Offline</SectionTitle>
        {pending.length === 0 ? (
          <Card style={styles.empty} testID="queue-empty">
            <Image source={{ uri: EMPTY_IMG }} style={styles.emptyImg} contentFit="cover" />
            <Text style={styles.cardTitle}>Semua data telah disinkronkan.</Text>
          </Card>
        ) : (
          <View style={styles.list}>
            {pending.map((r, i) => (
              <Card key={r.client_id} accent={colorForMnc(r.mnc)} style={styles.qRow} testID={`queue-item-${i}`}>
                <View style={styles.flex1}>
                  <Text style={styles.qTitle} numberOfLines={1}>{operatorByMnc(r.mnc)?.short ?? r.mnc} · LAC {r.lac} · CID {r.cid}</Text>
                  <Text style={styles.qSub} numberOfLines={1}>{new Date(r.ts).toLocaleTimeString("id-ID")} · {r.lat.toFixed(5)}, {r.lng.toFixed(5)} · ±{fmt(r.gps_accuracy)} m</Text>
                </View>
                <Text style={[styles.qRsrp, { color: rsrpColor(r.rsrp, colors) }]}>{fmt(r.rsrp)}</Text>
              </Card>
            ))}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  header: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: c.divider, gap: 8 },
  title: { fontFamily: fonts.display, fontSize: 24, color: c.onSurface, letterSpacing: 2 },
  subtitle: { fontFamily: fonts.text, fontSize: 12, color: c.onSurfaceSecondary },
  content: { padding: 16, gap: 8 },
  flex1: { flex: 1, minWidth: 0 },
  row: { flexDirection: "row", gap: 8 },
  switchRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  cardTitle: { fontFamily: fonts.textSemi, fontSize: 14, color: c.onSurface },
  cardSub: { fontFamily: fonts.text, fontSize: 12, color: c.onSurfaceSecondary },
  note: { fontFamily: fonts.text, fontSize: 12, color: c.muted, marginTop: 8, lineHeight: 17 },
  warn: { fontFamily: fonts.textMed, fontSize: 12, color: c.warning, marginTop: 8, lineHeight: 17 },
  err: { fontFamily: fonts.textMed, fontSize: 13, color: c.onSurface },
  divider: { height: 1, backgroundColor: c.divider, marginVertical: 12 },
  kvRow: { flexDirection: "row", gap: 8 },
  mt: { marginTop: 12 },
  count: { fontFamily: fonts.displaySemi, fontSize: 13, color: c.onSurfaceSecondary },
  empty: { alignItems: "center", gap: 12, paddingVertical: 24 },
  emptyImg: { width: 96, height: 96, borderRadius: 8, opacity: 0.8 },
  list: { gap: 8 },
  qRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  qTitle: { fontFamily: fonts.textSemi, fontSize: 13, color: c.onSurface },
  qSub: { fontFamily: fonts.text, fontSize: 11, color: c.onSurfaceSecondary, marginTop: 2 },
  qRsrp: { fontFamily: fonts.display, fontSize: 22 },
}));
