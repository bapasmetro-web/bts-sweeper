import React, { createContext, useCallback, useContext, useRef, useState } from "react";
import { Text, View } from "react-native";
import Animated, { FadeInUp, FadeOutUp } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { fonts, makeStyles, useTheme } from "@/src/theme";
import MaterialDesignIcons from "@react-native-vector-icons/material-design-icons";

type ToastKind = "success" | "error" | "info";
type ToastMsg = { id: number; text: string; kind: ToastKind };

const ToastCtx = createContext<(text: string, kind?: ToastKind) => void>(() => undefined);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [msg, setMsg] = useState<ToastMsg | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const insets = useSafeAreaInsets();
  const styles = useStyles();
  const { colors } = useTheme();

  const show = useCallback((text: string, kind: ToastKind = "info") => {
    if (timer.current) clearTimeout(timer.current);
    setMsg({ id: Date.now(), text, kind });
    timer.current = setTimeout(() => setMsg(null), 3200);
  }, []);

  const tint = msg?.kind === "success" ? colors.success : msg?.kind === "error" ? colors.error : colors.info;
  const icon = msg?.kind === "success" ? "check-circle" : msg?.kind === "error" ? "alert-octagon" : "information";

  return (
    <ToastCtx.Provider value={show}>
      {children}
      {msg ? (
        <View pointerEvents="none" style={[styles.wrap, { top: insets.top + 8 }]}>
          <Animated.View key={msg.id} entering={FadeInUp} exiting={FadeOutUp} style={[styles.toast, { borderColor: tint }]} testID="toast-message">
            <MaterialDesignIcons name={icon} size={18} color={tint} />
            <Text style={styles.text}>{msg.text}</Text>
          </Animated.View>
        </View>
      ) : null}
    </ToastCtx.Provider>
  );
}

export const useToast = () => useContext(ToastCtx);

const useStyles = makeStyles((c) => ({
  wrap: { position: "absolute", left: 16, right: 16, alignItems: "center" },
  toast: {
    flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: c.surfaceTertiary,
    borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 12, maxWidth: 480, width: "100%",
  },
  text: { color: c.onSurface, fontFamily: fonts.textMed, fontSize: 14, flex: 1 },
}));
