// 12-05 (approved from the multi-AI review): 不感兴趣 + 保存的筛选组合 + 隐藏看过. All synced per account (lib/cloud).
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useState } from "react";
import { synced } from "./cloud";
import { normId, Sec } from "./likes";

const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
export function usePrefs() {
  const [, set] = useState(0);
  useEffect(() => { const f = () => set((n) => n + 1); subs.add(f); loading.then(f); return () => { subs.delete(f); }; }, []);
}

// ---- 不感兴趣: hidden everywhere in 发现, and its tags count against 随机 (negative weight) ----
export type Hidden = { t: number; sec: Sec; title?: string; tags?: string[] };
let hidden: Record<string, Hidden> = {};
// ---- 保存的筛选组合 ----
export type Combo = { id: string; name: string; board: "adult" | "normal"; at: number;
  sel: { metric: string; win: string; src: string; kind?: string }; aInc?: string[];
  mf?: { region?: string; status?: string; rated?: string; inc: string[] };
  seenTotal?: number; seenAt?: number };     // result count when he last opened it → 「新 N」
let combos: Record<string, Combo> = {};
let hideSeen = false;

const HKEY = "hidden.v1", CKEY = "combos.v1", SKEY = "hideSeen.v1";
const loading = (async () => {
  try { hidden = JSON.parse((await AsyncStorage.getItem(HKEY)) || "{}"); } catch {}
  try { combos = JSON.parse((await AsyncStorage.getItem(CKEY)) || "{}"); } catch {}
  try { hideSeen = (await AsyncStorage.getItem(SKEY)) === "1"; } catch {}
  emit();
})();
const saveH = () => AsyncStorage.setItem(HKEY, JSON.stringify(hidden)).catch(() => {});
const saveC = () => AsyncStorage.setItem(CKEY, JSON.stringify(combos)).catch(() => {});

const hCloud = synced("hidden", {
  ready: loading,
  local: () => Object.fromEntries(Object.entries(hidden).map(([id, h]) => [id, { v: h, t: h.t }])),
  apply: (ch) => { for (const c of ch) { if (c.v) hidden[c.id] = c.v; else delete hidden[c.id]; } hidden = { ...hidden }; saveH(); emit(); },
});
const cCloud = synced("combos", {
  ready: loading,
  local: () => Object.fromEntries(Object.entries(combos).map(([id, c]) => [id, { v: c, t: c.at }])),
  apply: (ch) => { for (const c of ch) { if (c.v) combos[c.id] = c.v; else delete combos[c.id]; } combos = { ...combos }; saveC(); emit(); },
});

export const isHidden = (id: string) => !!hidden[normId(id)];
export const hiddenCount = () => Object.keys(hidden).length;
export function hide(rawId: string, h: Omit<Hidden, "t">) {
  const id = normId(rawId), v = { ...h, tags: h.tags?.slice(0, 30), t: Date.now() };
  hidden = { ...hidden, [id]: v }; saveH(); emit(); hCloud.changed(id, v);
}
export function unhide(rawId: string) {
  const id = normId(rawId); if (!hidden[id]) return;
  const n = { ...hidden }; delete n[id]; hidden = n; saveH(); emit(); hCloud.changed(id);
}
export function clearHidden() { const ids = Object.keys(hidden); hidden = {}; saveH(); emit(); ids.forEach((id) => hCloud.changed(id)); return ids.length; }
/** Recently hidden ids of one section (sent as 「已看过」 to 随机 so they sink even before the client filter). */
export const hiddenIds = (sec: Sec, n = 100) => Object.entries(hidden).filter(([, h]) => h.sec === sec).sort((a, b) => b[1].t - a[1].t).slice(0, n).map(([k]) => k);
/** 不感兴趣 tags of one section: each hide = −1 unit split over its tags, 60-day half-life (same as likes). */
export function dislikes(sec: Sec) {
  const now = Date.now(), w = new Map<string, number>();
  for (const h of Object.values(hidden)) {
    if (h.sec !== sec) continue;
    const tags = [...new Set(h.tags || [])]; if (!tags.length) continue;
    const d = Math.pow(0.5, (now - h.t) / 86400e3 / 60) / tags.length;
    for (const t of tags) w.set(t, (w.get(t) || 0) + d);
  }
  return w;
}

export const comboList = () => Object.values(combos).sort((a, b) => a.at - b.at);
export function saveCombo(c: Omit<Combo, "id" | "at">) {
  const id = "c" + Date.now().toString(36), v: Combo = { ...c, id, at: Date.now(), seenAt: Date.now() };
  combos = { ...combos, [id]: v }; saveC(); emit(); cCloud.changed(id, v); return v;
}
export function updateCombo(id: string, patch: Partial<Combo>) {
  const o = combos[id]; if (!o) return;
  const v = { ...o, ...patch }; combos = { ...combos, [id]: v }; saveC(); emit(); cCloud.changed(id, v);
}
export function deleteCombo(id: string) { if (!combos[id]) return; const n = { ...combos }; delete n[id]; combos = n; saveC(); emit(); cCloud.changed(id); }
// 「新 N」: live counts fetched on the phone (not synced), compared with seenTotal.
const live: Record<string, { total: number; at: number }> = {};
export const liveTotal = (id: string) => live[id];
export function setLive(id: string, total: number) { live[id] = { total, at: Date.now() }; emit(); }
export const freshCount = (c: Combo) => { const l = live[c.id]; return l && c.seenTotal != null ? Math.max(0, l.total - c.seenTotal) : 0; };

export const getHideSeen = () => hideSeen;
export function setHideSeen(on: boolean) { hideSeen = on; AsyncStorage.setItem(SKEY, on ? "1" : "0").catch(() => {}); emit(); }
