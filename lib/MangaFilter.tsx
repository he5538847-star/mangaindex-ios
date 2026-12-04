import { MODAL_TOP } from "./ui";
// 黄漫 筛选 sheet (12-01): JM/Bika canonical tags from /api/hub/tags, grouped, multi-select AND,
// live counts from /api/hub/tag-counts, 已选 + 最近用过, same chip grid as the video sheet.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useMemo, useState } from "react";
import { Modal, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { api } from "./api";
import { C, haptic } from "./ui";

type Tag = [string, number, number, string[], string[]]; // name, group idx, count, variants, pinyin
let tagCache: { groups: { key: string; label: string }[]; tags: Tag[] } | null = null;
const RK = "recentMangaTags";

function Chip({ label, n, on, onPress }: { label: string; n?: number | null; on: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={{ minHeight: 36, justifyContent: "center", paddingHorizontal: 12, marginRight: 8, marginBottom: 8, borderRadius: 18, backgroundColor: on ? C.accent : C.card }}>
      <Text style={{ color: on ? "#fff" : C.text, fontSize: 14 }}>{label}{n != null ? <Text style={{ color: on ? "#fff" : C.dim, fontSize: 12 }}> {n}</Text> : null}</Text>
    </Pressable>
  );
}

export function MangaFilter({ open, inc, onChange, onClose }: { open: boolean; inc: string[]; onChange: (inc: string[]) => void; onClose: () => void }) {
  const [data, setData] = useState(tagCache), [err, setErr] = useState("");
  const [live, setLive] = useState<{ total: number; counts: Record<string, number> } | null>(null);
  const [recent, setRecent] = useState<string[]>([]), [find, setFind] = useState(""), [more, setMore] = useState<Record<number, boolean>>({});
  useEffect(() => { AsyncStorage.getItem(RK).then((r) => r && setRecent(JSON.parse(r))).catch(() => {}); }, []);
  useEffect(() => {
    if (!open || data) return;
    api<any>("/api/hub/tags").then((d) => { tagCache = { groups: d.groups, tags: d.tags }; setData(tagCache); }).catch((e) => setErr(e.message || "加载失败"));
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const ac = new AbortController();
    api<any>("/api/hub/tag-counts?inc=" + encodeURIComponent(inc.join(",")), { signal: ac.signal }).then((r) => setLive({ total: r.total, counts: r.counts || {} })).catch(() => {});
    return () => ac.abort();
  }, [open, inc.join(",")]);
  const count = (t: Tag) => (inc.length && live ? live.counts[t[0]] ?? null : t[2]);
  const toggle = (name: string) => {
    haptic.select();
    if (inc.includes(name)) return onChange(inc.filter((x) => x !== name));
    const r = [name, ...recent.filter((x) => x !== name)].slice(0, 16); setRecent(r); AsyncStorage.setItem(RK, JSON.stringify(r)).catch(() => {});
    onChange([...inc, name]);
  };
  const hits = useMemo(() => {
    const f = find.trim().toLowerCase(); if (!f || !data) return null;
    return data.tags.filter((t) => t[0].toLowerCase().includes(f) || t[3].some((v) => v.toLowerCase().includes(f)) || t[4].some((p) => p.startsWith(f))).slice(0, 80);
  }, [find, data]);
  const byGroup = useMemo(() => {
    const g: Tag[][] = (data?.groups || []).map(() => []);
    for (const t of data?.tags || []) (g[t[1]] ||= []).push(t);
    return g;
  }, [data]);
  const sec = (title: string, body: any) => <View style={{ marginBottom: 18 }}><Text style={{ color: C.dim, fontSize: 13, marginBottom: 8 }}>{title}</Text><View style={{ flexDirection: "row", flexWrap: "wrap" }}>{body}</View></View>;
  return (
    <Modal visible={open} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={{ flex: 1, paddingTop: MODAL_TOP, backgroundColor: C.bg }}>
        <View style={{ flexDirection: "row", alignItems: "center", padding: 16 }}>
          <Pressable onPress={() => onChange([])} hitSlop={10} style={{ minHeight: 44, justifyContent: "center" }}><Text style={{ color: C.accent, fontSize: 16 }}>重置</Text></Pressable>
          <Text style={{ flex: 1, textAlign: "center", color: C.text, fontSize: 17, fontWeight: "700" }}>筛选{inc.length && live ? ` · ${live.total} 部` : ""}</Text>
          <Pressable onPress={onClose} hitSlop={10} style={{ minHeight: 44, justifyContent: "center" }}><Text style={{ color: C.accent, fontSize: 16, fontWeight: "700" }}>完成</Text></Pressable>
        </View>
        <TextInput value={find} onChangeText={setFind} placeholder="搜标签（中文、别名、拼音首字母）" placeholderTextColor={C.dim} autoCapitalize="none" autoCorrect={false}
          style={{ marginHorizontal: 16, marginBottom: 12, height: 38, borderRadius: 19, backgroundColor: C.card, color: C.text, paddingHorizontal: 16, fontSize: 15 }} />
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 40 }}>
          {inc.length > 0 && sec("已选（同时满足）", inc.map((t) => <Chip key={t} label={t + " ✕"} on onPress={() => toggle(t)} />))}
          {hits ? sec(`搜索结果 ${hits.length}`, hits.length ? hits.map((t) => <Chip key={t[0]} label={t[0]} n={count(t)} on={inc.includes(t[0])} onPress={() => toggle(t[0])} />) : <Text style={{ color: C.dim }}>没有这个标签</Text>)
            : <>
              {recent.filter((r) => !inc.includes(r)).length > 0 && sec("最近用过", recent.filter((r) => !inc.includes(r)).map((t) => <Chip key={t} label={t} on={false} onPress={() => toggle(t)} />))}
              {byGroup.map((list, gi) => list.length ? (
                <View key={gi}>
                  {sec(data!.groups[gi].label, list.slice(0, more[gi] ? 300 : 18).map((t) => <Chip key={t[0]} label={t[0]} n={count(t)} on={inc.includes(t[0])} onPress={() => toggle(t[0])} />))}
                  {list.length > 18 && !more[gi] && <Pressable onPress={() => setMore((o) => ({ ...o, [gi]: true }))} style={{ marginTop: -10, marginBottom: 18, minHeight: 32, justifyContent: "center" }}><Text style={{ color: C.accent }}>全部 {list.length} 个 ›</Text></Pressable>}
                </View>) : null)}
              {!data && <Text style={{ color: err ? "#ff453a" : C.dim, textAlign: "center", marginTop: 40 }}>{err || "标签加载中…"}</Text>}
            </>}
        </ScrollView>
      </View>
    </Modal>
  );
}
