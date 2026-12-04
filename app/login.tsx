import { useRef, useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Platform, Text, TextInput, View } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withSequence, withTiming } from "react-native-reanimated";
import { login } from "../lib/api";
import { useAuth } from "../lib/auth";
import { C, Press, haptic } from "../lib/ui";

export default function Login() {
  const { refresh } = useAuth();
  const [u, setU] = useState(""), [p, setP] = useState(""), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const pw = useRef<any>(null), x = useSharedValue(0);
  const shake = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));
  const go = async () => {
    if (!u || !p || busy) return;
    setBusy(true); setErr("");
    try {
      const e = await login(u.trim(), p);
      if (e) { setErr(e); haptic.err(); x.value = withSequence(...[8, -8, 8, -8, 8, 0].map((v) => withTiming(v, { duration: 50 }))); }
      else { haptic.ok(); await refresh(); }
    } catch { setErr("连不上服务器。校园网下要开代理。"); haptic.err(); }
    setBusy(false);
  };
  const box = { backgroundColor: C.card, color: C.text, borderRadius: 12, padding: 14, fontSize: 17, marginTop: 6 } as const;
  const label = { color: C.dim, fontSize: 13, marginTop: 14, marginLeft: 4 } as const;
  return (
    <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1, justifyContent: "center", padding: 28, backgroundColor: C.bg }}>
      <Text style={{ color: C.text, fontSize: 34, fontWeight: "700", letterSpacing: -0.6 }}>MangaIndex</Text>
      <Text style={{ color: C.dim, marginTop: 6, marginBottom: 6 }}>用网站账号登录</Text>
      <Animated.View style={shake}>
        <Text style={label}>用户名</Text>
        <TextInput style={box} autoCapitalize="none" autoCorrect={false} value={u} onChangeText={setU} textContentType="username" autoComplete="username"
          returnKeyType="next" submitBehavior="submit" onSubmitEditing={() => pw.current?.focus()} />
        <Text style={label}>密码</Text>
        <TextInput ref={pw} style={box} secureTextEntry value={p} onChangeText={setP} textContentType="password" autoComplete="current-password" returnKeyType="go" onSubmitEditing={go} />
      </Animated.View>
      <View style={{ minHeight: 26, justifyContent: "center" }}>{!!err && <Text style={{ color: "#ff453a", marginTop: 8 }}>{err}</Text>}</View>
      <Press onPress={go} disabled={busy} style={{ backgroundColor: C.accentBg, borderRadius: 999, height: 52, alignItems: "center", justifyContent: "center", marginTop: 10 }}>
        {busy ? <ActivityIndicator color="#fff" /> : <Text style={{ color: "#fff", fontSize: 17, fontWeight: "700" }}>登录</Text>}
      </Press>
    </KeyboardAvoidingView>
  );
}
