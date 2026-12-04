import { Image, ImageProps } from "expo-image";
import { useEffect, useState } from "react";

// 12-04: every list cover in every section. A cover that fails (the black tiles) retries twice, 1.5 s then 4 s
// later, with a cache-busting query so a cached failure can't stick.
export function RImage({ uri, ...rest }: Omit<ImageProps, "source"> & { uri?: string }) {
  const [k, setK] = useState(0);
  useEffect(() => setK(0), [uri]);
  const u = uri && k ? uri + (uri.includes("?") ? "&" : "?") + "r=" + k : uri;
  return <Image {...rest} source={u ? { uri: u } : undefined} recyclingKey={(rest.recyclingKey || uri || "") + ":" + k}
    onError={(e) => { rest.onError?.(e); if (k < 2) setTimeout(() => setK((x) => (x === k ? k + 1 : x)), k ? 4000 : 1500); }} />;
}

// warm the disk cache for one page of covers so cards below the fold appear already loaded
export const prefetchCovers = (us: (string | undefined)[]) => {
  const list = us.filter(Boolean) as string[];
  if (list.length) Image.prefetch(list, "memory-disk").catch(() => {});
};
