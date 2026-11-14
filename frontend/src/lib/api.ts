import { storage } from "@/src/utils/storage";

export const API = `${process.env.EXPO_PUBLIC_BACKEND_URL}/api`;

export type Device = { device_id: string; name: string };

const DEVICE_KEY = "rf_device";
const TOKEN_KEY = "rf_device_token";

export async function loadDevice(): Promise<{ device: Device; token: string } | null> {
  const raw = await storage.getItem<string | null>(DEVICE_KEY, null);
  const token = await storage.secureGet<string | null>(TOKEN_KEY, null);
  if (!raw || !token) return null;
  try {
    return { device: JSON.parse(raw) as Device, token };
  } catch {
    return null;
  }
}

export async function registerDevice(name: string): Promise<{ device: Device; token: string }> {
  const res = await fetch(`${API}/devices/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name }),
  });
  if (!res.ok) throw new Error(`Registrasi gagal (${res.status})`);
  const data = await res.json();
  const device: Device = { device_id: data.device_id, name: data.name };
  await storage.setItem(DEVICE_KEY, JSON.stringify(device));
  await storage.secureSet(TOKEN_KEY, data.token);
  return { device, token: data.token };
}

export async function apiJson<T>(path: string, opts: { method?: string; body?: unknown; token?: string | null } = {}): Promise<T> {
  const headers: Record<string, string> = {};
  if (opts.body !== undefined) headers["Content-Type"] = "application/json";
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  const res = await fetch(`${API}${path}`, {
    method: opts.method ?? "GET",
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as T;
}

export type TeamMember = {
  id: string;
  name: string;
  online: boolean;
  updated_at: string | null;
  last: {
    lat: number; lng: number; accuracy: number | null; speed: number | null; heading: number | null;
    battery: number | null; mnc: number | null; rsrp: number | null; operator: string | null; simulated: boolean; ts: string;
  } | null;
};

export type Tower = {
  mcc: number; mnc: number; lac: number; cid: number; lat: number; lng: number;
  azimuth: number | null; hbw: number | null; label: string; desc: string; operator: string | null;
  distance_km?: number;
};
