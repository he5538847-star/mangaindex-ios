// 12-03: left category/filter drawer for sections that only had action-sheet pickers (轻小说, 网文).
import { Modal, Pressable, ScrollView, Text, useWindowDimensions, View } from "react-native";
import { C, haptic } from "./ui";

export type DrawerGroup = { title: string; opts: [string, string][]; cur: string; set: (v: string) => void };
export function SideDrawer({ open, onClose, groups }: { open: boolean; onClose: () => void; groups: DrawerGroup[] }) {
  const { width } = useWindowDimensions();
  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, flexDirection: "row" }}>
        <View style={{ width: Math.min(width * 0.72, 320), backgroundColor: "#1c1c1e", paddingTop: 56 }}>
          <ScrollView contentContainerStyle={{ paddingBottom: 40 }}>
            {groups.filter((g) => g.opts.length).map((g) => (
              <View key={g.title} style={{ marginBottom: 14 }}>
                <Text style={{ color: C.dim, fontSize: 12, fontWeight: "700", paddingHorizontal: 18, marginBottom: 6 }}>{g.title}</Text>
                <View style={{ flexDirection: "row", flexWrap: "wrap", paddingHorizontal: 14 }}>
                  {g.opts.map(([k, l]) => { const on = k === g.cur;
                    return <Pressable key={g.title + k} onPress={() => { haptic.select(); if (!on) g.set(k); }}
                      style={{ paddingHorizontal: 11, paddingVertical: 7, borderRadius: 15, marginRight: 6, marginBottom: 6, backgroundColor: on ? C.accent : "#2c2c2e" }}>
                      <Text style={{ color: on ? "#fff" : C.text, fontSize: 13 }}>{l}</Text></Pressable>; })}
                </View>
              </View>))}
          </ScrollView>
        </View>
        <Pressable onPress={onClose} style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.55)" }} />
      </View>
    </Modal>
  );
}
