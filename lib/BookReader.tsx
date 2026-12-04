// Apple Books-style text reader shared by 轻小说 (/lnread) and 网文 (/novelread), 12-04.
// Tap centre = toolbar, tap left/right edge or swipe = turn page, optional scroll mode,
// themes/fonts/spacing/margins, TOC + bookmarks, progress + resume, 简繁转换.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Image } from "expo-image";
import { router } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, FlatList, Modal, Pressable, ScrollView, Text, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { img } from "./api";
import { MODAL_TOP, haptic } from "./ui";

export type BItem = { t?: string; img?: string };
export type BChapter = { id: string; title: string; locked?: boolean; note?: string };
export type BContent = { title: string; items: BItem[]; sub?: string; error?: string; locked?: boolean } | null;

const THEMES = {
  black: { name: "黑", bg: "#000000", fg: "#c9c6bf", dim: "#6f6c67", bar: "#1c1c1ef5" },
  gray: { name: "灰", bg: "#2a2a2c", fg: "#d8d6d0", dim: "#8a8884", bar: "#3a3a3cf5" },
  sepia: { name: "米黄", bg: "#f4ecd8", fg: "#3d3427", dim: "#8f8370", bar: "#e8dcc2f5" },
  white: { name: "白", bg: "#ffffff", fg: "#1c1c1e", dim: "#8e8e93", bar: "#f2f2f7f5" },
} as const;
type ThemeKey = keyof typeof THEMES;
const FONTS: { name: string; family?: string }[] = [
  { name: "系统" }, { name: "宋体", family: "Songti SC" }, { name: "楷体", family: "Kaiti SC" }, { name: "黑体", family: "PingFang SC" },
];
const LINES = [1.5, 1.75, 2.0];
const MARGINS = [{ name: "窄", v: 16 }, { name: "中", v: 24 }, { name: "宽", v: 34 }];
type Prefs = { theme: ThemeKey; font: number; fs: number; lh: number; margin: number; mode: "page" | "scroll"; zh: "off" | "s" | "t" };
const DEF: Prefs = { theme: "black", font: 0, fs: 19, lh: 1.75, margin: 24, mode: "page", zh: "off" };
const ACC = "#0a84ff";

// 简繁: opencc-js converters, created on first use (dictionary is large).
let conv: { s?: (x: string) => string; t?: (x: string) => string } = {};
function zhConv(mode: Prefs["zh"]): (x: string) => string {
  if (mode === "off") return (x) => x;
  try {
    if (!conv[mode]) {
      const OpenCC = require("opencc-js");
      conv[mode] = mode === "s" ? OpenCC.Converter({ from: "tw", to: "cn" }) : OpenCC.Converter({ from: "cn", to: "tw" });
    }
    return conv[mode]!;
  } catch { return (x) => x; }
}

// Visual width of a string in "full-width character" units (CJK = 1, Latin ≈ 0.6).
const unit = (ch: string) => (ch.charCodeAt(0) > 0x2e7f ? 1 : ch === " " ? 0.35 : 0.62);

type Page = { kind: "text"; paras: { text: string; first: boolean }[]; title?: boolean } | { kind: "img"; src: string };

function paginate(items: BItem[], title: string, cap: number, lines: number): Page[] {
  const pages: Page[] = [];
  let cur: { text: string; first: boolean }[] = [], used = 3; // first page carries the chapter title (~3 lines)
  let isFirst = true;
  const flush = () => { if (cur.length || isFirst) pages.push({ kind: "text", paras: cur, title: isFirst || undefined }); cur = []; used = 0; isFirst = false; };
  for (const it of items) {
    if (it.img) { if (cur.length || isFirst) flush(); pages.push({ kind: "img", src: it.img }); continue; }
    const raw = (it.t || "").trim();
    if (!raw) continue;
    // break the paragraph into estimated lines
    const ls: string[] = [];
    let line = "\u3000\u3000", w = 2;
    for (const ch of raw) {
      const u = unit(ch);
      if (w + u > cap) { ls.push(line); line = ""; w = 0; }
      line += ch; w += u;
    }
    if (line) ls.push(line);
    let k = 0, first = true;
    while (k < ls.length) {
      const room = Math.floor(lines - used);
      if (room <= 0) { flush(); continue; }
      const take = ls.slice(k, k + room);
      cur.push({ text: take.join(""), first });
      first = false; k += take.length; used += take.length + 0.45; // paragraph gap
      if (used >= lines) flush();
    }
  }
  if (cur.length || isFirst) flush();
  return pages;
}

export default function BookReader(p: {
  bookKey: string; bookTitle: string; chapters: BChapter[]; index: number; onIndex: (n: number) => void;
  content: BContent; onRetry: () => void;
}) {
  const { chapters, index, content } = p;
  const ins = useSafeAreaInsets(), { width, height } = useWindowDimensions();
  const [prefs, setPrefs] = useState<Prefs>(DEF), [ready, setReady] = useState(false);
  const [bar, setBar] = useState(false), [sheet, setSheet] = useState<null | "settings" | "toc">(null), [tab, setTab] = useState<"toc" | "bm">("toc");
  const [page, setPage] = useState(0), [frac, setFrac] = useState(0);
  const [marks, setMarks] = useState<{ i: number; frac: number; title: string; text: string; at: number }[]>([]);
  const pending = useRef<number | "last" | null>(null); // where to land after a chapter loads
  const saved = useRef<{ id?: string; frac?: number } | null>(null); // last position, restored once on open
  const list = useRef<FlatList<Page>>(null), sv = useRef<any>(null), contentH = useRef(1);
  const th = THEMES[prefs.theme];

  useEffect(() => {
    Promise.all([AsyncStorage.getItem("bookPrefs"), AsyncStorage.getItem("rp:" + p.bookKey), AsyncStorage.getItem("bm:" + p.bookKey)]).then(([a, b, c]) => {
      if (a) setPrefs({ ...DEF, ...JSON.parse(a) });
      if (b) saved.current = JSON.parse(b);
      if (c) setMarks(JSON.parse(c));
    }).catch(() => {}).finally(() => setReady(true));
  }, []);
  const set = (k: Partial<Prefs>) => setPrefs((o) => { const n = { ...o, ...k }; AsyncStorage.setItem("bookPrefs", JSON.stringify(n)).catch(() => {}); return n; });

  // layout box for text pages (reserved header/footer so nothing overlaps the text)
  const HEAD = 30, FOOT = 26;
  const boxW = width - prefs.margin * 2, boxH = height - ins.top - ins.bottom - HEAD - FOOT;
  const lineH = Math.round(prefs.fs * prefs.lh);
  const cv = useMemo(() => zhConv(prefs.zh), [prefs.zh]);
  const items = useMemo(() => (content?.items || []).map((x) => (x.t ? { t: cv(x.t) } : x)), [content, cv]);
  const title = content ? cv(content.title || chapters[index]?.title || "") : "";
  const pages = useMemo(() => (content && !content.error ? paginate(items, title, Math.floor(boxW / prefs.fs), Math.floor(boxH / lineH) - 1) : []),
    [items, title, boxW, boxH, prefs.fs, lineH, content]);

  // land on the right spot whenever content or layout changes; a relayout (font, margins…) keeps the reading position
  const fracRef = useRef(0);
  const land = (want: number | "last" | null) => {
    if (prefs.mode === "page") {
      const last = Math.max(0, pages.length - 1);
      const f = want === "last" ? 1 : typeof want === "number" ? want : fracRef.current;
      const n = Math.max(0, Math.min(last, Math.round(f * last)));
      setPage(n);
      requestAnimationFrame(() => list.current?.scrollToOffset({ offset: n * width, animated: false }));
    } else {
      const f = want === "last" ? 1 : typeof want === "number" ? want : fracRef.current;
      setFrac(f);
      setTimeout(() => sv.current?.scrollTo({ y: f * contentH.current, animated: false }), 80);
    }
  };
  useEffect(() => {
    if (!ready || !content || content.error) return;
    let want = pending.current; pending.current = null;
    const r = saved.current;
    if (r && want == null) { saved.current = null; if (r.id === chapters[index]?.id && typeof r.frac === "number") want = r.frac; }
    land(want);
  }, [content, pages, prefs.mode, ready]);

  const chapterFrac = prefs.mode === "page" ? (pages.length > 1 ? page / (pages.length - 1) : 0) : frac;
  useEffect(() => { fracRef.current = chapterFrac; }, [page, frac]);
  // save progress (debounced)
  useEffect(() => {
    if (!ready || !content || content.error) return;
    const t = setTimeout(() => AsyncStorage.setItem("rp:" + p.bookKey, JSON.stringify({ id: chapters[index]?.id, i: index, frac: chapterFrac, title, at: Date.now() })).catch(() => {}), 400);
    return () => clearTimeout(t);
  }, [index, chapterFrac, ready, content]);

  const go = useCallback((n: number, to: number | "last" | null = null) => {
    if (n < 0 || n >= chapters.length) { haptic.warn(); return; }
    pending.current = to; fracRef.current = 0; setPage(0); setFrac(0); p.onIndex(n);
  }, [chapters.length, p.onIndex]);
  const turn = (d: number) => {
    if (prefs.mode !== "page") { sv.current?.scrollTo({ y: Math.max(0, frac * contentH.current + d * (boxH - lineH)), animated: true }); return; }
    const n = page + d;
    if (n < 0) return go(index - 1, "last");
    if (n >= pages.length) return go(index + 1, 0);
    setPage(n); list.current?.scrollToOffset({ offset: n * width, animated: true });
  };
  const onTap = (x: number) => {
    if (bar) return setBar(false);
    if (prefs.mode === "page" && x < width * 0.3) return turn(-1);
    if (prefs.mode === "page" && x > width * 0.7) return turn(1);
    setBar(true);
  };

  const here = marks.findIndex((m) => m.i === index && Math.abs(m.frac - chapterFrac) < 0.02);
  const toggleMark = () => {
    let n;
    if (here >= 0) n = marks.filter((_, k) => k !== here);
    else {
      const pg = pages[page];
      const text = pg && pg.kind === "text" ? pg.paras.map((x) => x.text).join("").replace(/\u3000/g, "").slice(0, 40) : "插图";
      n = [{ i: index, frac: chapterFrac, title, text, at: Date.now() }, ...marks];
    }
    haptic.select(); setMarks(n); AsyncStorage.setItem("bm:" + p.bookKey, JSON.stringify(n)).catch(() => {});
  };

  const bookPct = chapters.length ? Math.min(100, ((index + chapterFrac) / chapters.length) * 100) : 0;
  const left = prefs.mode === "page" ? Math.max(0, pages.length - 1 - page) : null;
  const textStyle = { color: th.fg, fontSize: prefs.fs, lineHeight: lineH, fontFamily: FONTS[prefs.font].family };

  const renderPage = ({ item: pg }: { item: Page }) => (
    <Pressable onPress={(e) => onTap(e.nativeEvent.pageX)} style={{ width, height: boxH, paddingHorizontal: prefs.margin, overflow: "hidden" }}>
      {pg.kind === "img"
        ? <Image source={{ uri: img(pg.src) }} style={{ width: boxW, height: boxH }} contentFit="contain" cachePolicy="memory-disk" />
        : <>
          {pg.title && <Text style={{ color: th.fg, fontSize: prefs.fs + 5, fontWeight: "700", lineHeight: lineH * 1.3, marginBottom: lineH * 0.6, fontFamily: FONTS[prefs.font].family }} numberOfLines={2}>{title}</Text>}
          {pg.paras.map((x, k) => <Text key={k} style={[textStyle, { marginBottom: lineH * 0.45 }]}>{x.text}</Text>)}
        </>}
    </Pressable>
  );

  const body = !content || !ready ? <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}><ActivityIndicator color={th.dim} /></View>
    : content.error ? (
      <Pressable onPress={() => (content.locked ? setBar(true) : p.onRetry())} style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 30 }}>
        <Text style={{ color: th.fg, fontSize: 18, fontWeight: "700", marginBottom: 12 }}>{title}</Text>
        <Text style={{ color: content.locked ? th.dim : "#ff453a", fontSize: 15 }}>{content.locked ? "🔒 付费章节" : content.error + " · 点此重试"}</Text>
        <View style={{ flexDirection: "row", gap: 30, marginTop: 30 }}>
          <Pressable onPress={() => go(index - 1, "last")}><Text style={{ color: ACC }}>‹ 上一章</Text></Pressable>
          <Pressable onPress={() => go(index + 1, 0)}><Text style={{ color: ACC }}>下一章 ›</Text></Pressable>
        </View>
      </Pressable>)
    : prefs.mode === "page" ? (
      <FlatList ref={list} data={pages} horizontal pagingEnabled showsHorizontalScrollIndicator={false} keyExtractor={(_, k) => index + ":" + k}
        getItemLayout={(_, k) => ({ length: width, offset: width * k, index: k })} renderItem={renderPage} windowSize={5} initialNumToRender={3}
        onMomentumScrollEnd={(e) => setPage(Math.round(e.nativeEvent.contentOffset.x / width))}
        onScrollEndDrag={(e) => {
          const x = e.nativeEvent.contentOffset.x, max = (pages.length - 1) * width;
          if (x < -50) go(index - 1, "last"); else if (x > max + 50) go(index + 1, 0);
        }} />)
    : (
      <ScrollView ref={sv} scrollEventThrottle={64} contentContainerStyle={{ paddingHorizontal: prefs.margin, paddingBottom: lineH * 2 }}
        onContentSizeChange={(_, h) => { contentH.current = Math.max(1, h - boxH); }}
        onScroll={(e) => setFrac(Math.max(0, Math.min(1, e.nativeEvent.contentOffset.y / contentH.current)))}>
        <Pressable onPress={(e) => onTap(e.nativeEvent.pageX)}>
          <Text style={{ color: th.fg, fontSize: prefs.fs + 5, fontWeight: "700", lineHeight: lineH * 1.3, marginBottom: lineH * 0.6, fontFamily: FONTS[prefs.font].family }}>{title}</Text>
          {items.map((x, k) => x.img
            ? <Image key={k} source={{ uri: img(x.img) }} style={{ width: boxW, height: boxW * 1.4, marginVertical: 10 }} contentFit="contain" cachePolicy="memory-disk" />
            : <Text key={k} style={[textStyle, { marginBottom: lineH * 0.45 }]}>{"\u3000\u3000" + (x.t || "").trim()}</Text>)}
          <View style={{ flexDirection: "row", justifyContent: "space-between", marginTop: 24 }}>
            <Pressable onPress={() => go(index - 1, "last")} style={{ padding: 12 }}><Text style={{ color: ACC }}>‹ 上一章</Text></Pressable>
            <Pressable onPress={() => go(index + 1, 0)} style={{ padding: 12 }}><Text style={{ color: ACC }}>下一章 ›</Text></Pressable>
          </View>
        </Pressable>
      </ScrollView>);

  const chip = (label: string, on: boolean, f: () => void, style: any = {}) => (
    <Pressable key={label} onPress={() => { haptic.select(); f(); }} style={[{ paddingHorizontal: 14, height: 36, borderRadius: 18, justifyContent: "center", alignItems: "center", backgroundColor: on ? ACC : "#2c2c2e", marginRight: 8, marginBottom: 8 }, style]}>
      <Text style={{ color: on ? "#fff" : "#e5e5ea", fontSize: 14 }}>{label}</Text>
    </Pressable>
  );
  const row = (name: string, kids: any) => (
    <View style={{ marginBottom: 14 }}>
      <Text style={{ color: "#8e8e93", fontSize: 12, marginBottom: 8 }}>{name}</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center" }}>{kids}</View>
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: th.bg }}>
      <StatusBar hidden={!bar} style={prefs.theme === "sepia" || prefs.theme === "white" ? "dark" : "light"} animated />
      <View style={{ height: ins.top + HEAD, paddingTop: ins.top, paddingHorizontal: prefs.margin, justifyContent: "center" }}>
        <Text numberOfLines={1} style={{ color: th.dim, fontSize: 11 }}>{title}</Text>
      </View>
      <View style={{ height: boxH + (prefs.mode === "scroll" ? 0 : 0) }}>{body}</View>
      <View style={{ height: FOOT + ins.bottom, paddingHorizontal: prefs.margin, flexDirection: "row", alignItems: "flex-start", paddingTop: 6 }}>
        <Text style={{ flex: 1, color: th.dim, fontSize: 11 }}>{left != null ? (left ? `本章还剩 ${left} 页` : "本章最后一页") : `本章 ${Math.round(frac * 100)}%`}</Text>
        <Text style={{ color: th.dim, fontSize: 11 }}>全书 {bookPct.toFixed(1)}%</Text>
      </View>

      {bar && <>
        <View style={{ position: "absolute", top: 0, left: 0, right: 0, paddingTop: ins.top + 4, paddingBottom: 8, paddingHorizontal: 12, backgroundColor: th.bar, flexDirection: "row", alignItems: "center" }}>
          <Pressable onPress={() => router.back()} hitSlop={12} style={{ paddingRight: 12 }}><Text style={{ color: th.fg, fontSize: 26 }}>‹</Text></Pressable>
          <Text numberOfLines={1} style={{ flex: 1, color: th.fg, fontSize: 15, fontWeight: "600" }}>{p.bookTitle}</Text>
          <Pressable onPress={toggleMark} hitSlop={12} style={{ paddingLeft: 12 }}><Text style={{ fontSize: 20, color: here >= 0 ? ACC : th.fg }}>{here >= 0 ? "🔖" : "＋🔖"}</Text></Pressable>
        </View>
        <View style={{ position: "absolute", bottom: 0, left: 0, right: 0, paddingBottom: ins.bottom + 8, paddingTop: 10, backgroundColor: th.bar }}>
          <Text style={{ color: th.dim, fontSize: 12, textAlign: "center", marginBottom: 8 }}>第 {index + 1}/{chapters.length || "?"} 章 · 全书 {bookPct.toFixed(1)}%</Text>
          <View style={{ flexDirection: "row", justifyContent: "space-around" }}>
            {[["‹ 上一章", () => go(index - 1, 0)], ["目录", () => { setTab("toc"); setSheet("toc"); }], ["Aa", () => setSheet("settings")], ["下一章 ›", () => go(index + 1, 0)]].map(([l, f]: any) => (
              <Pressable key={l} onPress={f} hitSlop={8} style={{ paddingHorizontal: 10, paddingVertical: 6 }}><Text style={{ color: th.fg, fontSize: 16, fontWeight: l === "Aa" ? "700" : "400" }}>{l}</Text></Pressable>))}
          </View>
        </View>
      </>}

      <Modal visible={sheet === "settings"} transparent animationType="slide" onRequestClose={() => setSheet(null)}>
        <Pressable style={{ flex: 1 }} onPress={() => setSheet(null)} />
        <View style={{ backgroundColor: "#1c1c1e", borderTopLeftRadius: 16, borderTopRightRadius: 16, padding: 18, paddingBottom: ins.bottom + 18 }}>
          {row("主题", (Object.keys(THEMES) as ThemeKey[]).map((k) => (
            <Pressable key={k} onPress={() => { haptic.select(); set({ theme: k }); }} style={{ width: 54, height: 40, borderRadius: 999, backgroundColor: THEMES[k].bg, borderWidth: prefs.theme === k ? 2 : 1, borderColor: prefs.theme === k ? ACC : "#48484a", marginRight: 10, alignItems: "center", justifyContent: "center" }}>
              <Text style={{ color: THEMES[k].fg, fontSize: 13 }}>{THEMES[k].name}</Text>
            </Pressable>)))}
          {row("字体", FONTS.map((f, k) => chip(f.name, prefs.font === k, () => set({ font: k }))))}
          {row(`字号 ${prefs.fs}`, [chip("A−", false, () => set({ fs: Math.max(14, prefs.fs - 1) }), { minWidth: 60 }), chip("A+", false, () => set({ fs: Math.min(30, prefs.fs + 1) }), { minWidth: 60 })])}
          {row("行距", LINES.map((v) => chip(String(v), prefs.lh === v, () => set({ lh: v }))))}
          {row("页边距", MARGINS.map((m) => chip(m.name, prefs.margin === m.v, () => set({ margin: m.v }))))}
          {row("翻页方式", [chip("左右翻页", prefs.mode === "page", () => set({ mode: "page" })), chip("上下滚动", prefs.mode === "scroll", () => set({ mode: "scroll" }))])}
          {row("简繁", [chip("原文", prefs.zh === "off", () => set({ zh: "off" })), chip("全部简体", prefs.zh === "s", () => set({ zh: "s" })), chip("全部繁体", prefs.zh === "t", () => set({ zh: "t" }))])}
        </View>
      </Modal>

      <Modal visible={sheet === "toc"} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setSheet(null)}>
        <View style={{ flex: 1, paddingTop: MODAL_TOP, backgroundColor: "#1c1c1e" }}>
          <View style={{ flexDirection: "row", alignItems: "center", padding: 16 }}>
            {chip(`目录 · ${chapters.length}`, tab === "toc", () => setTab("toc"))}
            {chip(`书签 · ${marks.length}`, tab === "bm", () => setTab("bm"))}
            <View style={{ flex: 1 }} />
            <Pressable onPress={() => setSheet(null)}><Text style={{ color: ACC, fontSize: 16 }}>完成</Text></Pressable>
          </View>
          {tab === "toc"
            ? <FlatList data={chapters} keyExtractor={(x, k) => x.id + k} initialScrollIndex={Math.max(0, Math.min(index - 5, chapters.length - 1))}
                getItemLayout={(_, k) => ({ length: 46, offset: 46 * k, index: k })}
                renderItem={({ item: x, index: k }) => (
                  <Pressable onPress={() => { setSheet(null); setBar(false); go(k, 0); }} style={{ height: 46, flexDirection: "row", alignItems: "center", paddingHorizontal: 16 }}>
                    <Text numberOfLines={1} style={{ flex: 1, color: k === index ? ACC : x.locked ? "#636366" : "#e5e5ea", fontSize: 15 }}>{cv(x.title)}</Text>
                    <Text style={{ color: "#636366", fontSize: 11 }}>{x.locked ? "🔒" : x.note || ""}</Text>
                  </Pressable>)} />
            : marks.length ? <FlatList data={marks} keyExtractor={(m) => String(m.at)}
                renderItem={({ item: m }) => (
                  <Pressable onPress={() => { setSheet(null); setBar(false); if (m.i === index) land(m.frac); else go(m.i, m.frac); }}
                    onLongPress={() => { const n = marks.filter((x) => x.at !== m.at); setMarks(n); AsyncStorage.setItem("bm:" + p.bookKey, JSON.stringify(n)).catch(() => {}); haptic.long(); }}
                    style={{ paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 0.5, borderColor: "#2c2c2e" }}>
                    <Text numberOfLines={1} style={{ color: "#e5e5ea", fontSize: 15 }}>{m.title} · {Math.round(m.frac * 100)}%</Text>
                    <Text numberOfLines={1} style={{ color: "#8e8e93", fontSize: 12, marginTop: 4 }}>{m.text}</Text>
                  </Pressable>)}
                ListFooterComponent={<Text style={{ color: "#636366", fontSize: 11, textAlign: "center", padding: 16 }}>长按书签删除</Text>} />
            : <Text style={{ color: "#8e8e93", textAlign: "center", marginTop: 60 }}>还没有书签。阅读时点屏幕中间，再点右上角 ＋🔖</Text>}
        </View>
      </Modal>
    </View>
  );
}
