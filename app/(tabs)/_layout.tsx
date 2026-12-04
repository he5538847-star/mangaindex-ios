import { NativeTabs } from "expo-router/native-tabs";
import { C } from "../../lib/ui";
// 12-04: no solid background → native frosted tab bar (system dark material), content blurs behind it
export default function TabsLayout() {
  return (
    <NativeTabs tintColor={C.accent} blurEffect="systemChromeMaterialDark" disableTransparentOnScrollEdge minimizeBehavior="onScrollDown" labelStyle={{ color: C.dim }} iconColor={C.dim} indicatorColor={C.card}>
      <NativeTabs.Trigger name="(home)">
        <NativeTabs.Trigger.Icon sf={{ default: "safari", selected: "safari.fill" }} md="explore" />
        <NativeTabs.Trigger.Label>发现</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="shelf">
        <NativeTabs.Trigger.Icon sf={{ default: "books.vertical", selected: "books.vertical.fill" }} md="library_books" />
        <NativeTabs.Trigger.Label>书架</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
