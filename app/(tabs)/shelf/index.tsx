import { Link, useFocusEffect, useNavigation, useRouter } from "expo-router";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ScrollView, Text, View, useWindowDimensions, Pressable } from "react-native";
import { ActionSheetIOS } from "../../../lib/sheet";
import Animated, { FadeIn, FadeOut, LinearTransition, SlideInDown, SlideOutDown } from "react-native-reanimated";
import { api, chapters, logout } from "../../../lib/api";
import { syncShelf, warmVisible } from "../../../lib/warm";
import { useAuth } from "../../../lib/auth";
import { Cover } from "../../../lib/Cover";
import { Book, checkUpdates, dropProgress, fresh, k, restore, toggleShelf, useStore } from "../../../lib/store";
import { C, Press, haptic, TAB_PAD } from "../../../lib/ui";
import { HItem, KIND_NAME, putBack, remove as dropHist, useHistory, when } from "../../../lib/history";

export default function Shelf() {
  const router = useRouter(), nav = useNavigation(), { width } = useWindowDimensions();
  const { shelf, prog } = useStore(), { user, setUser } = useAuth(), { items: hist } = useHistory();
  const cols = 3, cw = (width - 32 - 20) / cols;
  const recent = Object.entries(prog).sort((a, b) => b[1].at - a[1].at).slice(0, 20);
  const [undo, setUndo] = useState<{ label: string; run: () => void } | null>(null), timer = useRef<any>(null);
  const offerUndo = (label: string, run: () => void) => { clearTimeout(timer.current); setUndo({ label, run }); timer.current = setTimeout(() => setUndo(null), 5000); };

  // admin: count of devices waiting for approval, refreshed whenever 书架 comes into focus
  const [pend, setPend] = useState(0);
  useFocusEffect(useCallback(() => { if (user?.role === "admin") api<any>("/api/admin/members").then((r) => setPend((r.users || []).reduce((n: number, u: any) => n + (u.pending || 0), 0))).catch(() => {}); }, [user]));

  // 12-02: server keeps 目录 hot for every 书架 title; phone warms the first few locally too
  useEffect(() => { const t = setTimeout(() => { syncShelf(shelf); warmVisible([...recent.map(([key]) => { const [s0, ...r] = key.split(":"); return { source: s0, id: r.join(":") }; }), ...shelf].slice(0, 12)); }, 1500); return () => clearTimeout(t); }, [shelf.length]);
  useEffect(() => { if (shelf.length) checkUpdates(async (s, id) => (await chapters(s, id)).chapters?.length || 0); }, [shelf.length]);

  useLayoutEffect(() => {
    nav.setOptions({ headerRight: () => (
      <Pressable hitSlop={14} style={{ paddingHorizontal: 8, paddingVertical: 4 }} onPress={() => { haptic.select(); ActionSheetIOS.showActionSheetWithOptions({ title: `已登录：${user?.username ?? ""}`, options: user?.role === "admin" ? [`设备审批${pend ? `（${pend}）` : ""}`, "退出登录", "取消"] : ["退出登录", "取消"], destructiveButtonIndex: user?.role === "admin" ? 1 : 0, cancelButtonIndex: user?.role === "admin" ? 2 : 1, userInterfaceStyle: "dark" },
        async (i) => { const o = user?.role === "admin" ? i - 1 : i; if (user?.role === "admin" && i === 0) router.push("/devices"); else if (o === 0) { await logout(); setUser(null); } }); }}>
        <Text style={{ color: C.accent, fontSize: 16 }}>{user?.username}{pend ? ` · ${pend} 待批` : ""}</Text>
      </Pressable>) });
  }, [nav, user, pend]);

  const resume = (key: string) => { const [s, ...r] = key.split(":"), id = r.join(":"), p = prog[key];
    router.push({ pathname: "/read/[source]/[id]", params: { source: s, id, ch: p.chapterId, page: String(p.page), off: String(p.offset ?? 0), title: p.title, cover: p.cover || "" } }); };
  const openHist = (h: HItem) => router.push({ pathname: h.path as any, params: h.params });
  const histMenu = (h: HItem) => ActionSheetIOS.showActionSheetWithOptions({ title: h.title, options: [h.kind === "video" ? "视频详情" : "作品详情", "删除这条记录", "取消"], destructiveButtonIndex: 1, cancelButtonIndex: 2, userInterfaceStyle: "dark" }, (i) => {
    const p = h.params;
    if (i === 0) { if (h.kind === "manga") router.push({ pathname: "/work/[source]/[id]", params: { source: p.source, id: p.id, title: h.title, cover: h.cover || "" } });
      else if (h.kind === "video") openHist(h); else if (h.kind === "lnovel") router.push({ pathname: "/lnovel/[id]", params: { id: p.nid } }); else router.push({ pathname: "/webnovel/[id]", params: { id: p.book } }); }
    if (i === 1) { const old = dropHist(h.key); if (old) offerUndo(`已删除「${h.title}」的记录`, () => putBack(old)); }
  });
  const remove = (b: Book) => { toggleShelf(b); haptic.warn(); offerUndo(`已移出「${b.title}」`, () => restore(b)); };

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: TAB_PAD }}>
        {user?.role === "admin" && (
          <Pressable onPress={() => { haptic.select(); router.push("/devices"); }} style={{ flexDirection: "row", alignItems: "center", backgroundColor: C.card, borderRadius: 12, padding: 14, marginTop: 8 }}>
            <Text style={{ color: C.text, fontSize: 16, flex: 1 }}>设备审批</Text>
            {pend ? <View style={{ backgroundColor: C.accentBg, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2, marginRight: 8 }}><Text style={{ color: "#fff", fontSize: 13, fontWeight: "700" }}>{pend} 待批</Text></View> : null}
            <Text style={{ color: C.dim, fontSize: 18 }}>›</Text>
          </Pressable>
        )}
        {user?.role === "admin" && (
          <Pressable onPress={() => { haptic.select(); router.push("/server"); }} style={{ flexDirection: "row", alignItems: "center", backgroundColor: C.card, borderRadius: 12, padding: 14, marginTop: 8 }}>
            <Text style={{ color: C.text, fontSize: 16, flex: 1 }}>服务器状态</Text>
            <Text style={{ color: C.dim, fontSize: 18 }}>›</Text>
          </Pressable>
        )}
        <View style={{ flexDirection: "row", alignItems: "center", marginTop: 18, marginBottom: 10 }}>
          <Text style={{ color: C.text, fontSize: 20, fontWeight: "700", flex: 1 }}>阅读历史{hist.length ? ` · ${hist.length}` : ""}</Text>
          {!!hist.length && <Pressable hitSlop={12} onPress={() => { haptic.select(); router.push("/history"); }}><Text style={{ color: C.accent, fontSize: 16 }}>全部 ›</Text></Pressable>}
        </View>
        {!hist.length && <Text style={{ color: C.dim }}>看过的漫画、视频、小说会自动记在这里，点一下接着看。</Text>}
        {!!hist.length && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} snapToInterval={120} decelerationRate="fast">
            {hist.slice(0, 20).map((h) => (
              <Press key={h.key} delayLongPress={350} onPress={() => openHist(h)} style={{ width: 108, marginRight: 12 }}
                onLongPress={() => { haptic.long(); histMenu(h); }}>
                <View>
                  <Cover uri={h.cover} title={h.title} w={108} />
                  {h.kind !== "manga" && <Text style={{ position: "absolute", top: 6, left: 6, backgroundColor: "rgba(0,0,0,0.6)", color: "#fff", fontSize: 10, fontWeight: "700", paddingHorizontal: 5, paddingVertical: 2, borderRadius: 6, overflow: "hidden" }}>{KIND_NAME[h.kind]}</Text>}
                </View>
                <View style={{ height: 3, backgroundColor: C.line, borderRadius: 2, marginTop: 6, overflow: "hidden" }}>
                  <View style={{ width: `${Math.round((h.pct ?? 0) * 100)}%`, height: 3, backgroundColor: C.accent }} />
                </View>
                <Text numberOfLines={1} style={{ color: C.text, fontSize: 13, marginTop: 5 }}>{h.title || "未命名"}</Text>
                <Text numberOfLines={1} style={{ color: C.dim, fontSize: 11 }}>{h.sub || when(h.at)}</Text>
              </Press>
            ))}
          </ScrollView>
        )}
        <Text style={{ color: C.text, fontSize: 20, fontWeight: "700", marginTop: 22, marginBottom: 10 }}>收藏{shelf.length ? ` · ${shelf.length}` : ""}</Text>
        {!shelf.length && <Text style={{ color: C.dim }}>在作品页点「加书架」，会出现在这里。</Text>}
        <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
          {shelf.map((b, i) => {
            const p = prog[k(b.source, b.id)];
            return (
              <Animated.View key={k(b.source, b.id)} layout={LinearTransition.springify().damping(18)} exiting={FadeOut.duration(150)} entering={FadeIn.duration(150)}
                style={{ width: cw, marginLeft: i % cols ? 10 : 0, marginBottom: 14 }}>
                <Link href={{ pathname: "/work/[source]/[id]", params: { source: b.source, id: b.id, title: b.title || "", cover: b.cover || "" } }} asChild>
                  <Link.Trigger>
                    <Press>
                      <Cover uri={b.cover} title={b.title} w={cw} />
                      {fresh(k(b.source, b.id)) > 0 && <Text style={{ position: "absolute", top: 6, right: 6, backgroundColor: C.accentBg, color: "#fff", fontSize: 11, fontWeight: "700", paddingHorizontal: 6, paddingVertical: 2, borderRadius: 8, overflow: "hidden" }}>新 {fresh(k(b.source, b.id))} 话</Text>}
                      <Text numberOfLines={2} style={{ color: C.text, fontSize: 13, marginTop: 6 }}>{b.title}</Text>
                      {p && <Text numberOfLines={1} style={{ color: C.accent, fontSize: 11 }}>读到 {p.chapterTitle}</Text>}
                    </Press>
                  </Link.Trigger>
                  <Link.Menu>
                    {p ? <Link.MenuAction title="继续阅读" icon="book" onPress={() => resume(k(b.source, b.id))} /> : null}
                    <Link.MenuAction title="移出书架" icon="trash" destructive onPress={() => remove(b)} />
                  </Link.Menu>
                </Link>
              </Animated.View>
            );
          })}
        </View>
      </ScrollView>
      {undo && (
        <Animated.View entering={SlideInDown.springify().damping(18)} exiting={SlideOutDown.duration(180)}
          style={{ position: "absolute", left: 16, right: 16, bottom: 100, backgroundColor: "#2c2c2e", borderRadius: 14, paddingVertical: 12, paddingHorizontal: 16, flexDirection: "row", alignItems: "center" }}>
          <Text numberOfLines={1} style={{ color: C.text, flex: 1 }}>{undo.label}</Text>
          <Press onPress={() => { undo.run(); haptic.select(); setUndo(null); }}><Text style={{ color: C.accent, fontWeight: "700", marginLeft: 12 }}>撤销</Text></Press>
        </Animated.View>
      )}
    </View>
  );
}
