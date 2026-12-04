import AsyncStorage from "@react-native-async-storage/async-storage";
// Remembered page aspect ratios (h/w) so pages get their real height before the image arrives.
const KEY = "ratios.v1"; let map: Record<string, number> = {}; let dirty = false;
AsyncStorage.getItem(KEY).then((v) => { try { map = { ...JSON.parse(v || "{}"), ...map }; } catch {} });
export const ratio = (k: string) => map[k];
export function setRatio(k: string, r: number) {
  if (map[k] === r) return; map[k] = r;
  if (!dirty) { dirty = true; setTimeout(() => { dirty = false; const ks = Object.keys(map); if (ks.length > 20000) ks.slice(0, ks.length - 15000).forEach((x) => delete map[x]); AsyncStorage.setItem(KEY, JSON.stringify(map)); }, 2000); }
}
