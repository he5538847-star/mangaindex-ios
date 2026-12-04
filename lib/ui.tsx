import * as Haptics from "expo-haptics";
import { tapGuard } from "./tap";
import { ReactNode } from "react";
import { Platform, Pressable, PressableProps, StatusBar, StyleProp, ViewStyle } from "react-native";
import Animated, { ReduceMotion, useAnimatedStyle, useSharedValue, withSpring, withTiming } from "react-native-reanimated";

// accent = Apple dark-mode link blue (text/selection on black); accentBg = filled buttons (white text ≥4.5:1)
// Android pageSheet modals are full-screen and edge-to-edge: keep their header below the status bar
export const MODAL_TOP = Platform.OS === "android" ? (StatusBar.currentHeight || 28) : 0;
export const C = { bg: "#000", card: "#1c1c1e", line: "#2c2c2e", text: "#f2f2f7", dim: "#8e8e93", accent: "#2997ff", accentBg: "#0071e3" };
// Apple-style system (see DESIGN.md): one interactive blue, pill controls, no heavy shadows.
// 12-04: room under the last row for the floating glass tab bar + safe area + the 随机 button
export const TAB_PAD = 150;
export const R = { pill: 999, card: 18, cover: 10 };
export const T = { large: { fontSize: 34, fontWeight: "700" as const, letterSpacing: -0.6 }, body: 17 };
// 12-04: every Press gives a light tap; haptic.select right after it (same tap) is skipped so it never buzzes twice.
let lastTap = 0;
const tapFx = () => { lastTap = Date.now(); Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {}); };
export const haptic = {
  select: () => (Date.now() - lastTap < 250 ? Promise.resolve() : Haptics.selectionAsync()),
  ok: () => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success),
  warn: () => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning),
  err: () => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error),
  long: () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium),
};
const AP = Animated.createAnimatedComponent(Pressable);
// Press: quick 80ms dip, soft spring back, light haptic on a real tap (quiet to opt out).
export function Press({ children, style, scale = 0.97, onPress, onPressIn, quiet, ...rest }: PressableProps & { children: ReactNode; style?: StyleProp<ViewStyle>; scale?: number; quiet?: boolean }) {
  const s = useSharedValue(1);
  const a = useAnimatedStyle(() => ({ transform: [{ scale: s.value }] }));
  return (
    <AP {...rest} style={[style, a]} hitSlop={rest.hitSlop ?? 6}
      {...(onPress ? tapGuard((e) => { if (!quiet && !rest.disabled) tapFx(); onPress(e); }, (e) => { onPressIn?.(e); s.value = withTiming(scale, { duration: 80, reduceMotion: ReduceMotion.System }); })
        : { onPressIn: (e: any) => { onPressIn?.(e); s.value = withTiming(scale, { duration: 80, reduceMotion: ReduceMotion.System }); } })}
      onPressOut={() => { s.value = withSpring(1, { damping: 15, stiffness: 300, mass: 0.6, reduceMotion: ReduceMotion.System }); }}
      >
      {children}
    </AP>
  );
}
