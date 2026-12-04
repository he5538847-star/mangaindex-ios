import { MODAL_TOP } from "../../../lib/ui";
import { FlashList } from "@shopify/flash-list";
import { useNavigation } from "expo-router";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Modal, ActivityIndicator, Keyboard, Pressable, ScrollView, Text, TextInput, View, useWindowDimensions } from "react-native";
import { ActionSheetIOS } from "../../../lib/sheet";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, { useAnimatedStyle, withSpring } from "react-native-reanimated";
import { Item, catalog, fmt, img, primary, section } from "../../../lib/api";
import { prefetchCovers } from "../../../lib/RImage";
import { WorkLink } from "../../../lib/Card";
import { Cover } from "../../../lib/Cover";
import { C, Press, haptic, TAB_PAD } from "../../../lib/ui";
import { Videos } from "../../../lib/Videos";
import { Novels } from "../../../lib/Novels";
import { WebNovels } from "../../../lib/WebNovels";
import { GlobalSearch } from "../../../lib/Search";
import { applyVideoFilter } from "../../../lib/vbus";
import { newSeed, randomPage } from "../../../lib/rnd";
import { VIEW_CFG, onViewable, warmVisible } from "../../../lib/warm";
import { markSeen, prefParam, profile, reweight, seenList } from "../../../lib/taste";
import { Heart } from "../../../lib/likes";
import { MangaFilter } from "../../../lib/MangaFilter";
import { EdgeSwipe } from "../../../lib/EdgeSwipe";
import { SectionSwipe } from "../../../lib/SectionSwipe";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { HText, clicked } from "../../../lib/searchkit";

type Opt = readonly [string, string];
type Board = { key: string; label: string; ready: boolean; metrics: Opt[]; windows: Opt[]; sources?: Opt[]; sourceTitle?: string };
// Mirrors the site's sections: 漫画 hub (JM+Bika) → 黄漫, 全站漫画 (拷贝) → 正经漫画, plus 视频 / 轻小说 (later).
const BOARDS: Board[] = [
  { key: "adult", label: "黄漫", ready: true, metrics: [["likes", "点赞"], ["views", "浏览"], ["like_rate", "点赞率"], ["random", "随机"]],
    windows: [["all", "累计"], ["1", "24 小时"], ["7", "7 天"], ["30", "30 天"]], sources: [["all", "全部来源"], ["JM", "JM"], ["Bika", "Bika"]], sourceTitle: "来源" },
  { key: "normal", label: "正经漫画", ready: true, metrics: [["score", "综合"], ["hot", "热度"], ["rating", "评分"], ["random", "随机"]],
    windows: [["all", "累计"], ["1", "24 小时"], ["7", "7 天"], ["30", "30 天"], ["90", "90 天"], ["180", "半年"], ["365", "一年"]] },  // 12-01 his call: no 类型 picker, always 全部
  { key: "video", label: "视频", ready: false, metrics: [], windows: [] },
  { key: "webnovel", label: "网文", ready: false, metrics: [], windows: [] },   // 12-01: 起点 + 番茄 (lib/WebNovels)
  { key: "novel", label: "轻小说", ready: false, metrics: [], windows: [] },
];
type Slot = { items: Item[]; page: number; more: boolean; at: number };
const cache = new Map<string, Slot>();
// JM 类型 (JM's own tags, Traditional). "nokr" = everything except 韓漫.
const KINDS: Opt[] = [["", "全部类型"], ["nokr", "排除韩漫"], ["韓漫", "只看韩漫"], ["同人", "同人"], ["單本", "单本"], ["短篇", "短篇"]];
const kindParams = (k: string) => (k === "nokr" ? { exc: "韓漫" } : k ? { inc: k } : {});

function Segmented({ options, value, onChange, onReselect }: { options: Opt[]; value: string; onChange: (v: string) => void; onReselect?: (v: string) => void }) {
  const [w, setW] = useState(0), i = Math.max(0, options.findIndex(([k]) => k === value)), seg = w / options.length;
  const ind = useAnimatedStyle(() => ({ transform: [{ translateX: withSpring(i * seg, { damping: 20, stiffness: 260, mass: 0.7 }) }] }), [i, seg]);
  return (
    <View onLayout={(e) => setW(e.nativeEvent.layout.width - 4)} style={{ flexGrow: 1, flexShrink: 0, minWidth: options.length * 58, flexDirection: "row", backgroundColor: C.card, borderRadius: 999, padding: 2 }}>
      {w > 0 && <Animated.View style={[{ position: "absolute", top: 2, bottom: 2, left: 2, width: seg, backgroundColor: "#3a3a3c", borderRadius: 999 }, ind]} />}
      {options.map(([k, l]) => (
        <Press key={k} scale={1} onPress={() => { if (k !== value) { haptic.select(); onChange(k); } else if (onReselect) { haptic.select(); onReselect(k); } }} style={{ flex: 1, paddingVertical: 7, alignItems: "center" }}>
          <Text numberOfLines={1} style={{ color: C.text, fontSize: 13, fontWeight: k === value ? "600" : "400" }}>{l}</Text>
        </Press>
      ))}
    </View>
  );
}
const menu = (title: string, opts: Opt[], cur: string, set: (v: string) => void) =>
  ActionSheetIOS.showActionSheetWithOptions({ title, options: [...opts.map(([k, l]) => (k === cur ? "✓ " + l : l)), "取消"], cancelButtonIndex: opts.length, userInterfaceStyle: "dark", tintColor: C.accent },
    (i) => { if (i < opts.length && opts[i][0] !== cur) { haptic.select(); set(opts[i][0]); } });

export default function Home() {
  const nav = useNavigation(), { width } = useWindowDimensions();
  const cols = width > 700 ? 5 : 3, cw = (width - 16 * 2 - 10 * (cols - 1)) / cols;
  const [boardKey, setBoardKey] = useState("adult");
  const board = BOARDS.find((b) => b.key === boardKey)!;
  const [sel, setSel] = useState<Record<string, { metric: string; win: string; src: string; kind?: string }>>(
    Object.fromEntries(BOARDS.filter((b) => b.ready).map((b) => [b.key, { metric: b.metrics[0][0], win: "all", src: b.sources?.[0][0] ?? "" }])));
  const cur = sel[boardKey];
  // 正经漫画 筛选 (12-01 09:48): 地区 / 状态 / 全网评分 single-pick + 标签 multi-pick, from the server's real facets.
  const [mf, setMf] = useState<{ region?: string; status?: string; rated?: string; inc: string[] }>({ inc: [] });
  const [facets, setFacets] = useState<Record<string, [string, number][]>>({}), [fsheet, setFsheet] = useState(false);
  const [mFind, setMFind] = useState(""), [mRecent, setMRecent] = useState<string[]>([]);
  useEffect(() => { AsyncStorage.getItem("recentMainTags").then((r) => r && setMRecent(JSON.parse(r))).catch(() => {}); }, []);
  const mRemember = (t: string) => setMRecent((o) => { const n = [t, ...o.filter((x) => x !== t)].slice(0, 16); AsyncStorage.setItem("recentMainTags", JSON.stringify(n)).catch(() => {}); return n; });
  const [aInc, setAInc] = useState<string[]>([]), [asheet, setAsheet] = useState(false), aIncRef = useRef(aInc); aIncRef.current = aInc;
  const mfKey = boardKey === "normal" ? JSON.stringify(mf) : boardKey === "adult" ? aInc.join(",") : "";
  const mfOn = !!(mf.region || mf.status || mf.rated || mf.inc.length);
  const [q, setQ] = useState(""), [drill, setDrill] = useState(false);
  const bq = drill ? q : "";
  const [seed, setSeed] = useState(newSeed), seedRef = useRef(seed); seedRef.current = seed;
  const key = board.ready ? `${boardKey}|${cur.metric}|${cur.metric === "random" ? "all" : cur.win}|${cur.src}|${cur.kind || ""}|${bq.trim()}|${mfKey}${cur.metric === "random" ? "|r" + seed : ""}` : boardKey;
  const [shown, setShown] = useState<{ key: string; slot: Slot }>({ key: "", slot: { items: [], page: 0, more: true, at: 0 } });
  const slot = shown.slot;
  const [busy, setBusy] = useState(false), [pending, setPending] = useState(1), [err, setErr] = useState("");
  const serial = useRef(0), ctrl = useRef<AbortController | null>(null), busyRef = useRef(false), keyRef = useRef(key);
  const set = (patch: Partial<{ metric: string; win: string; src: string; kind: string }>) => setSel((o) => ({ ...o, [boardKey]: { ...o[boardKey], ...patch } }));

  // Own search field (12-01): the native iOS header search bar's round ✕ swallowed taps.
  const sref = useRef<any>(null), [focus, setFocus] = useState(false), insets = useSafeAreaInsets();
  const closeSearch = () => { Keyboard.dismiss(); sref.current?.blur(); setQ(""); setDrill(false); setFocus(false); };
  const bar = (
    <View style={{ paddingTop: insets.top + 6, paddingHorizontal: 16, paddingBottom: 8, backgroundColor: C.bg }}>
      {!focus && !q && <Text style={{ color: C.text, fontSize: 34, fontWeight: "700", letterSpacing: -0.6, marginBottom: 8 }}>发现</Text>}
      <View style={{ flexDirection: "row", alignItems: "center" }}>
        <TextInput ref={sref} value={q} onChangeText={(t) => { setQ(t); setDrill(false); }} onFocus={() => setFocus(true)} onBlur={() => setFocus(false)}
          placeholder="标题、标签、JM 号" placeholderTextColor={C.dim} autoCapitalize="none" autoCorrect={false} returnKeyType="search" onSubmitEditing={() => Keyboard.dismiss()}
          style={{ flex: 1, height: 38, borderRadius: 19, backgroundColor: C.card, color: C.text, paddingHorizontal: 16, fontSize: 16 }} />
        {(focus || !!q) && <Pressable onPress={closeSearch} hitSlop={10} style={{ minWidth: 44, minHeight: 44, marginLeft: 8, alignItems: "center", justifyContent: "center" }}>
          <Text style={{ color: C.accent, fontSize: 16 }}>取消</Text></Pressable>}
      </View>
    </View>
  );
  void nav;
  const mfRef = useRef(mf); mfRef.current = mf;

  // 随机 (12-02): the server picks from the WHOLE filtered library by this section's own taste (3 of 4 slots),
  // every 4th slot plain random. Taste + seen list are frozen per seed so paging stays stable.
  const tasteBySeed = useRef(new Map<string, Record<string, string>>());
  const tasteFor = (b: string, sd: number) => {
    const k = `${b}|${sd}`; let t = tasteBySeed.current.get(k);
    if (!t) {
      const pr = profile(b === "adult" ? "adult" : "normal");
      t = { rseed: String(sd), pref: prefParam(pr.weights), ln: String(pr.n), seen: seenList().slice(-200).join(",") };
      tasteBySeed.current.set(k, t); if (tasteBySeed.current.size > 8) tasteBySeed.current.delete(tasteBySeed.current.keys().next().value as string);
    }
    return t;
  };
  const fetchPage = (b: string, c: { metric: string; win: string; src: string; kind?: string }, query: string, p: number, signal: AbortSignal, sd?: number): Promise<{ items: Item[]; more: boolean; total?: number }> =>
    c.metric === "random" ? fetchRaw(b, { ...c, win: "all" }, query, p, signal, tasteFor(b, sd ?? seedRef.current)).then((r: any) => {
        if (!r.random) return oldRandom(b, c, query, p, signal, sd);   // server without whole-library 随机
        if (sd == null) markSeen(r.items.map((i: Item) => { const s = primary(i); return `${s.source}:${s.id}`; }));
        return r;
      })
    : fetchRaw(b, c, query, p, signal);
  const oldRandom = (b: string, c: { metric: string; win: string; src: string; kind?: string }, query: string, p: number, signal: AbortSignal, sd?: number): Promise<{ items: Item[]; more: boolean; total?: number }> =>
    randomPage(`${b}|${c.src}|${c.kind || ""}|${query}`, p, sd ?? seedRef.current, (pg) => fetchRaw(b, { ...c, metric: BOARDS.find((x) => x.key === b)!.metrics[0][0], win: "all" }, query, pg, signal))
      .then((r) => { const s = (sd ?? seedRef.current) + p; const items = reweight(r.items, s, (it) => { const x: any = primary(it); return Object.entries(x.tags || {}).filter(([, v]: any) => v?.state === "present" || v === true).map(([t]) => t); }, (it) => { const x = primary(it); return `${x.source}:${x.id}`; }, b === "adult" ? "adult" : "normal"); if (sd == null) markSeen(items.map((i) => { const x = primary(i); return `${x.source}:${x.id}`; })); return { ...r, items }; });
  const fetchRaw = (b: string, c: { metric: string; win: string; src: string; kind?: string }, query: string, p: number, signal: AbortSignal, rnd?: Record<string, string>): Promise<{ items: Item[]; more: boolean; total?: number; random?: boolean }> =>
    b === "normal" ? section("manga_main", { metric: rnd ? "score" : c.metric, window: c.win, page: p, q: query, extra: { region: mfRef.current.region || "", status: mfRef.current.status || "", rated: mfRef.current.rated || "", inc: mfRef.current.inc.join(","), ...(rnd || {}) } }, signal)
        .then((r) => { if (r.facets) setFacets(r.facets); return r; })
      : (() => { const k: { inc?: string; exc?: string } = c.src === "JM" ? kindParams(c.kind || "") : {};
          const inc = [...aIncRef.current, ...(k.inc ? [k.inc] : [])].join(",");
          return catalog({ q: query, metric: rnd ? "likes" : c.metric, window: c.win, page: p, source: c.src, ...(inc ? { inc } : {}), ...(k.exc ? { exc: k.exc } : {}), extra: rnd }, signal); })();

  // 随机 pre-pick (12-02): while he looks at this batch, the next batch is fetched with the next seed and its
  // 目录 warmed, so the next 🎲 tap shows instantly (cache hit) and opening any card is instant too.
  const nextSeed = useRef(newSeed());
  const prepNext = (k: string, b: string, c: { metric: string; win: string; src: string; kind?: string }, query: string) => {
    const sd = newSeed(); nextSeed.current = sd;
    const nk = k.replace(/\|r\d+$/, "|r" + sd);
    setTimeout(() => fetchPage(b, c, query, 1, new AbortController().signal, sd).then((r) => {
      cache.set(nk, { items: r.items, page: 1, more: r.more, at: Date.now() });
      warmVisible(r.items.slice(0, 9).map((it) => primary(it) as any));
    }).catch(() => {}), 800);
  };
  const rollSeed = () => setSeed(nextSeed.current === seedRef.current ? newSeed() : nextSeed.current);

  const load = useCallback(async (p: number, k: string, b: string, c: { metric: string; win: string; src: string; kind?: string }, query: string) => {
    if (p > 1 && busyRef.current) return;
    ctrl.current?.abort(); const ac = new AbortController(); ctrl.current = ac;
    const n = ++serial.current; busyRef.current = true; setBusy(true); setPending(p); setErr("");
    try {
      const r = await fetchPage(b, c, query, p, ac.signal);
      if (n !== serial.current || keyRef.current !== k) return;
      const prev = p === 1 ? [] : cache.get(k)?.items || [], seen = new Set<string>();
      const s: Slot = { items: [...prev, ...r.items].filter((i) => !seen.has(i.key) && !!seen.add(i.key)), page: p, more: r.more, at: Date.now() };
      cache.set(k, s); setShown({ key: k, slot: s });
      prefetchCovers(r.items.map((i) => { const s0 = primary(i); return s0?.cover ? img(s0.cover) : undefined; }));
      if (c.metric === "random" && p === 1) prepNext(k, b, c, query);
    } catch (e: any) { if (n === serial.current && e?.name !== "AbortError") setErr(e.message || "加载失败"); }
    if (n === serial.current) { busyRef.current = false; setBusy(false); }
  }, []);

  useEffect(() => {
    keyRef.current = key; ctrl.current?.abort(); serial.current++; busyRef.current = false; setBusy(false); setErr("");
    if (!board.ready) { setShown({ key, slot: { items: [], page: 0, more: false, at: 0 } }); return; }
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < 10 * 60e3) { setShown({ key, slot: hit }); if (cur.metric === "random") prepNext(key, boardKey, cur, bq.trim()); return; }
    const t = setTimeout(() => load(1, key, boardKey, cur, bq.trim()), bq ? 300 : 0);
    return () => clearTimeout(t);
  }, [key]);
  useEffect(() => () => ctrl.current?.abort(), []);

  const tabs = (
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 10 }}>
        {BOARDS.map((b) => {
          const on = b.key === boardKey;
          return (
            <Press key={b.key} scale={0.95} onPress={() => { if (!on) { haptic.select(); setBoardKey(b.key); } }} style={{ marginRight: 18, paddingVertical: 4 }}>
              <Text style={{ color: on ? C.text : C.dim, fontSize: 17, fontWeight: on ? "700" : "500" }}>{b.label}</Text>
              <View style={{ height: 3, borderRadius: 2, marginTop: 4, backgroundColor: on ? C.accent : "transparent" }} />
            </Press>
          );
        })}
      </ScrollView>
  );
  const warmCb = useRef(onViewable((it: any) => primary(it) as any)).current;
  const step = (d: number) => { const i = BOARDS.findIndex((b) => b.key === boardKey), n = BOARDS[i + d]; if (n) setBoardKey(n.key); };
  const wrap = (el: any) => <View style={{ flex: 1, backgroundColor: C.bg }}>{bar}<SectionSwipe onPrev={() => step(-1)} onNext={() => step(1)}>{el}</SectionSwipe></View>;
  // 网文 searches its own list (the global search doesn't cover 网文 yet)
  if (boardKey === "novel") return wrap(<Novels tabs={<View style={{ paddingBottom: 4 }}>{tabs}</View>} q={q} />);
  if (boardKey === "webnovel") return wrap(<WebNovels tabs={<View style={{ paddingBottom: 4 }}>{tabs}</View>} q={q} />);
  if (q.trim() && !drill) return wrap(<GlobalSearch q={q} onQuery={(w) => { setQ(w); setDrill(false); }} onMore={(b, src) => { setDrill(true); if (b === "video") { setBoardKey("video"); if (src) setTimeout(() => applyVideoFilter({ src, flt: {} }), 150); } else { setBoardKey(b); if (b === "adult") set({ src: "all" }); } }} />);
  if (boardKey === "video") return wrap(<Videos tabs={<View style={{ paddingBottom: 4 }}>{tabs}</View>} q={bq} onQuery={(w) => setQ(w)} />);
  const header = (
    <View style={{ paddingBottom: 12 }}>
      {tabs}
      {board.ready && (
        <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", rowGap: 8 }}>
          <Segmented options={board.metrics} value={cur.metric} onChange={(m) => { if (m === "random") rollSeed(); set({ metric: m }); }} onReselect={(m) => m === "random" && rollSeed()} />
          {board.sources && <Press onPress={() => menu(board.sourceTitle!, board.sources!, cur.src, (v) => set({ src: v }))} style={{ marginLeft: 6, backgroundColor: C.card, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 7 }}>
            <Text style={{ color: cur.src === board.sources[0][0] ? C.text : C.accent, fontSize: 13, fontWeight: "600" }}>{board.sources.find(([k]) => k === cur.src)?.[1]} ▾</Text>
          </Press>}
          {boardKey === "adult" && cur.src === "JM" && <Press onPress={() => menu("JM 类型", KINDS, cur.kind || "", (v) => set({ kind: v }))} style={{ marginLeft: 6, backgroundColor: C.card, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 7 }}>
            <Text style={{ color: cur.kind ? C.accent : C.text, fontSize: 13, fontWeight: "600" }}>{cur.kind ? KINDS.find(([k]) => k === cur.kind)?.[1] : "类型"} ▾</Text>
          </Press>}
          {cur.metric !== "random" && <Press onPress={() => menu("时间范围", board.windows, cur.win, (v) => set({ win: v }))} style={{ marginLeft: 6, backgroundColor: C.card, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 7 }}>
            <Text style={{ color: cur.win === "all" ? C.text : C.accent, fontSize: 13, fontWeight: "600" }}>{board.windows.find(([k]) => k === cur.win)?.[1]} ▾</Text>
          </Press>}
          {boardKey === "adult" && <Press onPress={() => setAsheet(true)} style={{ marginLeft: 6, backgroundColor: C.card, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 7 }}>
            <Text style={{ color: aInc.length ? C.accent : C.text, fontSize: 13, fontWeight: "600" }}>筛选{aInc.length ? " · " + aInc.length : ""}</Text>
          </Press>}
          {boardKey === "normal" && <Press onPress={() => setFsheet(true)} style={{ marginLeft: 6, backgroundColor: C.card, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 7 }}>
            <Text style={{ color: mfOn ? C.accent : C.text, fontSize: 13, fontWeight: "600" }}>筛选{mfOn ? " · " + ([mf.region, mf.status, mf.rated && "有评分"].filter(Boolean).length + mf.inc.length) : ""}</Text>
          </Press>}
          <View style={{ width: 22, marginLeft: 4, alignItems: "center" }}>{busy ? <ActivityIndicator size="small" color={C.dim} /> : null}</View>
        </View>
      )}
      {!!err && <Press onPress={() => load(1, key, boardKey, cur, bq.trim())} style={{ marginTop: 10 }}><Text style={{ color: "#ff453a" }}>{err} · 点此重试</Text></Press>}
    </View>
  );
  const placeholder = !board.ready && (
    <View style={{ alignItems: "center", marginTop: 80 }}>
      <Text style={{ color: C.text, fontSize: 17, fontWeight: "600" }}>{board.label}马上来</Text>
      <Text style={{ color: C.dim, marginTop: 8 }}>先在网站上看，App 版下一阶段做</Text>
    </View>
  );
  // Floating 随机 button (12-01): random picks inside the current filters; tap again for a new batch.
  const dice = board.ready && (
    <Pressable onPress={() => { haptic.select(); rollSeed(); if (cur.metric !== "random") set({ metric: "random" }); }} hitSlop={8}
      style={{ position: "absolute", right: 18, bottom: 18, height: 48, paddingHorizontal: 20, borderRadius: 999, backgroundColor: C.accentBg, alignItems: "center", justifyContent: "center" }}>
      <Text style={{ color: "#fff", fontSize: 16, fontWeight: "700" }}>🎲 随机</Text>
    </Pressable>
  );
  return wrap(<View style={{ flex: 1 }}>
    <FlashList key={shown.key} data={slot.items} numColumns={cols} keyExtractor={(i) => i.key}
      onViewableItemsChanged={warmCb} viewabilityConfig={VIEW_CFG}
      contentInsetAdjustmentBehavior="automatic" keyboardDismissMode="on-drag"
      style={{ backgroundColor: C.bg }} contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: TAB_PAD }}
      ListHeaderComponent={header}
      refreshing={false} onRefresh={() => { if (!board.ready) return; if (cur.metric === "random") rollSeed(); else { cache.delete(key); load(1, key, boardKey, cur, bq.trim()); } }}
      onEndReachedThreshold={1.5}
      onEndReached={() => { if (board.ready && shown.key === key && slot.more && !busyRef.current && slot.items.length) load(slot.page + 1, key, boardKey, cur, bq.trim()); }}
      ListEmptyComponent={placeholder || (busy ? <View style={{ flexDirection: "row", flexWrap: "wrap" }}>{Array.from({ length: 12 }, (_, i) => <View key={i} style={{ width: cw, height: cw * 4 / 3 + 34, marginLeft: i % cols ? 10 : 0, marginBottom: 14, backgroundColor: C.card, borderRadius: 8, opacity: 0.6 }} />)}</View> : !err ? <Text style={{ color: C.dim, textAlign: "center", marginTop: 40 }}>没有结果</Text> : null)}
      ListFooterComponent={busy && pending > 1 ? <ActivityIndicator style={{ margin: 20 }} color={C.dim} /> : null}
      renderItem={({ item, index }) => {
        const s: any = primary(item);
        const stat = s.stat || fmt(cur?.metric === "views" ? s.views : s.likes);
        return (
          <View style={{ width: cw, marginBottom: 14, marginLeft: index % cols ? 10 : 0 }}>
            <WorkLink source={s.source} id={s.id} onOpen={() => bq.trim() && clicked(bq, item.key)}>
              <Cover uri={s.cover} title={s.title} w={cw} />
              <HText text={s.title} hl={(item as any).hl} q={bq} numberOfLines={2} style={{ color: C.text, fontSize: 13, marginTop: 6, height: 34 }} />
              <Text numberOfLines={1} style={{ color: C.dim, fontSize: 11 }}>{(item as any).fuzzy ? "近似匹配 · " : ""}{boardKey === "adult" && cur.src === "all" ? s.source + " · " : ""}{s.badge ? s.badge + " · " : ""}{stat}</Text>
            </WorkLink>
            <View style={{ position: "absolute", top: 2, right: 2, backgroundColor: "rgba(0,0,0,0.45)", borderRadius: 16 }}>
              <Heart id={`${s.source}:${s.id}`} size={16} info={{ kind: "manga", sec: boardKey === "adult" ? "adult" : "normal", src: s.source, title: s.title, tags: Object.entries(s.tags || {}).filter(([, v]: any) => v?.state === "present" || v === true).map(([t]) => t), people: s.author ? [s.author] : [] }} />
            </View>
          </View>
        );
      }}
    />
    {dice}
    {board.ready && (boardKey === "adult" || boardKey === "normal") && <EdgeSwipe onOpen={() => (boardKey === "adult" ? setAsheet(true) : setFsheet(true))} />}
    {boardKey === "adult" && <MangaFilter open={asheet} inc={aInc} onChange={setAInc} onClose={() => setAsheet(false)} />}
    {fsheet && <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setFsheet(false)}>
      <View style={{ flex: 1, paddingTop: MODAL_TOP, backgroundColor: C.bg }}>
        <View style={{ flexDirection: "row", alignItems: "center", padding: 16 }}>
          <Pressable onPress={() => setMf({ inc: [] })} hitSlop={10} style={{ minHeight: 44, justifyContent: "center" }}><Text style={{ color: C.accent, fontSize: 16 }}>重置</Text></Pressable>
          <Text style={{ flex: 1, textAlign: "center", color: C.text, fontSize: 17, fontWeight: "700" }}>筛选</Text>
          <Pressable onPress={() => setFsheet(false)} hitSlop={10} style={{ minHeight: 44, justifyContent: "center" }}><Text style={{ color: C.accent, fontSize: 16, fontWeight: "700" }}>完成</Text></Pressable>
        </View>
        <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 40 }}>
          {([["region", "地区"], ["status", "状态"], ["rated", "全网评分"]] as const).map(([k, label]) => (facets[k] || []).length ? (
            <View key={k} style={{ marginBottom: 18 }}>
              <Text style={{ color: C.dim, fontSize: 13, marginBottom: 8 }}>{label}</Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
                {(facets[k] || []).map(([v, n]) => { const on = (mf as any)[k] === v; const name = k === "rated" ? (v === "1" ? "有评分" : "暂无评分") : v;
                  return <Pressable key={v} onPress={() => { haptic.select(); setMf((o) => ({ ...o, [k]: on ? undefined : v })); }} style={{ minHeight: 36, justifyContent: "center", paddingHorizontal: 12, marginRight: 8, marginBottom: 8, borderRadius: 18, backgroundColor: on ? C.accent : C.card }}>
                    <Text style={{ color: on ? "#fff" : C.text, fontSize: 14 }}>{name} <Text style={{ color: on ? "#fff" : C.dim, fontSize: 12 }}>{n}</Text></Text></Pressable>; })}
              </View>
            </View>) : null)}
          {(() => {
            const counts = new Map(facets.tags || []), f = mFind.trim().toLowerCase();
            const chip = (t: string) => { const on = mf.inc.includes(t), n = counts.get(t);
              return <Pressable key={t} onPress={() => { haptic.select(); if (!on) mRemember(t); setMf((o) => ({ ...o, inc: on ? o.inc.filter((x) => x !== t) : [...o.inc, t] })); }} style={{ minHeight: 36, justifyContent: "center", paddingHorizontal: 12, marginRight: 8, marginBottom: 8, borderRadius: 18, backgroundColor: on ? C.accent : C.card }}>
                <Text style={{ color: on ? "#fff" : C.text, fontSize: 14 }}>{t}{on ? " ✕" : ""}{n != null && !on ? <Text style={{ color: C.dim, fontSize: 12 }}> {n}</Text> : null}</Text></Pressable>; };
            const row = (title: string, list: string[]) => list.length ? <View style={{ marginBottom: 18 }}><Text style={{ color: C.dim, fontSize: 13, marginBottom: 8 }}>{title}</Text><View style={{ flexDirection: "row", flexWrap: "wrap" }}>{list.map(chip)}</View></View> : null;
            const all = (facets.tags || []).map(([t]) => t);
            return <View>
              <TextInput value={mFind} onChangeText={setMFind} placeholder="搜标签" placeholderTextColor={C.dim} autoCapitalize="none" autoCorrect={false}
                style={{ marginBottom: 14, height: 38, borderRadius: 19, backgroundColor: C.card, color: C.text, paddingHorizontal: 16, fontSize: 15 }} />
              {row("已选（同时满足）", mf.inc)}
              {f ? row("搜索结果", all.filter((t) => t.toLowerCase().includes(f) && !mf.inc.includes(t))) || <Text style={{ color: C.dim }}>没有这个标签</Text>
                : <>{row("最近用过", mRecent.filter((t) => !mf.inc.includes(t)))}{row("标签（数字 = 当前筛选下的部数）", all.filter((t) => !mf.inc.includes(t)))}</>}
            </View>;
          })()}
          {!Object.keys(facets).length && <Text style={{ color: C.dim, textAlign: "center", marginTop: 40 }}>分类加载中…</Text>}
        </ScrollView>
      </View>
    </Modal>}
  </View>);
}
