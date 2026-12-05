import { Image } from "expo-image";
import { Heart, enrichLike } from "../../../lib/likes";
import { Link, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, FlatList, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Chapter, Item, chapters, detail, detailKey, fmt, img } from "../../../lib/api";
import { swr } from "../../../lib/swr";
import { ZOOM } from "../../../lib/Card";
import { Cover } from "../../../lib/Cover";
import { k, markSeen, toggleShelf, useStore } from "../../../lib/store";
import { C, Press, haptic } from "../../../lib/ui";

export default function Detail() {
  const { source, id, title: pTitle, cover: pCover } = useLocalSearchParams<{ source: string; id: string; title?: string; cover?: string }>();
  const router = useRouter(), ins = useSafeAreaInsets(), { shelf, prog } = useStore();
  const [it, setIt] = useState<Item | null>(null), [chs, setChs] = useState<Chapter[] | null>(null), [err, setErr] = useState("");
  const [desc, setDesc] = useState(false), [allTags, setAllTags] = useState(false);
  const [tries, setTries] = useState(0);
  // 12-02: never spin forever — if 目录 hasn't arrived in 12s, show a retry instead
  useEffect(() => { const t = setTimeout(() => setChs((c) => { if (!c) setErr((x) => x || "读取超时"); return c; }), 20000); return () => clearTimeout(t); }, [source, id, tries]);
  useEffect(() => {
    setErr("");
    swr(detailKey(source, id), () => detail(source, id), (v) => setIt(v)).catch((e) => setErr((x) => x || e.message));
    swr(`ch:${source}:${id}`, () => chapters(source, id), (r: any) => {
      if (r.chapters) { setErr(""); setChs(r.chapters); markSeen(k(source, id), r.chapters.length); } else setErr(r.reason || "目录读不到");
    }, 10 * 60e3).catch((e) => setErr(e.message));
  }, [source, id, tries]);
  // 12-05: Bika 额度/超时 是暂时的 — 自动重试两次（3s、8s 后），不用他手点
  useEffect(() => { if (!err || chs || tries >= 2) return; const t = setTimeout(() => setTries((n) => n + 1), tries ? 8000 : 3000); return () => clearTimeout(t); }, [err, chs, tries]);
  const s = it?.sources.find((x) => x.source === source && String(x.id) === String(id)) || it?.sources[0];
  const title = s?.title || pTitle || "", cover = s?.cover || pCover || (source === "JM" ? `/covers/jm/${id}` : undefined);
  const inShelf = shelf.some((b) => b.source === source && b.id === id);
  const p = prog[k(source, id)], read = new Set(p?.read || []);
  const list = useMemo(() => (chs ? (desc ? [...chs].reverse() : chs) : []), [chs, desc]);
  const open = (c?: Chapter) => router.push({ pathname: "/read/[source]/[id]", params: { source, id, ch: c?.id || p?.chapterId || chs?.[0]?.id || "", page: c ? "0" : String(p?.page || 0), off: c ? "0" : String(p?.offset || 0), title, cover: cover || "" } });
  const tags = s?.tags ? Object.entries(s.tags).filter(([, v]: any) => v?.state === "present").map(([t]) => t) : [];
  const shownTags = allTags ? tags : tags.slice(0, 8);
  useEffect(() => { if (tags.length) enrichLike(`${source}:${id}`, { tags, people: s?.author ? [s.author] : [] }); }, [tags.join("|")]);
  const coverEl = <Cover uri={cover} title={title} w={128} r={10} />;
  const header = (
    <View style={{ paddingTop: ins.top + 54, paddingHorizontal: 18 }}>
      <View style={{ flexDirection: "row" }}>
        {ZOOM ? <Link.AppleZoomTarget>{coverEl}</Link.AppleZoomTarget> : coverEl}
        <View style={{ flex: 1, marginLeft: 14, justifyContent: "flex-end" }}>
          <Text style={{ color: C.text, fontSize: 20, fontWeight: "700" }} numberOfLines={4}>{title || (err ? "" : " ")}</Text>
          {!!s?.author && <Text style={{ color: C.dim, marginTop: 6 }} numberOfLines={2}>{s.author}</Text>}
          <Text style={{ color: C.dim, marginTop: 6, fontSize: 12 }}>
            {source}{s?.likes != null ? ` · 赞 ${fmt(s.likes)}` : ""}{s?.views != null ? ` · 看 ${fmt(s.views)}` : ""}{chs ? ` · ${chs.length} 话` : ""}
          </Text>
        </View>
      </View>
      <View style={{ flexDirection: "row", marginTop: 20 }}>
        <Press onPress={() => open()} disabled={!!chs && !chs.length} style={{ flex: 1, backgroundColor: C.accentBg, borderRadius: 999, height: 50, alignItems: "center", justifyContent: "center" }}>
          <Text numberOfLines={1} style={{ color: "#fff", fontWeight: "700", fontSize: 16 }}>{p ? `继续阅读 · ${p.chapterTitle}` : "开始阅读"}</Text>
        </Press>
        <Press onPress={() => { const on = toggleShelf({ source, id, title, cover }); on ? haptic.ok() : haptic.warn(); }}
          style={{ marginLeft: 10, backgroundColor: C.card, borderRadius: 999, paddingHorizontal: 16, justifyContent: "center" }}>
          <Text style={{ color: inShelf ? C.accent : C.text, fontWeight: "700" }}>{inShelf ? "✓ 已在书架" : "加书架"}</Text>
        </Press>
        <View style={{ marginLeft: 10, backgroundColor: C.card, borderRadius: 999, paddingHorizontal: 12, justifyContent: "center" }}>
          <Heart id={`${source}:${id}`} label color={C.text} info={{ kind: "manga", src: String(source), title, tags, people: s?.author ? [s.author] : [] }} />
        </View>
      </View>
      {!!(s as any)?.description && <Text numberOfLines={allTags ? undefined : 3} style={{ color: C.dim, marginTop: 16, lineHeight: 20 }}>{(s as any).description}</Text>}
      {!!tags.length && <View style={{ flexDirection: "row", flexWrap: "wrap", marginTop: 16 }}>
        {shownTags.map((t) => <Text key={t} style={{ color: C.text, backgroundColor: C.card, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 4, margin: 3, fontSize: 12, overflow: "hidden" }}>{t}</Text>)}
        {tags.length > 8 && <Press onPress={() => setAllTags(!allTags)}><Text style={{ color: C.accent, padding: 7, fontSize: 12 }}>{allTags ? "收起" : `全部 ${tags.length}`}</Text></Press>}
      </View>}
      {!!err && <Press onPress={() => setTries((n) => n + 1)}><Text style={{ color: "#ff453a", marginTop: 16 }}>{err} · 点此重试</Text></Press>}
      <View style={{ flexDirection: "row", alignItems: "center", marginTop: 24, marginBottom: 6 }}>
        <Text style={{ color: C.text, fontSize: 20, fontWeight: "700", flex: 1 }}>目录</Text>
        {p && <Press onPress={() => open()}><Text style={{ color: C.accent, marginRight: 16 }}>跳到上次</Text></Press>}
        <Press onPress={() => { haptic.select(); setDesc(!desc); }}><Text style={{ color: C.accent }}>{desc ? "倒序" : "正序"} ⇅</Text></Press>
      </View>
      {!chs && !err && <View style={{ alignItems: "center", marginTop: 20 }}><ActivityIndicator color={C.dim} /><Text style={{ color: C.dim, fontSize: 12, marginTop: 8 }}>{(s as any)?.chapters ? `正在读取 ${(s as any).chapters} 话的目录` : "正在读取目录"}，可以先点开始阅读</Text></View>}
    </View>
  );
  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      {cover && <Image source={{ uri: img(cover) }} style={{ position: "absolute", width: "100%", height: 380, opacity: 0.35 }} blurRadius={40} contentFit="cover" cachePolicy="memory-disk" />}
      <FlatList data={list} keyExtractor={(c) => c.id} ListHeaderComponent={header} contentContainerStyle={{ paddingBottom: ins.bottom + 40 }}
        initialNumToRender={30} windowSize={11}
        renderItem={({ item: c }) => {
          const cur = p?.chapterId === c.id, done = read.has(c.id) && !cur;
          return (
            <Press scale={0.99} onPress={() => open(c)} style={{ marginHorizontal: 18, paddingVertical: 14, borderBottomWidth: 0.5, borderBottomColor: C.line, flexDirection: "row", alignItems: "center", opacity: done ? 0.5 : 1 }}>
              <Text style={{ color: C.dim, width: 52, fontVariant: ["tabular-nums"] }}>{c.order}</Text>
              <Text numberOfLines={1} style={{ color: cur ? C.accent : C.text, flex: 1, fontSize: 15 }}>{c.title}</Text>
              {cur && <Text style={{ color: C.accent, fontSize: 12 }}>读到第 {p.page + 1} 页</Text>}
            </Press>
          );
        }} />
      <Press onPress={() => router.back()} style={{ position: "absolute", top: ins.top + 6, left: 12, width: 38, height: 38, borderRadius: 19, backgroundColor: "rgba(28,28,30,0.8)", alignItems: "center", justifyContent: "center" }}>
        <Text style={{ color: C.text, fontSize: 22, marginTop: -2 }}>‹</Text>
      </Press>
    </View>
  );
}
