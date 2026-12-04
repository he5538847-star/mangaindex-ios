import { RImage } from "./RImage";
import { Text, View } from "react-native";
import { img } from "./api";
import { C } from "./ui";
export function Cover({ uri, title, w, r = 8 }: { uri?: string; title?: string; w: number; r?: number }) {
  const h = Math.round(w * 4 / 3);
  return (
    <View style={{ width: w, height: h, borderRadius: r, overflow: "hidden", backgroundColor: C.card, alignItems: "center", justifyContent: "center" }}>
      <Text style={{ color: C.dim, fontSize: w / 4, position: "absolute" }}>{(title || "?").slice(0, 1)}</Text>
      {uri && <RImage uri={img(uri)} style={{ width: w, height: h }} contentFit="cover" transition={220} recyclingKey={uri} cachePolicy="memory-disk" />}
    </View>
  );
}
