// 轻小说 detail (12-02): cover, stats, tags, intro, 分卷目录 from /api/novel/work/:id; chapters open /lnread.
import { Image } from "expo-image";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Stack, router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, Text, View } from "react-native";
import { api, img } from "../../lib/api";
import { Heart } from "../../lib/likes";
import { C } from "../../lib/ui";
import { LNovel, lnStats } from "../../lib/Novels";

type Ch = { id: string; title: string; vol: string };
type Work = LNovel & { intro?: string; volumes: { name: string; chapters: { id: string; title: string }[] }[]; offline?: string | null };

export default function LNovelPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [b, setB] = useState<Work | null>(null), [err, setErr] = useState(""), [open, setOpen] = useState(false);
  const load = () => { setErr(""); api<Work>(`/api/novel/work/${encodeURIComponent(id)}`).then(setB).catch((e) => setErr(e.message || "加载失败")); };
  useEffect(load, [id]);
  const [prog, setProg] = useState<{ cid: string; title: string } | null>(null);
  useFocusEffect(useCallback(() => { AsyncStorage.getItem("lnProgress:" + id).then((v) => setProg(v ? JSON.parse(v) : null)).catch(() => {}); }, [id]));
  if (!b) return (
    <View style={{ flex: 1, backgroundColor: C.bg, alignItems: "center", justifyContent: "center" }}>
      <Stack.Screen options={{ title: "" }} />
      {err ? <Pressable onPress={load}><Text style={{ color: "#ff453a" }}>{err} · 点此重试</Text></Pressable> : <ActivityIndicator color={C.dim} />}
    </View>
  );
  const toc: Ch[] = (b.volumes || []).flatMap((v) => v.chapters.map((c) => ({ ...c, vol: v.name })));
  const go = (cid: string) => router.push({ pathname: "/lnread", params: { nid: id, cid, title: b.title, cover: b.cover || "" } });
  const head = (
    <View style={{ padding: 16 }}>
      <View style={{ flexDirection: "row" }}>
        <Image source={b.cover ? { uri: img(b.cover) } : undefined} style={{ width: 110, height: 154, borderRadius: 8, backgroundColor: C.card }} contentFit="cover" cachePolicy="memory-disk" />
        <View style={{ flex: 1, marginLeft: 14 }}>
          <Text style={{ color: C.text, fontSize: 20, fontWeight: "800" }}>{b.title}</Text>
          <Text style={{ color: C.dim, fontSize: 14, marginTop: 6 }}>{[b.author, b.illustrator ? `插画 ${b.illustrator}` : ""].filter(Boolean).join(" · ")}</Text>
          <Text style={{ color: C.dim, fontSize: 13, marginTop: 4 }}>{[b.publisher, b.status, b.updated ? `${b.updated} 更新` : ""].filter(Boolean).join(" · ")}</Text>
          <Text style={{ color: C.accent, fontSize: 13, marginTop: 6 }}>{lnStats(b)}</Text>
          <View style={{ flexDirection: "row", marginTop: 8 }}>
            <Heart id={"ln:" + b.id} label size={18} color={C.text} info={{ kind: "novel", src: "bili", title: b.title, tags: b.tags || [], people: b.author ? [b.author] : [] }} />
          </View>
        </View>
      </View>
      {!!b.tags?.length && (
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
      {!!b.offline && <Text style={{ color: C.dim, fontSize: 13, marginTop: 10 }}>{b.offline}</Text>}
      {toc.length > 0 && (
        <Pressable onPress={() => go(prog ? prog.cid : toc[0].id)} style={{ marginTop: 14, backgroundColor: C.accentBg, borderRadius: 999, paddingVertical: 12, alignItems: "center" }}>
          <Text style={{ color: "#fff", fontSize: 16, fontWeight: "700" }} numberOfLines={1}>{prog ? `继续阅读 · ${prog.title}` : "开始阅读"}</Text>
        </Pressable>
      )}
      <Text style={{ color: C.text, fontSize: 17, fontWeight: "700", marginTop: 20 }}>目录{toc.length ? ` · ${toc.length} 章` : ""}</Text>
    </View>
  );
  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <Stack.Screen options={{ title: b.title }} />
      <FlatList data={toc} keyExtractor={(c, i) => c.id + ":" + i} ListHeaderComponent={head} initialNumToRender={40}
        renderItem={({ item: c, index }) => (
          <View>
            {(index === 0 || toc[index - 1].vol !== c.vol) && c.vol ? <Text style={{ color: C.dim, fontSize: 12, paddingHorizontal: 16, paddingTop: 12 }}>{c.vol}</Text> : null}
            <Pressable onPress={() => go(c.id)} style={{ paddingHorizontal: 16, paddingVertical: 11, borderBottomWidth: 0.5, borderBottomColor: "#2c2c2e" }}>
              <Text numberOfLines={1} style={{ color: prog?.cid === c.id ? C.accent : C.text, fontSize: 15 }}>{c.title}</Text>
            </Pressable>
          </View>
        )}
        ListFooterComponent={<View style={{ height: 40 }} />}
      />
    </View>
  );
}
