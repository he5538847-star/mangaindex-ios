// 12-03 startup: fetch the fresh stream URL on card press-in, so it's ready by the time the player screen opens.
import { api } from "./api";
const pending = new Map<string, { at: number; p: Promise<any> }>();
const q = (id: string) => { const src = id.split(":")[0]; return `/api/video/play?${new URLSearchParams({ src, id: id.slice(src.length + 1) })}`; };
export function prefetchPlay(id: string) {
  const h = pending.get(id); if (h && Date.now() - h.at < 60e3) return;
  const p = api<any>(q(id)); p.catch(() => pending.delete(id)); pending.set(id, { at: Date.now(), p });
}
export function getPlay(id: string) {
  const h = pending.get(id); pending.delete(id);
  return h && Date.now() - h.at < 60e3 ? h.p : api<any>(q(id));
}
