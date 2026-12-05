// 阅读历史 (12-04): one list for everything opened — 漫画, 视频, 轻小说, 网文 — newest first.
// Stored on the phone (AsyncStorage "history.v1") and, since 12-05, in the account too (lib/cloud) so a new phone keeps it. Tapping an entry resumes where it stopped:
// manga → reader at chapter/page/offset; video → player at the saved second; novels → reader at the chapter
// (BookReader restores the spot inside the chapter itself).
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useState } from "react";
import { AppState } from "react-native";
import { synced } from "./cloud";

export type HKind = "manga" | "video" | "lnovel" | "webnovel";
export type HItem = {
  key: string;            // kind:id — one row per work
  kind: HKind;
  title: string;
  cover?: string;
  sub?: string;           // 「第 3 话 · 第 5 页」/「看到 12:30」/ chapter title
  pct?: number;           // 0..1 progress bar, when known
  at: number;             // last opened (ms)
  path: string;           // expo-router pathname to resume
  params: Record<string, string>;
};

const KEY = "history.v1", MAX = 500;
let items: HItem[] = [], ready = false;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
let saveT: any = null;
const persist = () => { if (!ready) return; clearTimeout(saveT); saveT = setTimeout(() => AsyncStorage.setItem(KEY, JSON.stringify(items)).catch(() => {}), 300); };

AppState.addEventListener("change", (st) => { if (st !== "active" && saveT) { clearTimeout(saveT); saveT = null; if (ready) AsyncStorage.setItem(KEY, JSON.stringify(items)).catch(() => {}); } });
// Early (pre-load) entries win, but a fresh "just opened" video row must not wipe a saved resume second.
const mergeIn = (base: HItem[]) => {
  const early = items;
  items = [...early.map((e) => { const o = base.find((x) => x.key === e.key);
    return o && e.kind === "video" && (e.params.t ?? "0") === "0" && o.params.t && o.params.t !== "0" ? { ...e, params: { ...e.params, t: o.params.t }, sub: o.sub, pct: o.pct } : e; }),
    ...base.filter((x) => !early.some((e) => e.key === x.key))].sort((x, y) => y.at - x.at).slice(0, MAX);
  AsyncStorage.setItem(KEY, JSON.stringify(items)).catch(() => {});
};
const loading = (async () => {
  let raw: string | null = null;
  try {
    raw = await AsyncStorage.getItem(KEY);
    if (raw) mergeIn(JSON.parse(raw));
    else {
      // First run: seed from the manga reader's existing progress so old reads show up right away.
      const prog = JSON.parse((await AsyncStorage.getItem("progress.v1")) || "{}") as Record<string, any>;
      mergeIn(Object.entries(prog).map(([k, p]) => mangaItem(k, p))); // reads live items after every await
    }
  } catch { if (raw) AsyncStorage.setItem(KEY + ".bak", raw).catch(() => {}); } // corrupt file: keep a copy before it gets overwritten
  ready = true; emit();
})();

const cloud = synced("history", {
  ready: loading,
  local: () => Object.fromEntries(items.map((x) => [x.key, { v: x, t: x.at }])),
  apply: (ch) => {
    let next = items;
    for (const c of ch) { next = next.filter((x) => x.key !== c.id); if (c.v && c.v.key === c.id) next.push(c.v as HItem); }
    items = next.sort((x, y) => y.at - x.at).slice(0, MAX); persist(); emit();
  },
}, 15000);

export function mangaItem(key: string, p: { chapterId: string; chapterTitle: string; page: number; offset?: number; total: number; at: number; title: string; cover?: string }): HItem {
  const [source, ...r] = key.split(":"), id = r.join(":");
  return {
    key: "manga:" + key, kind: "manga", title: p.title || "", cover: p.cover, at: p.at || Date.now(),
    sub: [p.chapterTitle, `第 ${p.page + 1} 页`].filter(Boolean).join(" · "),
    pct: p.total ? Math.min(1, (p.page + 1) / p.total) : undefined,
    path: "/read/[source]/[id]",
    params: { source, id, ch: p.chapterId, page: String(p.page), off: String(p.offset ?? 0), title: p.title || "", cover: p.cover || "" },
  };
}

// Upsert: newest goes to the top; keeps an older cover/title if the new call doesn't know them.
export function record(it: Omit<HItem, "at"> & { at?: number }) {
  const old = items.find((x) => x.key === it.key);
  const n: HItem = { ...old, ...it, title: it.title || old?.title || "", cover: it.cover || old?.cover, at: it.at ?? Date.now() } as HItem;
  items = [n, ...items.filter((x) => x.key !== it.key)].slice(0, MAX);
  persist(); emit(); cloud.changed(n.key, n);
}
export const get = (key: string) => items.find((x) => x.key === key);
export function remove(key: string) { const old = items.find((x) => x.key === key); items = items.filter((x) => x.key !== key); persist(); emit(); if (old) cloud.changed(key); return old; }
export function putBack(it: HItem) { if (items.some((x) => x.key === it.key)) return; items = [it, ...items].sort((a, b) => b.at - a.at).slice(0, MAX); persist(); emit(); cloud.changed(it.key, it); } // reopened since the delete: keep the newer row
export function clearAll(kind?: HKind) { const old = items; items = kind ? items.filter((x) => x.kind !== kind) : []; persist(); emit(); old.filter((x) => !items.includes(x)).forEach((x) => cloud.changed(x.key)); return old; }
export function restoreAll(list: HItem[]) { const add = list.filter((x) => !items.some((y) => y.key === x.key)); items = [...items, ...add].sort((a, b) => b.at - a.at).slice(0, MAX); persist(); emit(); add.forEach((x) => cloud.changed(x.key, x)); }

export function useHistory() {
  const [, set] = useState(0);
  useEffect(() => { const f = () => set((n) => n + 1); subs.add(f); loading.then(f); return () => { subs.delete(f); }; }, []);
  return { ready, items };
}

export const KIND_NAME: Record<HKind, string> = { manga: "漫画", video: "视频", lnovel: "轻小说", webnovel: "网文" };
export const clock = (s: number) => { s = Math.max(0, Math.floor(s)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60, p = (n: number) => String(n).padStart(2, "0"); return h ? `${h}:${p(m)}:${p(x)}` : `${m}:${p(x)}`; };
export const when = (ms: number) => {
  const d = new Date(ms), now = new Date(), p = (n: number) => String(n).padStart(2, "0");
  const day0 = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (ms >= day0) return `${p(d.getHours())}:${p(d.getMinutes())}`;
  if (ms >= day0 - 864e5) return `昨天 ${p(d.getHours())}:${p(d.getMinutes())}`;
  return `${d.getMonth() + 1}月${d.getDate()}日`;
};
export const group = (ms: number) => {
  const now = new Date(), day0 = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return ms >= day0 ? "今天" : ms >= day0 - 864e5 ? "昨天" : ms >= day0 - 6 * 864e5 ? "最近 7 天" : "更早";
};
