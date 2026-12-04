import { useRouter } from "expo-router";
import { ReactNode } from "react";
import { prefetchWork } from "./api";
import { Press } from "./ui";

// Plain push. (Link.AppleZoom swallowed taps in Expo Go on device; disabled until verified in a dev build.)
export const ZOOM = false;
export function WorkLink({ source, id, children, style, onLongPress, onOpen }: { source: string; id: string; children: ReactNode; style?: any; onLongPress?: () => void; onOpen?: () => void }) {
  const router = useRouter();
  return <Press style={style} onLongPress={onLongPress} onPressIn={() => prefetchWork(source, id)} onPress={() => { onOpen?.(); router.push({ pathname: "/work/[source]/[id]", params: { source, id } }); }}>{children}</Press>;
}
