import { SheetHost } from "../lib/sheet";
import { SplashScreen, Stack, useRouter, useSegments } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { me } from "../lib/api";
import { syncLikes } from "../lib/likes";
import { syncAll } from "../lib/cloud";
import "../lib/history"; import "../lib/store"; import "../lib/prefs";   // register their cloud lists before the first sync
import { C } from "../lib/ui";
import { AuthCtx } from "../lib/auth";

SplashScreen.preventAutoHideAsync().catch(() => {});

export default function Root() {
  const [user, setUser] = useState<any>(undefined);
  const seg = useSegments(), router = useRouter();
  const refresh = async () => { try { setUser(await me()); } catch { setUser(null); } };
  useEffect(() => { refresh(); }, []);
  useEffect(() => { if (user !== undefined) SplashScreen.hideAsync().catch(() => {}); if (user) { syncLikes(); syncAll(); } }, [user]);
  useEffect(() => {
    if (user === undefined) return;
    const atLogin = seg[0] === "login";
    if (!user && !atLogin) router.replace("/login");
    if (user && atLogin) router.replace("/");
  }, [user, seg]);
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: C.bg }}>
      <AuthCtx.Provider value={{ user, refresh, setUser }}>
        <StatusBar style="light" />
        <SheetHost />
        {user === undefined ? (
          <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}><ActivityIndicator color={C.accent} /></View>
        ) : (
          <Stack screenOptions={{ headerStyle: { backgroundColor: C.bg }, headerTintColor: C.text, contentStyle: { backgroundColor: C.bg }, headerBackTitle: "返回", gestureEnabled: true, fullScreenGestureEnabled: true, animation: "default", animationMatchesGesture: true }}>
            <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
            <Stack.Screen name="login" options={{ headerShown: false, animation: "fade" }} />
            <Stack.Screen name="work/[source]/[id]" options={{ headerShown: false }} />
            <Stack.Screen name="video" options={{ headerShown: false, presentation: "card" }} />
            <Stack.Screen name="webnovel/[id]" options={{ title: "", headerShown: true }} />
            <Stack.Screen name="server" options={{ title: "服务器状态", headerShown: true }} />
            <Stack.Screen name="devices" options={{ title: "设备审批", headerShown: true }} />
            <Stack.Screen name="history" options={{ title: "阅读历史", headerShown: true }} />
            <Stack.Screen name="lnovel/[id]" options={{ title: "", headerShown: true }} />
            <Stack.Screen name="lnread" options={{ headerShown: false, animation: "slide_from_right" }} />
            <Stack.Screen name="novelread" options={{ headerShown: false, animation: "slide_from_right" }} />
            <Stack.Screen name="read/[source]/[id]" options={{ headerShown: false, animation: "slide_from_right", gestureEnabled: true, fullScreenGestureEnabled: false }} />
          </Stack>
        )}
      </AuthCtx.Provider>
    </GestureHandlerRootView>
  );
}
