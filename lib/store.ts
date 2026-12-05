import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useState } from "react";
import { mangaItem, record } from "./history";
import { synced } from "./cloud";

export type Book = { source: string; id: string; title: string; cover?: string; addedAt: number };
export type Progress = { chapterId: string; chapterTitle: string; page: number; offset?: number; total: number; at: number; title: string; cover?: string; read?: string[] };

const SHELF = "shelf.v1", PROG = "progress.v1";
let shelf: Book[] = [], prog: Record<string, Progress> = {}, ready = false;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
const loading = (async () => {
  try { shelf = JSON.parse((await AsyncStorage.getItem(SHELF)) || "[]"); prog = JSON.parse((await AsyncStorage.getItem(PROG)) || "{}"); } catch {}
  ready = true; emit();
})();
export const k = (s: string, id: string) => `${s}:${id}`;

// 12-05: 书架 and 阅读进度 also live in the account (lib/cloud), newest change wins per work.
const saveShelf = () => AsyncStorage.setItem(SHELF, JSON.stringify(shelf)).catch(() => {});
const saveProg = () => AsyncStorage.setItem(PROG, JSON.stringify(prog)).catch(() => {});
const shelfCloud = synced("shelf", {
  ready: loading,
  local: () => Object.fromEntries(shelf.map((b) => [k(b.source, b.id), { v: b, t: b.addedAt }])),
  apply: (ch) => {
    for (const c of ch) { shelf = shelf.filter((x) => k(x.source, x.id) !== c.id); if (c.v && k(c.v.source, c.v.id) === c.id) shelf.push(c.v as Book); }
    shelf = [...shelf].sort((x, y) => y.addedAt - x.addedAt); saveShelf(); emit();
  },
});
const progCloud = synced("progress", {
  ready: loading,
  local: () => Object.fromEntries(Object.entries(prog).map(([key, p]) => [key, { v: { ...p, read: p.read?.slice(-150) }, t: p.at }])),
  apply: (ch) => {
    const n = { ...prog };
    for (const c of ch) { if (!c.v) delete n[c.id]; else n[c.id] = { ...c.v, read: [...new Set([...(prog[c.id]?.read || []), ...(c.v.read || [])])].slice(-2000) }; }
    prog = n; saveProg(); emit();
  },
}, 10000);
const progOut = (p: Progress) => ({ ...p, read: p.read?.slice(-150) });   // keep each entry small

export function useStore() {
  const [, set] = useState(0);
  useEffect(() => { const f = () => set((n) => n + 1); subs.add(f); loading.then(f); return () => { subs.delete(f); }; }, []);
  return { ready, shelf, prog };
}
export function toggleShelf(b: Omit<Book, "addedAt">) {
  const has = shelf.some((x) => x.source === b.source && x.id === b.id);
  shelf = has ? shelf.filter((x) => !(x.source === b.source && x.id === b.id)) : [{ ...b, addedAt: Date.now() }, ...shelf];
  saveShelf(); emit(); shelfCloud.changed(k(b.source, b.id), has ? undefined : shelf[0]); return !has;
}
export function saveProgress(s: string, id: string, p: Progress) {
  const old = prog[k(s, id)]?.read || [];
  p.read = old.includes(p.chapterId) ? old : [...old, p.chapterId].slice(-2000);
  prog = { ...prog, [k(s, id)]: p };
  saveProg(); emit(); progCloud.changed(k(s, id), progOut(p));
  record(mangaItem(k(s, id), p));
}
export function dropProgress(key: string) { const n = { ...prog }; delete n[key]; prog = n; saveProg(); emit(); progCloud.changed(key); }
export function restore(b?: Book, key?: string, p?: Progress) {
  if (b && !shelf.some((x) => x.source === b.source && x.id === b.id)) { shelf = [b, ...shelf].sort((x, y) => y.addedAt - x.addedAt); saveShelf(); shelfCloud.changed(k(b.source, b.id), b); }
  if (key && p) { prog = { ...prog, [key]: p }; saveProg(); progCloud.changed(key, progOut(p)); }
  emit();
}
// Chapter counts for 「新 N 话」: seen = count when last opened, latest = last check.
type Count = { seen: number; latest: number; at: number };
const CNT = "counts.v1"; let counts: Record<string, Count> = {};
AsyncStorage.getItem(CNT).then((v) => { try { counts = JSON.parse(v || "{}"); emit(); } catch {} });
const saveCounts = () => AsyncStorage.setItem(CNT, JSON.stringify(counts));
export const fresh = (key: string) => { const c = counts[key]; return c ? Math.max(0, c.latest - c.seen) : 0; };
export function markSeen(key: string, n: number) { counts = { ...counts, [key]: { seen: n, latest: n, at: Date.now() } }; saveCounts(); emit(); }
export async function checkUpdates(fetchCount: (s: string, id: string) => Promise<number>) {
  const due = shelf.filter((b) => { const c = counts[k(b.source, b.id)]; return !c || Date.now() - c.at > 6 * 3600e3; }).slice(0, 40);
  let i = 0;
  const worker = async () => { while (i < due.length) { const b = due[i++], key = k(b.source, b.id);
    try { const n = await fetchCount(b.source, b.id); if (n) { const c = counts[key]; counts = { ...counts, [key]: { seen: c?.seen ?? n, latest: n, at: Date.now() } }; emit(); } } catch {} } };
  await Promise.all([worker(), worker()]); saveCounts();
}
