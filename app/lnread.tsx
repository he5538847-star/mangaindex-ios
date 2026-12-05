// 轻小说 reader: text + 插图 from /api/novel/work/:nid/chapter/:cid, Apple Books-style UI (lib/BookReader).
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Stack, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import BookReader, { BChapter, BContent, BItem } from "../lib/BookReader";
import { api } from "../lib/api";
import { record } from "../lib/history";
import { cap } from "../lib/lru";

type Ch = { title: string; items: BItem[]; prev: string | null; next: string | null; error?: string };
const cache = new Map<string, Promise<Ch>>();
const get = (nid: string, cid: string) => {
  const k = nid + "/" + cid;
  let p = cache.get(k);
  if (!p) {
    p = api<Ch>(`/api/novel/work/${nid}/chapter/${cid}`).catch((e) => ({ error: e.message || "加载失败" } as Ch));
    cache.set(k, p); cap(cache, 40); p.then((x) => x.error && cache.delete(k));
    if (cache.size > 20) cache.delete(cache.keys().next().value as string);
  }
  return p;
};

export default function LNRead() {
  const { nid, cid: c0, title: t0, cover: cv0 } = useLocalSearchParams<{ nid: string; cid: string; title?: string; cover?: string }>();
  const cover = useRef(cv0 || "");
  const [cid, setCid] = useState(c0), [ch, setCh] = useState<BContent>(null), [nav, setNav] = useState<{ prev: string | null; next: string | null }>({ prev: null, next: null });
  const [toc, setToc] = useState<BChapter[]>([]), [bookTitle, setBookTitle] = useState(t0 || "");
  const [tick, setTick] = useState(0);
  const bookTitleRef = useRef(t0 || ""); useEffect(() => { bookTitleRef.current = bookTitle; }, [bookTitle]);
  useEffect(() => {
    api<{ title?: string; cover?: string; volumes: { name: string; chapters: { id: string; title: string }[] }[] }>(`/api/novel/work/${nid}`)
      .then((b) => { if (b.title) setBookTitle(b.title); if (b.cover) cover.current = b.cover; setToc((b.volumes || []).flatMap((v) => v.chapters.map((c) => ({ id: c.id, title: c.title, note: v.name })))); })
      .catch(() => {});
  }, [nid]);
  useEffect(() => {
    let live = true; setCh(null);
    get(nid, cid).then((x) => {
      if (!live) return;
      setCh(x.error ? { title: "", items: [], error: x.error } : { title: x.title, items: x.items });
      setNav({ prev: x.prev, next: x.next });
      if (!x.error) { AsyncStorage.setItem("lnProgress:" + nid, JSON.stringify({ cid, title: x.title })).catch(() => {});
        record({ key: "lnovel:" + nid, kind: "lnovel", title: bookTitleRef.current, cover: cover.current || undefined, sub: x.title, path: "/lnread", params: { nid, cid, title: bookTitleRef.current, cover: cover.current } }); if (x.next) get(nid, x.next); }
    });
    return () => { live = false; };
  }, [cid, tick]);
  // TOC may still be loading (or the source is down): fall back to a 3-item list around the current chapter.
  const known = toc.findIndex((c) => c.id === cid);
  const chapters: BChapter[] = known >= 0 ? toc : [nav.prev && { id: nav.prev, title: "上一章" }, { id: cid, title: (ch && ch.title) || "" }, nav.next && { id: nav.next, title: "下一章" }].filter(Boolean) as BChapter[];
  const index = known >= 0 ? known : nav.prev ? 1 : 0;
  const onIndex = useCallback((n: number) => { const c = chapters[n]; if (c) setCid(c.id); }, [chapters]);
  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <BookReader bookKey={"ln:" + nid} bookTitle={bookTitle} chapters={chapters} index={index} onIndex={onIndex} content={ch}
        onRetry={() => { cache.delete(nid + "/" + cid); setTick((t) => t + 1); }} />
    </>
  );
}
