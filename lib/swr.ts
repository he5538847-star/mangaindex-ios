import AsyncStorage from "@react-native-async-storage/async-storage";
import { cap } from "./lru";
// Stale-while-revalidate: in-flight requests are shared (detail page + reader + press-in prefetch
// never ask twice), results persist on disk so a revisit renders instantly, then refresh quietly.
const mem = new Map<string, { at: number; v: any }>(), inflight = new Map<string, Promise<any>>();
const DISK = "swr:";
export async function peek<T>(key: string): Promise<{ at: number; v: T } | null> {
  const m = mem.get(key); if (m) return m;
  try { const raw = await AsyncStorage.getItem(DISK + key); if (raw) { const d = JSON.parse(raw); mem.set(key, d); return d; } } catch {}
  return null;
}
export function fetchShared<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const f = inflight.get(key); if (f) return f;
  const p = fn().then((v) => { const d = { at: Date.now(), v }; mem.set(key, d); cap(mem, 300); AsyncStorage.setItem(DISK + key, JSON.stringify(d)).catch(() => {}); return v; })
    .finally(() => inflight.delete(key));
  inflight.set(key, p); return p;
}
/** Calls onData with cached value (if any) right away, then with fresh data when older than maxAge. */
export async function swr<T>(key: string, fn: () => Promise<T>, onData: (v: T, fresh: boolean) => void, maxAge = 30 * 60e3) {
  const c = await peek<T>(key);
  if (c) onData(c.v, false);
  if (!c || Date.now() - c.at > maxAge) onData(await fetchShared(key, fn), true);
}
