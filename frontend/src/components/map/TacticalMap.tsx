import React, { useEffect, useRef, useState } from "react";
import { StyleSheet } from "react-native";
import { WebView } from "react-native-webview";

import { MAP_HTML, type MapCommand, type MapData } from "./mapHtml";

export default function TacticalMap({ data, command }: { data: MapData; command: MapCommand }) {
  const ref = useRef<WebView>(null);
  const [ready, setReady] = useState(false);
  const json = JSON.stringify(data);

  useEffect(() => {
    if (ready) ref.current?.injectJavaScript(`window.update && window.update(${json}); true;`);
  }, [json, ready]);

  useEffect(() => {
    if (ready && command) ref.current?.injectJavaScript(`window.command && window.command(${JSON.stringify(command)}); true;`);
  }, [command, ready]);

  return (
    <WebView
      ref={ref}
      testID="live-map"
      originWhitelist={["*"]}
      source={{ html: MAP_HTML }}
      style={styles.map}
      javaScriptEnabled
      domStorageEnabled
      onLoadEnd={() => setReady(true)}
      setSupportMultipleWindows={false}
    />
  );
}

const styles = StyleSheet.create({ map: { flex: 1, backgroundColor: "#050505" } });
