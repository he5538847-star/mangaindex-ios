// 网文 detail (12-01): synopsis, tags, real stats, chapter list. Free chapters of 七猫/纵横/17K/番茄 open the in-app reader; no external-link button.
import { Image } from "expo-image";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Stack, router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, Text, View } from "react-native";
import { api, fmt } from "../../lib/api";
import { Heart } from "../../lib/likes";
import { C } from "../../lib/ui";
import { BOARD_LABEL, Novel, SRC_LABEL, ago, srcNames, words } from "../../lib/WebNovels";

type Ch = { id: string; title: string; vol?: string; locked?: boolean; name?: string };
type Book = Novel & { toc: Ch[]; toc_count: number; readable?: boolean; history?: Record<string, [number, number][]>; error?: string };

function Stat({ label, value }: { label: string; value?: string }) {
  if (!value) return null;
  return (
    <View style={{ marginRight: 22 }}>
      <Text style={{ color: C.text, fontSize: 17, fontWeight: "700" }}>{value}</Text>
      <Text style={{ color: C.dim, fontSize: 12, marginTop: 2 }}>{label}</Text>
    </View>
  );
}

export default function WebNovel() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [b, setB] = useState<Book | null>(null), [err, setErr] = useState(""), [all, setAll] = useState(false), [open, setOpen] = useState(false);
  const load = () => { setErr(""); api<Book>(`/api/webnovel/book/${encodeURIComponent(id)}`).then((x) => (x.error ? setErr("找不到这本书") : setB(x))).catch((e) => setErr(e.message || "加载失败")); };
  useEffect(load, [id]);
  const [prog, setProg] = useState<{ i: number; title: string } | null>(null);
  useFocusEffect(useCallback(() => { AsyncStorage.getItem("wnProgress:" + id).then((v) => setProg(v ? JSON.parse(v) : null)).catch(() => {}); }, [id]));
  const open_ = (i: number) => router.push({ pathname: "/novelread", params: { book: id, i: String(i), title: b?.title || "", cover: b?.cover || "" } });
  if (!b) return (
    <View style={{ flex: 1, backgroundColor: C.bg, alignItems: "center", justifyContent: "center" }}>
      <Stack.Screen options={{ title: "" }} />
      {err ? <Pressable onPress={load}><Text style={{ color: "#ff453a" }}>{err} · 点此重试</Text></Pressable> : <ActivityIndicator color={C.dim} />}
    </View>
  );
  const toc = all ? b.toc : b.toc.slice(0, 30);
  const free = b.toc.filter((c) => !c.locked).length;
  const head = (
    <View style={{ padding: 16 }}>
      <View style={{ flexDirection: "row" }}>
        <Image source={b.cover ? { uri: b.cover } : undefined} style={{ width: 110, height: 147, borderRadius: 8, backgroundColor: C.card }} contentFit="cover" cachePolicy="disk" />
        <View style={{ flex: 1, marginLeft: 14 }}>
          <Text style={{ color: C.text, fontSize: 20, fontWeight: "800" }}>{b.title}</Text>
          <Text style={{ color: C.dim, fontSize: 14, marginTop: 6 }}>{[b.author, srcNames(b)].filter(Boolean).join(" · ")}</Text>
          <Text style={{ color: C.dim, fontSize: 13, marginTop: 4 }}>{[b.cat.join(" / "), b.status].filter(Boolean).join(" · ")}</Text>
          <Text style={{ color: C.dim, fontSize: 13, marginTop: 4 }}>{[words(b.words), b.upd ? ago(b.upd) + "更新" : ""].filter(Boolean).join(" · ")}</Text>
          <View style={{ flexDirection: "row", marginTop: 8 }}>
            <Heart id={"wn:" + b.id} label size={18} color={C.text} info={{ kind: "novel", src: b.src, title: b.title, tags: [...b.cat, ...b.tags], people: b.author ? [b.author] : [] }} />
          </View>
        </View>
      </View>
      {(b.sources?.length ? b.sources : [{ ...b, name: SRC_LABEL[b.src] }]).map((x) => (
        <View key={x.id} style={{ marginTop: 14 }}>
          {(b.sources?.length || 0) > 1 && <Text style={{ color: C.dim, fontSize: 12, marginBottom: 4 }}>{SRC_LABEL[x.src] || x.src}</Text>}
          <View style={{ flexDirection: "row" }}>
            <Stat label="月票" value={x.month != null ? fmt(x.month) : undefined} />
            <Stat label="推荐票" value={x.rec != null ? fmt(x.rec) : undefined} />
            <Stat label="收藏" value={x.collect != null ? fmt(x.collect) : undefined} />
            <Stat label="在读" value={x.read != null ? fmt(x.read) : undefined} />
            <Stat label={x.src === "fl" ? "周点击" : "热度"} value={x.hot != null ? fmt(x.hot) : undefined} />
            <Stat label="字数" value={x.words != null ? words(x.words) : undefined} />
          </View>
        </View>
      ))}
      {Object.keys(b.boards || {}).length > 0 && (
        <Text style={{ color: C.accent, fontSize: 13, marginTop: 12 }}>
          {Object.entries(b.boards || {}).filter(([k]) => BOARD_LABEL[k]).map(([k, r]) => `${BOARD_LABEL[k]} 第${r}名`).join(" · ")}
        </Text>
      )}
      {b.tags.length > 0 && (
        <View style={{ flexDirection: "row", flexWrap: "wrap", marginTop: 12 }}>
          {b.tags.map((t) => <View key={t} style={{ backgroundColor: C.card, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4, marginRight: 6, marginBottom: 6 }}><Text style={{ color: C.text, fontSize: 12 }}>{t}</Text></View>)}
        </View>
      )}
      {!!b.intro && (
        <Pressable onPress={() => setOpen(!open)} style={{ marginTop: 10 }}>
          <Text numberOfLines={open ? undefined : 5} style={{ color: "#d1d1d6", fontSize: 14, lineHeight: 21 }}>{b.intro}</Text>
          <Text style={{ color: C.accent, fontSize: 13, marginTop: 4 }}>{open ? "收起" : "展开简介"}</Text>
        </Pressable>
      )}
      <Text style={{ color: C.text, fontSize: 17, fontWeight: "700", marginTop: 20 }}>目录{b.toc_count ? ` · ${b.toc_count} 章` : ""}{b.toc_count && free < b.toc_count ? `（免费 ${free}）` : ""}</Text>
      {!b.toc_count && <Text style={{ color: C.dim, fontSize: 13, marginTop: 6 }}>目录暂时拿不到，稍后再试。</Text>}
      {b.readable ? (
        <Pressable onPress={() => open_(prog ? prog.i : Math.max(0, b.toc.findIndex((c) => !c.locked)))} style={{ marginTop: 12, backgroundColor: C.accentBg, borderRadius: 999, paddingVertical: 12, alignItems: "center" }}>
          <Text style={{ color: "#fff", fontSize: 16, fontWeight: "700" }}>{prog ? `继续阅读 · ${prog.title}` : "开始阅读"}</Text>
        </Pressable>
      ) : b.toc_count ? <Text style={{ color: C.dim, fontSize: 12, marginTop: 4 }}>这本只在{srcNames(b)}，暂时不能站内阅读，只能看目录。</Text> : null}
    </View>
  );
  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <Stack.Screen options={{ title: b.title }} />
      <FlatList data={toc} keyExtractor={(c, i) => c.id + ":" + i} ListHeaderComponent={head}
        renderItem={({ item: c, index }) => (
          <View>
            {(index === 0 || toc[index - 1].vol !== c.vol) && c.vol ? <Text style={{ color: C.dim, fontSize: 12, paddingHorizontal: 16, paddingTop: 12 }}>{c.vol}</Text> : null}
            <Pressable disabled={!b.readable} onPress={() => open_(index)} style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingVertical: 11, borderBottomWidth: 0.5, borderBottomColor: "#2c2c2e" }}>
              <Text numberOfLines={1} style={{ flex: 1, color: c.locked ? C.dim : C.text, fontSize: 15 }}>{c.title}</Text>
              {c.locked ? <Text style={{ color: C.dim, fontSize: 12 }}>🔒 付费</Text> : b.readable && c.name ? <Text style={{ color: C.dim, fontSize: 11 }}>{c.name}</Text> : null}
            </Pressable>
          </View>
        )}
        ListFooterComponent={b.toc.length > 30 && !all ? <Pressable onPress={() => setAll(true)} style={{ padding: 16, alignItems: "center" }}><Text style={{ color: C.accent }}>显示全部 {b.toc.length} 章</Text></Pressable> : <View style={{ height: 40 }} />}
      />
    </View>
  );
}
