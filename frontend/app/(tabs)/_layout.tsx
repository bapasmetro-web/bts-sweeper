import { Redirect, Tabs } from "expo-router";
import { NativeTabs } from "expo-router/unstable-native-tabs";
import { ActivityIndicator, Platform, View } from "react-native";

import { Icon } from "@/src/components/ui";
import { usesNativeTabs } from "@/src/navigation";
import { useRf } from "@/src/state/rf";
import { fonts, useTheme } from "@/src/theme";

export default function TabsLayout() {
  const { ready, device } = useRf();
  const { colors } = useTheme();

  if (!ready) {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: colors.surface }}>
        <ActivityIndicator color={colors.brandPrimary} />
      </View>
    );
  }
  if (!device) return <Redirect href="/setup" />;

  if (usesNativeTabs) {
    return (
      <NativeTabs tintColor={colors.brandPrimary}>
        <NativeTabs.Trigger name="index">
          <NativeTabs.Trigger.Icon sf="antenna.radiowaves.left.and.right" />
          <NativeTabs.Trigger.Label>Sinyal</NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="map">
          <NativeTabs.Trigger.Icon sf="map.fill" />
          <NativeTabs.Trigger.Label>Peta</NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="target">
          <NativeTabs.Trigger.Icon sf="scope" />
          <NativeTabs.Trigger.Label>BTS</NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="log">
          <NativeTabs.Trigger.Icon sf="arrow.triangle.2.circlepath" />
          <NativeTabs.Trigger.Label>Log</NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>
      </NativeTabs>
    );
  }

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarHideOnKeyboard: true,
        tabBarActiveTintColor: colors.brandPrimary,
        tabBarInactiveTintColor: colors.muted,
        tabBarStyle: {
          backgroundColor: colors.surfaceSecondary,
          borderTopColor: colors.border,
          ...(Platform.OS === "web" ? { height: 64 } : {}),
        },
        tabBarItemStyle: { alignSelf: "center" },
        tabBarLabelStyle: { fontFamily: fonts.display, fontSize: 12, letterSpacing: 1 },
      }}
    >
      <Tabs.Screen name="index" options={{ title: "Sinyal", tabBarButtonTestID: "tab-signal", tabBarIcon: ({ color }) => <Icon name="signal-cellular-3" color={color} size={22} /> }} />
      <Tabs.Screen name="map" options={{ title: "Peta", tabBarButtonTestID: "tab-map", tabBarIcon: ({ color }) => <Icon name="map-marker-radius" color={color} size={22} /> }} />
      <Tabs.Screen name="target" options={{ title: "BTS", tabBarButtonTestID: "tab-target", tabBarIcon: ({ color }) => <Icon name="radio-tower" color={color} size={22} /> }} />
      <Tabs.Screen name="log" options={{ title: "Log", tabBarButtonTestID: "tab-log", tabBarIcon: ({ color }) => <Icon name="database-sync" color={color} size={22} /> }} />
    </Tabs>
  );
}
