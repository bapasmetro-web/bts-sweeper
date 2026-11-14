import { useRouter } from "expo-router";
import React, { useState } from "react";
import { Text, TextInput, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { PermissionPanel } from "@/src/components/PermissionPanel";
import { useToast } from "@/src/components/Toast";
import { Button, Card, Icon } from "@/src/components/ui";
import { useRf } from "@/src/state/rf";
import { fonts, makeStyles, useTheme } from "@/src/theme";

export default function Setup() {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const toast = useToast();
  const { device, register, setTracking } = useRf();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

  const onRegister = async () => {
    if (!name.trim()) return;
    setBusy(true);
    try {
      await register(name.trim());
      toast("Unit terdaftar", "success");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Registrasi gagal", "error");
    } finally {
      setBusy(false);
    }
  };

  const start = async () => {
    await setTracking(true);
    router.replace("/");
  };

  return (
    <KeyboardAwareScrollView
      style={styles.root}
      contentContainerStyle={[styles.content, { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24 }]}
      bottomOffset={24}
      keyboardShouldPersistTaps="handled"
    >
      <View style={styles.logoRow}>
        <View style={styles.logo}><Icon name="radar" size={28} color={colors.brandPrimary} /></View>
        <View>
          <Text style={styles.brand}>RF SWEEPER</Text>
          <Text style={styles.sub}>Telemetri · Pelacakan Lapangan · Sektor BTS</Text>
        </View>
      </View>

      {!device ? (
        <>
          <Text style={styles.h1}>Daftarkan unit lapangan</Text>
          <Text style={styles.p}>Nama unit akan terlihat oleh seluruh tim pada peta live beserta posisi, kecepatan, dan baterai.</Text>
          <Text style={styles.label}>Nama unit / callsign</Text>
          <TextInput
            testID="setup-name-input"
            value={name}
            onChangeText={setName}
            placeholder="contoh: Unit Alpha-1"
            placeholderTextColor={colors.muted}
            style={styles.input}
            maxLength={40}
            returnKeyType="done"
            onSubmitEditing={onRegister}
          />
          <Button testID="setup-register-btn" label="Daftarkan Unit" icon="account-plus" onPress={onRegister} loading={busy} disabled={!name.trim()} style={styles.mt} />
        </>
      ) : (
        <>
          <Text style={styles.h1}>Izin pelacakan</Text>
          <Text style={styles.p}>Pelacakan berjalan terus-menerus melalui layanan latar depan dengan notifikasi tetap. Tidak ada mode privasi: data lokasi dibagikan ke tim.</Text>
          <PermissionPanel />
          <Card style={styles.mt}>
            <Text style={styles.note}>Unit: <Text style={styles.noteStrong}>{device.name}</Text></Text>
          </Card>
          <Button testID="setup-start-btn" label="Mulai Pelacakan" icon="play" onPress={start} style={styles.mt} />
          <Button testID="setup-skip-btn" label="Nanti Saja" variant="ghost" onPress={() => router.replace("/")} style={styles.mtSm} />
        </>
      )}
    </KeyboardAwareScrollView>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  content: { paddingHorizontal: 16 },
  logoRow: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 32 },
  logo: { width: 52, height: 52, borderRadius: 8, borderWidth: 1, borderColor: c.brandPrimary, backgroundColor: c.brandTertiary, alignItems: "center", justifyContent: "center" },
  brand: { fontFamily: fonts.display, fontSize: 28, color: c.onSurface, letterSpacing: 3 },
  sub: { fontFamily: fonts.text, fontSize: 12, color: c.onSurfaceSecondary },
  h1: { fontFamily: fonts.display, fontSize: 24, color: c.onSurface, marginBottom: 8 },
  p: { fontFamily: fonts.text, fontSize: 14, color: c.onSurfaceSecondary, marginBottom: 16, lineHeight: 20 },
  label: { fontFamily: fonts.textMed, fontSize: 12, color: c.muted, marginBottom: 6, textTransform: "uppercase", letterSpacing: 1 },
  input: { height: 48, borderWidth: 1, borderColor: c.border, borderRadius: 8, backgroundColor: c.surfaceSecondary, color: c.onSurface, paddingHorizontal: 12, fontFamily: fonts.textMed, fontSize: 16 },
  mt: { marginTop: 16 },
  mtSm: { marginTop: 8 },
  note: { fontFamily: fonts.text, color: c.onSurfaceSecondary, fontSize: 13 },
  noteStrong: { fontFamily: fonts.textSemi, color: c.brandPrimary },
}));
