import { Image } from "expo-image";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useVideoPlayer, VideoView } from "expo-video";
import * as WebBrowser from "expo-web-browser";
import { useEffect, useRef, useState } from "react";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import { AppState, ActivityIndicator, ScrollView, Text, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { api, img } from "../lib/api";
import { C, Press, haptic } from "../lib/ui";
import { Card, Video, num, toVideo } from "../lib/Videos";
import { applyVideoFilter } from "../lib/vbus";
import { Heart } from "../lib/likes";
import { clock, get as histGet, record } from "../lib/history";

const NAMES: Record<string, string> = { missav: "MissAV", kanav: "KanAV", hanime: "Hanime", mrds: "每日大赛", cg51: "51CG", pinse: "91拼色", xsj: "国产传媒" };
const srcName = (s: string) => NAMES[s] || s;
// "xxx 2" / "xxx 第2集" / "xxx EX03" → stem + episode number, for 上一集/下一集.
const ep = (t: string) => { const m = t.replace(/\s*\[[^\]]*\]\s*$/, "").match(/^(.*?)(?:第\s*)?(\d{1,3})\s*(?:集|话|話)?$/); return m ? { stem: m[1].trim(), n: +m[2] } : null; };

// Plays straight from the source CDN (URL from /api/video/play); bytes never pass through our server.
export default function VideoScreen() {
  const prm = useLocalSearchParams<{ id: string; title: string; url: string; cover?: string; t?: string }>();
  const { id, url } = prm;
  const { width } = useWindowDimensions(), h = width * 9 / 16, ins = useSafeAreaInsets(), router = useRouter();
  const src = id.split(":")[0];
  const [d, setD] = useState<any>(null), [fav, setFav] = useState(false), [more, setMore] = useState(false);
  const [rel, setRel] = useState<Video[]>([]), [eps, setEps] = useState<{ prev?: Video; next?: Video }>({});
  const [state, setState] = useState<"loading" | "ok" | "none" | "error">("loading");
  const player = useVideoPlayer(null, (p) => { p.staysActiveInBackground = false; });
  const title = d?.title || prm.title;
  const titleRef = useRef(prm.title || ""); titleRef.current = title || "";
  const srcRef = useRef<any>(null), bg = useRef<{ t: number; playing: boolean } | null>(null), alive = useRef(true), fg = useRef<any>(null);
  const vref = useRef<VideoView>(null);
  // 12-03: double-tap the inline player → fullscreen; single taps still reach the native controls.
  const dbl = Gesture.Tap().numberOfTaps(2).maxDelay(280).runOnJS(true).onEnd((_e, ok) => { if (ok) { try { vref.current?.enterFullscreen(); } catch {} } });

  useEffect(() => {
    alive.current = true;
    api<any>(`/api/video/play?${new URLSearchParams({ src, id: id.slice(src.length + 1) })}`).then((r) => {
      if (!r.url) { setState("none"); return; }
      const o = new URL(r.origin || url);
      srcRef.current = { uri: r.url, contentType: r.type === "hls" ? "hls" : "progressive", headers: { Referer: `${o.protocol}//${o.host}/`, Origin: `${o.protocol}//${o.host}` } };
      if (!alive.current) return;
      player.replace(srcRef.current);
      player.play();
    }).catch(() => setState("none"));
    let seeked = false;
    const sub = player.addListener("statusChange", ({ status }: any) => {
      if (status === "readyToPlay") { setState("ok");
        // 阅读历史 resume: jump to where it stopped (only once, and not if it was basically finished)
        const t0 = Number(prm.t || histGet("video:" + id)?.params.t || 0);
        if (!seeked && t0 > 5) { seeked = true; const seek = () => { try { const dur = player.duration || 0; if ((!dur || t0 < dur - 10) && (player.currentTime || 0) < t0 - 2) player.currentTime = t0; } catch {} };
          seek(); setTimeout(() => alive.current && seek(), 1200); } // retry once: HLS may not be seekable / know its duration yet
      }
      if (status === "error") setState("error"); });
    // 阅读历史: remember this video and where playback is, every 5 s and on leave.
    const last = { t: 0, dur: 0, started: false };
    const hist = () => { let t = last.t, dur = last.dur; try { t = player.currentTime || 0; dur = player.duration || 0; last.t = t; last.dur = dur; if (t > 1) last.started = true; } catch {}
      const at = last.started ? t : Number(prm.t || histGet("video:" + id)?.params.t || 0); // once playing, record the real spot (even 0 after a restart)
      record({ key: "video:" + id, kind: "video", title: titleRef.current || prm.title || "", cover: prm.cover || undefined,
        sub: at > 1 ? `看到 ${clock(at)}${dur ? " / " + clock(dur) : ""}` : "刚打开", pct: dur && at ? Math.min(1, at / dur) : undefined,
        path: "/video", params: { id, title: titleRef.current || prm.title || "", url: url || "", cover: prm.cover || "", t: String(Math.floor(at)) } }); };
    hist();
    const hv = setInterval(() => { if (alive.current) hist(); }, 5000);
    api<any>(`/api/video/item/${id}`).then((x) => {
      setD(x); setFav(!!x.faved);
      const tag = (x.tags || []).find((t: string) => !["中字", "单体", "独家", "NTR"].includes(t));
      const qs = new URLSearchParams({ metric: src === "mrds" || src === "cg51" ? "new" : "score", window: "all", page: "1", src, q: "" });
      if (x.actresses?.[0]) qs.set("actress", x.actresses[0]); else if (tag) qs.set("inc", tag);
      api<any>(`/api/section/video/search?${qs}`).then((r) => setRel((r.items || []).map(toVideo).filter((v: Video) => v.id !== id && !v.tags.includes("NTR")).slice(0, 10))).catch(() => {});
      const e = ep(x.title || "");
      if (e && e.stem.length >= 2) api<any>(`/api/section/video/search?${new URLSearchParams({ metric: "new", window: "all", page: "1", src, q: e.stem })}`).then((r) => {
        const all = (r.items || []).map(toVideo);
        const find = (n: number) => all.find((v: Video) => { const z = ep(v.title); return z && z.stem === e.stem && z.n === n; });
        setEps({ prev: find(e.n - 1), next: find(e.n + 1) });
      }).catch(() => {});
    }).catch(() => {});
    // 12-03 (safe redo): back from background the iOS player could sit black with a frozen clock. On return, if it
    // was playing and time doesn't move within 1.5 s, reload at the same spot. Every player access is guarded:
    // after unmount the native player is gone and touching it throws ("Unable to find the native shared object").
    const safe = <T,>(f: () => T, d: T): T => { if (!alive.current) return d; try { return f(); } catch { return d; } };
    const app = AppState.addEventListener("change", (st) => {
      if (st === "background") { bg.current = { t: safe(() => player.currentTime, 0), playing: safe(() => player.playing, false) }; return; }
      if (st !== "active" || !bg.current) return;
      const { t, playing } = bg.current; bg.current = null;
      if (!playing || !srcRef.current) return;
      safe(() => player.play(), undefined);
      if (fg.current) clearTimeout(fg.current);
      fg.current = setTimeout(() => {
        fg.current = null;
        if (safe(() => player.currentTime, t + 1) - t > 0.3) return;
        safe(() => { player.replace(srcRef.current); player.currentTime = t; player.play(); }, undefined);
      }, 1500);
    });
    return () => { if (alive.current) hist(); clearInterval(hv); alive.current = false; if (fg.current) clearTimeout(fg.current); sub.remove(); app.remove(); };
  }, []);

  const go = (v: Video) => router.replace({ pathname: "/video", params: { id: v.id, title: v.title, url: v.url, cover: v.cover || "" } });
  const filter = (fk: string, v: string) => { haptic.select(); applyVideoFilter({ src, flt: { [fk]: v } }); router.dismissAll(); };
  const toggleFav = () => { const on = !fav; setFav(on); haptic.select();
    api(`/api/video/item/${id}?${new URLSearchParams({ kind: "fav", on: on ? "1" : "0" })}`, { method: "POST" }).catch(() => setFav(!on)); };
  const jump = () => { haptic.select(); WebBrowser.openBrowserAsync(d?.origin || url, { presentationStyle: WebBrowser.WebBrowserPresentationStyle.PAGE_SHEET, controlsColor: C.accent }); };

  const meta = d ? [srcName(src), d.duration, d.views ? num(d.views) + " 次播放" : "", d.like_pct != null ? `好评 ${Math.round(d.like_pct)}%` : "", d.x_rating ? `★ ${d.x_rating.toFixed(1)}` : "", d.date].filter(Boolean) : [];
  const chip = (label: string, onPress: () => void, key: string) => (
    <Press key={key} scale={0.95} onPress={onPress} style={{ paddingHorizontal: 11, paddingVertical: 6, borderRadius: 999, backgroundColor: C.card, marginRight: 8, marginBottom: 8 }}>
      <Text style={{ color: C.text, fontSize: 13 }}>{label}</Text>
    </Press>);
  const Row = ({ k, v }: { k: string; v: any }) => <View style={{ flexDirection: "row", marginTop: 8 }}><Text style={{ color: C.dim, width: 56, fontSize: 13 }}>{k}</Text><View style={{ flex: 1, flexDirection: "row", flexWrap: "wrap" }}>{v}</View></View>;
  const link = (t: string, fk: string) => <Press key={t} onPress={() => filter(fk, t)}><Text style={{ color: C.accent, fontSize: 13, marginRight: 10 }}>{t}</Text></Press>;

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <Press onPress={() => router.back()} style={{ marginTop: ins.top, height: 44, paddingHorizontal: 16, justifyContent: "center" }}><Text style={{ color: C.text, fontSize: 28 }}>‹</Text></Press>
      <View style={{ width, height: h, backgroundColor: "#000" }}>
        <GestureDetector gesture={dbl}><View collapsable={false}><VideoView ref={vref} player={player} style={{ width, height: h }} allowsPictureInPicture nativeControls contentFit="contain" /></View></GestureDetector>
        {state !== "ok" && (
          <View pointerEvents="none" style={{ position: "absolute", inset: 0, alignItems: "center", justifyContent: "center" }}>
            {!!prm.cover && <Image source={{ uri: img(prm.cover) }} style={{ position: "absolute", width, height: h, opacity: 0.35 }} contentFit="cover" />}
            {state === "loading" ? <ActivityIndicator color="#fff" /> : <Text style={{ color: "#fff", fontWeight: "600" }}>{state === "none" ? "这一条站内播放不了" : "源站拒绝了播放"}，请跳原站</Text>}
          </View>
        )}
      </View>
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: ins.bottom + 30 }}>
        <Text style={{ color: C.text, fontSize: 18, fontWeight: "700", lineHeight: 24 }}>{title}</Text>
        {!!meta.length && <Text style={{ color: C.dim, fontSize: 13, marginTop: 6, fontVariant: ["tabular-nums"] }}>{meta.join("  •  ")}</Text>}
        {(d?.code || d?.has_sub) && <View style={{ flexDirection: "row", marginTop: 8 }}>
          {!!d.code && <Text style={{ color: C.text, fontSize: 12, fontWeight: "700", borderWidth: 1, borderColor: C.line, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 5, marginRight: 6 }}>{d.code}</Text>}
          {d.has_sub && <Text style={{ color: "#fff", fontSize: 12, fontWeight: "700", backgroundColor: C.accentBg, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 5, overflow: "hidden" }}>中字</Text>}
        </View>}

        <View style={{ flexDirection: "row", marginTop: 16 }}>
          <Press onPress={toggleFav} style={{ flex: 1, height: 46, borderRadius: 999, backgroundColor: fav ? C.card : C.accentBg, alignItems: "center", justifyContent: "center", marginRight: 10 }}>
            <Text style={{ color: "#fff", fontWeight: "600" }}>{fav ? "♥ 已收藏" : "♡ 加收藏"}</Text>
          </Press>
          <View style={{ height: 46, borderRadius: 999, backgroundColor: C.card, paddingHorizontal: 12, justifyContent: "center", marginRight: 10 }}>
            <Heart id={id} label color={C.text} info={{ kind: "video", src, title, tags: (d?.tags || []).filter((t: string) => t !== "中字"), people: d?.actresses || [] }} />
          </View>
          <Press onPress={jump} style={{ flex: 1, height: 46, borderRadius: 999, borderWidth: 1, borderColor: C.line, alignItems: "center", justifyContent: "center" }}>
            <Text style={{ color: C.text, fontWeight: "600" }}>跳原站 ↗</Text>
          </Press>
        </View>

        {(eps.prev || eps.next) && <View style={{ flexDirection: "row", marginTop: 12 }}>
          <Press disabled={!eps.prev} onPress={() => eps.prev && go(eps.prev)} style={{ flex: 1, height: 40, borderRadius: 999, backgroundColor: C.card, alignItems: "center", justifyContent: "center", marginRight: 10, opacity: eps.prev ? 1 : 0.4 }}><Text style={{ color: C.text }}>‹ 上一集</Text></Press>
          <Press disabled={!eps.next} onPress={() => eps.next && go(eps.next)} style={{ flex: 1, height: 40, borderRadius: 999, backgroundColor: C.card, alignItems: "center", justifyContent: "center", opacity: eps.next ? 1 : 0.4 }}><Text style={{ color: C.text }}>下一集 ›</Text></Press>
        </View>}

        {d && <View style={{ marginTop: 14 }}>
          {!!d.actresses?.length && <Row k="演员" v={d.actresses.map((a: string) => link(a, "actress"))} />}
          {!!d.maker && <Row k="厂牌" v={link(d.maker, "maker")} />}
                    {!!d.author && <Row k="作者" v={link(d.author, "author")} />}
          {!!d.cat && <Row k="分类" v={link(d.cat, "cat")} />}
          {!!(d.javdb || d.fanza) && <Row k="评分" v={<Text style={{ color: C.text, fontSize: 13 }}>{[d.javdb ? `JavDB ${d.javdb}/5 (${num(d.javdb_n)})` : "", d.fanza ? `FANZA ${d.fanza}/5 (${num(d.fanza_n)})` : ""].filter(Boolean).join("   ")}</Text>} />}
        </View>}

        {!!d?.tags?.length && <View style={{ flexDirection: "row", flexWrap: "wrap", marginTop: 16 }}>{d.tags.filter((t: string) => t !== "NTR").map((t: string) => chip("#" + t, () => filter("inc", t), t))}</View>}

        {!!d?.desc && <Press scale={1} onPress={() => setMore(!more)} style={{ marginTop: 8 }}>
          <Text numberOfLines={more ? undefined : 3} style={{ color: C.dim, fontSize: 13, lineHeight: 20 }}>{String(d.desc).replace(/\r/g, "").replace(/\n{2,}/g, "\n")}</Text>
          <Text style={{ color: C.accent, fontSize: 12, marginTop: 4 }}>{more ? "收起" : "展开"}</Text>
        </Press>}

        {!!rel.length && <>
          <Text style={{ color: C.text, fontSize: 17, fontWeight: "700", marginTop: 26, marginBottom: 12 }}>{d?.actresses?.[0] ? `${d.actresses[0]} 的其他作品` : `${srcName(src)} · 相关推荐`}</Text>
          {rel.map((v) => <Card key={v.id} v={v} w={width - 32} onPress={() => go(v)} />)}
        </>}
      </ScrollView>
    </View>
  );
}
