// 12-03 (Yuki): swipe in from the left edge opens the current section's category/filter drawer at any
// scroll position. It's a thin overlay strip outside the list, so the list never scrolls or re-renders.
// It only claims a clearly horizontal, rightward drag, so vertical scrolling and taps nearby are unaffected.
import { useRef } from "react";
import { PanResponder, View } from "react-native";
import { haptic } from "./ui";
import { markSwipe } from "./tap";

export function EdgeSwipe({ onOpen, width = 24 }: { onOpen: () => void; width?: number }) {
  const cb = useRef(onOpen); cb.current = onOpen;
  const pan = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => false,
    onMoveShouldSetPanResponder: (_, g) => g.dx > 10 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5,
    onPanResponderTerminationRequest: () => false,
    onPanResponderRelease: (_, g) => { markSwipe(); if (g.dx > 40 || g.vx > 0.4) { haptic.select(); cb.current(); } },
  })).current;
  return <View {...pan.panHandlers} style={{ position: "absolute", left: 0, top: 0, bottom: 0, width, zIndex: 50 }} />;
}
