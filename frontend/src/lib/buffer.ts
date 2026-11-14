// Offline buffer: stable records are stored locally first and synced in batches.
import { storage } from "@/src/utils/storage";

import { API } from "./api";
import type { TelemetryRecord } from "./telemetry";

const QUEUE_KEY = "rf_queue";
const MAX_QUEUE = 5000;
const BATCH = 200;

let lock: Promise<unknown> = Promise.resolve();
function serial<T>(fn: () => Promise<T>): Promise<T> {
  const next = lock.then(fn, fn);
  lock = next.catch(() => undefined);
  return next;
}

async function read(): Promise<TelemetryRecord[]> {
  const raw = await storage.getItem<string | null>(QUEUE_KEY, null);
  if (!raw) return [];
  try {
    return JSON.parse(raw) as TelemetryRecord[];
  } catch {
    return [];
  }
}

async function write(q: TelemetryRecord[]) {
  await storage.setItem(QUEUE_KEY, JSON.stringify(q.slice(-MAX_QUEUE)));
}

export function loadQueue(): Promise<TelemetryRecord[]> {
  return serial(read);
}

export function enqueue(rec: TelemetryRecord): Promise<number> {
  return serial(async () => {
    const q = await read();
    q.push(rec);
    await write(q);
    return Math.min(q.length, MAX_QUEUE);
  });
}

export type SyncResult = { sent: number; inserted: number; remaining: number };

/** Sends the buffer in batches; throws when the server is unreachable (records stay buffered). */
export function syncQueue(token: string): Promise<SyncResult> {
  return serial(async () => {
    let q = await read();
    let sent = 0;
    let inserted = 0;
    while (q.length) {
      const batch = q.slice(0, BATCH);
      const res = await fetch(`${API}/telemetry/batch`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ records: batch }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { processed_ids: string[]; inserted: number };
      const done = new Set(data.processed_ids);
      q = (await read()).filter((r) => !done.has(r.client_id));
      await write(q);
      sent += batch.length;
      inserted += data.inserted;
    }
    return { sent, inserted, remaining: q.length };
  });
}
