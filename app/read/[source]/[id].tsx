import { FlashList, FlashListRef } from "@shopify/flash-list";
import { Image } from "expo-image";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, AppState, Pressable, PixelRatio, Text, View, useWindowDimensions } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, { Easing, runOnJS, useAnimatedStyle, useSharedValue, withSpring, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Chapter, Page, chapter, chapters, detail, img } from "../../../lib/api";
import { ratio, setRatio } from "../../../lib/ratios";
import { saveProgress } from "../../../lib/store";
import { C, Press, haptic } from "../../../lib/ui";
import { Heart, enrichLike } from "../../../lib/likes";

type Row = { kind: "page"; ch: string; page: Page; key: string; rk: string } | { kind: "gap"; ch: string; next?: Chapter; key: string };
// JM pages now arrive already descrambled by the server ("?d=1", one WebP bitmap, no seams);
// they get their own cache key so an old scrambled copy on disk is never reused.
const rkey = (p: Page) => (p.url.startsWith("/img/JM/") ? (p.url.includes("?d=1") ? "jmd:" : "jm:") + p.url.split("?")[0].split(".").slice(1, -1).join(".") : p.url);

// JM pages arrive cut into reversed horizontal strips; each strip is a clipped window
// onto the same cached image, stacked in the right order (no canvas, no re-encode).
const PageView = memo(function PageView({ page, rk, width }: { page: Page; rk: string; width: number }) {
  const known = ratio(rk);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [failed, setFailed] = useState(0);
  // A page that never fires onLoad/onError (stalled request) used to spin forever: retry after 15 s.
  useEffect(() => { if (size || failed >= 3) return; const t = setTimeout(() => setFailed((n) => n + 1), 15000); return () => clearTimeout(t); }, [size, failed]);
  const lost = () => { setSize(null); setFailed((n) => n + 1); };
  const H = width * (size ? size.h / size.w : known || 1.42);
  const src = { uri: img(page.url)!, cacheKey: rk };
  const onLoad = (e: any) => { const w = e.source.width, h = e.source.height; if (w && h) { setRatio(rk, h / w); if (!size) setSize({ w, h }); } };
  const num = page.scramble?.num || 0;
  if (failed >= 3) return (
    <Press onPress={() => setFailed(0)} style={{ width, height: H, alignItems: "center", justifyContent: "center" }}>
      <Text style={{ color: C.dim }}>第 {page.index + 1} 页加载失败，点此重试</Text>
    </Press>
  );
  if (!size) return (
    <View style={{ width, height: H, alignItems: "center", justifyContent: "center" }}>
      <ActivityIndicator color="#333" />
      <Image key={failed} source={src} style={{ position: "absolute", width: 1, height: 1, opacity: 0 }} onLoad={onLoad} onError={() => setFailed((n) => n + 1)} cachePolicy="disk" />
    </View>
  );
  const s = width / size.w;
  if (!num) return <Image source={src} style={{ width, height: H, backgroundColor: "#111" }} contentFit="fill" transition={100} cachePolicy="disk" recyclingKey={rk} onError={lost} />;
  const strip = Math.floor(size.h / num), extra = size.h % num, parts = [];
  for (let i = 0, dest = 0; i < num; i++) {
    const top = size.h - strip * (i + 1) - extra, h = strip + (i === 0 ? extra : 0);
    // Snap strip edges to device pixels and overlap the next strip by 1px so no hairline seam shows.
    const y0 = PixelRatio.roundToNearestPixel(dest * s), y1 = PixelRatio.roundToNearestPixel((dest + h) * s) + (i < num - 1 ? 1 : 0);
    parts.push(
      <View key={i} style={{ position: "absolute", top: y0, left: 0, width, height: y1 - y0, overflow: "hidden", zIndex: num - i }}>
        <Image source={src} style={{ position: "absolute", top: dest * s - y0 - top * s, width, height: H }} contentFit="fill" cachePolicy="disk" onError={i === 0 ? lost : undefined} />
      </View>);
    dest += h;
  }
  return <View style={{ width, height: H }}>{parts}</View>;
});

export default function Reader() {
  const prm = useLocalSearchParams<{ source: string; id: string; ch: string; page?: string; off?: string; title?: string; cover?: string }>();
  const { source, id } = prm;
  // 12-02: the reader ♡ records the work's tags too (before, it saved only the title, so the taste learned nothing).
  // detail() is shared/cached with the 详情 page, so this is usually instant.
  const [meta, setMeta] = useState<{ tags: string[]; people: string[] }>({ tags: [], people: [] });
  useEffect(() => {
    let live = true;
    detail(String(source), String(id)).then((w: any) => {
      const s = w?.sources?.find((x: any) => x.source === source) || w?.sources?.[0];
      const tags = Object.entries(s?.tags || {}).filter(([, v]: any) => v?.state === "present" || v === true).map(([t]) => t);
      const m = { tags, people: s?.author ? [s.author] : [] };
      if (live) setMeta(m);
      enrichLike(`${source}:${id}`, m);
    }).catch(() => {});
    return () => { live = false; };
  }, [source, id]);
  const router = useRouter(), { width, height } = useWindowDimensions(), ins = useSafeAreaInsets();
  const [chs, setChs] = useState<Chapter[]>([]);
  const [segs, setSegs] = useState<{ ch: string; pages: Page[] }[]>([]);
  const [err, setErr] = useState(""), [chrome, setChrome] = useState(true);
  const [pos, setPos] = useState<{ ch: string; page: number }>({ ch: prm.ch, page: Number(prm.page || 0) });
  const list = useRef<FlashListRef<Row>>(null), loadingNext = useRef(false), restored = useRef(false);
  const scrollY = useRef(0), lastY = useRef(0), moved = useRef(0);

  // First page first: when we already know the chapter, load its pages before the full chapter
  // list (long series such as 海贼王 take ~10s upstream and share the source's rate limit).
  const listStarted = useRef(false);
  const loadList = useCallback(() => { if (listStarted.current) return; listStarted.current = true; chapters(source, id).then((r) => setChs(r.chapters || [])).catch((e) => { if (!prm.ch) setErr(e.message); }); }, [source, id]);
  useEffect(() => { if (!prm.ch) loadList(); else { const t = setTimeout(loadList, 4000); return () => clearTimeout(t); } }, []);
  const fetchCh = useCallback(async (cid: string) => {
    const r = await chapter(source, id, cid);
    if (!r.pages) throw new Error(r.reason || "这一话读不到");
    r.pages.slice(0, 4).forEach((p) => Image.prefetch(img(p.url)!, "disk"));
    return { ch: cid, pages: r.pages };
  }, [source, id]);
  const startAt = useCallback((cid: string, page = 0, off = 0) => {
    setSegs([]); setErr(""); restored.current = false; setPos({ ch: cid, page });
    fetchCh(cid).then((s) => {
      setSegs([s]); loadList();
      requestAnimationFrame(() => setTimeout(() => {
        if (page > 0) list.current?.scrollToIndex({ index: Math.min(page, s.pages.length - 1), animated: false, viewOffset: -off });
        restored.current = true;
      }, 50));
    }).catch((e) => { setErr(e.message); loadList(); });
  }, [fetchCh, loadList]);
  useEffect(() => { const cid = prm.ch || ""; if (cid) startAt(cid, Number(prm.page || 0), Number(prm.off || 0)); }, []);
  useEffect(() => { if (!prm.ch && chs[0] && !segs.length) startAt(chs[0].id); }, [chs]);

  const idxOf = (cid: string) => chs.findIndex((c) => c.id === cid);
  const rows: Row[] = useMemo(() => {
    const out: Row[] = [];
    segs.forEach((s) => {
      s.pages.forEach((p) => out.push({ kind: "page", ch: s.ch, page: p, key: s.ch + ":" + p.index, rk: rkey(p) }));
      out.push({ kind: "gap", ch: s.ch, next: chs[idxOf(s.ch) + 1], key: "gap:" + s.ch });
    });
    return out;
  }, [segs, chs]);

  // Seamless: when within ~6 pages of the end of the last loaded chapter, append the next one.
  const maybeAppend = useCallback((lastVisible: number) => {
    const last = segs[segs.length - 1]; if (!last || loadingNext.current) return;
    const next = chs[idxOf(last.ch) + 1]; if (!next) return;
    if (rows.length - lastVisible > 7) return;
    loadingNext.current = true;
    fetchCh(next.id).then((s) => setSegs((old) => (old.some((o) => o.ch === s.ch) ? old : [...old.slice(-2), s]))).catch(() => {}).finally(() => { loadingNext.current = false; });
  }, [segs, chs, rows]);

  const cinfo = chs[idxOf(pos.ch)], seg = segs.find((s) => s.ch === pos.ch);
  const total = seg?.pages.length || 0;
  const posRef = useRef(pos); posRef.current = pos;
  const save = useCallback((p = posRef.current) => {
    const sg = segs.find((s) => s.ch === p.ch); if (!sg || !restored.current) return;
    // Offset inside the top page (tall single-image chapters resume mid-page).
    let offset = 0;
    try { const i = list.current?.getFirstVisibleIndex() ?? -1, r = rows[i], l = i >= 0 ? list.current?.getLayout(i) : undefined;
      if (r && r.kind === "page" && r.ch === p.ch && r.page.index === p.page && l) offset = Math.max(0, Math.round(scrollY.current - l.y)); } catch {}
    saveProgress(source, id, { chapterId: p.ch, chapterTitle: chs[idxOf(p.ch)]?.title || "", page: p.page, offset, total: sg.pages.length, at: Date.now(), title: prm.title || "", cover: prm.cover || undefined });
  }, [segs, chs, rows]);
  const saveT = useRef<any>(null);
  useEffect(() => { clearTimeout(saveT.current); saveT.current = setTimeout(() => save(), 800); }, [pos, save]);
  useEffect(() => { const sub = AppState.addEventListener("change", (s) => { if (s !== "active") save(); }); return () => { sub.remove(); save(); }; }, [save]);

  const onView = useRef<any>(null);
  onView.current = ({ viewableItems }: any) => {
    const v = viewableItems.filter((x: any) => x.isViewable && x.item.kind === "page");
    if (!v.length) return;
    const top = v[0].item as Extract<Row, { kind: "page" }>;
    if (top.ch !== posRef.current.ch || top.page.index !== posRef.current.page) {
      if (top.ch !== posRef.current.ch) haptic.select();
      setPos({ ch: top.ch, page: top.page.index });
    }
    maybeAppend(v[v.length - 1].index);
  };
  const onViewStable = useCallback((x: any) => onView.current(x), []);
  useEffect(() => { if (!seg) return; seg.pages.slice(pos.page + 1, pos.page + 6).forEach((p, i) => setTimeout(() => Image.prefetch(img(p.url)!, "disk"), i * 120)); }, [pos.page, pos.ch, seg]);

  // Chrome: tap toggles; scrolling down hides, scrolling up 40pt shows.
  const bar = useSharedValue(1);
  useEffect(() => { bar.value = withTiming(chrome ? 1 : 0, { duration: 200, easing: Easing.out(Easing.cubic) }); }, [chrome]);
  const topStyle = useAnimatedStyle(() => ({ opacity: bar.value, transform: [{ translateY: (1 - bar.value) * -24 }] }));
  const botStyle = useAnimatedStyle(() => ({ opacity: bar.value, transform: [{ translateY: (1 - bar.value) * 24 }] }));
  const onScroll = (e: any) => {
    const y = e.nativeEvent.contentOffset.y, dy = y - lastY.current; lastY.current = y; scrollY.current = y;
    if (dy > 0) { moved.current = 0; if (chrome && y > 80) setChrome(false); }
    else { moved.current -= dy; if (!chrome && moved.current > 40) setChrome(true); }
  };

  // Zoom: pinch 1–3×, double-tap 1↔2×, pan sideways only when zoomed; springs back.
  const [zoomed, setZoomed] = useState(false);
  const sc = useSharedValue(1), base = useSharedValue(1), tx = useSharedValue(0), bx = useSharedValue(0);
  const clampX = (s: number, x: number) => { "worklet"; const m = (width * (s - 1)) / 2; return Math.max(-m, Math.min(m, x)); };
  const pinch = Gesture.Pinch().onStart(() => { base.value = sc.value; }).onUpdate((e) => { sc.value = Math.max(0.9, Math.min(3.2, base.value * e.scale)); })
    .onEnd(() => { const t = Math.max(1, Math.min(3, sc.value)); runOnJS(setZoomed)(t > 1.01); if (t <= 1.01) tx.value = withSpring(0); sc.value = withSpring(t, { damping: 20, stiffness: 200 }); tx.value = withSpring(clampX(t, tx.value), { damping: 20, stiffness: 200 }); });
  const pan = Gesture.Pan().enabled(zoomed).activeOffsetX([-12, 12]).failOffsetY([-12, 12]).onStart(() => { bx.value = tx.value; })
    .onUpdate((e) => { if (sc.value > 1.01) tx.value = clampX(sc.value, bx.value + e.translationX); });
  const dbl = Gesture.Tap().numberOfTaps(2).maxDelay(250).onEnd(() => {
    const t = sc.value > 1.05 ? 1 : 2; runOnJS(setZoomed)(t > 1); sc.value = withSpring(t, { damping: 20, stiffness: 200 }); if (t === 1) tx.value = withSpring(0, { damping: 20, stiffness: 200 });
  });
  const single = Gesture.Tap().maxDuration(250).onEnd(() => { runOnJS(setChrome)(!chrome); });
  const gesture = Gesture.Simultaneous(pinch, pan, Gesture.Exclusive(dbl, single));
  const zoomStyle = useAnimatedStyle(() => ({ transform: [{ translateX: tx.value }, { scale: sc.value }] }));

  // Scrubber: drag along the bar to jump pages; one selection tick per page.
  const [trackW, setTrackW] = useState(1), [scrub, setScrub] = useState<number | null>(null);
  const scrubTo = (x: number) => {
    if (!total) return; const p = Math.max(0, Math.min(total - 1, Math.round((x / trackW) * (total - 1))));
    setScrub((old) => { if (old !== p) { haptic.select(); const i = rows.findIndex((r) => r.kind === "page" && r.ch === pos.ch && r.page.index === p); if (i >= 0) list.current?.scrollToIndex({ index: i, animated: false }); } return p; });
  };
  const scrubG = Gesture.Pan().minDistance(0).runOnJS(true).onBegin((e) => scrubTo(e.x)).onUpdate((e) => scrubTo(e.x)).onFinalize(() => setScrub(null));
  const shown = scrub ?? pos.page;
  const jump = (d: number) => { const n = chs[idxOf(pos.ch) + d]; if (n) { haptic.select(); startAt(n.id); } };

  return (
    <View style={{ flex: 1, backgroundColor: "#000" }}>
      <Stack.Screen options={{ gestureEnabled: !zoomed }} />
      <StatusBar hidden={!chrome} animated style="light" />
      <GestureDetector gesture={gesture}>
        <Animated.View style={[{ flex: 1 }, zoomStyle]}>
          {segs.length ? (
            <FlashList ref={list} data={rows} keyExtractor={(r) => r.key} getItemType={(r) => r.kind}
              renderItem={({ item }) => item.kind === "page" ? <PageView key={item.rk} page={item.page} rk={item.rk} width={width} /> : (
                <View style={{ height: 120, alignItems: "center", justifyContent: "center", borderTopWidth: 0.5, borderBottomWidth: 0.5, borderColor: "#222" }}>
                  <Text style={{ color: C.dim, fontSize: 13 }}>{chs[idxOf(item.ch)]?.title} 完</Text>
                  <Text style={{ color: item.next ? C.text : C.dim, marginTop: 6 }}>{item.next ? `继续下滑 · ${item.next.title}` : "已经是最后一话"}</Text>
                </View>)}
              onViewableItemsChanged={onViewStable} viewabilityConfig={{ itemVisiblePercentThreshold: 1, minimumViewTime: 60 }}
              onScroll={onScroll} scrollEventThrottle={64}
              drawDistance={height * 1.5} showsVerticalScrollIndicator={false}
              ListFooterComponent={<View style={{ height: ins.bottom + 80 }} />} />
          ) : (
            <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
              {err ? <Press onPress={() => startAt(pos.ch || chs[0]?.id)}><Text style={{ color: "#ff453a", padding: 30, textAlign: "center" }}>{err}{"\n"}点此重试</Text></Press>
                : <ActivityIndicator color={C.dim} />}
            </View>
          )}
        </Animated.View>
      </GestureDetector>
      <Animated.View pointerEvents={chrome ? "auto" : "none"} style={[{ position: "absolute", top: 0, left: 0, right: 0, paddingTop: ins.top + 4, paddingBottom: 10, paddingHorizontal: 12, backgroundColor: "rgba(12,12,14,0.92)", flexDirection: "row", alignItems: "center" }, topStyle]}>
        <Press onPress={() => router.back()} style={{ width: 44, height: 44, justifyContent: "center" }}><Text style={{ color: C.text, fontSize: 28 }}>‹</Text></Press>
        <Text numberOfLines={1} style={{ color: C.text, flex: 1, fontWeight: "600" }}>{prm.title}{cinfo ? ` · ${cinfo.title}` : ""}</Text>
        <Heart id={`${prm.source}:${prm.id}`} size={22} color={C.text} info={{ kind: "manga", src: String(prm.source), title: prm.title, tags: meta.tags, people: meta.people }} />
        <Pressable hitSlop={10} onPress={() => router.push({ pathname: "/work/[source]/[id]", params: { source: String(prm.source), id: String(prm.id), title: prm.title || "", cover: prm.cover || "" } })} style={{ marginLeft: 10, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, backgroundColor: "rgba(255,255,255,0.12)" }}>
          <Text style={{ color: C.text, fontSize: 14, fontWeight: "600" }}>详情</Text>
        </Pressable>
      </Animated.View>
      <Animated.View pointerEvents={chrome ? "auto" : "none"} style={[{ position: "absolute", bottom: 0, left: 0, right: 0, paddingBottom: ins.bottom + 6, paddingTop: 8, paddingHorizontal: 8, backgroundColor: "rgba(12,12,14,0.92)" }, botStyle]}>
        <GestureDetector gesture={scrubG}>
          <View onLayout={(e) => setTrackW(e.nativeEvent.layout.width)} style={{ height: 32, justifyContent: "center", marginHorizontal: 12 }}>
            <View style={{ height: 4, borderRadius: 2, backgroundColor: "#3a3a3c" }}>
              <View style={{ width: `${total > 1 ? (shown / (total - 1)) * 100 : 0}%`, height: 4, borderRadius: 2, backgroundColor: C.accent }} />
            </View>
            <View style={{ position: "absolute", left: (total > 1 ? (shown / (total - 1)) * trackW : 0) - 10, width: 20, height: 20, borderRadius: 10, backgroundColor: "#fff" }} />
          </View>
        </GestureDetector>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
          <Press onPress={() => jump(-1)} disabled={idxOf(pos.ch) <= 0} style={{ minWidth: 72, height: 44, justifyContent: "center", paddingHorizontal: 8 }}><Text style={{ color: idxOf(pos.ch) > 0 ? C.text : "#444" }}>‹ 上一话</Text></Press>
          <Text style={{ color: C.dim, fontVariant: ["tabular-nums"] }}>{total ? `${shown + 1} / ${total}` : ""}{chs.length && cinfo ? `  ·  ${idxOf(pos.ch) + 1}/${chs.length} 话` : ""}</Text>
          <Press onPress={() => jump(1)} disabled={!chs[idxOf(pos.ch) + 1]} style={{ minWidth: 72, height: 44, justifyContent: "center", alignItems: "flex-end", paddingHorizontal: 8 }}><Text style={{ color: chs[idxOf(pos.ch) + 1] ? C.text : "#444" }}>下一话 ›</Text></Press>
        </View>
      </Animated.View>
    </View>
  );
}
