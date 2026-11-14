// Web preview: same Leaflet document rendered in an iframe (react-native-webview has no web support).
import React, { useEffect, useRef, useState } from "react";
import { View, StyleSheet } from "react-native";

import { MAP_HTML, type MapCommand, type MapData } from "./mapHtml";

type MapWindow = Window & { update?: (d: MapData) => void; command?: (c: MapCommand) => void };

export default function TacticalMap({ data, command }: { data: MapData; command: MapCommand }) {
  const ref = useRef<{ contentWindow: MapWindow | null } | null>(null);
  const [ready, setReady] = useState(false);
  const json = JSON.stringify(data);

  useEffect(() => {
    if (ready) ref.current?.contentWindow?.update?.(JSON.parse(json));
  }, [json, ready]);

  useEffect(() => {
    if (ready && command) ref.current?.contentWindow?.command?.(command);
  }, [command, ready]);

  return (
    <View style={styles.map} testID="live-map">
      {React.createElement("iframe", {
        ref,
        srcDoc: MAP_HTML,
        onLoad: () => setTimeout(() => setReady(true), 300),
        style: { border: "none", width: "100%", height: "100%", background: "#050505" },
      })}
    </View>
  );
}

const styles = StyleSheet.create({ map: { flex: 1, backgroundColor: "#050505" } });
