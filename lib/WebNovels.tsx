// 网文 (12-01): 起点 + 番茄 rankings and metadata from /api/webnovel. Reading comes later; no external-link buttons.
import { FlashList } from "@shopify/flash-list";
import { router } from "expo-router";
import { ReactNode, useEffect, useRef, useState } from "react";
import { EdgeSwipe } from "./EdgeSwipe";
import { tapGuard } from "./tap";
import { SideDrawer } from "./SideDrawer";
import { ActivityIndicator, Pressable, ScrollView, Text, View } from "react-native";
import { ActionSheetIOS } from "./sheet";
import { Image } from "expo-image";
import { RImage, prefetchCovers } from "./RImage";
import { api, fmt } from "./api";
import { Heart } from "./likes";
import { newSeed } from "./rnd";
import { markSeen, prefParam, profile, seenList } from "./taste";
import { C, haptic, TAB_PAD } from "./ui";
import { HText } from "./searchkit";

export type NovelSrc = { src: string; name: string; id: string; month?: number; rec?: number; collect?: number; read?: number; words?: number; hot?: number };
export type Novel = { id: string; src: string; srcs?: string[]; sources?: NovelSrc[]; fq_id?: string | null; title: string; author?: string; cover?: string; cat: string[]; tags: string[]; status?: string; words?: number | null;
  upd?: number | null; hot?: number | null; month?: number | null; rec?: number | null; collect?: number | null; read?: number | null; chapters?: number | null; intro?: string; value?: number | null; boards?: Record<string, number> };
type Opt = [string, string];
const SORTS: Opt[] = [["score", "综合"], ["month", "月票"], ["read", "在读"], ["new", "最新"], ["random", "随机"]];
const WINS: Opt[] = [["all", "累计"], ["1", "24 小时"], ["7", "7 天"], ["30", "30 天"]];
const BOARDS: Opt[] = [["", "全部榜单"], ["qd:yuepiao", "起点月票榜"], ["qd:hotsales", "起点畅销榜"], ["qd:readindex", "起点阅读榜"], ["qd:newfans", "起点书友榜"], ["qd:rec", "起点推荐票榜"],
  ["qd:update", "起点更新榜"], ["qd:sign", "起点签约榜"], ["qd:newbook", "起点新书榜"], ["qd:newauthor", "起点新人榜"], ["fq:hot", "番茄热门"], ["fq:top", "番茄推荐"],
  ["qm:hot", "七猫热度榜"], ["k17:lib", "17K总点击"], ["sq:boyClick", "书旗点击榜"], ["sq:boyStore", "书旗收藏榜"], ["sq:boyOrder", "书旗订阅榜"], ["sq:boyEnd", "书旗完结榜"]];
export const BOARD_LABEL: Record<string, string> = Object.fromEntries(BOARDS.filter(([k]) => k));
const STATUS: Opt[] = [["", "全部状态"], ["连载", "连载"], ["完结", "完结"]];
const WB: Opt[] = [["", "全部字数"], ["0", "50万字以下"], ["1", "50–100万"], ["2", "100–300万"], ["3", "300万以上"]];
const UPD: Opt[] = [["", "不限更新"], ["3", "3天内更新"], ["7", "7天内更新"], ["30", "30天内更新"]];
export const SRC_LABEL: Record<string, string> = { qd: "起点", fq: "番茄", qm: "七猫", zh: "纵横", k17: "17K", fl: "飞卢", td: "塔读", sq: "书旗" };
export const srcNames = (n: Novel) => (n.srcs?.length ? n.srcs : [n.src]).map((s) => SRC_LABEL[s] || s).join("/");
// one book, every platform's own counter (never summed across sites)
export const srcStats = (n: Novel) => (n.sources?.length ? n.sources : [n as unknown as NovelSrc]).map((s) => {
  const lab = SRC_LABEL[s.src] || s.src;
  const v = s.src === "qd" ? (s.month != null ? `月票 ${fmt(s.month)}` : s.collect != null ? `收藏 ${fmt(s.collect)}` : "")
    : s.src === "fq" ? (s.read != null ? `在读 ${fmt(s.read)}` : "")
    : s.src === "fl" ? (s.hot != null ? `周点击 ${fmt(s.hot)}` : "")
    : s.hot != null ? `热度 ${fmt(s.hot)}` : "";
  return v ? `${lab} ${v}` : "";
}).filter(Boolean).join(" · ");

export const ago = (t?: number | null) => {
  if (!t) return "";
  const s = Date.now() / 1000 - t;
  return s < 3600 ? `${Math.max(1, Math.round(s / 60))}分钟前` : s < 86400 ? `${Math.round(s / 3600)}小时前` : s < 86400 * 60 ? `${Math.round(s / 86400)}天前` : new Date(t * 1000).toISOString().slice(0, 10);
};
export const words = (n?: number | null) => (n == null ? "" : n >= 1e4 ? `${Math.round(n / 1e4)}万字` : `${n}字`);
const menu = (title: string, opts: Opt[], cur: string, set: (v: string) => void) =>
  ActionSheetIOS.showActionSheetWithOptions({ title, options: [...opts.map(([k, l]) => (k === cur ? "✓ " + l : l)), "取消"], cancelButtonIndex: opts.length, userInterfaceStyle: "dark", tintColor: C.accent },
    (i) => { if (i < opts.length && opts[i][0] !== cur) { haptic.select(); set(opts[i][0]); } });

function Chip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} hitSlop={4} style={{ marginRight: 8, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 16, backgroundColor: on ? C.accent : C.card }}>
      <Text style={{ color: on ? "#fff" : C.text, fontSize: 13, fontWeight: on ? "700" : "500" }}>{label}</Text>
    </Pressable>
  );
}
function Pick({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={{ marginRight: 6, backgroundColor: C.card, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 7 }}>
      <Text style={{ color: active ? C.accent : C.text, fontSize: 13, fontWeight: "600" }}>{label} ▾</Text>
    </Pressable>
  );
}

const statLine = (n: Novel, sort: string, win: string) => {
  if (n.value != null && win !== "all" && sort !== "random") return `+${fmt(n.value)} ${sort === "read" ? "在读" : sort === "month" ? "月票" : n.src === "qd" ? "月票" : "在读"}`;
  return srcStats(n);
};

export function WebNovels({ tabs, q }: { tabs: ReactNode; q: string }) {
  const src = "", [sort, setSort] = useState("score"), [win, setWin] = useState("all"), [board, setBoard] = useState("");
  const [cat, setCat] = useState(""), [status, setStatus] = useState(""), [wb, setWb] = useState(""), [upd, setUpd] = useState("");
  const [seed, setSeed] = useState(newSeed);
  const [items, setItems] = useState<Novel[]>([]), [page, setPage] = useState(0), [total, setTotal] = useState(0), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const [drawer, setDrawer] = useState(false), [cats, setCats] = useState<Opt[]>([]), [ready, setReady] = useState(true);
  const serial = useRef(0), taste = useRef<{ k: string; pref: string; ln: number; seen: string }>({ k: "", pref: "", ln: 0, seen: "" });
  const key = [src, sort, win, board, cat, status, wb, upd, q.trim(), sort === "random" ? seed : ""].join("|");

  const load = async (p: number) => {
    const n = ++serial.current; setBusy(true); setErr("");
    try {
      const prm: Record<string, string> = { q: q.trim(), src, cat, status, wb, upd, board, window: sort === "random" || sort === "new" ? "all" : win, page: String(p), size: "24" };
      if (sort === "random") {
        const tk = `${src}|${seed}`;
        if (taste.current.k !== tk) { const pr = profile("webnovel", (s) => !src || s === src); taste.current = { k: tk, pref: prefParam(pr.weights), ln: pr.n, seen: seenList().slice(-200).join(",") }; }
        Object.assign(prm, { metric: `random:${seed}`, pref: taste.current.pref, ln: String(taste.current.ln), seen: taste.current.seen });
      } else prm.metric = board && sort === "score" ? "rank" : sort;
      const r = await api<any>("/api/webnovel/search?" + new URLSearchParams(prm), {});
      if (n !== serial.current) return;
      const ids = new Set<string>();   // 12-04: never the same book twice, even inside one page
      const add: Novel[] = (r.items || []).filter((x: Novel) => !ids.has(x.id) && !!ids.add(x.id));
      if (sort === "random") markSeen(add.map((x) => x.id));
      setItems((o) => { if (p === 1) return add; const have = new Set(o.map((y) => y.id)); return [...o, ...add.filter((x) => !have.has(x.id))]; });
      prefetchCovers(add.map((x) => x.cover));
      setPage(p); setTotal(r.total || 0); setReady(r.window_ready !== false);
      if (p === 1 && r.facets?.cat) setCats([["", "全部分类"], ...r.facets.cat.slice(0, 30).map(([k, c]: [string, number]) => [k, `${k} ${c}`] as Opt)]);
    } catch (e: any) { if (n === serial.current) setErr(e.message || "加载失败"); }
    if (n === serial.current) setBusy(false);
  };
  useEffect(() => { setItems([]); setPage(0); const t = setTimeout(() => load(1), q ? 300 : 0); return () => clearTimeout(t); }, [key]);

  const reshuffle = () => { haptic.select(); setSeed(newSeed()); if (sort !== "random") setSort("random"); };
  const header = (
    <View style={{ paddingHorizontal: 16, paddingBottom: 10 }}>
      {tabs}
      <View style={{ flexDirection: "row", backgroundColor: C.card, borderRadius: 999, padding: 2, marginBottom: 8 }}>
        {SORTS.map(([k, l]) => (
          <Pressable key={k} onPress={() => { haptic.select(); if (k === "random") setSeed(newSeed()); setSort(k); }} style={{ flex: 1, paddingVertical: 7, alignItems: "center", borderRadius: 999, backgroundColor: sort === k ? "#3a3a3c" : "transparent" }}>
            <Text style={{ color: C.text, fontSize: 13, fontWeight: sort === k ? "600" : "400" }}>{l}</Text>
          </Pressable>
        ))}
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <Pick label="☰" active={!!(cat || status || wb || upd)} onPress={() => { haptic.select(); setDrawer(true); }} />
        <Pick label={BOARDS.find(([k]) => k === board)?.[1] || "榜单"} active={!!board} onPress={() => menu("榜单", BOARDS.filter(([k]) => !src || !k || k.startsWith(src)), board, (v) => { setBoard(v); if (v) setSort("score"); })} />
        {sort !== "random" && sort !== "new" && <Pick label={WINS.find(([k]) => k === win)?.[1] || "累计"} active={win !== "all"} onPress={() => menu("时间范围", WINS, win, setWin)} />}
        <Pick label={cat || "分类"} active={!!cat} onPress={() => menu("分类", cats.length ? cats : [["", "全部分类"]], cat, setCat)} />
        <Pick label={STATUS.find(([k]) => k === status)?.[1] || "状态"} active={!!status} onPress={() => menu("状态", STATUS, status, setStatus)} />
        <Pick label={WB.find(([k]) => k === wb)?.[1] || "字数"} active={!!wb} onPress={() => menu("字数", WB, wb, setWb)} />
        <Pick label={UPD.find(([k]) => k === upd)?.[1] || "更新"} active={!!upd} onPress={() => menu("更新时间", UPD, upd, setUpd)} />
        <View style={{ width: 22, justifyContent: "center" }}>{busy ? <ActivityIndicator size="small" color={C.dim} /> : null}</View>
      </ScrollView>
      {board && sort === "score" ? <Text style={{ color: C.dim, fontSize: 12, marginTop: 8 }}>按原站榜单名次</Text> : null}
      {!ready && <Text style={{ color: C.dim, fontSize: 12, marginTop: 8 }}>{WINS.find(([k]) => k === win)?.[1]}的数据还在积累：每 6 小时记录一次，满{win === "1" ? "一天" : win === "7" ? "一周" : "一个月"}后才有真实增量。</Text>}
      {!!err && <Pressable onPress={() => load(1)} style={{ marginTop: 10 }}><Text style={{ color: "#ff453a" }}>{err} · 点此重试</Text></Pressable>}
    </View>
  );
  const pickD = (f: (v: string) => void) => (v: string) => { f(v); setDrawer(false); };
  return (
    <View style={{ flex: 1 }}>
      <SideDrawer open={drawer} onClose={() => setDrawer(false)} groups={[
        { title: "分类", opts: cats.length ? cats : [["", "全部分类"]], cur: cat, set: pickD(setCat) },
        { title: "状态", opts: STATUS, cur: status, set: pickD(setStatus) },
        { title: "字数", opts: WB, cur: wb, set: pickD(setWb) },
        { title: "更新时间", opts: UPD, cur: upd, set: pickD(setUpd) }]} />
      <FlashList data={items} keyExtractor={(x) => x.id} contentInsetAdjustmentBehavior="automatic" keyboardDismissMode="on-drag"
        ListHeaderComponent={header} contentContainerStyle={{ paddingBottom: TAB_PAD }}
        refreshing={false} onRefresh={() => { if (sort === "random") setSeed(newSeed()); else load(1); }}
        onEndReachedThreshold={1.5} onEndReached={() => { if (!busy && items.length && items.length < total) load(page + 1); }}
        ListEmptyComponent={busy ? null : !err ? <Text style={{ color: C.dim, textAlign: "center", marginTop: 40 }}>{ready ? "没有结果" : ""}</Text> : null}
        ListFooterComponent={busy && page > 0 ? <ActivityIndicator style={{ margin: 20 }} color={C.dim} /> : null}
        renderItem={({ item: n, index }) => (
          <Pressable {...tapGuard(() => router.push({ pathname: "/webnovel/[id]", params: { id: n.id } }))} style={({ pressed }) => ({ flexDirection: "row", paddingHorizontal: 16, paddingVertical: 10, opacity: pressed ? 0.7 : 1 })}>
            <View>
              <RImage uri={n.cover} style={{ width: 72, height: 96, borderRadius: 6, backgroundColor: C.card }} contentFit="cover" cachePolicy="memory-disk" recyclingKey={n.id} transition={120} />
              {board && sort === "score" && n.boards?.[board] ? (
                <View style={{ position: "absolute", top: 0, left: 0, backgroundColor: index < 3 ? C.accent : "rgba(0,0,0,0.6)", borderTopLeftRadius: 6, borderBottomRightRadius: 6, paddingHorizontal: 5 }}>
                  <Text style={{ color: "#fff", fontSize: 11, fontWeight: "800" }}>{n.boards[board]}</Text>
                </View>) : null}
            </View>
            <View style={{ flex: 1, marginLeft: 12 }}>
              <HText text={n.title} q={q} numberOfLines={1} style={{ color: C.text, fontSize: 16, fontWeight: "700" }} />
              <Text numberOfLines={1} style={{ color: C.dim, fontSize: 12, marginTop: 3 }}>{[srcNames(n), n.author, n.cat[0]].filter(Boolean).join(" · ")}</Text>
              {!!n.intro && <Text numberOfLines={2} style={{ color: "#c7c7cc", fontSize: 13, marginTop: 4, lineHeight: 18 }}>{n.intro.replace(/\s+/g, " ")}</Text>}
              <Text numberOfLines={1} style={{ color: C.dim, fontSize: 12, marginTop: 4 }}>{[words(n.words), n.status, n.upd ? ago(n.upd) + "更新" : ""].filter(Boolean).join(" · ")}</Text>
              <Text numberOfLines={1} style={{ color: C.accent, fontSize: 12, marginTop: 2 }}>{statLine(n, sort, win)}</Text>
            </View>
            <View style={{ justifyContent: "center" }}>
              <Heart id={"wn:" + n.id} size={18} color={C.dim} info={{ kind: "novel", src: n.src, title: n.title, tags: [...n.cat, ...n.tags], people: n.author ? [n.author] : [] }} />
            </View>
          </Pressable>
        )}
      />
      <EdgeSwipe onOpen={() => setDrawer(true)} />
      <Pressable onPress={reshuffle} hitSlop={8}
        style={{ position: "absolute", right: 18, bottom: 18, height: 48, paddingHorizontal: 20, borderRadius: 999, backgroundColor: C.accentBg, alignItems: "center", justifyContent: "center" }}>
        <Text style={{ color: "#fff", fontSize: 16, fontWeight: "700" }}>🎲 随机</Text>
      </Pressable>
    </View>
  );
}
