// 服务器状态 (12-02): admin-only live view of the VPS. Polls /api/admin/server every 2.5 s only while the
// screen is focused; CPU sparkline = last ~60 s (2 s samples).
import { Stack, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { api } from "../lib/api";
import { C } from "../lib/ui";

const gb = (b?: number | null) => (b == null ? "—" : b >= 1 << 30 ? (b / (1 << 30)).toFixed(2) + " GB" : (b / (1 << 20)).toFixed(0) + " MB");
const dur = (s: number) => { const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60); return `${d ? d + " 天 " : ""}${h} 小时 ${m} 分`; };
const tone = (p: number) => (p >= 85 ? "#ff453a" : p >= 60 ? "#ff9f0a" : "#30d158");

function Bar({ label, used, total, right }: { label: string; used?: number | null; total?: number | null; right?: string }) {
  const p = used != null && total ? Math.min(100, (100 * used) / total) : 0;
  return (
    <View style={{ marginTop: 14 }}>
      <View style={{ flexDirection: "row" }}>
        <Text style={{ color: C.text, fontSize: 15, flex: 1 }}>{label}</Text>
        <Text style={{ color: C.dim, fontSize: 13, fontVariant: ["tabular-nums"] }}>{right ?? `${gb(used)} / ${gb(total)} · ${p.toFixed(0)}%`}</Text>
      </View>
      <View style={{ height: 8, borderRadius: 4, backgroundColor: C.card, marginTop: 6, overflow: "hidden" }}>
        <View style={{ width: `${p}%`, height: 8, backgroundColor: tone(p) }} />
      </View>
    </View>
  );
}

function Spark({ xs }: { xs: number[] }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "flex-end", height: 56, marginTop: 10, backgroundColor: C.card, borderRadius: 8, padding: 4 }}>
      {xs.map((v, i) => <View key={i} style={{ flex: 1, marginHorizontal: 0.5, height: Math.max(1, (v / 100) * 48), backgroundColor: tone(v), borderRadius: 1 }} />)}
    </View>
  );
}

export default function Server() {
  const [d, setD] = useState<any>(null), [err, setErr] = useState("");
  useFocusEffect(useCallback(() => {
    let live = true;
    const tick = () => api("/api/admin/server").then((r) => { if (live) { setD(r); setErr(""); } }).catch((e) => live && setErr(e.message || "读取失败"));
    tick(); const t = setInterval(tick, 2500);
    return () => { live = false; clearInterval(t); };
  }, []));
  const last = d?.cpu?.[d.cpu.length - 1];
  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <Stack.Screen options={{ title: "服务器状态" }} />
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 60 }}>
        {!!err && <Text style={{ color: "#ff453a", marginBottom: 8 }}>{err}</Text>}
        {!d ? <Text style={{ color: C.dim }}>读取中…</Text> : <>
          <Text style={{ color: C.text, fontSize: 18, fontWeight: "700" }}>CPU {last ? `${last.all}%` : "—"}<Text style={{ color: C.dim, fontSize: 13, fontWeight: "400" }}>  {d.ncpu} 核 · 负载 {d.load.join(" / ")}</Text></Text>
          <Spark xs={(d.cpu || []).map((x: any) => x.all)} />
          {last?.cores?.map((p: number, i: number) => <Bar key={i} label={`核心 ${i + 1}`} used={p} total={100} right={`${p}%`} />)}
          <Bar label="内存（整机）" used={d.mem.used} total={d.mem.total} />
          <Bar label="容器内存" used={d.container.used} total={d.container.cap} />
          <Bar label="交换区" used={d.swap.used} total={d.swap.total} />
          <Bar label="硬盘" used={d.disk.used} total={d.disk.total} right={`已用 ${gb(d.disk.used)} · 剩 ${gb(d.disk.free)}`} />
          <Text style={{ color: C.text, fontSize: 16, fontWeight: "700", marginTop: 24 }}>其他</Text>
          {[
            ["运行时间", dur(d.uptime)],
            ["请求 / 分钟", String(d.req_per_min)],
            ...(d.toc ? [["目录缓存", `${d.toc.files} 部 · ${gb(d.toc.bytes)} · 排队 ${d.toc.queued}`], ["目录命中 / 未命中", `${d.toc.hits} / ${d.toc.misses} · 预热 ${d.toc.warmed} · 失败 ${d.toc.failed}`]] : []),
            ...Object.entries(d.caches || {}).map(([k, v]: any) => [k, `${gb(v.bytes)} · ${v.files} 个文件`]),
          ].map(([k, v]) => (
            <View key={k} style={{ flexDirection: "row", paddingVertical: 10, borderBottomWidth: 0.5, borderBottomColor: C.line }}>
              <Text style={{ color: C.dim, flex: 1 }}>{k}</Text><Text style={{ color: C.text, fontVariant: ["tabular-nums"] }}>{v}</Text>
            </View>
          ))}
          <Text style={{ color: C.dim, fontSize: 12, marginTop: 14 }}>每 2.5 秒刷新，离开页面就停</Text>
        </>}
      </ScrollView>
    </View>
  );
}
