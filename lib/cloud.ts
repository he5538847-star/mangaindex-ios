// 云同步 (12-05): 阅读历史 / 书架 / 阅读进度 / 不感兴趣 / 保存的筛选组合 live per account on the server
// (/api/me/sync/<kind>), the same way 点赞 already does. Each change gets a time t; a delete is kept as
// {off: true, t} so it syncs too; newest t wins per id. The first sync on a phone uploads everything it already
// has (so the old local history / 书架 move into the account), after that only changes go up.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { AppState } from "react-native";
import { api } from "./api";

export type Kind = "history" | "shelf" | "progress" | "hidden" | "combos";
type Entry = { id: string; t: number; v?: any; off?: boolean };
type Hooks = {
  /** everything this phone holds right now: id -> {value, time it changed} (time used only for the first upload) */
  local: () => Record<string, { v: any; t: number }>;
  /** apply a newer copy from the account (v undefined = deleted) */
  apply: (changes: { id: string; v?: any }[]) => void;
  ready: Promise<any>;
};

class Synced {
  private last: Record<string, number> = {};     // id -> t of the newest copy this phone knows
  private pending: Record<string, Entry> = {};
  private loaded: Promise<void>;
  private timer: any = null;
  private pulling: Promise<void> | null = null;
  constructor(private kind: Kind, private hooks: Hooks, private delay = 1500) {
    this.loaded = (async () => {
      try { this.last = JSON.parse((await AsyncStorage.getItem(`cloud.${kind}.t`)) || "{}"); } catch {}
      try { this.pending = JSON.parse((await AsyncStorage.getItem(`cloud.${kind}.p`)) || "{}"); } catch {}
    })();
  }
  private saveT: any = null;
  private save() { clearTimeout(this.saveT); this.saveT = setTimeout(() => {
    AsyncStorage.setItem(`cloud.${this.kind}.t`, JSON.stringify(this.last)).catch(() => {});
    AsyncStorage.setItem(`cloud.${this.kind}.p`, JSON.stringify(this.pending)).catch(() => {}); }, 400); }
  /** Call after every local change. v undefined = deleted. */
  async changed(id: string, v?: any) {
    await this.loaded;
    const t = Math.max(Date.now(), (this.last[id] || 0) + 1);
    this.last[id] = t;
    this.pending[id] = v === undefined ? { id, t, off: true } : { id, t, v };
    this.save(); this.schedule(this.delay);
  }
  private schedule(ms: number) { clearTimeout(this.timer); this.timer = setTimeout(() => this.push(), ms); }
  async push() {
    await this.loaded;
    const batch = Object.values(this.pending); if (!batch.length) return;
    try {
      for (let i = 0; i < batch.length; i += 300)
        await api(`/api/me/sync/${this.kind}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ items: batch.slice(i, i + 300) }) });
      for (const e of batch) if (this.pending[e.id] === e) delete this.pending[e.id];
      this.save();
    } catch { this.schedule(60000); }
  }
  /** Pull the account's copy (newer wins), then upload what this phone has that the account doesn't. */
  pull() {
    if (this.pulling) return this.pulling;
    this.pulling = (async () => {
      await this.loaded; await this.hooks.ready;
      try {
        const r = await api<{ items: Record<string, { t: number; v?: any; off?: boolean }> }>(`/api/me/sync/${this.kind}`);
        const remote = r.items || {}, changes: { id: string; v?: any }[] = [];
        for (const [id, e] of Object.entries(remote)) {
          if (e.t > (this.last[id] || 0) && !this.pending[id]) { changes.push({ id, v: e.off ? undefined : e.v }); this.last[id] = e.t; }
        }
        if (changes.length) this.hooks.apply(changes);
        // first upload / anything local the account has never seen (old local data, offline changes)
        for (const [id, { v, t }] of Object.entries(this.hooks.local())) {
          if (!remote[id] && !this.pending[id]) { const tt = Math.max(1, Math.min(t || 1, Date.now())); this.last[id] = Math.max(this.last[id] || 0, tt); this.pending[id] = { id, t: this.last[id], v }; }
        }
        this.save();
        await this.push();
      } catch {}
      this.pulling = null;
    })();
    return this.pulling;
  }
}

const all: Synced[] = [];
export function synced(kind: Kind, hooks: Hooks, delay?: number) { const s = new Synced(kind, hooks, delay); all.push(s); return s; }
let lastPull = 0;
/** On login / app start, and again when the app comes back to the front (at most every 2 minutes). */
export function syncAll() { lastPull = Date.now(); return Promise.all(all.map((s) => s.pull())); }
AppState.addEventListener("change", (st) => {
  if (st === "active" && lastPull && Date.now() - lastPull > 120e3) syncAll();
  if (st !== "active") all.forEach((s) => s.push());
});
