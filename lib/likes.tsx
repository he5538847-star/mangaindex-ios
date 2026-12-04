// 点赞 (12-01, per-account since 12-02): each like keeps a snapshot (section, source, tags, people) so the taste
// profile can be built on the phone. Likes are also stored per account on the server (/api/me/likes): a new phone
// or a reinstall gets them back. An unlike is kept as {off: true, t} so it syncs too; newest t wins per id.
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Haptics from "expo-haptics";
import { useEffect, useState } from "react";
import { Pressable, Text } from "react-native";
import { api } from "./api";

/** Section = which taste profile a like feeds. Each section learns on its own (12-02). */
export type Sec = "adult" | "normal" | "video" | "webnovel" | "lnovel";
export type Like = { t: number; kind: "video" | "manga" | "novel"; sec?: Sec; src: string; title?: string; tags?: string[]; people?: string[]; off?: boolean };
type Info = Omit<Like, "t" | "off">;
const KEY = "likes.v1", PKEY = "likes.pending.v1", UPKEY = "likes.uploaded.v1", MAX = 5000;
let mem: Record<string, Like> | null = null;
let pending: Record<string, Like> = {};
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

/** One id per work everywhere: home grid used the card key "work/JM/123", detail/reader used "JM:123". */
export const normId = (id: string) => (id.startsWith("work/") ? id.slice(5).replace("/", ":") : id);
export function secOf(id: string, l: Pick<Like, "kind" | "src" | "sec">): Sec {
  if (l.sec) return l.sec;
  if (l.kind === "video") return "video";
  if (l.kind === "novel") return id.startsWith("ln:") ? "lnovel" : "webnovel";
  return l.src === "JM" || l.src === "Bika" ? "adult" : "normal";
}

const ready = (async () => {
  try { mem = JSON.parse((await AsyncStorage.getItem(KEY)) || "{}"); } catch { mem = {}; }
  try { pending = JSON.parse((await AsyncStorage.getItem(PKEY)) || "{}"); } catch { pending = {}; }
  // migrate: normalise ids, fill in the section
  const fixed: Record<string, Like> = {};
  for (const [k, l] of Object.entries(mem || {})) { const id = normId(k); const v = { ...l, sec: secOf(id, l) }; if (!fixed[id] || fixed[id].t < v.t) fixed[id] = v; }
  mem = fixed; emit();
})();
let timer: any = null;
const save = () => { clearTimeout(timer); timer = setTimeout(() => { AsyncStorage.setItem(KEY, JSON.stringify(mem || {})).catch(() => {}); AsyncStorage.setItem(PKEY, JSON.stringify(pending)).catch(() => {}); }, 300); };

const live = (l?: Like) => !!l && !l.off;
export const isLiked = (id: string) => live(mem?.[normId(id)]);
/** Live likes only (unlikes filtered out). */
export const allLikes = () => Object.fromEntries(Object.entries(mem || {}).filter(([, l]) => live(l)));

export async function toggleLike(rawId: string, info: Info) {
  await ready; mem = mem || {};
  const id = normId(rawId), now = Math.max(Date.now(), (mem[id]?.t || 0) + 1);
  if (live(mem[id])) mem[id] = { ...mem[id], off: true, t: now };
  else {
    mem[id] = { ...info, sec: secOf(id, info), tags: info.tags?.slice(0, 30), people: info.people?.slice(0, 10), t: now };
    const ks = Object.keys(mem); if (ks.length > MAX) ks.sort((a, b) => mem![a].t - mem![b].t).slice(0, ks.length - MAX).forEach((k) => delete mem![k]);
  }
  pending[id] = mem[id]; save(); emit(); push();
  return live(mem[id]);
}
/** Fill in tags for an existing like that was saved without them (e.g. from the reader before 12-02). */
export async function enrichLike(rawId: string, info: Partial<Info>) {
  await ready; const id = normId(rawId), l = mem?.[id];
  if (!l || l.off || (l.tags && l.tags.length) || !info.tags?.length) return;
  mem![id] = { ...l, ...info, tags: info.tags.slice(0, 30), sec: l.sec, t: l.t }; pending[id] = mem![id]; save(); push();
}

// ---- server sync ----
let pushT: any = null, syncing: Promise<void> | null = null;
const wire = (id: string, l: Like) => ({ id, ...l });
function push() { clearTimeout(pushT); pushT = setTimeout(flushPending, 1500); }
async function flushPending() {
  const batch = Object.entries(pending); if (!batch.length) return;
  try {
    await api("/api/me/likes", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ items: batch.map(([k, l]) => wire(k, l)) }) });
    for (const [k, l] of batch) if (pending[k] === l) delete pending[k];
    save();
  } catch { clearTimeout(pushT); pushT = setTimeout(flushPending, 60000); }
}
/** On app start / login: pull the account's likes (newest wins), then upload what this phone has once. */
export function syncLikes() {
  if (syncing) return syncing;
  syncing = (async () => {
    await ready; mem = mem || {};
    try {
      const r = await api<{ items: Record<string, Like> }>("/api/me/likes");
      let changed = false;
      for (const [k, l] of Object.entries(r.items || {})) {
        const id = normId(k);
        if (!mem[id] || l.t > mem[id].t) { mem[id] = l.off ? { ...(mem[id] || l), off: true, t: l.t } : { ...l, sec: secOf(id, l) }; changed = true; }
      }
      if (!(await AsyncStorage.getItem(UPKEY))) {
        for (const [k, l] of Object.entries(mem)) if (!r.items?.[k] || r.items[k].t < l.t) pending[k] = l;
        await flushPending();
        if (!Object.keys(pending).length) await AsyncStorage.setItem(UPKEY, String(Date.now()));
      } else await flushPending();
      if (changed) { save(); emit(); }
    } catch {}
    syncing = null;
  })();
  return syncing;
}

export function useLiked(id: string) {
  const [on, setOn] = useState(isLiked(id));
  useEffect(() => { const f = () => setOn(isLiked(id)); f(); subs.add(f); return () => { subs.delete(f); }; }, [id]);
  return on;
}
/** Compact payload for requests (ids only, newest first). */
export const likesPayload = (sec: Sec, n = 200) =>
  Object.entries(allLikes()).filter(([k, l]) => secOf(k, l) === sec).sort((a, b) => b[1].t - a[1].t).slice(0, n).map(([k]) => k).join(",");

export function Heart({ id, info, size = 18, color = "#fff", label = false }: { id: string; info: Info; size?: number; color?: string; label?: boolean }) {
  const on = useLiked(id);
  return (
    <Pressable hitSlop={12} onPress={(e) => { e.stopPropagation?.(); Haptics.impactAsync(on ? Haptics.ImpactFeedbackStyle.Light : Haptics.ImpactFeedbackStyle.Medium); toggleLike(id, info); }}
      style={{ minWidth: 32, minHeight: 32, alignItems: "center", justifyContent: "center", flexDirection: "row" }}>
      <Text style={{ fontSize: size, color: on ? "#ff375f" : color }}>{on ? "♥" : "♡"}</Text>
      {label && <Text style={{ color: on ? "#ff375f" : color, fontSize: 14, fontWeight: "600", marginLeft: 4 }}>{on ? "已赞" : "点赞"}</Text>}
    </Pressable>
  );
}
