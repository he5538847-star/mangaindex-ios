// 阅读历史 (12-04): everything opened, newest first, grouped 今天/昨天/最近 7 天/更早.
// Filter by kind; tap to resume; long-press for 详情/删除; header 清空 (with 撤销).
import { Stack, useRouter } from "expo-router";
import { useRef, useState } from "react";
import { Pressable, SectionList, Text, View } from "react-native";
import Animated, { SlideInDown, SlideOutDown } from "react-native-reanimated";
import { ActionSheetIOS } from "../lib/sheet";
import { Cover } from "../lib/Cover";
import { HItem, HKind, KIND_NAME, clearAll, group, putBack, remove, restoreAll, useHistory, when } from "../lib/history";
import { C, Press, TAB_PAD, haptic } from "../lib/ui";

const KINDS: (HKind | "all")[] = ["all", "manga", "video", "lnovel", "webnovel"];

export default function History() {
  const router = useRouter(), { items } = useHistory();
  const [kind, setKind] = useState<HKind | "all">("all");
  const [undo, setUndo] = useState<{ label: string; run: () => void } | null>(null), timer = useRef<any>(null);
  const offerUndo = (label: string, run: () => void) => { clearTimeout(timer.current); setUndo({ label, run }); timer.current = setTimeout(() => setUndo(null), 5000); };

  const list = kind === "all" ? items : items.filter((x) => x.kind === kind);
  const sections: { title: string; data: HItem[] }[] = [];
  for (const it of list) { const g = group(it.at); const last = sections[sections.length - 1]; if (last && last.title === g) last.data.push(it); else sections.push({ title: g, data: [it] }); }

  const open = (h: HItem) => router.push({ pathname: h.path as any, params: h.params });
  const menu = (h: HItem) => { haptic.long(); ActionSheetIOS.showActionSheetWithOptions({ title: h.title, options: [h.kind === "video" ? "播放" : "作品详情", "删除这条记录", "取消"], destructiveButtonIndex: 1, cancelButtonIndex: 2, userInterfaceStyle: "dark" }, (i) => {
    const p = h.params;
    if (i === 0) { if (h.kind === "manga") router.push({ pathname: "/work/[source]/[id]", params: { source: p.source, id: p.id, title: h.title, cover: h.cover || "" } });
      else if (h.kind === "video") open(h); else if (h.kind === "lnovel") router.push({ pathname: "/lnovel/[id]", params: { id: p.nid } }); else router.push({ pathname: "/webnovel/[id]", params: { id: p.book } }); }
    if (i === 1) { const old = remove(h.key); if (old) { haptic.warn(); offerUndo(`已删除「${h.title}」的记录`, () => putBack(old)); } }
  }); };
  const clear = () => { haptic.select(); const name = kind === "all" ? "全部" : KIND_NAME[kind];
    ActionSheetIOS.showActionSheetWithOptions({ title: `清空${name}阅读历史？`, options: [`清空${name}（${list.length} 条）`, "取消"], destructiveButtonIndex: 0, cancelButtonIndex: 1, userInterfaceStyle: "dark" }, (i) => {
      if (i === 0) { const old = clearAll(kind === "all" ? undefined : kind); haptic.warn(); offerUndo(`已清空 ${list.length} 条`, () => restoreAll(old)); }
    }); };

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <Stack.Screen options={{ title: "阅读历史", headerRight: () => list.length ? (
        <Pressable hitSlop={12} onPress={clear} style={{ paddingHorizontal: 6, paddingVertical: 4 }}><Text style={{ color: C.accent, fontSize: 16 }}>清空</Text></Pressable>) : null }} />
      <View style={{ flexDirection: "row", paddingHorizontal: 16, paddingTop: 8, paddingBottom: 6 }}>
        {KINDS.map((k) => { const on = k === kind, n = k === "all" ? items.length : items.filter((x) => x.kind === k).length;
          return (
            <Press key={k} scale={0.95} onPress={() => setKind(k)} style={{ paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, backgroundColor: on ? C.accentBg : C.card, marginRight: 8 }}>
              <Text style={{ color: "#fff", fontSize: 13, fontWeight: on ? "700" : "400" }}>{k === "all" ? "全部" : KIND_NAME[k]}{n ? ` ${n}` : ""}</Text>
            </Press>); })}
      </View>
      <SectionList
        sections={sections} keyExtractor={(x) => x.key} stickySectionHeadersEnabled={false}
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: TAB_PAD }}
        ListEmptyComponent={<Text style={{ color: C.dim, marginTop: 30, textAlign: "center" }}>{kind === "all" ? "还没有记录。看过的漫画、视频、小说会自动记在这里。" : `还没有${KIND_NAME[kind]}记录。`}</Text>}
        renderSectionHeader={({ section }) => <Text style={{ color: C.dim, fontSize: 13, fontWeight: "600", marginTop: 16, marginBottom: 6 }}>{section.title}</Text>}
        renderItem={({ item: h }) => (
          <Press scale={0.98} delayLongPress={350} onPress={() => open(h)} onLongPress={() => menu(h)} style={{ flexDirection: "row", alignItems: "center", paddingVertical: 8 }}>
            <Cover uri={h.cover} title={h.title} w={54} r={6} />
            <View style={{ flex: 1, marginLeft: 12 }}>
              <Text numberOfLines={2} style={{ color: C.text, fontSize: 15, fontWeight: "600" }}>{h.title || "未命名"}</Text>
              <Text numberOfLines={1} style={{ color: C.dim, fontSize: 12, marginTop: 3 }}>{[KIND_NAME[h.kind], h.sub].filter(Boolean).join(" · ")}</Text>
              {h.pct != null && <View style={{ height: 3, backgroundColor: C.line, borderRadius: 2, marginTop: 6, overflow: "hidden", width: "70%" }}>
                <View style={{ width: `${Math.round(h.pct * 100)}%`, height: 3, backgroundColor: C.accent }} /></View>}
            </View>
            <Text style={{ color: C.dim, fontSize: 12, marginLeft: 8 }}>{when(h.at)}</Text>
          </Press>
        )}
      />
      {undo && (
        <Animated.View entering={SlideInDown.springify().damping(18)} exiting={SlideOutDown.duration(180)}
          style={{ position: "absolute", left: 16, right: 16, bottom: 40, backgroundColor: "#2c2c2e", borderRadius: 14, paddingVertical: 12, paddingHorizontal: 16, flexDirection: "row", alignItems: "center" }}>
          <Text numberOfLines={1} style={{ color: C.text, flex: 1 }}>{undo.label}</Text>
          <Press onPress={() => { undo.run(); haptic.select(); setUndo(null); }}><Text style={{ color: C.accent, fontWeight: "700", marginLeft: 12 }}>撤销</Text></Press>
        </Animated.View>
      )}
    </View>
  );
}
