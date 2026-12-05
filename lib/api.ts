import { Platform } from "react-native";
import { fetchShared } from "./swr";
// MangaIndex backend client. Login uses the site's own cookie session; iOS keeps
// the cookies in the shared cookie store, so fetch and expo-image both send them.
export const BASE = "https://155-94-142-67.sslip.io";

export class NeedLogin extends Error {}

export async function api<T = any>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(BASE + path, { credentials: "include", ...init, headers: { Accept: "application/json", ...(init.headers || {}) } });
  if (res.url.includes("/login")) throw new NeedLogin("需要登录");
  if (!res.ok) {
    let msg = `请求失败 (${res.status})`;
    try { const j = await res.json(); msg = j.reason || j.detail || j.message || msg; } catch {}
    throw new Error(msg);
  }
  return res.json();
}

export async function me(): Promise<{ username: string; role: string } | null> {
  try { const r = await api("/api/me"); if (r.user) await loadImgToken(); return r.user; } catch (e) { if (e instanceof NeedLogin) return null; throw e; }
}

export async function login(username: string, password: string): Promise<string | null> {
  const body = new URLSearchParams({ username, password, next: "/hub" }).toString();
  const res = await fetch(BASE + "/login", { method: "POST", credentials: "include", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body });
  if (res.ok && !res.url.includes("/login")) return null;
  const html = await res.text();
  const m = html.match(/class="[^"]*error[^"]*"[^>]*>([^<]+)</);
  return m ? m[1].trim() : res.status === 429 ? "尝试太多次，过 15 分钟再试。" : res.status === 403 ? "这台设备需要管理员批准。" : "用户名或密码不正确。";
}

export async function logout() { try { await fetch(BASE + "/logout", { method: "POST", credentials: "include" }); } catch {} }

export type Src = { source: string; id: string; title: string; author?: string | null; cover?: string; pages?: number | null; chapters?: number | null; likes?: number | null; views?: number | null; tags?: Record<string, any>; description?: string; raw?: any };
export type Item = { key: string; title?: string; sources: Src[] };
export type Chapter = { id: string; title: string; order: number };
export type Page = { index: number; url: string; scramble: { num: number } | null };

export const primary = (it: Item) => it.sources.find((s) => s.source === "JM") || it.sources[0];
// Android: expo-image (Glide) doesn't send the app's login cookie, so our own image URLs carry a signed image-only token.
let IT = "";
export async function loadImgToken() { if (Platform.OS !== "android") return; try { IT = (await api<{ it: string }>("/api/me/imgtoken")).it || ""; } catch {} }
const withIt = (u: string) => (IT && u.startsWith(BASE) ? u + (u.includes("?") ? "&" : "?") + "it=" + encodeURIComponent(IT) : u);
export const img = (u?: string) => (!u ? undefined : withIt(u.startsWith("http") ? u : BASE + u));

export function catalog(p: { q?: string; metric?: string; window?: string; page: number; source?: string; inc?: string; exc?: string; extra?: Record<string, string> }, signal?: AbortSignal) {
  const w = p.window || "all", m = p.metric || "likes";
  const qs = new URLSearchParams({ page: String(p.page), metric: w === "all" ? m : m + "_delta", window: w, q: p.q || "", exc: (() => { const inc = new Set((p.inc || "").split(/[,，]/).map((t) => t.trim().toLowerCase()).filter(Boolean)); return [...(p.exc || "").split(/[,，]/)].map((t) => t.trim()).filter((t) => t && !inc.has(t.toLowerCase())).join(","); })(), inc: p.inc || "", source: p.source || "all" });
  for (const [k, v] of Object.entries(p.extra || {})) if (v) qs.set(k, v);
  // window notes (12-05): the server says when a window is clamped or filled by 累计 — never hide that from him
  return api<{ items: Item[]; more: boolean; total: number; random?: boolean; note?: string; window?: { note?: string } }>("/api/hub/catalog?" + qs, { signal })
    .then((r) => ({ ...r, note: r.note || r.window?.note || undefined }));
}
export const work = (s: string, id: string) => api<Item>(`/api/hub/work/${encodeURIComponent(s)}/${encodeURIComponent(id)}`);
export const chapters = (s: string, id: string) => fetchShared(`ch:${s}:${id}`, () => api<{ chapters: Chapter[]; reason?: string }>(`/api/read/${s}/${encodeURIComponent(id)}/chapters`));
export const detailKey = (s: string, id: string) => `wk:${s}:${id}`;
export const detail = (s: string, id: string) => fetchShared(detailKey(s, id), () => (s === "Copy" ? copyWork(id).catch(() => work(s, id)) : work(s, id)));
/** Warm both on press-in so the requests are already running when the page opens. */
export function prefetchWork(s: string, id: string) { detail(s, id).catch(() => {}); chapters(s, id).catch(() => {}); }
export const chapter = (s: string, id: string, c: string) => api<{ pages: Page[]; reason?: string }>(`/api/read/${s}/${encodeURIComponent(id)}/chapter/${encodeURIComponent(c)}`);
export const fmt = (n?: number | null) => (n == null ? "" : n >= 1e8 ? (n / 1e8).toFixed(1) + "亿" : n >= 1e4 ? (n / 1e4).toFixed(1) + "万" : String(n));

// 正经漫画 board = the site's 全站漫画 section (拷贝 source, read via /api/read/Copy).
export async function section(key: string, p: { metric: string; window: string; page: number; q?: string; kind?: string; extra?: Record<string, string> }, signal?: AbortSignal) {
  const qs = new URLSearchParams({ metric: p.metric, window: p.window, page: String(p.page), q: p.q || "" });
  if (p.kind) qs.set("kind", p.kind);
  for (const [k, v] of Object.entries(p.extra || {})) if (v) qs.set(k, v);
  const r = await api<any>(`/api/section/${key}/search?` + qs, { signal });
  // tags ride along (12-02) so a ♡ on a 正经 card records them for the 正经 taste
  const items: Item[] = (r.items || []).map((x: any) => ({ key: "Copy:" + x.id, sources: [{ source: "Copy", id: String(x.id), title: x.title, author: x.subtitle, cover: x.cover, views: typeof x.value === "number" ? x.value : null, badge: x.overlay?.bl || "", stat: x.overlay?.br?.t || "", tags: Object.fromEntries((x.tags || []).map((t: string) => [t, { state: "present" }])) } as any] }));
  return { items, more: r.random ? !!r.more : r.page * r.size < r.total, total: r.total, random: !!r.random, note: (r.note || r.window?.note || undefined) as string | undefined, facets: (r.facets || undefined) as Record<string, [string, number][]> | undefined };
}
export async function copyWork(id: string): Promise<Item> {
  const w = await api<any>(`/api/manga-main/work/${encodeURIComponent(id)}`);
  const tags: Record<string, any> = {}; (w.tags || []).forEach((t: string) => (tags[t] = { state: "present" }));
  return { key: "Copy:" + id, sources: [{ source: "Copy", id, title: w.title, author: (w.authors || []).join(" / "), cover: w.cover, views: w.popular ?? null, tags, description: w.brief, chapters: w.chapters } as any] };
}
