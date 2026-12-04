import AsyncStorage from "@react-native-async-storage/async-storage";
import { Text, TextStyle, StyleProp } from "react-native";
import { C, Press, haptic } from "./ui";

// Highlight server-sent match words (hl) in a title; falls back to the raw query when the server sent none.
export function HText({ text, hl, q, style, hlColor = C.accent, numberOfLines }: { text: string; hl?: string[]; q?: string; style?: StyleProp<TextStyle>; hlColor?: string; numberOfLines?: number }) {
  const words = (hl && hl.length ? hl : (q || "").split(/\s+/)).map((w) => w.trim()).filter((w) => w && !w.startsWith("-"));
  if (!words.length || !text) return <Text style={style} numberOfLines={numberOfLines}>{text}</Text>;
  const esc = words.sort((a, b) => b.length - a.length).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const parts = text.split(new RegExp(`(${esc.join("|")})`, "gi"));
  return (
    <Text style={style} numberOfLines={numberOfLines}>
      {parts.map((p, i) => (i % 2 ? <Text key={i} style={{ color: hlColor, fontWeight: "700" }}>{p}</Text> : p))}
    </Text>
  );
}

export function FuzzyTag() {
  return <Text style={{ color: C.dim, fontSize: 10, borderWidth: 0.5, borderColor: C.dim, borderRadius: 4, paddingHorizontal: 4, overflow: "hidden" }}>近似匹配</Text>;
}

export function DidYouMean({ word, onPick }: { word?: string | null; onPick: (w: string) => void }) {
  if (!word) return null;
  return (
    <Press onPress={() => { haptic.select(); onPick(word); }} style={{ paddingVertical: 8, marginBottom: 8 }}>
      <Text style={{ color: C.dim, fontSize: 14 }}>你是不是想搜 <Text style={{ color: C.accent, fontWeight: "700" }}>{word}</Text>？</Text>
    </Press>
  );
}

// Click boost: what he opened after a query floats to the top next time he searches the same thing. Phone-only.
const KEY = "searchClicks";
let mem: Record<string, string[]> | null = null;
const norm = (q: string) => q.trim().toLowerCase().replace(/\s+/g, " ");
export async function loadClicks() { if (!mem) { try { mem = JSON.parse((await AsyncStorage.getItem(KEY)) || "{}"); } catch { mem = {}; } } return mem!; }
export function clicked(q: string, id: string) {
  const k = norm(q); if (!k || !id) return;
  loadClicks().then((m) => {
    m[k] = [id, ...(m[k] || []).filter((x) => x !== id)].slice(0, 20);
    const keys = Object.keys(m); if (keys.length > 200) delete m[keys[0]];
    AsyncStorage.setItem(KEY, JSON.stringify(m)).catch(() => {});
  });
}
// Review consensus (Claude/ChatGPT/Gemini 12-01): don't reorder the ranked list; show past picks as a separate row.
export function opened<T>(q: string, items: T[], idOf: (x: T) => string): T[] {
  const ids = mem?.[norm(q)]; if (!ids?.length) return [];
  const rank = new Map(ids.map((id, i) => [id, i] as const));
  return items.filter((x) => rank.has(idOf(x))).sort((a, b) => rank.get(idOf(a))! - rank.get(idOf(b))!).slice(0, 3);
}
export function LastOpened<T>({ items, title, onPress }: { items: T[]; title: (x: T) => string; onPress: (x: T) => void }) {
  if (!items.length) return null;
  return (
    <Text style={{ color: C.dim, fontSize: 13, marginBottom: 10 }} numberOfLines={2}>
      上次打开：{items.map((x, i) => <Text key={i} onPress={() => { haptic.select(); onPress(x); }} style={{ color: C.accent }}>{(i ? "、" : "") + title(x)}</Text>)}
    </Text>
  );
}
export function boost<T>(q: string, items: T[], idOf: (x: T) => string): T[] {
  const ids = mem?.[norm(q)]; if (!ids?.length || !items.length) return items;
  const rank = new Map(ids.map((id, i) => [id, i] as const));
  const hit = items.filter((x) => rank.has(idOf(x))).sort((a, b) => rank.get(idOf(a))! - rank.get(idOf(b))!);
  return hit.length ? [...hit, ...items.filter((x) => !rank.has(idOf(x)))] : items;
}
loadClicks();
