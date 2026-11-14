import React from "react";
import { Linking, Platform, Text, View } from "react-native";

import { requestBatteryExemption } from "@/src/lib/tracking";
import { useRf, type Perm } from "@/src/state/rf";
import { fonts, makeStyles, useTheme } from "@/src/theme";

import { Button, Card, Icon, type IconName } from "./ui";

function Row({ icon, title, desc, perm, onRequest, testID }: { icon: IconName; title: string; desc: string; perm: Perm; onRequest: () => void; testID: string }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const granted = perm?.status === "granted";
  const blocked = perm?.status === "denied" && !perm.canAskAgain;
  const label = granted ? "Aktif" : blocked ? "Buka Pengaturan" : perm?.status === "denied" ? "Coba Lagi" : "Izinkan";
  return (
    <View style={styles.row}>
      <Icon name={icon} size={22} color={granted ? colors.success : colors.warning} />
      <View style={styles.rowText}>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.desc}>{desc}</Text>
      </View>
      {granted ? (
        <Icon name="check-decagram" size={22} color={colors.success} />
      ) : (
        <Button compact testID={testID} label={label} variant={blocked ? "ghost" : "secondary"} onPress={blocked ? () => Linking.openSettings() : onRequest} />
      )}
    </View>
  );
}

export function PermissionPanel() {
  const styles = useStyles();
  const { colors } = useTheme();
  const { fgPerm, bgPerm, requestFg, requestBg } = useRf();
  const native = Platform.OS !== "web";
  return (
    <Card testID="permission-panel">
      <Row
        testID="perm-location-btn"
        icon="crosshairs-gps"
        title="Lokasi presisi"
        desc="Membaca koordinat GPS & sel radio di sekitar Anda."
        perm={fgPerm}
        onRequest={requestFg}
      />
      {native ? (
        <>
          <View style={styles.divider} />
          <Row
            testID="perm-background-btn"
            icon="map-marker-path"
            title="Lokasi sepanjang waktu"
            desc={'Pilih "Izinkan sepanjang waktu" agar pelacakan tetap jalan saat layar mati.'}
            perm={bgPerm}
            onRequest={async () => {
              if (fgPerm?.status !== "granted") {
                const p = await requestFg();
                if (p?.status !== "granted") return;
              }
              requestBg();
            }}
          />
        </>
      ) : null}
      {Platform.OS === "android" ? (
        <>
          <View style={styles.divider} />
          <View style={styles.row}>
            <Icon name="battery-sync" size={22} color={colors.brandSecondary} />
            <View style={styles.rowText}>
              <Text style={styles.title}>Optimasi baterai (Doze)</Text>
              <Text style={styles.desc}>Kecualikan aplikasi agar sistem tidak menghentikan layanan.</Text>
            </View>
            <Button compact testID="perm-battery-btn" label="Atur" variant="secondary" onPress={requestBatteryExemption} />
          </View>
        </>
      ) : null}
    </Card>
  );
}

const useStyles = makeStyles((c) => ({
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 8 },
  rowText: { flex: 1 },
  title: { fontFamily: fonts.textSemi, fontSize: 14, color: c.onSurface },
  desc: { fontFamily: fonts.text, fontSize: 12, color: c.onSurfaceSecondary, marginTop: 2 },
  divider: { height: 1, backgroundColor: c.divider, marginVertical: 4 },
}));
