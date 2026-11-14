// Cell telemetry: native reader (Android dev build) with realistic simulator fallback,
// plus the client-side stable-data filter.
import { requireOptionalNativeModule } from "expo";
import { Platform } from "react-native";

import { destination } from "./geo";
import { MCC_INDONESIA, operatorByMnc } from "./operators";

export type Rat = "LTE" | "NR" | "WCDMA" | "GSM";

export type Cell = {
  rat: Rat;
  registered: boolean;
  mcc: number | null;
  mnc: number | null;
  lac: number | null;
  cid: number | null;
  pci?: number | null;
  band?: number | null;
  earfcn?: number | null;
  rsrp?: number | null;
  rsrq?: number | null;
  rssi?: number | null;
  sinr?: number | null;
  rxlev?: number | null;
};

export type Snapshot = {
  ts: number;
  source: "native" | "sim";
  serving: Cell | null;
  neighbors: Cell[];
  simMnc: number | null;
};

export type Fix = {
  lat: number;
  lng: number;
  accuracy: number;
  speed: number | null;
  heading: number | null;
  ts: number;
  simulated: boolean;
};

export type TelemetryRecord = {
  client_id: string;
  ts: string;
  lat: number;
  lng: number;
  gps_accuracy: number;
  speed: number | null;
  heading: number | null;
  battery: number | null;
  rat: Rat;
  mcc: number;
  mnc: number;
  lac: number;
  cid: number;
  pci: number | null;
  band: number | null;
  earfcn: number | null;
  rsrp: number | null;
  rsrq: number | null;
  rssi: number | null;
  sinr: number | null;
  rxlev: number | null;
  source: "native" | "sim";
  neighbors_count: number;
};

// ------------------------------------------------------------------ stable filter
export type FilterCheck = { identity: boolean; signal: boolean; gps: boolean };

export function checkStable(r: {
  mcc?: number | null; lac?: number | null; cid?: number | null;
  rsrp?: number | null; sinr?: number | null;
  gps_accuracy?: number | null; lat?: number | null; lng?: number | null;
}): FilterCheck {
  return {
    identity: r.mcc === MCC_INDONESIA && (r.lac ?? 0) > 0 && (r.cid ?? 0) > 0,
    signal: r.rsrp != null && r.sinr != null && r.rsrp > -115 && r.sinr > -3,
    gps: r.gps_accuracy != null && r.gps_accuracy <= 25 && !!r.lat && !!r.lng,
  };
}

export function isStableTelemetry(r: Parameters<typeof checkStable>[0]): boolean {
  const c = checkStable(r);
  return c.identity && c.signal && c.gps;
}

export function rejectReason(c: FilterCheck): string | null {
  if (!c.identity) return "Identitas sel tidak valid";
  if (!c.signal) return "Sinyal lemah (RSRP/SINR)";
  if (!c.gps) return "Akurasi GPS rendah";
  return null;
}

function uid(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function buildRecord(fix: Fix, snap: Snapshot, battery: number | null): TelemetryRecord | null {
  const s = snap.serving;
  if (!s) return null;
  return {
    client_id: uid(),
    ts: new Date().toISOString(),
    lat: fix.lat,
    lng: fix.lng,
    gps_accuracy: Math.round(fix.accuracy * 10) / 10,
    speed: fix.speed,
    heading: fix.heading,
    battery,
    rat: s.rat,
    mcc: s.mcc ?? 0,
    mnc: s.mnc ?? 0,
    lac: s.lac ?? 0,
    cid: s.cid ?? 0,
    pci: s.pci ?? null,
    band: s.band ?? null,
    earfcn: s.earfcn ?? null,
    rsrp: s.rsrp ?? null,
    rsrq: s.rsrq ?? null,
    rssi: s.rssi ?? null,
    sinr: s.sinr ?? null,
    rxlev: s.rxlev ?? null,
    source: snap.source,
    neighbors_count: snap.neighbors.length,
  };
}

// ------------------------------------------------------------------ native reader
type NativeCell = Partial<Cell> & { rat?: string };
type NativeModuleShape = {
  getCellInfo(): Promise<{ cells: NativeCell[]; simOperator: string | null; networkOperator: string | null }>;
};

const Native: NativeModuleShape | null =
  Platform.OS === "android" ? requireOptionalNativeModule<NativeModuleShape>("RfTelemetry") : null;

export const nativeAvailable = !!Native;

export function parseMccMnc(code?: string | null): { mcc: number; mnc: number } | null {
  if (!code || code.length < 5) return null;
  return { mcc: parseInt(code.slice(0, 3), 10), mnc: parseInt(code.slice(3), 10) };
}

export async function readNative(): Promise<Snapshot | null> {
  if (!Native) return null;
  const res = await Native.getCellInfo();
  const sim = parseMccMnc(res.simOperator);
  const cells: Cell[] = res.cells.map((c) => ({
    rat: (c.rat as Rat) ?? "LTE",
    registered: !!c.registered,
    mcc: c.mcc ?? null,
    mnc: c.mnc ?? null,
    lac: c.lac ?? null,
    cid: c.cid ?? null,
    pci: c.pci ?? null,
    band: c.band ?? null,
    earfcn: c.earfcn ?? null,
    rsrp: c.rsrp ?? null,
    rsrq: c.rsrq ?? null,
    rssi: c.rssi ?? null,
    sinr: c.sinr ?? null,
    rxlev: c.rxlev ?? null,
  }));
  const serving = cells.find((c) => c.registered) ?? null;
  return {
    ts: Date.now(),
    source: "native",
    serving,
    neighbors: cells.filter((c) => c !== serving),
    simMnc: sim?.mnc ?? serving?.mnc ?? null,
  };
}

// ------------------------------------------------------------------ simulator
// Cells match the demo CLF v4 tower seed on the backend (Monas, Jakarta).
const SIM_NET: Record<number, { lac: number; base: number; band: number; earfcn: number }> = {
  10: { lac: 10201, base: 51200, band: 3, earfcn: 1850 },
  21: { lac: 20310, base: 61300, band: 1, earfcn: 300 },
  11: { lac: 30120, base: 71100, band: 3, earfcn: 1575 },
  28: { lac: 40050, base: 81500, band: 40, earfcn: 38950 },
};
const SIM_MNCS = [10, 21, 11, 28];

const noise = (amp: number) => (Math.random() * 2 - 1) * amp;
const round1 = (v: number) => Math.round(v * 10) / 10;

function simCell(mnc: number, slot: number, t: number, offset: number, registered: boolean): Cell {
  const net = SIM_NET[mnc] ?? SIM_NET[10];
  const site = Math.floor(slot / 3) % 2;
  const sector = (slot % 3) + 1;
  const cid = net.base + site * 10 + sector;
  let rsrp = -92 + 16 * Math.sin(t / 40 + offset) + noise(3) - (registered ? 0 : 8);
  let sinr = 9 + 9 * Math.sin(t / 27 + offset) + noise(2) - (registered ? 0 : 6);
  if (registered && Math.random() < 0.08) { rsrp = -118 + noise(2); sinr = -5 + noise(1); }
  const rsrq = -8 + (rsrp + 90) / 10 + noise(1);
  return {
    rat: "LTE",
    registered,
    mcc: MCC_INDONESIA,
    mnc,
    lac: net.lac,
    cid,
    pci: (cid * 7) % 504,
    band: net.band,
    earfcn: net.earfcn,
    rsrp: round1(rsrp),
    rsrq: round1(Math.max(-20, Math.min(-3, rsrq))),
    rssi: round1(rsrp + 25 + noise(2)),
    sinr: round1(sinr),
    rxlev: null,
  };
}

export function simulateSnapshot(preferredMnc: number | null): Snapshot {
  const t = Date.now() / 1000;
  const prefKey = preferredMnc != null ? operatorByMnc(preferredMnc)?.key : undefined;
  const mnc = preferredMnc && SIM_NET[preferredMnc]
    ? preferredMnc
    : SIM_MNCS.find((m) => prefKey != null && operatorByMnc(m)?.key === prefKey) ?? 10;
  const slot = Math.floor(t / 90) % 6;
  const serving = simCell(mnc, slot, t, 0, true);
  const others = SIM_MNCS.filter((m) => m !== mnc);
  const neighbors = [
    simCell(mnc, (slot + 1) % 6, t, 1.2, false),
    simCell(mnc, (slot + 3) % 6, t, 2.1, false),
    simCell(others[0], slot, t, 0.7, false),
    simCell(others[1], (slot + 2) % 6, t, 1.7, false),
    simCell(others[2], (slot + 4) % 6, t, 2.6, false),
  ];
  return { ts: Date.now(), source: "sim", serving, neighbors, simMnc: mnc };
}

const SIM_CENTER = { lat: -6.1754, lng: 106.8272 };
export function simulateFix(): Fix {
  const t = Date.now() / 1000;
  const angle = (t * 1.2) % 360; // ~5 min per lap
  const p = destination(SIM_CENTER, angle, 420);
  return {
    lat: p.lat,
    lng: p.lng,
    accuracy: round1(6 + Math.abs(noise(6)) + (Math.random() < 0.06 ? 30 : 0)),
    speed: round1(1.4 + noise(0.4)),
    heading: (angle + 90) % 360,
    ts: Date.now(),
    simulated: true,
  };
}

export function operatorLabel(mnc?: number | null): string {
  return operatorByMnc(mnc)?.name ?? (mnc != null ? `MNC ${mnc}` : "—");
}
