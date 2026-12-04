import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useState } from "react";
import { mangaItem, record } from "./history";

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

export function useStore() {
  const [, set] = useState(0);
  useEffect(() => { const f = () => set((n) => n + 1); subs.add(f); loading.then(f); return () => { subs.delete(f); }; }, []);
  return { ready, shelf, prog };
}
export function toggleShelf(b: Omit<Book, "addedAt">) {
  const has = shelf.some((x) => x.source === b.source && x.id === b.id);
  shelf = has ? shelf.filter((x) => !(x.source === b.source && x.id === b.id)) : [{ ...b, addedAt: Date.now() }, ...shelf];
  AsyncStorage.setItem(SHELF, JSON.stringify(shelf)); emit(); return !has;
}
export function saveProgress(s: string, id: string, p: Progress) {
  const old = prog[k(s, id)]?.read || [];
  p.read = old.includes(p.chapterId) ? old : [...old, p.chapterId].slice(-2000);
  prog = { ...prog, [k(s, id)]: p };
  AsyncStorage.setItem(PROG, JSON.stringify(prog)); emit();
  record(mangaItem(k(s, id), p));
}
export function dropProgress(key: string) { const n = { ...prog }; delete n[key]; prog = n; AsyncStorage.setItem(PROG, JSON.stringify(prog)); emit(); }
export function restore(b?: Book, key?: string, p?: Progress) {
  if (b && !shelf.some((x) => x.source === b.source && x.id === b.id)) { shelf = [b, ...shelf].sort((x, y) => y.addedAt - x.addedAt); AsyncStorage.setItem(SHELF, JSON.stringify(shelf)); }
  if (key && p) { prog = { ...prog, [key]: p }; AsyncStorage.setItem(PROG, JSON.stringify(prog)); }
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
