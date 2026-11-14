// Continuous background tracking: expo-location runs a persistent Android Foreground
// Service with a sticky notification; each fix reads the cell radio and buffers stable data.
import Constants from "expo-constants";
import * as IntentLauncher from "expo-intent-launcher";
import * as Location from "expo-location";
import * as TaskManager from "expo-task-manager";
import * as Battery from "expo-battery";
import { AppState, Linking, Platform } from "react-native";

import { storage } from "@/src/utils/storage";

import { API, loadDevice } from "./api";
import { enqueue, syncQueue } from "./buffer";
import { buildRecord, isStableTelemetry, nativeAvailable, readNative, simulateSnapshot, type Fix } from "./telemetry";

export const BG_TASK = "rf-background-location";
export const SETTINGS_KEY = "rf_settings";

export type Settings = { operator: string; simulate: boolean };

export async function loadSettings(): Promise<Settings> {
  const raw = await storage.getItem<string | null>(SETTINGS_KEY, null);
  const def: Settings = { operator: "auto", simulate: !nativeAvailable };
  if (!raw) return def;
  try {
    return { ...def, ...(JSON.parse(raw) as Partial<Settings>) };
  } catch {
    return def;
  }
}

async function handleBackgroundFix(loc: Location.LocationObject) {
  const session = await loadDevice();
  if (!session) return;
  const settings = await loadSettings();
  const snap = (!settings.simulate && (await readNative().catch(() => null))) || simulateSnapshot(null);
  const fix: Fix = {
    lat: loc.coords.latitude,
    lng: loc.coords.longitude,
    accuracy: loc.coords.accuracy ?? 999,
    speed: loc.coords.speed,
    heading: loc.coords.heading,
    ts: loc.timestamp,
    simulated: false,
  };
  const level = await Battery.getBatteryLevelAsync().catch(() => -1);
  const battery = level >= 0 ? Math.round(level * 100) : null;
  const rec = buildRecord(fix, snap, battery);
  if (rec && isStableTelemetry(rec)) await enqueue(rec);
  try {
    await fetch(`${API}/location`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.token}` },
      body: JSON.stringify({ lat: fix.lat, lng: fix.lng, accuracy: fix.accuracy, speed: fix.speed, heading: fix.heading, battery, mnc: snap.serving?.mnc ?? null, rsrp: snap.serving?.rsrp ?? null }),
    });
    await syncQueue(session.token);
  } catch {
    // blank spot: records remain in the offline buffer
  }
}

if (Platform.OS !== "web") {
  TaskManager.defineTask<{ locations: Location.LocationObject[] }>(BG_TASK, async ({ data, error }) => {
    if (error || !data?.locations?.length) return;
    // While the app is on screen the foreground loop samples; avoid double logging.
    if (AppState.currentState === "active") return;
    await handleBackgroundFix(data.locations[data.locations.length - 1]);
  });
}

/** Starts the persistent foreground service. Returns the mode that actually runs. */
export async function startBackgroundTracking(): Promise<"background" | "foreground"> {
  if (Platform.OS === "web") return "foreground";
  try {
    const bg = await Location.getBackgroundPermissionsAsync();
    if (!bg.granted) return "foreground";
    if (!(await TaskManager.isAvailableAsync())) return "foreground";
    if (await Location.hasStartedLocationUpdatesAsync(BG_TASK)) return "background";
    await Location.startLocationUpdatesAsync(BG_TASK, {
      accuracy: Location.Accuracy.BestForNavigation,
      timeInterval: 5000,
      distanceInterval: 0,
      pausesUpdatesAutomatically: false,
      showsBackgroundLocationIndicator: true,
      activityType: Location.ActivityType.OtherNavigation,
      foregroundService: {
        notificationTitle: "RF Sweeper aktif",
        notificationBody: "Pelacakan lokasi & telemetri sinyal berjalan",
        notificationColor: "#39FF14",
        killServiceOnDestroy: false,
      },
    });
    return "background";
  } catch {
    // e.g. Expo Go on Android does not ship the background location service
    return "foreground";
  }
}

export async function stopBackgroundTracking() {
  if (Platform.OS === "web") return;
  try {
    if (await Location.hasStartedLocationUpdatesAsync(BG_TASK)) await Location.stopLocationUpdatesAsync(BG_TASK);
  } catch {
    // not running
  }
}

/** Opens the Doze / battery optimization exemption dialog (Android). */
export async function requestBatteryExemption() {
  if (Platform.OS !== "android") return Linking.openSettings();
  const pkg = Constants.expoConfig?.android?.package;
  try {
    await IntentLauncher.startActivityAsync(IntentLauncher.ActivityAction.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, { data: `package:${pkg}` });
  } catch {
    await IntentLauncher.startActivityAsync(IntentLauncher.ActivityAction.IGNORE_BATTERY_OPTIMIZATION_SETTINGS).catch(() => Linking.openSettings());
  }
}
