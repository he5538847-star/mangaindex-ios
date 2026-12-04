// 目录 prefetch (12-02). Cards that stay on screen get their 目录 fetched in the background (2 at a time,
// debounced) into the same swr cache the detail page reads, so opening a card shows 目录 at once.
// The server is also told, so it keeps those 目录 hot for everyone.
import { api, chapters } from "./api";
import { peek } from "./swr";

const SRC = new Set(["JM", "Bika", "Copy", "manhuagui"]);
const queue: [string, string][] = [], done = new Set<string>();
let running = 0, timer: any = null, batch: [string, string][] = [];
const MAX = 2;

function pump() {
  while (running < MAX && queue.length) {
    const [s, id] = queue.shift()!;
    running++;
    (async () => { const c = await peek(`ch:${s}:${id}`); if (!c || Date.now() - c.at > 30 * 60e3) await chapters(s, id); })()
      .catch(() => {}).finally(() => { running--; pump(); });
  }
}

/** Call with the (source,id) pairs currently visible. */
export function warmVisible(items: { source?: string; id?: any }[]) {
  for (const x of items) {
    if (!x?.source || x.id == null || !SRC.has(x.source)) continue;
    const k = `${x.source}:${x.id}`; if (done.has(k)) continue;
    done.add(k); batch.push([x.source, String(x.id)]);
  }
  clearTimeout(timer);
  timer = setTimeout(() => {
    const b = batch.splice(0); if (!b.length) return;
    queue.push(...b.slice(0, 12)); if (queue.length > 24) queue.splice(0, queue.length - 24); pump();
    api("/api/read/warm", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ items: b }) }).catch(() => {});
  }, 600);
  if (done.size > 3000) done.clear();
}

/** Whole 书架 → server keeps its 目录 cached. */
export function syncShelf(items: { source: string; id: string }[]) {
  if (!items.length) return;
  api("/api/read/warm", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ shelf: true, items: items.map((b) => [b.source, String(b.id)]) }) }).catch(() => {});
}

/** FlashList/FlatList onViewableItemsChanged handler factory. */
export const onViewable = (pick: (item: any) => { source?: string; id?: any } | undefined) =>
  ({ viewableItems }: { viewableItems: { item: any }[] }) => warmVisible(viewableItems.map((v) => pick(v.item)).filter(Boolean) as any);
export const VIEW_CFG = { itemVisiblePercentThreshold: 50, minimumViewTime: 400 };
