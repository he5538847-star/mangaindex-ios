// 12-03 (Yuki video IMG_5634): a sideways swipe across the list was read as a tap and opened a book.
// A card press only fires when the finger moved < 10px since press-in and no section swipe happened
// in the last 350ms. Use: <Pressable {...tapGuard(() => open())} />
import type { GestureResponderEvent } from "react-native";
let swipeAt = 0;
export const markSwipe = () => { swipeAt = Date.now(); };
export const swiping = () => Date.now() - swipeAt < 350;
export function tapGuard(fn: (e: GestureResponderEvent) => void, onIn?: (e: GestureResponderEvent) => void) {
  let x = 0, y = 0;
  return {
    onPressIn: (e: GestureResponderEvent) => { x = e.nativeEvent.pageX; y = e.nativeEvent.pageY; onIn?.(e); },
    onPress: (e: GestureResponderEvent) => {
      const dx = e.nativeEvent.pageX - x, dy = e.nativeEvent.pageY - y;
      if (swiping() || dx * dx + dy * dy > 100) return;
      fn(e);
    },
  };
}
