// 12-03: swipe left/right anywhere on the list switches section (黄漫 ↔ 正经 ↔ 视频 ↔ 网文 ↔ 轻小说).
// Claims the touch (bubble phase, so horizontal pill rows keep their own scroll) once the drag is clearly horizontal, which cancels the card
// under the finger (no accidental open). The left 24px edge is left to the drawer swipe (EdgeSwipe).
import { ReactNode, useRef } from "react";
import { PanResponder, View } from "react-native";
import { markSwipe } from "./tap";
import { haptic } from "./ui";

export const EDGE = 24;
export function SectionSwipe({ onPrev, onNext, children }: { onPrev: () => void; onNext: () => void; children: ReactNode }) {
  const cb = useRef({ onPrev, onNext }); cb.current = { onPrev, onNext };
  const horiz = (g: any) => g.x0 > EDGE && Math.abs(g.dx) > 14 && Math.abs(g.dx) > Math.abs(g.dy) * 1.8;
  const pan = useRef(PanResponder.create({
    onMoveShouldSetPanResponder: (_, g) => { if (horiz(g)) { markSwipe(); return true; } return false; },
    onPanResponderMove: () => markSwipe(),
    onPanResponderTerminationRequest: () => false,
    onPanResponderRelease: (_, g) => {
      markSwipe();
      if (Math.abs(g.dx) > 60 || Math.abs(g.vx) > 0.5) { haptic.select(); (g.dx < 0 ? cb.current.onNext : cb.current.onPrev)(); }
    },
    onPanResponderTerminate: () => markSwipe(),
  })).current;
  return <View style={{ flex: 1 }} {...pan.panHandlers}>{children}</View>;
}
