// Like-weighted 随机 (approved 12-01): taste profile built on the phone from his likes.
// Each like gives 1 unit split over its tags, decayed with a 60-day half-life. Very common tags are damped on the
// server (it knows how common each tag is); title-backfilled tags are down-weighted there too.
// Seen list: recently shown items (cooldown) so 随机 doesn't keep showing the same ones.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Sec, allLikes, normId, secOf } from "./likes";
import { dislikes } from "./prefs";

const HALF_LIFE_DAYS = 60, TOP = 30;
const GENERIC = new Set(["中字", "高清", "全集", "完结", "连载", "汉化", "無修正", "无码", "有码", "AI"]);

/** Taste of ONE section (12-02: 黄漫 / 正经 / 视频 / 网文 / 轻小说 each learn on their own). */
export function profile(sec: Sec, src?: (s: string) => boolean) {
  const now = Date.now(), w = new Map<string, number>(); let n = 0;
  for (const [id, l] of Object.entries(allLikes())) {
    if (secOf(id, l) !== sec || (src && !src(l.src))) continue;
    const tags = [...new Set((l.tags || []).filter((t) => t && !GENERIC.has(t)))];
    n++;
    if (!tags.length) continue;
    const d = Math.pow(0.5, (now - l.t) / 86400e3 / HALF_LIFE_DAYS) / tags.length;
    for (const t of tags) w.set(t, (w.get(t) || 0) + d);
  }
  // 12-05 不感兴趣: each hidden work pulls its tags down (same decay); net weight < 0 → sent as a negative pref
  for (const [t, x] of dislikes(sec)) if (!GENERIC.has(t)) w.set(t, (w.get(t) || 0) - x);
  const pos = [...w.entries()].filter(([, x]) => x > 0).sort((a, b) => b[1] - a[1]).slice(0, TOP), mx = pos[0]?.[1] || 1;
  const neg = [...w.entries()].filter(([, x]) => x < 0).sort((a, b) => a[1] - b[1]).slice(0, 10);
  const r = (x: number) => Math.max(-1000, Math.round((x / mx) * 1000) / 1000) || (x > 0 ? 0.001 : -0.001);
  return { n, weights: [...pos, ...neg].map(([t, x]) => [t, r(x)] as [string, number]) };
}
export const prefParam = (ws: [string, number][]) => ws.map(([t, x]) => `${t.replace(/[,:]/g, " ")}:${x}`).join(",");

// recently shown (cooldown), newest last; capped
const SKEY = "seen.v1", SMAX = 300;
let seen: string[] = [];
AsyncStorage.getItem(SKEY).then((s) => { try { seen = JSON.parse(s || "[]"); } catch {} }).catch(() => {});
let t: any = null;
export function markSeen(raw: string[]) {
  const ids = raw.map(normId), set = new Set(ids); seen = [...seen.filter((x) => !set.has(x)), ...ids].slice(-SMAX);
  clearTimeout(t); t = setTimeout(() => AsyncStorage.setItem(SKEY, JSON.stringify(seen)).catch(() => {}), 1000);
}
export const seenList = () => [...seen];

/** Fallback only (server without whole-library 随机): reorder one already-random page.
 *  Same rules: λ grows with likes, 3 of every 4 slots by taste+noise, every 4th slot plain, seen pushed down. */
export function reweight<T>(items: T[], seed: number, tagsOf: (x: T) => string[], idOf: (x: T) => string, sec: Sec) {
  const { n, weights } = profile(sec), w = new Map(weights), lam = (3 * n) / (n + 5), sn = new Set(seen);
  if (!n && !sn.size) return items;
  const h = (s: string) => { let x = seed >>> 0; for (let i = 0; i < s.length; i++) x = Math.imul(x ^ s.charCodeAt(i), 2654435761) >>> 0; return (x + 0.5) / 4294967296; };
  const key = (x: T) => { const sc = tagsOf(x).reduce((a, t) => a + (w.get(t) || 0), 0); return lam * Math.min(1, sc) - Math.log(-Math.log(h(idOf(x)))) - (sn.has(normId(idOf(x))) ? 2.5 : 0); };
  const ranked = [...items].sort((a, b) => key(b) - key(a)), plain = items, out: T[] = [], used = new Set<string>();
  let ri = 0, pi = 0;
  while (out.length < items.length) {
    const src = out.length % 4 === 3 ? plain : ranked; let i = src === plain ? pi : ri;
    while (i < src.length && used.has(idOf(src[i]))) i++;
    if (i >= src.length) { const r = ranked.find((x) => !used.has(idOf(x))); if (!r) break; used.add(idOf(r)); out.push(r); continue; }
    used.add(idOf(src[i])); out.push(src[i]); if (src === plain) pi = i + 1; else ri = i + 1;
  }
  return out;
}
