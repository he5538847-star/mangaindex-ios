import { useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { warmVisible } from "./warm";
import { ActivityIndicator, ScrollView, Text, View, useWindowDimensions } from "react-native";
import { Item, api, catalog, primary, section, work } from "./api";
import { WorkLink } from "./Card";
import { Cover } from "./Cover";
import { C, Press, haptic, TAB_PAD } from "./ui";
import { DidYouMean, HText, clicked } from "./searchkit";
import { Card, ListCard, PLAIN, VSOURCES, Video, groupOf, toVideo } from "./Videos";

// One search across every board, run in parallel; a new query cancels the old one.
type G = { key: string; title: string; kind: "manga" | "video"; items: any[]; total: number; more?: () => void };
const CODE = /^[A-Za-z]{2,6}-?\d{2,5}$/;
export function GlobalSearch({ q, onMore, onQuery }: { q: string; onMore: (board: string, src?: string) => void; onQuery?: (q: string) => void }) {
  const router = useRouter(), { width } = useWindowDimensions();
  const [groups, setGroups] = useState<G[]>([]), [direct, setDirect] = useState<{ kind: "manga"; it: Item } | { kind: "video"; v: Video } | null>(null);
  const [pending, setPending] = useState(0), [suggest, setSuggest] = useState<string | null>(null);
  const ctrl = useRef<AbortController | null>(null);
  const cols = 3, cw = (width - 32 - 20) / cols;

  useEffect(() => {
    const t = q.trim(); ctrl.current?.abort(); const ac = new AbortController(); ctrl.current = ac;
    setGroups([]); setDirect(null); setSuggest(null); if (!t) return;
    const put = (g: G) => { if (!ac.signal.aborted) setGroups((o) => [...o.filter((x) => x.key !== g.key), g]); };
    const jobs: Promise<any>[] = [];
    const h = setTimeout(() => {
      // exact ids first: JM 号, Bika id, 番号
      if (/^\d{3,8}$/.test(t)) jobs.push(work("JM", t).then((it) => !ac.signal.aborted && it && setDirect({ kind: "manga", it })).catch(() => {}));
      if (/^[0-9a-f]{24}$/i.test(t)) jobs.push(work("Bika", t).then((it) => !ac.signal.aborted && it && setDirect({ kind: "manga", it })).catch(() => {}));
      jobs.push(catalog({ q: t, metric: "likes", window: "all", page: 1, source: "all" }, ac.signal).then((r) => put({ key: "adult", title: "黄漫 · JM / Bika", kind: "manga", items: r.items, total: r.total })).catch(() => {}));
      jobs.push(section("manga_main", { metric: "score", window: "all", page: 1, q: t }, ac.signal).then((r) => put({ key: "normal", title: "正经漫画", kind: "manga", items: r.items, total: r.total })).catch(() => {}));
      jobs.push(api<any>(`/api/section/video/search?${new URLSearchParams({ metric: "score", window: "all", page: "1", q: t })}`, { signal: ac.signal }).then((r) => {
        if (r.suggest && !ac.signal.aborted) setSuggest(r.suggest);
        const vs: Video[] = (r.items || []).map(toVideo).filter((v: Video) => !v.tags.includes("NTR"));
        if (CODE.test(t)) { const n = t.toUpperCase().replace(/-?(\d+)$/, "-$1"); const hit = vs.find((v) => v.code.toUpperCase() === n); if (hit && !ac.signal.aborted) setDirect({ kind: "video", v: hit }); }
        const by: Record<string, Video[]> = {}; vs.forEach((v) => (by[groupOf(v.id.split(":")[0])] ||= []).push(v));
        const cnt: Record<string, number> = {}; (r.facets?.src || []).forEach((x: any) => { const g = groupOf(x[0]); cnt[g] = (cnt[g] || 0) + x[1]; });
        VSOURCES.forEach(([k, l]) => { if (by[k]?.length) put({ key: "video:" + k, title: "视频 · " + l, kind: "video", items: by[k], total: cnt[k] || by[k].length }); });
      }).catch(() => {}));
      setPending(jobs.length); jobs.forEach((j) => j.finally(() => !ac.signal.aborted && setPending((n) => n - 1)));
    }, 300);
    return () => { clearTimeout(h); ac.abort(); };
  }, [q]);

  const order = ["adult", "normal", ...VSOURCES.map(([k]) => "video:" + k)];
  const shown = [...groups].filter((g) => g.items.length).sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
  const openV = (v: Video) => { clicked(q, v.id); openVRaw(v); };
  const openVRaw = (v: Video) => router.push({ pathname: "/video", params: { id: v.id, title: v.title, url: v.url, cover: v.cover || "" } });
  // 12-02: warm 目录 for the manga hits on screen
  useEffect(() => { const xs: any[] = []; for (const g of groups as any[]) for (const it of (g.items || []).slice(0, 6)) if (it?.sources) xs.push(primary(it)); if (direct?.kind === "manga") xs.unshift(primary(direct.it)); if (xs.length) warmVisible(xs); }, [groups, direct]);
  const mangaCell = (it: Item, i: number) => { const s: any = primary(it); return (
    <View key={it.key} style={{ width: cw, marginLeft: i % cols ? 10 : 0, marginBottom: 12 }}>
      <WorkLink source={s.source} id={s.id} onOpen={() => clicked(q, it.key)}><Cover uri={s.cover} title={s.title} w={cw} />
        <HText text={s.title} hl={(it as any).hl} q={q} numberOfLines={2} style={{ color: C.text, fontSize: 12, marginTop: 5 }} />
        {(it as any).fuzzy && <Text style={{ color: C.dim, fontSize: 10, marginTop: 2 }}>近似匹配</Text>}</WorkLink>
    </View>); };

  return (
    <ScrollView contentInsetAdjustmentBehavior="automatic" keyboardDismissMode="on-drag" style={{ backgroundColor: C.bg }} contentContainerStyle={{ padding: 16, paddingBottom: TAB_PAD }}>
      {!!onQuery && <DidYouMean word={suggest} onPick={onQuery} />}
      {direct && (
        <View style={{ marginBottom: 22 }}>
          <Text style={{ color: C.accent, fontSize: 12, fontWeight: "700", marginBottom: 8, letterSpacing: 0.5 }}>精确匹配</Text>
          {direct.kind === "video" ? <Card v={direct.v} w={width - 32} onPress={() => openV(direct.v)} /> : (() => { const s: any = primary(direct.it); return (
            <WorkLink source={s.source} id={s.id} style={{ flexDirection: "row", backgroundColor: C.card, borderRadius: 14, padding: 12 }}>
              <Cover uri={s.cover} title={s.title} w={84} />
              <View style={{ flex: 1, marginLeft: 12, justifyContent: "center" }}>
                <Text style={{ color: C.dim, fontSize: 12 }}>{s.source} · {s.id}</Text>
                <Text numberOfLines={3} style={{ color: C.text, fontSize: 16, fontWeight: "600", marginTop: 4 }}>{s.title}</Text>
                {!!s.author && <Text numberOfLines={1} style={{ color: C.dim, fontSize: 12, marginTop: 4 }}>{s.author}</Text>}
              </View>
            </WorkLink>); })()}
        </View>
      )}
      {shown.map((g) => (
        <View key={g.key} style={{ marginBottom: 22 }}>
          <View style={{ flexDirection: "row", alignItems: "baseline", marginBottom: 10 }}>
            <Text style={{ color: C.text, fontSize: 17, fontWeight: "700", flex: 1 }}>{g.title} <Text style={{ color: C.dim, fontSize: 13, fontWeight: "400" }}>{g.total}</Text></Text>
            <Press onPress={() => { haptic.select(); const [b, s] = g.key.split(":"); onMore(b, s); }}><Text style={{ color: C.accent, fontSize: 14 }}>更多 ›</Text></Press>
          </View>
          {g.kind === "manga" ? <View style={{ flexDirection: "row", flexWrap: "wrap" }}>{g.items.slice(0, 6).map(mangaCell)}</View>
            : <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -16 }} contentContainerStyle={{ paddingHorizontal: 16 }}>
                {g.items.slice(0, 6).map((v: Video) => <View key={v.id} style={{ marginRight: 12 }}>{PLAIN.has(v.id.split(":")[0]) ? <ListCard v={v} q={q} w={width * 0.72} onPress={() => openV(v)} /> : <Card v={v} q={q} w={width * 0.72} onPress={() => openV(v)} />}</View>)}
              </ScrollView>}
        </View>
      ))}
      {pending > 0 && <ActivityIndicator color={C.dim} style={{ marginTop: 20 }} />}
      {pending <= 0 && !shown.length && !direct && !!q.trim() && <Text style={{ color: C.dim, textAlign: "center", marginTop: 40 }}>所有板块都没有「{q.trim()}」的结果</Text>}
    </ScrollView>
  );
}
