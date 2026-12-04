// 随机 (12-01): seeded random paging that works on any board and any server version.
// Page p of the random list = a seeded permutation of the real pages (same filters, plain sort), items shuffled
// inside the page. Stable while scrolling; a new seed gives a new order. Server cost = normal page requests.
export const newSeed = () => 1 + Math.floor(Math.random() * 2147483646);
const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
function rng(seed: number) { let t = seed >>> 0; return () => { t = (t + 0x6d2b79f5) >>> 0; let r = Math.imul(t ^ (t >>> 15), 1 | t); r ^= r + Math.imul(r ^ (r >>> 7), 61 | r); return ((r ^ (r >>> 14)) >>> 0) / 4294967296; }; }
export function shuffle<T>(xs: T[], seed: number): T[] { const a = [...xs], r = rng(seed); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
export function permPage(p: number, n: number, seed: number) {
  if (n <= 1) return 1;
  let a = 1 + (seed % (n - 1)); while (gcd(a, n) !== 1) a = a % (n - 1) + 1;
  return ((a * (p - 1) + (Math.floor(seed / 7) % n)) % n) + 1;
}
const pages = new Map<string, number>();
const MAX_PAGES = 400;   // servers cap deep paging (video: 500)
export async function randomPage<T extends { items: any[]; more: boolean; total?: number }>(key: string, p: number, seed: number, fetch: (page: number) => Promise<T>): Promise<T> {
  let n = pages.get(key);
  let first: T | null = null;
  if (n == null) {
    first = await fetch(1);
    const size = Math.max(1, first.items.length);
    n = first.total ? Math.ceil(first.total / size) : first.more ? MAX_PAGES : 1;
    n = Math.max(1, Math.min(MAX_PAGES, n)); pages.set(key, n);
  }
  if (p > n) return { ...(first || ({} as T)), items: [], more: false };
  const real = permPage(p, n, seed);
  let r = real === 1 && first ? first : await fetch(real);
  if (!r.items.length && real !== 1) { pages.set(key, Math.max(1, real - 1)); r = first || (await fetch(1)); }
  return { ...r, items: shuffle(r.items, seed + p), more: p < (pages.get(key) || n) };
}
