import { BottomTabBarHeightContext } from "expo-router/tabs";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as DocumentPicker from "expo-document-picker";
import { useRouter } from "expo-router";
import React, { useContext, useState } from "react";
import { ActivityIndicator, Text, TextInput, View } from "react-native";
import { KeyboardAwareScrollView, KeyboardStickyView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useToast } from "@/src/components/Toast";
import { Button, Card, Chip, Icon, KV, OperatorBadge, SectionTitle } from "@/src/components/ui";
import { usesNativeTabs } from "@/src/navigation";
import { API, apiJson, type Tower } from "@/src/lib/api";
import { clampBeamwidth, estimateRangeFromRsrp } from "@/src/lib/geo";
import { OPERATORS, colorForMnc, operatorByMnc } from "@/src/lib/operators";
import { useRf } from "@/src/state/rf";
import { fonts, makeStyles, useTheme } from "@/src/theme";
import { uploadForm } from "@/src/utils/upload";

type Form = { mcc: string; mnc: string; lac: string; cid: string; rsrp: string; lat: string; lng: string; radius: string };
type SearchResult = { exact: Tower[]; nearby: Tower[] };

function Field({ label, value, onChange, testID, placeholder, decimal }: { label: string; value: string; onChange: (v: string) => void; testID: string; placeholder?: string; decimal?: boolean }) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        testID={testID}
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={colors.muted}
        keyboardType={decimal ? "numbers-and-punctuation" : "number-pad"}
        style={styles.input}
      />
    </View>
  );
}

function TowerCard({ t, onLock, index, prefix }: { t: Tower; onLock: () => void; index: number; prefix: string }) {
  const styles = useStyles();
  return (
    <Card accent={colorForMnc(t.mnc)} testID={`${prefix}-tower-${index}`}>
      <View style={styles.towerHead}>
        <OperatorBadge mnc={t.mnc} size={36} />
        <View style={styles.flex1}>
          <Text style={styles.towerTitle} numberOfLines={1}>{t.label || `CID ${t.cid}`}</Text>
          <Text style={styles.towerSub} numberOfLines={1}>{operatorByMnc(t.mnc)?.name ?? `MNC ${t.mnc}`} · {t.desc}</Text>
        </View>
        {t.distance_km != null ? <Text style={styles.dist}>{t.distance_km.toFixed(2)} km</Text> : null}
      </View>
      <View style={styles.kvRow}>
        <KV label="LAC" value={String(t.lac)} />
        <KV label="CID" value={String(t.cid)} />
        <KV label="Azimuth" value={`${t.azimuth ?? "—"}°`} />
        <KV label="HBW" value={`${t.hbw ?? "—"}°`} />
      </View>
      <Text style={styles.coords}>{t.lat.toFixed(5)}, {t.lng.toFixed(5)}</Text>
      <Button compact testID={`${prefix}-lock-btn-${index}`} label="Kunci Target" icon="crosshairs" onPress={onLock} style={styles.mtSm} />
    </Card>
  );
}

export default function TargetSearch() {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const toast = useToast();
  const qc = useQueryClient();
  const tabBarHeight = useContext(BottomTabBarHeightContext) ?? 64 + insets.bottom;
  const bottomChrome = usesNativeTabs ? insets.bottom : 0;
  const { snapshot, fix, setTarget, token } = useRf();
  const [form, setForm] = useState<Form>({ mcc: "510", mnc: "", lac: "", cid: "", rsrp: "", lat: "", lng: "", radius: "5" });
  const set = (k: keyof Form) => (v: string) => setForm((f) => ({ ...f, [k]: v.replace(",", ".") }));

  const stats = useQuery({ queryKey: ["tower-stats"], queryFn: () => apiJson<{ total: number }>("/towers/stats") });

  const search = useMutation({
    mutationFn: () => {
      const p = new URLSearchParams();
      p.set("mcc", form.mcc || "510");
      (["mnc", "lac", "cid", "lat", "lng"] as const).forEach((k) => { if (form[k].trim()) p.set(k, form[k].trim()); });
      if (form.radius.trim()) p.set("radius_km", form.radius.trim());
      return apiJson<SearchResult>(`/towers/search?${p.toString()}`);
    },
  });

  const importClf = useMutation({
    mutationFn: async () => {
      const res = await DocumentPicker.getDocumentAsync({ type: "*/*", copyToCacheDirectory: true });
      if (res.canceled) return null;
      const a = res.assets[0];
      const r = await uploadForm(`${API}/towers/import`, {
        files: { file: { uri: a.uri, name: a.name, mimeType: a.mimeType ?? "text/plain" } },
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return (await r.json()) as { parsed: number; upserted: number };
    },
    onSuccess: (r) => {
      if (!r) return;
      toast(`CLF diimpor: ${r.parsed} sel`, "success");
      qc.invalidateQueries({ queryKey: ["tower-stats"] });
    },
    onError: () => toast("Impor CLF gagal", "error"),
  });

  const fillServing = () => {
    const s = snapshot?.serving;
    if (!s) return toast("Belum ada sel aktif", "error");
    setForm((f) => ({ ...f, mcc: String(s.mcc ?? 510), mnc: String(s.mnc ?? ""), lac: String(s.lac ?? ""), cid: String(s.cid ?? ""), rsrp: s.rsrp != null ? String(Math.round(s.rsrp)) : "" }));
  };
  const fillGps = () => {
    if (!fix) return toast("GPS belum tersedia", "error");
    setForm((f) => ({ ...f, lat: fix.lat.toFixed(6), lng: fix.lng.toFixed(6) }));
  };

  const lock = (t: Tower) => {
    const rsrp = form.rsrp.trim() ? parseFloat(form.rsrp) : snapshot?.serving?.rsrp ?? null;
    setTarget({ ...t, beamwidth: clampBeamwidth(t.hbw), range_m: estimateRangeFromRsrp(rsrp) });
    toast(`Target dikunci: CID ${t.cid}`, "success");
    router.push("/map");
  };

  const canSearch = !!(form.cid.trim() || form.lac.trim() || (form.lat.trim() && form.lng.trim()));
  const r = search.data;
  const empty = r && r.exact.length === 0 && r.nearby.length === 0;

  return (
    <View style={styles.root}>
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <View style={styles.flex1}>
          <Text style={styles.title}>CARI BTS</Text>
          <Text style={styles.subtitle} testID="tower-db-count">Database CLF: {stats.data?.total ?? "…"} sel</Text>
        </View>
        <Button compact variant="ghost" testID="import-clf-btn" label="Impor CLF" icon="file-import" loading={importClf.isPending} onPress={() => importClf.mutate()} />
      </View>

      <KeyboardAwareScrollView
        bottomOffset={88}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.content, { paddingBottom: 96 + bottomChrome }]}
      >
        <View style={styles.row}>
          <Button compact variant="secondary" testID="fill-serving-btn" label="Sel Aktif" icon="signal" onPress={fillServing} style={styles.flex1} />
          <Button compact variant="secondary" testID="fill-gps-btn" label="Koordinat GPS" icon="crosshairs-gps" onPress={fillGps} style={styles.flex1} />
        </View>

        <Text style={[styles.label, styles.mt]}>Operator (MNC)</Text>
        <View style={styles.opWrap}>
          {OPERATORS.map((o) => (
            <Chip key={o.key} testID={`target-op-${o.key}`} label={o.name.split(" ")[0]} color={o.color} active={o.mncs.includes(parseInt(form.mnc, 10))} onPress={() => set("mnc")(String(o.mncs[0]))} />
          ))}
        </View>

        <View style={styles.row}>
          <Field label="MCC" value={form.mcc} onChange={set("mcc")} testID="input-mcc" />
          <Field label="MNC" value={form.mnc} onChange={set("mnc")} testID="input-mnc" placeholder="10" />
        </View>
        <View style={styles.row}>
          <Field label="LAC / TAC" value={form.lac} onChange={set("lac")} testID="input-lac" placeholder="10201" />
          <Field label="CID" value={form.cid} onChange={set("cid")} testID="input-cid" placeholder="51201" />
        </View>
        <View style={styles.row}>
          <Field label="Estimasi RSRP (dBm)" value={form.rsrp} onChange={set("rsrp")} testID="input-rsrp" placeholder="-95" decimal />
          <Field label="Radius (km)" value={form.radius} onChange={set("radius")} testID="input-radius" decimal />
        </View>
        <View style={styles.row}>
          <Field label="Lintang" value={form.lat} onChange={set("lat")} testID="input-lat" placeholder="-6.1754" decimal />
          <Field label="Bujur" value={form.lng} onChange={set("lng")} testID="input-lng" placeholder="106.8272" decimal />
        </View>

        {search.isPending ? (
          <View style={styles.state}><ActivityIndicator color={colors.brandPrimary} /><Text style={styles.stateText}>Mencari di database lokal…</Text></View>
        ) : search.isError ? (
          <Card style={styles.state} testID="search-error"><Text style={styles.stateText}>{search.error?.message === "HTTP 422" ? "Input tidak valid — radius maksimal 50 km." : "Gagal menghubungi server. Coba lagi."}</Text></Card>
        ) : empty ? (
          <Card style={styles.state} testID="search-not-found">
            <Icon name="radio-tower" size={28} color={colors.error} />
            <Text style={styles.stateText}>Tower tidak ditemukan di database CLF.</Text>
          </Card>
        ) : r ? (
          <>
            {r.exact.length ? (
              <>
                <SectionTitle>{`Cocok LAC/CID (${r.exact.length})`}</SectionTitle>
                <View style={styles.list}>{r.exact.map((t, i) => <TowerCard key={`e${t.mnc}-${t.lac}-${t.cid}`} t={t} index={i} prefix="exact" onLock={() => lock(t)} />)}</View>
              </>
            ) : null}
            {r.nearby.length ? (
              <>
                <SectionTitle>{`Terdekat dari koordinat (${r.nearby.length})`}</SectionTitle>
                <View style={styles.list}>{r.nearby.map((t, i) => <TowerCard key={`n${t.mnc}-${t.lac}-${t.cid}`} t={t} index={i} prefix="nearby" onLock={() => lock(t)} />)}</View>
              </>
            ) : null}
          </>
        ) : (
          <Card style={styles.state}>
            <Icon name="map-search-outline" size={28} color={colors.muted} />
            <Text style={styles.stateText}>Masukkan LAC, CID dan/atau koordinat untuk mencocokkan menara dari database CLF v4.</Text>
          </Card>
        )}
      </KeyboardAwareScrollView>

      <KeyboardStickyView offset={{ closed: 0, opened: usesNativeTabs ? insets.bottom : tabBarHeight }} style={[styles.sticky, { paddingBottom: bottomChrome + 12 }]}>
        <Button testID="search-target-btn" label="Cari Target" icon="magnify" disabled={!canSearch} loading={search.isPending} onPress={() => search.mutate()} />
      </KeyboardStickyView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  header: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: c.divider, gap: 8 },
  title: { fontFamily: fonts.display, fontSize: 24, color: c.onSurface, letterSpacing: 2 },
  subtitle: { fontFamily: fonts.text, fontSize: 12, color: c.onSurfaceSecondary },
  content: { padding: 16, gap: 12 },
  row: { flexDirection: "row", gap: 8 },
  flex1: { flex: 1, minWidth: 0 },
  opWrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  field: { flex: 1, minWidth: 0 },
  label: { fontFamily: fonts.textMed, fontSize: 11, color: c.muted, marginBottom: 6, textTransform: "uppercase", letterSpacing: 1 },
  input: { height: 48, borderWidth: 1, borderColor: c.border, borderRadius: 8, backgroundColor: c.surfaceSecondary, color: c.onSurface, paddingHorizontal: 12, fontFamily: fonts.displaySemi, fontSize: 18 },
  mt: { marginTop: 4, marginBottom: 0 },
  mtSm: { marginTop: 12 },
  state: { alignItems: "center", gap: 8, paddingVertical: 24 },
  stateText: { fontFamily: fonts.text, fontSize: 13, color: c.onSurfaceSecondary, textAlign: "center" },
  list: { gap: 8 },
  towerHead: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 12 },
  towerTitle: { fontFamily: fonts.display, fontSize: 18, color: c.onSurface },
  towerSub: { fontFamily: fonts.text, fontSize: 12, color: c.onSurfaceSecondary },
  dist: { fontFamily: fonts.display, fontSize: 16, color: c.brandSecondary },
  kvRow: { flexDirection: "row", gap: 8 },
  coords: { fontFamily: fonts.displaySemi, fontSize: 13, color: c.muted, marginTop: 8 },
  sticky: { position: "absolute", left: 0, right: 0, bottom: 0, paddingHorizontal: 16, paddingTop: 12, backgroundColor: c.surface, borderTopWidth: 1, borderTopColor: c.divider },
}));
