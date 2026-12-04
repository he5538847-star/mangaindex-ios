import { Stack } from "expo-router";
import { Platform } from "react-native";
import { C } from "../../../lib/ui";
export default function L() {
  return (
    <Stack screenOptions={{ headerLargeTitle: true, headerTransparent: Platform.OS === "ios", headerStyle: { backgroundColor: C.bg }, headerBlurEffect: "systemChromeMaterialDark", headerLargeStyle: { backgroundColor: "transparent" }, headerTintColor: C.text, headerLargeTitleStyle: { color: C.text }, headerTitleStyle: { color: C.text }, contentStyle: { backgroundColor: C.bg } }}>
      <Stack.Screen name="index" options={{ title: "发现", headerShown: false }} />
    </Stack>
  );
}
