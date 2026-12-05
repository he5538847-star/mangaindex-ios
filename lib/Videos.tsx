import { MODAL_TOP, TAB_PAD } from "./ui";
import { FlashList } from "@shopify/flash-list";
import { Image } from "expo-image";
import { RImage } from "./RImage";
import { useRouter } from "expo-router";
import { ReactNode, useEffect, useRef, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { ActivityIndicator, Keyboard, Modal, Pressable, ScrollView, Text, TextInput, View, useWindowDimensions } from "react-native";
import { EdgeSwipe } from "./EdgeSwipe";
import { ActionSheetIOS } from "./sheet";
import { LinearGradient } from "expo-linear-gradient";
import { api, img } from "./api";
import { C, Press, haptic } from "./ui";
import { onVideoFilter } from "./vbus";
import { DidYouMean, FuzzyTag, HText, LastOpened, clicked, opened } from "./searchkit";
import { newSeed, randomPage } from "./rnd";
import { markSeen, prefParam, profile, seenList } from "./taste";
import { Heart } from "./likes";
import { cap } from "./lru";

export type Video = { fuzzy?: boolean; hl?: string[]; date?: string; id: string; title: string; code: string; cover?: string; url: string; tags: string[]; views: number | null; rating: number | null; duration: string; sub: boolean; playable: boolean };
type Opt = readonly [string, string];
// Mirrors the site's /video section: one category per source site.
// 12-01 his call: two merged groups. Backend takes comma-separated src (OR) and already folds duplicates into one row.
const G1 = "missav,kanav", G2 = "hanime,mrds,cg51,pinse,xsj";
// MissAV's own menu (his 12-01 recording) — parent order; children come from the server as "parent>child".
const MTREE = ["日本 AV", "素人", "无码影片"];
const isTree = (v: string) => MTREE.includes(v) || MTREE.some((p) => v.startsWith(p + ">"));
export const VSOURCES: Opt[] = [[G1, "MissAV + KAV"], [G2, "其他"]];
export const groupOf = (src: string) => (G1.split(",").includes(src) ? G1 : G2);
const WINDOWS: Opt[] = [["all", "累计"], ["1", "24 小时"], ["7", "7 天"], ["30", "30 天"], ["90", "90 天"], ["180", "半年"], ["365", "一年"]];
// Sorts each source really has data for (checked against the backend 11-30; no fallbacks shown).
// w = sort supports time windows; otherwise it is cumulative only and the time menu hides.
type M = { k: string; l: string; w?: boolean };
const SORTS: Record<string, M[]> = {
  [G1]: [{ k: "score", l: "综合", w: true }, { k: "views", l: "播放量", w: true }, { k: "rating", l: "评分", w: true }, { k: "fanza_votes", l: "FANZA 评价数" }, { k: "new", l: "最新" }, { k: "random", l: "随机", w: true }],
  // mixed group: only sorts every member can be judged on; works without play data drop out of 播放量 (no estimates)
  [G2]: [{ k: "new", l: "最新" }, { k: "views", l: "播放量", w: true }, { k: "random", l: "随机", w: true }],
};
// Filters the backend facets support (same keys as the website). tags go through inc.
const FACETS: Opt[] = [["cat", "分类"], ["inc", "标签"], ["sub", "字幕"], ["actress", "女优 / 演员"], ["maker", "厂牌"], ["author", "上传者"]];
// "波多野结衣 (波多野結衣)" and "波多野结衣" are one person: group by the part before the bracket, sum counts,
// and filter on every spelling (the backend takes comma-separated values).
const base = (v: string) => v.replace(/\s*[（(].*[)）]\s*$/, "").trim();
function merge(list: [string, number][]): [string, string, number][] {
  const m = new Map<string, { vals: string[]; n: number }>();
  for (const [v, n] of list) { const b = base(v) || v, e = m.get(b) || { vals: [], n: 0 }; e.vals.push(v); e.n += n; m.set(b, e); }
  return [...m.entries()].map(([b, e]) => [b, e.vals.join(","), e.n]);
}
const SUBL: Record<string, string> = { "1": "有中字" };
const cache = new Map<string, { items: Video[]; page: number; more: boolean; at: number }>();

const dur = (d: string) => { // "1:57:34" | "2小时 39分钟 3" | "4分钟 28秒" → 1:57:34 / 2:39:03 / 4:28
  if (!d) return ""; if (/^\d+(:\d+)+$/.test(d)) return d.replace(/^0:(\d\d:)/, "$1").replace(/^0(\d:)/, "$1");
  const h = +(d.match(/(\d+)\s*小时/)?.[1] || 0), m = +(d.match(/(\d+)\s*分/)?.[1] || 0), s = +(d.match(/分钟?\s*(\d+)/)?.[1] || 0);
  const p = (n: number) => String(n).padStart(2, "0"); return h ? `${h}:${p(m)}:${p(s)}` : `${m}:${p(s)}`;
};
const num = (n: number | null) => n == null ? "" : n >= 1e8 ? (n / 1e8).toFixed(1) + "亿" : n >= 1e4 ? (n / 1e4).toFixed(1) + "万" : String(n);
const toVideo = (x: any): Video => ({ fuzzy: !!x.fuzzy, hl: x.hl || [], date: String(x.overlay?.date || x.date || "").slice(0, 10), id: x.id, title: x.title, code: (x.subtitle || "").split(" · ")[0], cover: x.cover, url: x.url, tags: x.tags || [],
  views: x.overlay?.views ?? null, rating: x.overlay?.rating ?? null, duration: dur(x.overlay?.duration || ""), sub: !!x.overlay?.sub, playable: x.overlay?.playable !== false });

export function Thumb({ v, w, big }: { v: Video; w: number; big?: boolean }) {
  const h = Math.round(w * 9 / 16);
  return (
    <View style={{ width: w, height: h, borderRadius: big ? 14 : 10, overflow: "hidden", backgroundColor: C.card }}>
      {v.cover && <RImage uri={img(v.cover)} style={{ width: w, height: h }} contentFit="cover" transition={120} recyclingKey={v.id} cachePolicy="memory-disk" />}
      {!!v.duration && <Text style={{ position: "absolute", right: 6, bottom: 6, color: "#fff", fontSize: 11, fontWeight: "600", fontVariant: ["tabular-nums"], backgroundColor: "rgba(0,0,0,0.72)", paddingHorizontal: 5, paddingVertical: 2, borderRadius: 4, overflow: "hidden" }}>{v.duration}</Text>}
      {v.sub && <Text style={{ position: "absolute", left: 6, top: 6, color: "#fff", fontSize: 10, fontWeight: "700", backgroundColor: "rgba(214,58,95,0.9)", paddingHorizontal: 5, paddingVertical: 2, borderRadius: 4, overflow: "hidden" }}>中字</Text>}
    </View>
  );
}
function Card({ v, w, rank, onPress, q }: { v: Video; w: number; rank?: number; onPress: () => void; q?: string }) {
  const h = Math.round(w * 9 / 16);
  return (
    <Press onPress={onPress} scale={0.98} style={{ width: w, height: h, borderRadius: 16, overflow: "hidden", backgroundColor: C.card, marginBottom: 16 }}>
      {v.cover && <RImage uri={img(v.cover)} style={{ position: "absolute", width: w, height: h }} contentFit="cover" transition={120} recyclingKey={v.id} cachePolicy="memory-disk" />}
      <LinearGradient colors={["rgba(0,0,0,0.05)", "rgba(0,0,0,0.45)", "rgba(0,0,0,0.8)"]} locations={[0, 0.45, 1]} style={{ position: "absolute", left: 0, right: 0, top: 0, bottom: 0 }} />
      <View style={{ flex: 1, justifyContent: "center", paddingHorizontal: 22 }}>
        <HText text={v.title} hl={v.hl} q={q} hlColor="#6cb8ff" numberOfLines={3} style={{ color: "#fff", fontSize: 19, fontWeight: "600", lineHeight: 25, textAlign: "center", textShadowColor: "rgba(0,0,0,0.6)", textShadowRadius: 6 }} />
        {v.fuzzy && <View style={{ alignSelf: "center", marginTop: 6 }}><FuzzyTag /></View>}
        {!!meta(v) && <Text numberOfLines={1} style={{ color: "rgba(255,255,255,0.78)", fontSize: 12, marginTop: 8, textAlign: "center", fontVariant: ["tabular-nums"] }}>{meta(v)}</Text>}
      </View>
      {rank != null && rank < 3 && <Text style={{ position: "absolute", left: 10, top: 10, color: "#fff", fontSize: 11, fontWeight: "800", backgroundColor: C.accentBg, paddingHorizontal: 7, paddingVertical: 3, borderRadius: 6, overflow: "hidden" }}>TOP {rank + 1}</Text>}
      {v.sub && <Text style={{ position: "absolute", right: 10, top: 10, color: "#fff", fontSize: 10, fontWeight: "700", backgroundColor: "rgba(0,0,0,0.55)", paddingHorizontal: 6, paddingVertical: 3, borderRadius: 6, overflow: "hidden" }}>中字</Text>}
      <View style={{ position: "absolute", left: 6, bottom: 4 }}><Heart id={v.id} info={vinfo(v)} /></View>
      {!!v.duration && <Text style={{ position: "absolute", right: 10, bottom: 10, color: "#fff", fontSize: 11, fontWeight: "600", fontVariant: ["tabular-nums"], backgroundColor: "rgba(0,0,0,0.65)", paddingHorizontal: 6, paddingVertical: 2, borderRadius: 5, overflow: "hidden" }}>{v.duration}</Text>}
    </Press>
  );
}
// 51 / 51CG (his 12-01 video): single column, bold title on top (2 lines), gray 日期 · 分类 line, then a full-width 16:9 cover. No overlay text.
// 12-01 00:45: he preferred the overlay card for 其他; ListCard kept but unused.
const PLAIN = new Set<string>([]);
function ListCard({ v, w, onPress, q }: { v: Video; w: number; onPress: () => void; q?: string }) {
  const h = Math.round(w * 9 / 16), info = [v.date, v.tags.filter((t) => t !== "中字").slice(0, 2).join(" · ")].filter(Boolean).join(" · ");
  return (
    <Press onPress={onPress} scale={0.99} style={{ width: w, marginBottom: 18 }}>
      <HText text={v.title} hl={v.hl} q={q} numberOfLines={2} style={{ color: C.text, fontSize: 16, fontWeight: "700", lineHeight: 22 }} />
      <View style={{ flexDirection: "row", alignItems: "center", marginTop: 4 }}>
        {v.fuzzy && <View style={{ marginRight: 6 }}><FuzzyTag /></View>}
        {!!info && <Text numberOfLines={1} style={{ color: C.dim, fontSize: 12, flex: 1 }}>{info}</Text>}
        <Heart id={v.id} info={vinfo(v)} color={C.dim} />
      </View>
      <View style={{ width: w, height: h, borderRadius: 10, overflow: "hidden", backgroundColor: C.card, marginTop: 8 }}>
        {v.cover && <RImage uri={img(v.cover)} style={{ width: w, height: h }} contentFit="cover" transition={120} recyclingKey={v.id} cachePolicy="memory-disk" />}
      </View>
    </Press>
  );
}
export const vinfo = (v: Video) => ({ kind: "video" as const, src: v.id.split(":")[0], title: v.title, tags: v.tags.filter((t) => t !== "中字") });
const meta = (v: Video) => [v.code, v.rating ? "★ " + v.rating.toFixed(1) : "", v.views != null ? num(v.views) + " 次播放" : "", v.tags.filter((t) => t !== "中字").slice(0, 2).join("，")].filter(Boolean).join("  •  ");

export { Card, ListCard, PLAIN, toVideo, num };

// 其他 group left drawer (Yuki 12-01 07:27): 吃瓜网 (mrds66) menu as master. cat51 facet from the server.
const MORE = "更多分区/";
const CAT51: [string, string][] = [["每日大赛", "每日大赛"], ["必撸大赛", "必撸大赛"]];
const MORE_SUB = ["动漫", "国产传媒", "欧美", "日本AV", "PMV 混剪", "影视", "其他"];
export const cat51Label = (v: string) => v.replace(MORE, "");
function CatDrawer({ open, onClose, counts, themes, cur, curTag, pick, pickTag }: {
  open: boolean; onClose: () => void; counts: [string, number][] | undefined; themes: [string, number][];
  cur: string; curTag: string; pick: (v: string) => void; pickTag: (t: string) => void }) {
  const { width } = useWindowDimensions(), [themeOpen, setThemeOpen] = useState(false);
  const n = (v: string) => counts?.find(([k]) => k === v)?.[1];
  const row = (label: string, on: boolean, cnt: number | undefined, onPress: () => void, indent = 0) => (
    <Pressable key={label + indent} onPress={onPress} style={{ flexDirection: "row", alignItems: "center", minHeight: 46, paddingLeft: 18 + indent, paddingRight: 16, backgroundColor: on ? "#2c2c2e" : "transparent", borderLeftWidth: 3, borderLeftColor: on ? C.accent : "transparent" }}>
      <Text style={{ flex: 1, color: on ? C.accent : C.text, fontSize: indent ? 15 : 16, fontWeight: on ? "700" : "500" }}>{label}</Text>
      {cnt != null && <Text style={{ color: C.dim, fontSize: 12, fontVariant: ["tabular-nums"] }}>{num(cnt)}</Text>}
    </Pressable>);
  const go = (v: string) => { haptic.select(); pick(v); onClose(); };
  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, flexDirection: "row" }}>
        <View style={{ width: Math.min(width * 0.72, 320), backgroundColor: "#1c1c1e", paddingTop: 56 }}>
          <Text style={{ color: C.dim, fontSize: 12, fontWeight: "700", paddingHorizontal: 18, marginBottom: 8 }}>分区</Text>
          <ScrollView contentContainerStyle={{ paddingBottom: 40 }}>
            {row("首页", !cur && !curTag, undefined, () => go(""))}
            {counts ? <>
              {row("每日大赛", cur === "每日大赛", n("每日大赛"), () => go("每日大赛"))}
              {row("主题大赛", !!curTag, undefined, () => { haptic.select(); setThemeOpen(!themeOpen); })}
              {themeOpen && <View style={{ flexDirection: "row", flexWrap: "wrap", paddingHorizontal: 18, paddingVertical: 8 }}>
                {themes.map(([t, c]) => (
                  <Pressable key={t} onPress={() => { haptic.select(); pickTag(t); onClose(); }} style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 14, marginRight: 6, marginBottom: 6, backgroundColor: curTag === t ? C.text : "#2c2c2e" }}>
                    <Text style={{ color: curTag === t ? "#000" : C.text, fontSize: 13 }}>{t} <Text style={{ color: curTag === t ? "#555" : C.dim, fontSize: 11 }}>{num(c)}</Text></Text>
                  </Pressable>))}
              </View>}
              {row("必撸大赛", cur === "必撸大赛", n("必撸大赛"), () => go("必撸大赛"))}
              <Text style={{ color: C.dim, fontSize: 12, fontWeight: "700", paddingHorizontal: 18, marginTop: 14, marginBottom: 4 }}>更多分区</Text>
              {MORE_SUB.filter((k) => n(MORE + k)).map((k) => row(k, cur === MORE + k, n(MORE + k), () => go(MORE + k), 14))}
            </> : <Text style={{ color: C.dim, fontSize: 13, padding: 18 }}>分区数据等服务器更新后出现</Text>}
          </ScrollView>
        </View>
        <Pressable onPress={onClose} style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.55)" }} />
      </View>
    </Modal>
  );
}
export function Videos({ tabs, q, onQuery }: { tabs: ReactNode; q: string; onQuery?: (q: string) => void }) {
  const router = useRouter(), { width } = useWindowDimensions();
  const [src, setSrcRaw] = useState(G1), [metric, setMetric] = useState("score"), [win, setWin] = useState("all");
  const [flt, setFlt] = useState<Record<string, string>>({}), [sheet, setSheet] = useState(false);
  const [facets, setFacets] = useState<Record<string, [string, number][]>>({});
  const sorts = SORTS[src], m = sorts.find((x) => x.k === metric) || sorts[0];
  const effWin = m.w ? win : "all";
  const setSrc = (k: string) => { setSrcRaw(k); setFlt({}); setFacets({}); if (!SORTS[k].some((x) => x.k === metric)) setMetric(SORTS[k][0].k); };
  useEffect(() => onVideoFilter(({ src: raw, flt: f2 }) => { const s2 = SORTS[raw] ? raw : groupOf(raw); setSrcRaw(s2); setFacets({}); setFlt(f2); if (!SORTS[s2].some((x) => x.k === metric)) setMetric(SORTS[s2][0].k); }), [metric]);
  const [seed, setSeed] = useState(newSeed), seedRef = useRef(seed); seedRef.current = seed;
  const tasteRef = useRef<{ k: string; pref: string; ln: number; seen: string }>({ k: "", pref: "", ln: 0, seen: "" });
  const key = `${src}|${m.k}|${effWin}|${q.trim()}|${JSON.stringify(flt)}${m.k === "random" ? "|r" + seed : ""}`;
  const pickMetric = (k: string) => { if (k === "random") setSeed(newSeed()); setMetric(k); };
  const [shown, setShown] = useState<{ key: string; items: Video[]; page: number; more: boolean }>({ key: "", items: [], page: 0, more: true });
  const [busy, setBusy] = useState(false), [err, setErr] = useState(""), [suggest, setSuggest] = useState<string | null>(null);
  const serial = useRef(0), ctrl = useRef<AbortController | null>(null), keyRef = useRef(key);
  const cw = Math.min(width - 32, 720);

  const load = async (p: number, k: string, prm: { src: string; metric: string; win: string; q: string; flt?: Record<string, string> }) => {
    ctrl.current?.abort(); const ac = new AbortController(); ctrl.current = ac; const n = ++serial.current; setBusy(true); setErr("");
    // never spin forever (12-01 23:29: 分区 switch kept spinning): give up after 25s and offer 重试
    let late = false; const tmo = setTimeout(() => { late = true; ac.abort(); }, 25000);
    try {
      const get = (pg: number, met: string) => api<any>(`/api/section/video/search?${new URLSearchParams({ metric: met, window: prm.win, page: String(pg), src: prm.src, q: prm.q, ...(prm.flt || {}) })}`, { signal: ac.signal })
        .then((r) => ({ ...r, more: r.page * r.size < r.total }));
      // 随机: server hash order (random:<seed>, respects filters + publish-date window); an older server ignores it,
      // then fall back to the seeded page permutation over plain 最新
      let r: any;
      if (prm.metric === "random") {
        // taste: frozen per seed so paging stays stable (new likes apply on the next reshuffle)
        const tk = `${seedRef.current}|${prm.src}`;
        if (tasteRef.current.k !== tk) { const pr = profile("video", (s) => prm.src.split(",").includes(s)); tasteRef.current = { k: tk, pref: prefParam(pr.weights), ln: pr.n, seen: seenList().slice(-200).join(",") }; }
        const ts = tasteRef.current;
        r = await api<any>(`/api/section/video/search?${new URLSearchParams({ metric: `random:${seedRef.current}`, window: prm.win, page: String(p), src: prm.src, q: prm.q, ...(prm.flt || {}), ...(ts.pref || ts.seen ? { pref: ts.pref, seen: ts.seen, ln: String(ts.ln) } : {}) })}`, { signal: ac.signal })
          .then((x) => ({ ...x, more: x.page * x.size < x.total }));
        if (r.metric !== "random") r = await randomPage(`v|${prm.src}|${prm.q}|${prm.win}|${JSON.stringify(prm.flt || {})}`, p, seedRef.current, (pg) => get(pg, "new"));
      } else r = await get(p, prm.metric);
      if (n !== serial.current || keyRef.current !== k) return;
      const add = (r.items || []).map(toVideo);
      if (prm.metric === "random") markSeen(add.map((v: Video) => v.id));
      const prev = p === 1 ? [] : cache.get(k)?.items || [], seen = new Set<string>();
      const s = { items: [...prev, ...add].filter((v) => !seen.has(v.id) && !!seen.add(v.id)), page: p, more: r.more, at: Date.now() };
      cache.set(k, s); cap(cache, 60); setShown({ key: k, ...s });
      // 12-02 covers: warm the disk cache for this page's covers right away (cards below the fold appear already loaded)
      Image.prefetch(add.map((v: Video) => img(v.cover)).filter(Boolean) as string[], "memory-disk").catch(() => {}); if (p === 1) setSuggest(prm.q ? r.suggest || null : null);
      // MissAV menu values ("日本 AV", "日本 AV>一般") belong to the MissAV + KAV group only; in 其他 they duplicated 日本AV
      if (p === 1 && r.facets) setFacets(Object.fromEntries(Object.entries(r.facets).map(([fk, v]: any) => [fk === "tags" ? "inc" : fk, (v || []).filter((x: any) => x[1] > 0 && !(fk === "cat" && prm.src !== G1 && isTree(x[0])))])));
    } catch (e: any) { if (n === serial.current && (late || e?.name !== "AbortError")) setErr(late ? "加载超时" : e.message || "加载失败"); }
    clearTimeout(tmo);
    if (n === serial.current) setBusy(false);
  };
  useEffect(() => {
    keyRef.current = key; ctrl.current?.abort(); serial.current++; setBusy(false);
    const hit = cache.get(key); if (hit && Date.now() - hit.at < 10 * 60e3) { setShown({ key, ...hit }); return; }
    const t = setTimeout(() => load(1, key, { src, metric: m.k, win: effWin, q: q.trim(), flt }), q ? 300 : 0); return () => clearTimeout(t);
  }, [key]);

  const open = (v: Video) => { if (q.trim()) clicked(q, v.id); openRaw(v); };
  const openRaw = (v: Video) => router.push({ pathname: "/video", params: { id: v.id, title: v.title, url: v.url, cover: v.cover || "" } });
  const menu = (title: string, opts: Opt[], cur: string, set: (v: string) => void, again?: string) => ActionSheetIOS.showActionSheetWithOptions(
    { title, options: [...opts.map(([k, l]) => (k === cur ? "✓ " + l : l)), "取消"], cancelButtonIndex: opts.length, userInterfaceStyle: "dark", tintColor: C.accent },
    (i) => { if (i < opts.length && (opts[i][0] !== cur || opts[i][0] === again)) { haptic.select(); set(opts[i][0]); } });
  const pill = (on: boolean) => ({ paddingHorizontal: 14, paddingVertical: 7, borderRadius: 18, marginRight: 8, backgroundColor: on ? C.text : C.card });

  const [drawer, setDrawer] = useState(false);
  const curCat = flt.cat51 || "", curTag = src === G2 && flt.inc && !flt.inc.includes(",") ? flt.inc : "";
  const pickCat = (v: string) => setFlt((o) => { const { cat51: _, inc: __, ...rest } = o; return v ? { ...rest, cat51: v } : rest; });
  const pickTag = (t: string) => setFlt((o) => { const { cat51: _, ...rest } = o; return { ...rest, inc: t }; });
  const header = (
    <View>
      {tabs}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -16 }} contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 10 }}>
        {VSOURCES.map(([k, l]) => (
          <Press key={k} scale={0.95} onPress={() => { if (k !== src) { haptic.select(); setSrc(k); } }} style={pill(k === src)}>
            <Text style={{ color: k === src ? "#000" : C.text, fontSize: 14, fontWeight: k === src ? "600" : "400" }}>{l}</Text>
          </Press>
        ))}
      </ScrollView>
      {src === G2 && <Pressable onPress={() => { haptic.select(); setDrawer(true); }} hitSlop={6} style={{ flexDirection: "row", alignItems: "center", minHeight: 40, marginBottom: 6 }}>
        <Text style={{ color: C.text, fontSize: 20, marginRight: 10 }}>☰</Text>
        <Text style={{ color: C.text, fontSize: 18, fontWeight: "700" }}>{curCat ? cat51Label(curCat) : curTag ? `主题 · ${curTag}` : "首页"}</Text>
        <Text style={{ color: C.dim, fontSize: 13, marginLeft: 8 }}>分区 ›</Text>
      </Pressable>}
      <View style={{ flexDirection: "row", alignItems: "center", marginBottom: Object.keys(flt).length ? 10 : 14 }}>
        {sorts.length > 1 ? <Press onPress={() => menu("排序", sorts.map((x) => [x.k, x.l] as const), m.k, pickMetric, "random")} style={{ paddingVertical: 4, marginRight: 16 }}><Text style={{ color: C.dim, fontSize: 13 }}>排序 <Text style={{ color: C.text, fontWeight: "600" }}>{m.l} ▾</Text></Text></Press>
          : <Text style={{ color: C.dim, fontSize: 13, marginRight: 16, paddingVertical: 4 }}>按最新排列 <Text style={{ fontSize: 11 }}>(这个源没有播放数据)</Text></Text>}
        {m.w && <Press onPress={() => menu("时间范围", WINDOWS, win, setWin)} style={{ paddingVertical: 4 }}><Text style={{ color: C.dim, fontSize: 13 }}>时间 <Text style={{ color: win === "all" ? C.text : C.accent, fontWeight: "600" }}>{WINDOWS.find(([k]) => k === win)?.[1]} ▾</Text></Text></Press>}
        <View style={{ flex: 1 }} />{busy && <ActivityIndicator size="small" color={C.dim} style={{ marginRight: 10 }} />}
        <Press onPress={() => { haptic.select(); setSheet(true); }} style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16, backgroundColor: Object.keys(flt).length ? C.accentBg : C.card }}>
          <Text style={{ color: "#fff", fontSize: 13, fontWeight: "600" }}>筛选{Object.keys(flt).length ? ` · ${Object.keys(flt).length}` : ""}</Text>
        </Press>
      </View>
      {!!Object.keys(flt).length && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -16, marginBottom: 14 }} contentContainerStyle={{ paddingHorizontal: 16 }}>
          {Object.entries(flt).map(([fk, v]) => (
            <Press key={fk} onPress={() => { haptic.select(); setFlt(({ [fk]: _, ...rest }) => rest); }} style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 10, paddingVertical: 5, borderRadius: 14, marginRight: 8, borderWidth: 1, borderColor: C.accent }}>
              <Text style={{ color: C.accent, fontSize: 12 }}>{fk === "sub" ? SUBL[v] || v : fk === "cat51" ? cat51Label(v) : [...new Set(v.split(",").map(base))].join("、")}  ✕</Text>
            </Press>
          ))}
          <Press onPress={() => setFlt({})} style={{ paddingHorizontal: 8, paddingVertical: 5 }}><Text style={{ color: C.dim, fontSize: 12 }}>清除</Text></Press>
        </ScrollView>
      )}
      {!!q.trim() && onQuery && <DidYouMean word={suggest} onPick={onQuery} />}
      {!!q.trim() && <LastOpened items={opened(q, shown.items, (v) => v.id)} title={(v) => v.title.slice(0, 16)} onPress={(v) => openRaw(v)} />}
      {!!err && <Press onPress={() => load(1, key, { src, metric: m.k, win: effWin, q: q.trim(), flt })}><Text style={{ color: "#ff453a", marginBottom: 12 }}>{err} · 点此重试</Text></Press>}
    </View>
  );
  // Selected raw values per group (comma-joined in flt; a merged alias group counts as one pick).
  const picked = (fk: string) => (flt[fk] ? flt[fk].split(",") : []);
  const isOn = (fk: string, v: string) => { const p = picked(fk); return v.split(",").every((x) => p.includes(x)); };
  const [recent, setRecent] = useState<Record<string, string[]>>({});
  useEffect(() => { AsyncStorage.getItem("recentPicks").then((r) => r && setRecent(JSON.parse(r))).catch(() => {}); }, []);
  const remember = (fk: string, v: string) => setRecent((o) => { const n = { ...o, [fk]: [v, ...(o[fk] || []).filter((x) => x !== v)].slice(0, 12) };
    AsyncStorage.setItem("recentPicks", JSON.stringify(n)).catch(() => {}); return n; });
  const toggle = (fk: string, v: string) => { haptic.select(); if (!isOn(fk, v)) remember(fk, v); setFlt((o) => {
    const vals = v.split(","), cur = o[fk] ? o[fk].split(",") : [], on = vals.every((x) => cur.includes(x));
    const next = on ? cur.filter((x) => !vals.includes(x)) : fk === "cat" || fk === "sub" ? vals : [...cur, ...vals.filter((x) => !cur.includes(x))];
    const out = { ...o }; if (next.length) out[fk] = next.join(","); else delete out[fk]; return out; }); };
  const groupList = (fk: string, list: [string, number][]) => (fk === "actress" ? merge(list) : list.map(([v, n]) => [v, v, n] as [string, string, number]));
  const [pick, setPick] = useState<string | null>(null);
  const [pq, setPq] = useState(""), [pqHits, setPqHits] = useState<[string, number][] | null>(null), [psort, setPsort] = useState<"n" | "az">("n");
  useEffect(() => {
    const t = pq.trim(); if (!pick || !t || !["actress", "maker", "author"].includes(pick)) { setPqHits(null); return; }
    const h = setTimeout(() => api<any>(`/api/section/video/search?${new URLSearchParams({ metric: "score", window: "all", page: "1", src, q: t })}`)
      .then((r) => setPqHits(((r.facets || {})[pick] || []).filter((x: any) => x[0].toLowerCase().includes(t.toLowerCase())))).catch(() => setPqHits([])), 350);
    return () => clearTimeout(h);
  }, [pq, pick, src]);
  const chipEl = (fk: string, lab: string, v: string, n: number) => { const on = isOn(fk, v); return (
    <Press key={v} scale={0.95} onPress={() => toggle(fk, v)} style={{ paddingHorizontal: 12, paddingVertical: 7, borderRadius: 16, marginRight: 8, marginBottom: 8, backgroundColor: on ? C.text : "#2c2c2e" }}>
      <Text style={{ color: on ? "#000" : C.text, fontSize: 13, fontWeight: on ? "600" : "400" }}>{fk === "sub" ? SUBL[v] || v : lab}{fk === "actress" ? "" : " "}{fk !== "actress" && <Text style={{ color: on ? "#555" : C.dim, fontSize: 11 }}>{num(n)}</Text>}</Text>
    </Press>); };
  const SHORT = 8;
  const pickerEl = pick && (() => {
    const label = FACETS.find(([k]) => k === pick)?.[1] || "";
    let list = groupList(pick, pqHits ?? facets[pick] ?? []);
    const t = pq.trim().toLowerCase(); if (t && !pqHits) list = list.filter(([l]) => l.toLowerCase().includes(t));
    list = psort === "az" || pick === "actress" ? [...list].sort((a, b) => a[0].localeCompare(b[0], "zh")) : [...list].sort((a, b) => b[2] - a[2]);
    const n = groupList(pick, facets[pick] || []).filter(([, v]) => isOn(pick, v)).length || (flt[pick] ? 1 : 0);
    // Close/back: plain Pressable with a 44pt target, below the sheet's drag area; dismiss the keyboard first
    // so the first tap isn't swallowed (11-30: 完成 did nothing after searching).
    const back = () => { Keyboard.dismiss(); setPick(null); setPq(""); };
    const done = () => { Keyboard.dismiss(); setPick(null); setPq(""); setSheet(false); };
    const all = groupList(pick, facets[pick] || []);
    const sel = all.filter(([, v]) => isOn(pick, v));
    const rec = (recent[pick] || []).map((v) => all.find((x) => x[1] === v)).filter((x): x is [string, string, number] => !!x && !isOn(pick, x[1])).slice(0, 10);
    const rest = list.filter(([, v]) => !isOn(pick, v) && (t || !rec.some((r) => r[1] === v)));
    const sect = (title: string) => <Text style={{ color: C.dim, fontSize: 12, fontWeight: "600", marginBottom: 8, marginTop: 4 }}>{title}</Text>;
    return (
      <View style={{ flex: 1 }}>
        <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 8, paddingTop: 14, paddingBottom: 6 }}>
          <Pressable onPress={back} hitSlop={10} style={{ minHeight: 44, minWidth: 64, justifyContent: "center", paddingHorizontal: 8 }}><Text style={{ color: C.accent, fontSize: 16 }}>‹ 筛选</Text></Pressable>
          <Text style={{ flex: 1, textAlign: "center", color: C.text, fontSize: 17, fontWeight: "600" }}>{label}{n ? ` · 已选 ${n}` : ""}</Text>
          <Pressable onPress={done} hitSlop={10} style={{ minHeight: 44, minWidth: 64, justifyContent: "center", alignItems: "flex-end", paddingHorizontal: 8 }}><Text style={{ color: C.accent, fontSize: 16, fontWeight: "600" }}>完成</Text></Pressable>
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 16, marginBottom: 8 }}>
          <TextInput value={pq} onChangeText={setPq} placeholder={`搜索${label}`} placeholderTextColor={C.dim} autoCorrect={false} autoCapitalize="none" clearButtonMode="while-editing" returnKeyType="done" onSubmitEditing={() => Keyboard.dismiss()}
            style={{ flex: 1, backgroundColor: "#2c2c2e", color: C.text, borderRadius: 10, paddingHorizontal: 12, height: 36, fontSize: 15 }} />
          {pick !== "actress" && <Pressable onPress={() => { haptic.select(); setPsort(psort === "n" ? "az" : "n"); }} hitSlop={8} style={{ marginLeft: 10 }}><Text style={{ color: C.accent, fontSize: 13 }}>{psort === "n" ? "按数量" : "按名字"} ⇅</Text></Pressable>}
        </View>
        <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 40 }}>
          {pick === "inc" && <Text style={{ color: C.dim, fontSize: 11, marginBottom: 8 }}>选多个标签时要同时满足</Text>}
          {!!sel.length && <>{sect("已选 · 点一下取消")}<View style={{ flexDirection: "row", flexWrap: "wrap", marginBottom: 8 }}>{sel.map(([lab, v, c]) => chipEl(pick, lab + " ✕", v, c))}</View></>}
          {!t && !!rec.length && <>{sect("最近用过")}<View style={{ flexDirection: "row", flexWrap: "wrap", marginBottom: 8 }}>{rec.map(([lab, v, c]) => chipEl(pick, lab, v, c))}</View></>}
          {!!(sel.length || (!t && rec.length)) && sect(t ? "搜索结果" : "全部")}
          <View style={{ flexDirection: "row", flexWrap: "wrap" }}>{rest.slice(0, 400).map(([lab, v, c]) => chipEl(pick, lab, v, c))}</View>
          {!rest.length && !sel.length && <Text style={{ color: C.dim, textAlign: "center", marginTop: 30 }}>{t ? "没有匹配的" : "暂无"}</Text>}
          {rest.length > 400 && <Text style={{ color: C.dim, fontSize: 12, textAlign: "center", marginTop: 10 }}>还有 {rest.length - 400} 个，用上面搜索找</Text>}
        </ScrollView>
      </View>
    );
  })();
  const sheetEl = (
    <Modal visible={sheet} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => { setSheet(false); setPick(null); }}>
      <View style={{ flex: 1, paddingTop: MODAL_TOP, backgroundColor: "#1c1c1e" }}>
        {pickerEl || <>
        <View style={{ flexDirection: "row", alignItems: "center", padding: 16 }}>
          <Press onPress={() => setFlt({})}><Text style={{ color: C.dim, fontSize: 16 }}>重置</Text></Press>
          <Text style={{ flex: 1, textAlign: "center", color: C.text, fontSize: 17, fontWeight: "600" }}>筛选 · {VSOURCES.find(([k]) => k === src)?.[1]}</Text>
          <Pressable onPress={() => { Keyboard.dismiss(); setSheet(false); }} hitSlop={10} style={{ minHeight: 44, minWidth: 56, justifyContent: "center", alignItems: "flex-end" }}><Text style={{ color: C.accent, fontSize: 16, fontWeight: "600" }}>完成</Text></Pressable>
        </View>
        <ScrollView contentContainerStyle={{ padding: 16, paddingTop: 0, paddingBottom: 40 }}>
          {src === G1 && (facets.cat || []).some(([v]) => isTree(v)) && (() => {
            const cnt = new Map((facets.cat || []).map(([v, n]) => [v, n] as [string, number]));
            return (
              <View style={{ marginBottom: 20 }}>
                <Text style={{ color: C.dim, fontSize: 13, fontWeight: "600", marginBottom: 10 }}>分类 · 按 MissAV 原站</Text>
                {MTREE.filter((p) => cnt.has(p)).map((p) => (
                  <View key={p} style={{ marginBottom: 8 }}>
                    <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
                      {chipEl("cat", p, p, cnt.get(p) || 0)}
                      {(facets.cat || []).filter(([v]) => v.startsWith(p + ">")).map(([v, n]) => chipEl("cat", v.slice(p.length + 1), v, n))}
                    </View>
                  </View>
                ))}
              </View>);
          })()}
          {FACETS.filter(([fk]) => (fk === "cat" ? (facets.cat || []).filter(([v]) => src !== G1 || !isTree(v)) : facets[fk] || []).length).map(([fk, label]) => {
            const all = groupList(fk, fk === "cat" && src === G1 ? facets[fk].filter(([v]) => !isTree(v)) : facets[fk]), long = all.length > SHORT;
            const top = all.slice(0, SHORT), extra = all.filter((x) => isOn(fk, x[1]) && !top.includes(x));
            const n = all.filter(([, v]) => isOn(fk, v)).length;
            return (
              <View key={fk} style={{ marginBottom: 20 }}>
                <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 10 }}>
                  <Text style={{ color: C.dim, fontSize: 13, fontWeight: "600", flex: 1 }}>{label}{n ? <Text style={{ color: C.accent }}>{`  已选 ${n}`}</Text> : null}</Text>
                  {long && <Press onPress={() => { haptic.select(); setPick(fk); setPq(""); setPsort("n"); }}><Text style={{ color: C.accent, fontSize: 13 }}>全部 {all.length} ›</Text></Press>}
                </View>
                <View style={{ flexDirection: "row", flexWrap: "wrap" }}>{[...extra, ...top].map(([lab, v, c]) => chipEl(fk, lab, v, c))}</View>
              </View>
            );
          })}
          {!Object.values(facets).some((v) => v.length) && <Text style={{ color: C.dim, textAlign: "center", marginTop: 40 }}>正在读取可用的筛选项</Text>}
        </ScrollView></>}
      </View>
    </Modal>
  );
  const dice = (
    <Pressable onPress={() => { haptic.select(); setSeed(newSeed()); if (m.k !== "random") setMetric("random"); }} hitSlop={8}
      style={{ position: "absolute", right: 18, bottom: 18, height: 48, paddingHorizontal: 20, borderRadius: 999, backgroundColor: C.accentBg, alignItems: "center", justifyContent: "center" }}>
      <Text style={{ color: "#fff", fontSize: 16, fontWeight: "700" }}>🎲 随机</Text>
    </Pressable>
  );
  const listRef = useRef<any>(null), topKey = useRef("");
  // switching boards/filters keeps the list mounted (no remount flash) but jumps back to the top
  useEffect(() => { if (shown.key && shown.key !== topKey.current) { topKey.current = shown.key; listRef.current?.scrollToOffset?.({ offset: 0, animated: false }); } }, [shown.key]);
  return (<View style={{ flex: 1 }}>{sheetEl}
    <CatDrawer open={drawer} onClose={() => setDrawer(false)} counts={facets.cat51} themes={(facets.inc || []).slice(0, 40)}
      cur={curCat} curTag={curTag} pick={pickCat} pickTag={pickTag} />
    <FlashList ref={listRef} data={shown.key === key ? shown.items : []} numColumns={1} keyExtractor={(v) => v.id}
      contentInsetAdjustmentBehavior="automatic" keyboardDismissMode="on-drag" style={{ backgroundColor: C.bg }} contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: TAB_PAD }}
      ListHeaderComponent={header} onEndReachedThreshold={1.5}
      refreshing={false} onRefresh={() => { if (m.k === "random") setSeed(newSeed()); else { cache.delete(key); load(1, key, { src, metric: m.k, win: effWin, q: q.trim(), flt }); } }}
      onEndReached={() => { if (shown.key === key && shown.more && !busy && shown.items.length) load(shown.page + 1, key, { src, metric: m.k, win: effWin, q: q.trim(), flt }); }}
      ListEmptyComponent={busy || (shown.key !== key && !err) ? <View>{Array.from({ length: 4 }, (_, i) => <View key={i} style={{ width: cw, height: cw * 9 / 16, marginBottom: 16, borderRadius: 16, backgroundColor: C.card, opacity: 0.6 }} />)}</View> : !err ? <Text style={{ color: C.dim, textAlign: "center", marginTop: 40 }}>没有结果</Text> : null}
      ListFooterComponent={busy && shown.page >= 1 && shown.items.length ? <ActivityIndicator style={{ margin: 20 }} color={C.dim} /> : null}
      renderItem={({ item: v, index }) => PLAIN.has(v.id.split(":")[0]) ? <ListCard v={v} w={cw} q={q} onPress={() => open(v)} /> : <Card v={v} w={cw} q={q} rank={m.k !== "new" && m.k !== "random" && !q.trim() ? index : undefined} onPress={() => open(v)} />}
    /><EdgeSwipe onOpen={() => (src === G2 ? setDrawer(true) : setSheet(true))} />
    {dice}</View>
  );
}
