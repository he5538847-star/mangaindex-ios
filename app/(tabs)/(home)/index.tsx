import { MODAL_TOP } from "../../../lib/ui";
import { FlashList } from "@shopify/flash-list";
import { useNavigation } from "expo-router";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Alert, Modal, ActivityIndicator, Keyboard, Platform, Pressable, ScrollView, Text, TextInput, View, useWindowDimensions } from "react-native";
import { ActionSheetIOS } from "../../../lib/sheet";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, { SlideInDown, SlideOutDown, useAnimatedStyle, withSpring } from "react-native-reanimated";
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
import { cap } from "../../../lib/lru";
import { useFocusEffect } from "expo-router";
import { useStore } from "../../../lib/store";
import { useHistory } from "../../../lib/history";
import { Combo, comboList, deleteCombo, freshCount, getHideSeen, hiddenIds, hide, isHidden, liveTotal, saveCombo, setHideSeen, setLive, unhide, updateCombo, usePrefs } from "../../../lib/prefs";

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
type Slot = { items: Item[]; page: number; more: boolean; at: number; note?: string };
// 正在火 (12-05): real 7-day gains from the hourly snapshots (likes for 黄漫, 热度 for 正经), never estimated;
// when a window has too little data the server says so (shown under the bar).
const HOT: Record<string, { metric: string; win: string }> = { adult: { metric: "likes", win: "7" }, normal: { metric: "hot", win: "7" } };
const tagsOf = (s: any): string[] => Object.entries(s?.tags || {}).filter(([, v]: any) => v?.state === "present" || v === true).map(([t]) => t);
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
  // 12-05: 不感兴趣 works never show; 「隐藏看过」 also drops works he has opened (阅读历史 / 进度, synced per account)
  usePrefs();
  const { prog } = useStore(), { items: hist } = useHistory(), hideSeen = getHideSeen();
  const seenSet = useMemo(() => { const x = new Set(Object.keys(prog)); for (const h of hist) if (h.kind === "manga") x.add(h.key.slice(6)); return x; }, [prog, hist]);
  const visible = slot.items.filter((it) => { const s0 = primary(it), id = `${s0.source}:${s0.id}`; return !isHidden(id) && !(hideSeen && seenSet.has(id)); });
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
      const sec = b === "adult" ? "adult" : "normal";
      t = { rseed: String(sd), pref: prefParam(pr.weights), ln: String(pr.n), seen: [...hiddenIds(sec, 60), ...seenList().slice(-200)].join(",") };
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
      cache.set(nk, { items: r.items, page: 1, more: r.more, at: Date.now() }); cap(cache, 60);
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
      const s: Slot = { items: [...prev, ...r.items].filter((i) => !seen.has(i.key) && !!seen.add(i.key)), page: p, more: r.more, at: Date.now(), note: (r as any).note || (p > 1 ? cache.get(k)?.note : undefined) };
      cache.set(k, s); cap(cache, 60); setShown({ key: k, slot: s });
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
  // hidden cards leave holes: keep loading until the screen is full again (bounded)
  useEffect(() => { if (board.ready && shown.key === key && slot.more && !busyRef.current && slot.items.length && visible.length < 18 && slot.page < 15) load(slot.page + 1, key, boardKey, cur, bq.trim()); }, [visible.length, shown.key, slot.page]);

  // 推荐理由 (12-05): in 随机, each card says why — the liked tags it shares — or that it is an exploration pick
  const likeW = useMemo(() => new Map(profile(boardKey === "adult" ? "adult" : "normal").weights.filter(([, x]) => x > 0)), [boardKey, seed]);
  const reason = (s0: any) => { const hits = tagsOf(s0).filter((t) => likeW.has(t)).sort((a, b) => likeW.get(b)! - likeW.get(a)!).slice(0, 2);
    return hits.length ? { t: "因为你喜欢 " + hits.join("·"), on: true } : { t: likeW.size ? "随机探索" : "随机", on: false }; };

  // 不感兴趣 (long-press a card), with 撤销
  const [undo, setUndo] = useState<{ label: string; run: () => void } | null>(null), undoT = useRef<any>(null);
  const offerUndo = (label: string, run: () => void) => { clearTimeout(undoT.current); setUndo({ label, run }); undoT.current = setTimeout(() => setUndo(null), 5000); };
  const cardMenu = (s0: any) => { haptic.long(); ActionSheetIOS.showActionSheetWithOptions({ title: s0.title, message: "不感兴趣：这部以后不再出现，随机也会少推同类标签", options: ["不感兴趣", "取消"], destructiveButtonIndex: 0, cancelButtonIndex: 1, userInterfaceStyle: "dark" }, (i) => {
    if (i !== 0) return; const id = `${s0.source}:${s0.id}`;
    haptic.warn(); hide(id, { sec: boardKey === "adult" ? "adult" : "normal", title: s0.title, tags: tagsOf(s0) });
    offerUndo(`已隐藏「${s0.title}」`, () => unhide(id)); }); };

  // 保存的筛选组合 + 「新 N」 (12-05): N = works now matching the combo's filters minus the count when he last opened it
  const combos = comboList();
  const sig = (b: string, c: { metric: string; win: string; src: string; kind?: string }, ai?: string[], m?: { region?: string; status?: string; rated?: string; inc: string[] }) =>
    [b, c.metric, c.metric === "random" ? "all" : c.win, c.src || "", c.kind || "", b === "adult" ? [...(ai || [])].sort().join(",") : "", b === "normal" ? [m?.region || "", m?.status || "", m?.rated || "", [...(m?.inc || [])].sort().join(",")].join("|") : ""].join("#");
  const curSig = board.ready ? sig(boardKey, cur, aInc, mf) : "";
  const comboTotal = async (c: Combo): Promise<number> => {
    if (c.board === "normal") return (await section("manga_main", { metric: "score", window: "all", page: 1, extra: { region: c.mf?.region || "", status: c.mf?.status || "", rated: c.mf?.rated || "", inc: (c.mf?.inc || []).join(",") } })).total;
    const k: { inc?: string; exc?: string } = c.sel.src === "JM" ? kindParams(c.sel.kind || "") : {};
    const inc = [...(c.aInc || []), ...(k.inc ? [k.inc] : [])].join(",");
    return (await catalog({ metric: "likes", window: "all", page: 1, source: c.sel.src, ...(inc ? { inc } : {}), ...(k.exc ? { exc: k.exc } : {}) })).total;
  };
  const refreshCombos = async () => { for (const c of comboList()) { const l = liveTotal(c.id); if (l && Date.now() - l.at < 30 * 60e3) continue;
    try { const t = await comboTotal(c); setLive(c.id, t); if (c.seenTotal == null) updateCombo(c.id, { seenTotal: t }); } catch {} } };
  useFocusEffect(useCallback(() => { refreshCombos(); }, [combos.length]));
  const openCombo = (c: Combo) => {
    haptic.select(); setQ(""); setDrill(false); setBoardKey(c.board); setSel((o) => ({ ...o, [c.board]: { ...c.sel } }));
    if (c.board === "adult") setAInc(c.aInc || []); else setMf(c.mf || { inc: [] });
    if (c.sel.metric === "random") rollSeed();
    const l = liveTotal(c.id); updateCombo(c.id, { seenAt: Date.now(), ...(l ? { seenTotal: l.total } : {}) });
    comboTotal(c).then((t) => { setLive(c.id, t); updateCombo(c.id, { seenTotal: t }); }).catch(() => {});
  };
  const comboName = () => {
    const m = board.metrics.find(([k]) => k === cur.metric)?.[1] || "", w = cur.metric !== "random" && cur.win !== "all" ? board.windows.find(([k]) => k === cur.win)?.[1] : "";
    const bits = boardKey === "adult" ? [cur.src !== "all" ? cur.src : "", cur.src === "JM" && cur.kind ? KINDS.find(([k]) => k === cur.kind)?.[1] : "", ...aInc]
      : [mf.region, mf.status, mf.rated === "1" ? "有评分" : mf.rated ? "暂无评分" : "", ...mf.inc];
    return [board.label, ...bits.filter(Boolean), m, w].filter(Boolean).join("·").slice(0, 40);
  };
  const addCombo = () => {
    const make = (name: string) => { const c = saveCombo({ name: name.trim() || comboName(), board: boardKey as "adult" | "normal", sel: { ...cur }, aInc: boardKey === "adult" ? [...aInc] : undefined, mf: boardKey === "normal" ? { ...mf, inc: [...mf.inc] } : undefined });
      haptic.select(); comboTotal(c).then((t) => { setLive(c.id, t); updateCombo(c.id, { seenTotal: t }); }).catch(() => {}); };
    if (Platform.OS === "ios") Alert.prompt("保存这个筛选组合", "起个名字（留空就用自动名）", [{ text: "取消", style: "cancel" }, { text: "保存", onPress: (v?: string) => make(v || "") }], "plain-text", comboName());
    else make(comboName());
  };
  const comboMenu = (c: Combo) => { haptic.long(); ActionSheetIOS.showActionSheetWithOptions({ title: c.name, options: [...(Platform.OS === "ios" ? ["重命名"] : []), "用当前筛选覆盖", "删除这个组合", "取消"], destructiveButtonIndex: Platform.OS === "ios" ? 2 : 1, cancelButtonIndex: Platform.OS === "ios" ? 3 : 2, userInterfaceStyle: "dark" }, (i) => {
    const o = Platform.OS === "ios" ? i : i + 1;
    if (o === 0) Alert.prompt("重命名", undefined, [{ text: "取消", style: "cancel" }, { text: "好", onPress: (v?: string) => v?.trim() && updateCombo(c.id, { name: v.trim() }) }], "plain-text", c.name);
    if (o === 1 && board.ready && (boardKey === "adult" || boardKey === "normal")) { updateCombo(c.id, { board: boardKey as "adult" | "normal", sel: { ...cur }, aInc: boardKey === "adult" ? [...aInc] : undefined, mf: boardKey === "normal" ? { ...mf, inc: [...mf.inc] } : undefined, seenTotal: undefined }); setTimeout(refreshCombos, 50); }
    if (o === 2) { haptic.warn(); deleteCombo(c.id); offerUndo(`已删除组合「${c.name}」`, () => saveCombo({ name: c.name, board: c.board, sel: c.sel, aInc: c.aInc, mf: c.mf, seenTotal: c.seenTotal })); }
  }); };
  const chip = (label: string, on: boolean, onPress: () => void, onLongPress?: () => void, badge?: number) => (
    <Press key={label} onPress={onPress} onLongPress={onLongPress} delayLongPress={350} style={{ marginRight: 6, backgroundColor: on ? C.accentBg : C.card, borderRadius: 999, paddingHorizontal: 11, paddingVertical: 6, flexDirection: "row", alignItems: "center" }}>
      <Text numberOfLines={1} style={{ color: on ? "#fff" : C.text, fontSize: 13, fontWeight: "600", maxWidth: 180 }}>{label}</Text>
      {!!badge && <Text style={{ marginLeft: 5, backgroundColor: "#ff375f", color: "#fff", fontSize: 11, fontWeight: "700", paddingHorizontal: 5, paddingVertical: 1, borderRadius: 8, overflow: "hidden" }}>新 {badge}</Text>}
    </Press>);
  const hot = HOT[boardKey], isHot = !!hot && cur.metric === hot.metric && cur.win === hot.win;

  const listRef = useRef<any>(null), topKey = useRef("");
  // switching boards/filters keeps the list mounted (no remount flash) but jumps back to the top
  useEffect(() => { if (shown.key && shown.key !== topKey.current) { topKey.current = shown.key; listRef.current?.scrollToOffset?.({ offset: 0, animated: false }); } }, [shown.key]);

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
      {board.ready && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={{ marginTop: 8 }}>
          {chip("🔥 正在火", isHot, () => { haptic.select(); set(isHot ? { win: "all" } : { ...hot }); })}
          {chip(hideSeen ? "✓ 隐藏看过" : "隐藏看过", hideSeen, () => { haptic.select(); setHideSeen(!hideSeen); })}
          {combos.map((c) => chip(c.name, sig(c.board, c.sel, c.aInc, c.mf) === curSig, () => openCombo(c), () => comboMenu(c), freshCount(c)))}
          {chip("＋ 存组合", false, addCombo)}
        </ScrollView>
      )}
      {!!slot.note && cur.metric !== "random" && cur.win !== "all" && <Text style={{ color: C.dim, fontSize: 12, marginTop: 8 }}>ⓘ {slot.note}</Text>}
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
    <FlashList ref={listRef} key={"c" + cols} data={visible} numColumns={cols} keyExtractor={(i) => i.key}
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
            <WorkLink source={s.source} id={s.id} onOpen={() => bq.trim() && clicked(bq, item.key)} onLongPress={() => cardMenu(s)}>
              <Cover uri={s.cover} title={s.title} w={cw} />
              <HText text={s.title} hl={(item as any).hl} q={bq} numberOfLines={2} style={{ color: C.text, fontSize: 13, marginTop: 6, height: 34 }} />
              <Text numberOfLines={1} style={{ color: C.dim, fontSize: 11 }}>{(item as any).fuzzy ? "近似匹配 · " : ""}{boardKey === "adult" && cur.src === "all" ? s.source + " · " : ""}{s.badge ? s.badge + " · " : ""}{stat}</Text>
              {cur.metric === "random" && (() => { const r = reason(s); return <Text numberOfLines={1} style={{ color: r.on ? C.accent : C.dim, fontSize: 11 }}>{r.t}</Text>; })()}
            </WorkLink>
            <View style={{ position: "absolute", top: 2, right: 2, backgroundColor: "rgba(0,0,0,0.45)", borderRadius: 16 }}>
              <Heart id={`${s.source}:${s.id}`} size={16} info={{ kind: "manga", sec: boardKey === "adult" ? "adult" : "normal", src: s.source, title: s.title, tags: Object.entries(s.tags || {}).filter(([, v]: any) => v?.state === "present" || v === true).map(([t]) => t), people: s.author ? [s.author] : [] }} />
            </View>
          </View>
        );
      }}
    />
    {dice}
    {undo && (
      <Animated.View entering={SlideInDown.springify().damping(18)} exiting={SlideOutDown.duration(180)}
        style={{ position: "absolute", left: 16, right: 16, bottom: 80, backgroundColor: "#2c2c2e", borderRadius: 14, paddingVertical: 12, paddingHorizontal: 16, flexDirection: "row", alignItems: "center" }}>
        <Text numberOfLines={1} style={{ color: C.text, flex: 1 }}>{undo.label}</Text>
        <Press onPress={() => { undo.run(); haptic.select(); setUndo(null); }}><Text style={{ color: C.accent, fontWeight: "700", marginLeft: 12 }}>撤销</Text></Press>
      </Animated.View>
    )}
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
