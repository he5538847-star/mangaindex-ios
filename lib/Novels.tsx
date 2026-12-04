// 轻小说 (12-02): 哔哩轻小说 index from /api/novel/search — 综合/推荐票/收藏/评分/最近更新, 推荐票 & 收藏 by time window.
import { FlashList } from "@shopify/flash-list";
import { router } from "expo-router";
import { ReactNode, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, View } from "react-native";
import { ActionSheetIOS } from "./sheet";
import { Image } from "expo-image";
import { RImage } from "./RImage";
import { api, fmt, img } from "./api";
import { Heart } from "./likes";
import { newSeed } from "./rnd";
import { markSeen, prefParam, profile, seenList } from "./taste";
import { C, haptic, TAB_PAD } from "./ui";
import { HText } from "./searchkit";
import { EdgeSwipe } from "./EdgeSwipe";
import { tapGuard } from "./tap";
import { SideDrawer } from "./SideDrawer";

export type LNovel = { id: string; title: string; author?: string; cover?: string; status?: string; tags?: string[]; words?: number | string | null;
  rec_total?: number | null; rec_week?: number | null; favs?: number | null; flowers?: number | null; rating?: number | null; rating_raw?: number | null; rating_count?: number | null;
  publisher?: string; updated?: string; quality?: number | null; value?: number | null; illustrator?: string; anime?: boolean | string };
type Opt = [string, string];
const SORTS: Opt[] = [["quality", "综合"], ["rec_total", "推荐票"], ["favs", "收藏"], ["rating", "评分"], ["new", "最新"], ["random", "随机"]];
const WINS: Opt[] = [["all", "累计"], ["1", "24 小时"], ["3", "3 天"], ["7", "7 天"], ["30", "30 天"], ["180", "半年"], ["365", "一年"]];
// 12-03: every ranking tab has a time range. 综合 → 推荐票 gained, 评分 → 评价人数 gained in the range (source has no per-period score).
const WINDOWED = new Set(["quality", "rec_total", "favs", "rating"]);
const STATUS: Opt[] = [["", "全部状态"], ["连载", "连载"], ["完结", "完结"]];
const menu = (title: string, opts: Opt[], cur: string, set: (v: string) => void) =>
  ActionSheetIOS.showActionSheetWithOptions({ title, options: [...opts.map(([k, l]) => (k === cur ? "✓ " + l : l)), "取消"], cancelButtonIndex: opts.length, userInterfaceStyle: "dark", tintColor: C.accent },
    (i) => { if (i < opts.length && opts[i][0] !== cur) { haptic.select(); set(opts[i][0]); } });
function Pick({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={{ marginRight: 6, backgroundColor: C.card, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 7 }}>
      <Text style={{ color: active ? C.accent : C.text, fontSize: 13, fontWeight: "600" }}>{label} ▾</Text>
    </Pressable>
  );
}
export const lnStats = (n: LNovel) => [n.rec_total != null ? `推荐 ${fmt(n.rec_total)}` : "", n.favs != null ? `收藏 ${fmt(n.favs)}` : "",
  n.rating_raw != null ? `评分 ${n.rating_raw}` : n.rating != null ? `评分 ${Number(n.rating).toFixed(1)}` : ""].filter(Boolean).join(" · ");

export function Novels({ tabs, q }: { tabs: ReactNode; q: string }) {
  const [sort, setSort] = useState("quality"), [win, setWin] = useState("all"), [status, setStatus] = useState(""), [cat, setCat] = useState("");
  const [items, setItems] = useState<LNovel[]>([]), [page, setPage] = useState(0), [total, setTotal] = useState(0), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const [drawer, setDrawer] = useState(false), [cats, setCats] = useState<Opt[]>([]), [note, setNote] = useState("");
  const serial = useRef(0), [seed, setSeed] = useState(newSeed), taste = useRef<{ k: string; p: Record<string, string> }>({ k: "", p: {} });
  const w = WINDOWED.has(sort) ? win : "all";
  const key = [sort, w, status, cat, q.trim(), sort === "random" ? seed : ""].join("|");
  const load = async (p: number) => {
    const n = ++serial.current; setBusy(true); setErr("");
    const ac = new AbortController(), tmo = setTimeout(() => ac.abort(), 25000);
    try {
      const prm: Record<string, string> = { q: q.trim(), status, inc: cat, window: w, page: String(p) };
      if (sort === "random") {
        // 12-02: same 随机 as 网文 — whole filtered list, weighted by the 轻小说 taste only; frozen per seed
        if (taste.current.k !== String(seed)) { const pr = profile("lnovel"); taste.current = { k: String(seed), p: { rseed: String(seed), pref: prefParam(pr.weights), ln: String(pr.n), seen: seenList().slice(-200).join(",") } }; }
        Object.assign(prm, taste.current.p);
      } else prm.metric = sort;
      const r = await api<any>("/api/novel/search?" + new URLSearchParams(prm), { signal: ac.signal });
      if (n !== serial.current) return;
      const ids = new Set<string>();   // 12-04: never the same book twice, even inside one page
      const add: LNovel[] = (r.items || []).filter((x: LNovel) => !(x.tags || []).includes("NTR") && !ids.has(x.id) && !!ids.add(x.id));
      if (sort === "random") markSeen(add.map((x) => x.id));
      setItems((o) => { if (p === 1) return add; const have = new Set(o.map((y) => y.id)); return [...o, ...add.filter((x) => !have.has(x.id))]; });
      setPage(p); setTotal(r.total || 0); setNote(r.window_ready === false ? `这个时间范围的数据还在积累（${r.data_from || "11-28"} 起每天记录），先看「累计」。` :
        [w !== "all" && sort === "quality" ? "按这段时间新增推荐票排" : "", w !== "all" && sort === "rating" ? "评分没有按时间的数据，这里按这段时间新增评价人数排" : "",
         r.partial_from ? `数据从 ${String(r.partial_from).slice(5)} 开始记录，还不满这个时间范围，现在按 ${String(r.partial_from).slice(5)} 至今的真实增量排` : "", r.note || ""].filter(Boolean).join("；"));
      Image.prefetch(add.map((x) => img(x.cover)).filter(Boolean) as string[], "memory-disk").catch(() => {});
      if (p === 1 && !cat && !q.trim() && r.facets?.tags) setCats([["", "全部分类"], ...r.facets.tags.filter(([k]: [string, number]) => k !== "NTR").slice(0, 60).map(([k, c]: [string, number]) => [k, `${k} ${c}`] as Opt)]);
    } catch (e: any) { if (n === serial.current) setErr(e?.name === "AbortError" ? "加载超时" : e.message || "加载失败"); }
    clearTimeout(tmo);
    if (n === serial.current) setBusy(false);
  };
  useEffect(() => { setItems([]); setPage(0); const t = setTimeout(() => load(1), q ? 300 : 0); return () => clearTimeout(t); }, [key]);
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
        <Pick label="☰" active={!!cat || !!status} onPress={() => { haptic.select(); setDrawer(true); }} />
        {WINDOWED.has(sort) && <Pick label={WINS.find(([k]) => k === win)?.[1] || "累计"} active={win !== "all"} onPress={() => menu("时间范围", WINS, win, setWin)} />}
        <Pick label={STATUS.find(([k]) => k === status)?.[1] || "状态"} active={!!status} onPress={() => menu("状态", STATUS, status, setStatus)} />
        <Pick label={cat || "分类"} active={!!cat} onPress={() => menu("分类", cats.length ? cats : [["", "全部分类"]], cat, setCat)} />
        <View style={{ width: 22, justifyContent: "center" }}>{busy ? <ActivityIndicator size="small" color={C.dim} /> : null}</View>
      </ScrollView>
      {!!note && <Text style={{ color: C.dim, fontSize: 12, marginTop: 8 }}>{note}</Text>}
      {!!err && <Pressable onPress={() => load(1)} style={{ marginTop: 10 }}><Text style={{ color: "#ff453a" }}>{err} · 点此重试</Text></Pressable>}
    </View>
  );
  const reshuffle = () => { haptic.select(); setSeed(newSeed()); if (sort !== "random") setSort("random"); };
  return (
    <View style={{ flex: 1 }}>
    <SideDrawer open={drawer} onClose={() => setDrawer(false)} groups={[
      { title: "分类", opts: cats.length ? cats : [["", "全部分类"]], cur: cat, set: (v) => { setCat(v); setDrawer(false); } },
      { title: "状态", opts: STATUS, cur: status, set: (v) => { setStatus(v); setDrawer(false); } },
      ...(WINDOWED.has(sort) ? [{ title: "时间范围", opts: WINS, cur: win, set: (v: string) => { setWin(v); setDrawer(false); } }] : [])]} />
    <FlashList data={items} keyExtractor={(x) => x.id} contentInsetAdjustmentBehavior="automatic" keyboardDismissMode="on-drag"
      ListHeaderComponent={header} contentContainerStyle={{ paddingBottom: TAB_PAD }}
      refreshing={false} onRefresh={() => load(1)}
      onEndReachedThreshold={1.5} onEndReached={() => { if (!busy && items.length && items.length < total) load(page + 1); }}
      ListEmptyComponent={busy ? null : !err ? <Text style={{ color: C.dim, textAlign: "center", marginTop: 40 }}>没有结果</Text> : null}
      ListFooterComponent={busy && page > 0 ? <ActivityIndicator style={{ margin: 20 }} color={C.dim} /> : null}
      renderItem={({ item: n, index }) => (
        <Pressable {...tapGuard(() => router.push({ pathname: "/lnovel/[id]", params: { id: n.id } }))} style={({ pressed }) => ({ flexDirection: "row", paddingHorizontal: 16, paddingVertical: 10, opacity: pressed ? 0.7 : 1 })}>
          <View>
            <RImage uri={n.cover ? img(n.cover) : undefined} style={{ width: 72, height: 100, borderRadius: 6, backgroundColor: C.card }} contentFit="cover" cachePolicy="memory-disk" recyclingKey={n.id} transition={120} />
            {sort !== "new" && sort !== "random" && !q.trim() && <View style={{ position: "absolute", top: 0, left: 0, backgroundColor: index < 3 ? C.accent : "rgba(0,0,0,0.6)", borderTopLeftRadius: 6, borderBottomRightRadius: 6, paddingHorizontal: 5 }}>
              <Text style={{ color: "#fff", fontSize: 11, fontWeight: "800" }}>{index + 1}</Text></View>}
          </View>
          <View style={{ flex: 1, marginLeft: 12 }}>
            <HText text={n.title} q={q} numberOfLines={2} style={{ color: C.text, fontSize: 16, fontWeight: "700" }} />
            <Text numberOfLines={1} style={{ color: C.dim, fontSize: 12, marginTop: 3 }}>{[n.author, n.publisher, n.status].filter(Boolean).join(" · ")}</Text>
            {!!n.tags?.length && <Text numberOfLines={1} style={{ color: "#c7c7cc", fontSize: 12, marginTop: 4 }}>{n.tags.slice(0, 6).join(" · ")}</Text>}
            <Text numberOfLines={1} style={{ color: C.accent, fontSize: 12, marginTop: 4 }}>{n.value != null && w !== "all" ? `+${fmt(n.value)} ${sort === "favs" ? "收藏" : sort === "rating" ? "评价" : "推荐"} · ` : ""}{lnStats(n)}</Text>
          </View>
          <View style={{ justifyContent: "center" }}>
            <Heart id={"ln:" + n.id} size={18} color={C.dim} info={{ kind: "novel", src: "bili", title: n.title, tags: n.tags || [], people: n.author ? [n.author] : [] }} />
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
