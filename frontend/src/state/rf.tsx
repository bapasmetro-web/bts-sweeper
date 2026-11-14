import * as Battery from "expo-battery";
import * as Location from "expo-location";
import * as Network from "expo-network";
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Platform } from "react-native";

import { storage } from "@/src/utils/storage";

import { API, loadDevice, registerDevice, type Device, type Tower } from "@/src/lib/api";
import { enqueue, loadQueue, syncQueue } from "@/src/lib/buffer";
import { operatorByKey } from "@/src/lib/operators";
import {
  buildRecord, checkStable, nativeAvailable, readNative, rejectReason, simulateFix, simulateSnapshot,
  type Fix, type Snapshot, type TelemetryRecord,
} from "@/src/lib/telemetry";
import {
  SETTINGS_KEY, loadSettings, startBackgroundTracking, stopBackgroundTracking, type Settings,
} from "@/src/lib/tracking";

export type Target = Tower & { beamwidth: number; range_m: number };
export type Perm = { status: Location.PermissionStatus; canAskAgain: boolean } | null;
export type TrackingMode = "off" | "foreground" | "background";

type Stats = { passed: number; rejected: number; lastReason: string | null };

type RfState = {
  ready: boolean;
  device: Device | null;
  token: string | null;
  register: (name: string) => Promise<void>;
  settings: Settings;
  updateSettings: (s: Partial<Settings>) => void;
  snapshot: Snapshot | null;
  snapError: string | null;
  fix: Fix | null;
  battery: number | null;
  tracking: boolean;
  trackingMode: TrackingMode;
  setTracking: (on: boolean) => Promise<void>;
  stats: Stats;
  queue: TelemetryRecord[];
  online: boolean;
  syncing: boolean;
  lastSync: number | null;
  syncError: string | null;
  syncNow: () => Promise<void>;
  target: Target | null;
  setTarget: (t: Target | null) => void;
  fgPerm: Perm;
  bgPerm: Perm;
  requestFg: () => Promise<Perm>;
  requestBg: () => Promise<Perm>;
  refreshPerms: () => Promise<void>;
};

const Ctx = createContext<RfState | null>(null);

const TRACKING_KEY = "rf_tracking";
const TARGET_KEY = "rf_target";

const toPerm = (p: Location.PermissionResponse): Perm => ({ status: p.status, canAskAgain: p.canAskAgain });

export function RfProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [device, setDevice] = useState<Device | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [settings, setSettings] = useState<Settings>({ operator: "auto", simulate: !nativeAvailable });
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [snapError, setSnapError] = useState<string | null>(null);
  const [realFix, setRealFix] = useState<Fix | null>(null);
  const [simFix, setSimFix] = useState<Fix | null>(null);
  const [battery, setBattery] = useState<number | null>(null);
  const [tracking, setTrackingState] = useState(false);
  const [trackingMode, setTrackingMode] = useState<TrackingMode>("off");
  const [stats, setStats] = useState<Stats>({ passed: 0, rejected: 0, lastReason: null });
  const [queue, setQueue] = useState<TelemetryRecord[]>([]);
  const [online, setOnline] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [lastSync, setLastSync] = useState<number | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [target, setTargetState] = useState<Target | null>(null);
  const [fgPerm, setFgPerm] = useState<Perm>(null);
  const [bgPerm, setBgPerm] = useState<Perm>(null);

  const useSim = settings.simulate || !nativeAvailable;
  const fix = useMemo(() => {
    if (realFix && Date.now() - realFix.ts < 20000) return realFix;
    return useSim ? simFix : realFix;
  }, [realFix, simFix, useSim]);

  // latest values for interval loops
  const live = useRef({ fix, snapshot, battery, token });
  live.current = { fix, snapshot, battery, token };

  const refreshPerms = useCallback(async () => {
    try {
      setFgPerm(toPerm(await Location.getForegroundPermissionsAsync()));
      if (Platform.OS !== "web") setBgPerm(toPerm(await Location.getBackgroundPermissionsAsync()));
    } catch {
      // permissions API unavailable (web without geolocation)
    }
  }, []);

  // ---------------------------------------------------------------- boot
  useEffect(() => {
    (async () => {
      const session = await loadDevice();
      if (session) {
        setDevice(session.device);
        setToken(session.token);
      }
      setSettings(await loadSettings());
      const t = await storage.getItem<string | null>(TARGET_KEY, null);
      if (t) {
        try { setTargetState(JSON.parse(t) as Target); } catch { /* ignore */ }
      }
      setQueue(await loadQueue());
      await refreshPerms();
      const wasTracking = await storage.getItem<boolean>(TRACKING_KEY, false);
      if (session && wasTracking) {
        setTrackingState(true);
        setTrackingMode(await startBackgroundTracking());
      }
      setReady(true);
    })();
  }, [refreshPerms]);

  // ---------------------------------------------------------------- radio reader (3 s)
  useEffect(() => {
    let alive = true;
    const prefMnc = operatorByKey(settings.operator)?.mncs[0] ?? null;
    const tick = async () => {
      if (useSim) {
        setSnapshot(simulateSnapshot(prefMnc));
        setSnapError(null);
        if (settings.simulate) setSimFix(simulateFix());
        return;
      }
      try {
        const s = await readNative();
        if (alive && s) { setSnapshot(s); setSnapError(null); }
      } catch (e) {
        if (alive) setSnapError(e instanceof Error ? e.message : "Akses Telemetri Gagal");
      }
    };
    tick();
    const id = setInterval(tick, 3000);
    return () => { alive = false; clearInterval(id); };
  }, [useSim, settings.operator, settings.simulate]);

  // ---------------------------------------------------------------- GPS watch
  useEffect(() => {
    if (fgPerm?.status !== "granted") return;
    let sub: Location.LocationSubscription | null = null;
    let cancelled = false;
    Location.watchPositionAsync(
      { accuracy: Location.Accuracy.BestForNavigation, timeInterval: 3000, distanceInterval: 0 },
      (loc) => setRealFix({
        lat: loc.coords.latitude, lng: loc.coords.longitude, accuracy: loc.coords.accuracy ?? 999,
        speed: loc.coords.speed != null && loc.coords.speed >= 0 ? loc.coords.speed : null,
        heading: loc.coords.heading != null && loc.coords.heading >= 0 ? loc.coords.heading : null,
        ts: Date.now(), simulated: false,
      }),
    ).then((s) => { if (cancelled) s.remove(); else sub = s; }).catch(() => undefined);
    return () => { cancelled = true; sub?.remove(); };
  }, [fgPerm?.status]);

  // ---------------------------------------------------------------- battery
  useEffect(() => {
    const read = () => Battery.getBatteryLevelAsync()
      .then((l) => setBattery(l >= 0 ? Math.round(l * 100) : null))
      .catch(() => setBattery(null));
    read();
    const id = setInterval(read, 30000);
    return () => clearInterval(id);
  }, []);

  // ---------------------------------------------------------------- sync
  const syncNow = useCallback(async () => {
    const tk = live.current.token;
    if (!tk) return;
    try {
      const net = await Network.getNetworkStateAsync();
      if (net.isConnected === false || net.isInternetReachable === false) {
        setOnline(false);
        return;
      }
    } catch { /* assume online */ }
    setSyncing(true);
    try {
      await syncQueue(tk);
      setOnline(true);
      setSyncError(null);
      setLastSync(Date.now());
    } catch (e) {
      setOnline(false);
      setSyncError(e instanceof Error ? e.message : "Sinkronisasi gagal");
    } finally {
      setQueue(await loadQueue());
      setSyncing(false);
    }
  }, []);

  // ---------------------------------------------------------------- sampler (5 s) + location share (10 s)
  useEffect(() => {
    if (!tracking || !token) return;
    let n = 0;
    const sample = async () => {
      const { fix: f, snapshot: s, battery: b, token: tk } = live.current;
      if (!f || !s) return;
      const rec = buildRecord(f, s, b);
      if (rec) {
        const reason = rejectReason(checkStable(rec));
        if (reason) {
          setStats((st) => ({ ...st, rejected: st.rejected + 1, lastReason: reason }));
        } else {
          await enqueue(rec);
          setQueue((q) => [...q, rec].slice(-5000));
          setStats((st) => ({ ...st, passed: st.passed + 1 }));
        }
      }
      if (n++ % 2 === 0 && tk) {
        fetch(`${API}/location`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${tk}` },
          body: JSON.stringify({
            lat: f.lat, lng: f.lng, accuracy: f.accuracy, speed: f.speed, heading: f.heading,
            battery: b, mnc: s.serving?.mnc ?? null, rsrp: s.serving?.rsrp ?? null, simulated: f.simulated,
          }),
        }).then((r) => setOnline(r.ok)).catch(() => setOnline(false));
      }
    };
    sample();
    const id = setInterval(sample, 5000);
    return () => clearInterval(id);
  }, [tracking, token]);

  useEffect(() => {
    if (!token) return;
    const id = setInterval(() => { syncNow(); }, 15000);
    return () => clearInterval(id);
  }, [token, syncNow]);

  // ---------------------------------------------------------------- actions
  const register = useCallback(async (name: string) => {
    const s = await registerDevice(name);
    setDevice(s.device);
    setToken(s.token);
  }, []);

  const updateSettings = useCallback((patch: Partial<Settings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      storage.setItem(SETTINGS_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  const setTracking = useCallback(async (on: boolean) => {
    setTrackingState(on);
    await storage.setItem(TRACKING_KEY, on);
    if (on) setTrackingMode(await startBackgroundTracking());
    else {
      await stopBackgroundTracking();
      setTrackingMode("off");
    }
  }, []);

  const setTarget = useCallback((t: Target | null) => {
    setTargetState(t);
    if (t) storage.setItem(TARGET_KEY, JSON.stringify(t));
    else storage.removeItem(TARGET_KEY);
  }, []);

  const requestFg = useCallback(async () => {
    try {
      const p = toPerm(await Location.requestForegroundPermissionsAsync());
      setFgPerm(p);
      return p;
    } catch {
      return null;
    }
  }, []);

  const requestBg = useCallback(async () => {
    try {
      const p = toPerm(await Location.requestBackgroundPermissionsAsync());
      setBgPerm(p);
      if (p?.status === "granted" && tracking) setTrackingMode(await startBackgroundTracking());
      return p;
    } catch {
      return null;
    }
  }, [tracking]);

  const value: RfState = {
    ready, device, token, register, settings, updateSettings, snapshot, snapError, fix, battery,
    tracking, trackingMode, setTracking, stats, queue, online, syncing, lastSync, syncError, syncNow,
    target, setTarget, fgPerm, bgPerm, requestFg, requestBg, refreshPerms,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useRf(): RfState {
  const v = useContext(Ctx);
  if (!v) throw new Error("useRf must be used inside RfProvider");
  return v;
}
