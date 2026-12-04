// Cross-platform action sheet (12-02): iOS keeps the native ActionSheetIOS; Android (no ActionSheetIOS) gets a bottom-sheet Modal
// rendered by <SheetHost/> in the root layout. Same call signature, so callers just import { ActionSheetIOS } from "./sheet".
import { useEffect, useState } from "react";
import { ActionSheetIOS as Native, Modal, Platform, Pressable, ScrollView, Text, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

type Opts = { title?: string; message?: string; options: string[]; cancelButtonIndex?: number; destructiveButtonIndex?: number | number[]; [k: string]: any };
type Req = { o: Opts; cb: (i: number) => void };
let push: ((r: Req | null) => void) | null = null;
const queue: Req[] = [];

export const ActionSheetIOS = {
  showActionSheetWithOptions(o: Opts, cb: (i: number) => void) {
    if (Platform.OS === "ios") return Native.showActionSheetWithOptions(o as any, cb);
    if (push) push({ o, cb }); else queue.push({ o, cb });
  },
};

export function SheetHost() {
  const [r, setR] = useState<Req | null>(null);
  const ins = useSafeAreaInsets(), { height } = useWindowDimensions();
  useEffect(() => { push = setR; if (queue.length) setR(queue.shift()!); return () => { push = null; }; }, []);
  if (Platform.OS === "ios" || !r) return null;
  const { o, cb } = r, cancel = o.cancelButtonIndex ?? -1;
  const destr = new Set(Array.isArray(o.destructiveButtonIndex) ? o.destructiveButtonIndex : o.destructiveButtonIndex != null ? [o.destructiveButtonIndex] : []);
  const pick = (i: number) => { setR(null); setTimeout(() => cb(i), 0); };
  return (
    <Modal visible transparent animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={() => pick(cancel >= 0 ? cancel : o.options.length)}>
      <Pressable onPress={() => pick(cancel >= 0 ? cancel : o.options.length)} style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.55)", justifyContent: "flex-end" }}>
        <Pressable onPress={() => {}} style={{ backgroundColor: "#1c1c1e", borderTopLeftRadius: 16, borderTopRightRadius: 16, paddingBottom: ins.bottom + 8, maxHeight: height * 0.75 }}>
          {!!o.title && <Text style={{ color: "#8e8e93", fontSize: 13, textAlign: "center", paddingTop: 14, paddingBottom: 6 }}>{o.title}</Text>}
          <ScrollView>
            {o.options.map((l, i) => i === cancel ? null : (
              <Pressable key={i} onPress={() => pick(i)} android_ripple={{ color: "#333" }} style={{ paddingVertical: 15, paddingHorizontal: 20, borderTopWidth: 0.5, borderTopColor: "#2c2c2e" }}>
                <Text style={{ color: destr.has(i) ? "#ff453a" : "#f2f2f7", fontSize: 16, textAlign: "center" }}>{l}</Text>
              </Pressable>
            ))}
          </ScrollView>
          {cancel >= 0 && <Pressable onPress={() => pick(cancel)} style={{ paddingVertical: 15, borderTopWidth: 6, borderTopColor: "#000" }}>
            <Text style={{ color: "#2997ff", fontSize: 16, fontWeight: "600", textAlign: "center" }}>{o.options[cancel]}</Text></Pressable>}
        </Pressable>
      </Pressable>
    </Modal>
  );
}
