// 设备审批 (12-02): admin-only. Pending requests first (批准/拒绝), then each account's approved devices (移除).
// Backend: GET /api/admin/members, POST /api/admin/members/:uid/devices/:did/(approve|deny|remove). Approving on a
// 1-device account replaces that account's older approved device (server rule).
import { Stack, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { ActivityIndicator, Alert, Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { api } from "../lib/api";
import { C, haptic } from "../lib/ui";

type Dev = { id: string; status: string; label: string; first?: number; last?: number; ip?: string };
type Mem = { uid: string; username: string; role: string; disabled: boolean; devices: Dev[]; approved: number; pending: number };
const t = (s?: number) => { if (!s) return ""; const d = new Date(s * 1000), p = (n: number) => String(n).padStart(2, "0"); return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`; };

export default function Devices() {
  const [m, setM] = useState<{ users: Mem[]; max_devices: number } | null>(null), [err, setErr] = useState(""), [busy, setBusy] = useState("");
  const load = useCallback(() => { setErr(""); api("/api/admin/members").then(setM).catch((e) => setErr(e.message || "加载失败")); }, []);
  useFocusEffect(load);
  const act = async (u: Mem, d: Dev, a: "approve" | "deny" | "remove") => {
    setBusy(d.id);
    try { await api(`/api/admin/members/${u.uid}/devices/${d.id}/${a}`, { method: "POST" }); haptic.ok(); load(); }
    catch (e: any) { haptic.err(); Alert.alert("没成功", e.message || ""); }
    setBusy("");
  };
  const confirm = (u: Mem, d: Dev, a: "approve" | "deny" | "remove") => {
    const full = a === "approve" && u.role !== "admin" && m && u.approved >= m.max_devices;
    if (a === "approve" && !full) return act(u, d, a);
    Alert.alert(a === "approve" ? "替换旧设备？" : a === "deny" ? "拒绝这台设备？" : "移除这台设备？",
      full ? `${u.username} 只能有 ${m!.max_devices} 台设备，批准后旧设备会被移除。` : `${u.username} · ${d.label || d.id}`,
      [{ text: "取消", style: "cancel" }, { text: a === "approve" ? "批准并替换" : a === "deny" ? "拒绝" : "移除", style: a === "approve" ? "default" : "destructive", onPress: () => act(u, d, a) }]);
  };
  const btn = (label: string, color: string, on: () => void, id: string) => (
    <Pressable onPress={on} disabled={!!busy} hitSlop={6} style={{ marginLeft: 8, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, backgroundColor: color, opacity: busy && busy !== id ? 0.5 : 1 }}>
      <Text style={{ color: "#fff", fontSize: 14, fontWeight: "600" }}>{label}</Text>
    </Pressable>
  );
  const row = (u: Mem, d: Dev, right: any) => (
    <View key={u.uid + d.id} style={{ flexDirection: "row", alignItems: "center", paddingVertical: 12, borderBottomWidth: 0.5, borderBottomColor: C.line }}>
      <View style={{ flex: 1 }}>
        <Text style={{ color: C.text, fontSize: 15, fontWeight: "600" }}>{u.username}<Text style={{ color: C.dim, fontWeight: "400" }}>  {d.label || "未知设备"}</Text></Text>
        <Text style={{ color: C.dim, fontSize: 12, marginTop: 3 }}>{[d.first ? `首次 ${t(d.first)}` : "", d.last ? `最近 ${t(d.last)}` : "", d.ip].filter(Boolean).join(" · ")}</Text>
      </View>
      {busy === d.id ? <ActivityIndicator color={C.dim} /> : right}
    </View>
  );
  const pending = (m?.users || []).flatMap((u) => u.devices.filter((d) => d.status === "pending").map((d) => [u, d] as const));
  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <Stack.Screen options={{ title: "设备审批" }} />
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 60 }} refreshControl={<RefreshControl refreshing={false} onRefresh={load} tintColor={C.dim} />}>
        {!m ? (err ? <Pressable onPress={load}><Text style={{ color: "#ff453a" }}>{err} · 点此重试</Text></Pressable> : <ActivityIndicator color={C.dim} />) : <>
          <Text style={{ color: C.text, fontSize: 18, fontWeight: "700", marginBottom: 4 }}>待审批{pending.length ? ` · ${pending.length}` : ""}</Text>
          {pending.length ? pending.map(([u, d]) => row(u, d, <View style={{ flexDirection: "row" }}>{btn("拒绝", "#3a3a3c", () => confirm(u, d, "deny"), d.id)}{btn("批准", C.accentBg, () => confirm(u, d, "approve"), d.id)}</View>))
            : <Text style={{ color: C.dim, marginVertical: 10 }}>没有待批准的设备</Text>}
          {m.users.map((u) => {
            const ok = u.devices.filter((d) => d.status === "approved");
            return (
              <View key={u.uid} style={{ marginTop: 24 }}>
                <Text style={{ color: C.text, fontSize: 16, fontWeight: "700" }}>{u.username}<Text style={{ color: C.dim, fontSize: 13, fontWeight: "400" }}>  {u.role === "admin" ? "管理员" : `已批准 ${ok.length}/${m.max_devices}`}{u.disabled ? " · 已停用" : ""}</Text></Text>
                {ok.length ? ok.map((d) => row(u, d, btn("移除", "#3a3a3c", () => confirm(u, d, "remove"), d.id))) : <Text style={{ color: C.dim, marginTop: 8 }}>没有已批准的设备</Text>}
              </View>
            );
          })}
        </>}
      </ScrollView>
    </View>
  );
}
