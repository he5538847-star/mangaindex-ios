// 网文 reader: free chapters from 七猫/纵横/17K/番茄 only. Paid chapters show 🔒 付费章节, never text.
// Apple Books-style UI (lib/BookReader).
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Stack, useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState } from "react";
import BookReader, { BContent } from "../lib/BookReader";
import { api } from "../lib/api";
import { record } from "../lib/history";
import { cap } from "../lib/lru";

type Ch = { id: string; title: string; vol?: string; locked?: boolean; src?: string; name?: string };
type Text_ = { title: string; paras: string[]; name: string; chars: number; error?: string; locked?: boolean };
const cache = new Map<string, Promise<Text_>>();
const get = (k: string) => {
  let p = cache.get(k);
  if (!p) {
    p = api<Text_>(`/api/webnovel/chapter/${encodeURIComponent(k)}`).catch((e) => ({ error: e.message || "加载失败" } as Text_));
    cache.set(k, p); cap(cache, 40);
    p.then((x) => x.error && !x.locked && cache.delete(k));
    if (cache.size > 30) cache.delete(cache.keys().next().value as string);
  }
  return p;
};

export default function NovelRead() {
  const { book, i: i0, title: t0, cover: cv0 } = useLocalSearchParams<{ book: string; i: string; title?: string; cover?: string }>();
  const meta = useRef({ title: t0 || "", cover: cv0 || "" });
  const [toc, setToc] = useState<Ch[]>([]), [bookTitle, setBookTitle] = useState("");
  const [i, setI] = useState(Number(i0) || 0), [t, setT] = useState<BContent>(null), [tick, setTick] = useState(0);
  useEffect(() => {
    api<{ title: string; cover?: string; toc: Ch[] }>(`/api/webnovel/book/${encodeURIComponent(book)}`).then((b) => { meta.current = { title: b.title || meta.current.title, cover: b.cover || meta.current.cover }; setToc(b.toc || []); setBookTitle(b.title); }).catch(() => {});
  }, [book]);
  useEffect(() => {
    const c = toc[i];
    if (!c) return;
    setT(null);
    AsyncStorage.setItem("wnProgress:" + book, JSON.stringify({ i, title: c.title, at: Date.now() })).catch(() => {});
    record({ key: "webnovel:" + book, kind: "webnovel", title: meta.current.title, cover: meta.current.cover || undefined, sub: c.title, pct: toc.length ? (i + 1) / toc.length : undefined, path: "/novelread", params: { book, i: String(i), title: meta.current.title, cover: meta.current.cover } });
    if (c.locked) { setT({ title: c.title, items: [], error: "付费章节", locked: true }); return; }
    let live = true;
    get(c.id).then((x) => live && setT(x.error ? { title: c.title, items: [], error: x.error, locked: x.locked } : { title: x.title || c.title, items: (x.paras || []).map((p) => ({ t: p })), sub: x.name }));
    for (const n of toc.slice(i + 1, i + 4)) if (!n.locked) get(n.id); // read-ahead 3
    return () => { live = false; };
  }, [toc, i, tick]);
  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <BookReader bookKey={"wn:" + book} bookTitle={bookTitle} index={i} onIndex={setI} content={toc.length ? t : null}
        chapters={toc.map((c) => ({ id: c.id, title: c.title, locked: c.locked, note: c.name }))}
        onRetry={() => { const c = toc[i]; if (c) cache.delete(c.id); setTick((x) => x + 1); }} />
    </>
  );
}
