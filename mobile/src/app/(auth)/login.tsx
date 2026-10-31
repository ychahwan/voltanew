import { useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAuthActions } from "@convex-dev/auth/react";
import { Button, ErrorText, Logo, TextField } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import { typeScale } from "@/lib/theme";
import { useTheme } from "@/lib/useTheme";
import { useCurrentUser } from "@/lib/useCurrentUser";
import { homeRouteForRole } from "@/lib/roles";
import { rememberPhone, getRememberedPhone } from "@/lib/secureStorage";
import { friendlyError } from "@/lib/errors";
import { useEffect } from "react";

/**
 * Login — same credentials as the web dashboard (phone + password via the
 * `phonepassword` provider). Generic errors only; the server rate-limits.
 */
export default function Login() {
  const { signIn } = useAuthActions();
  const { isAuthenticated, user } = useCurrentUser();
  const { t } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Prefill the phone (never the password) for returning users.
  useEffect(() => {
    void getRememberedPhone().then((p) => {
      if (p) setPhone(p);
    });
  }, []);

  // Already signed in? A temporary-password user must go straight to the
  // password-change screen; everyone else enters their role's home screen.
  useEffect(() => {
    if (!isAuthenticated || !user) return;
    router.replace(
      user.mustChangePassword
        ? "/(auth)/change-password"
        : homeRouteForRole(user.role),
    );
  }, [isAuthenticated, router, user]);

  const canSubmit = phone.trim().length >= 6 && password.length >= 4 && !submitting;

  const submit = async () => {
    if (!canSubmit) return;
    setSubmitting(true);
    setError(null);
    try {
      await signIn("phonepassword", {
        flow: "signIn",
        phone: phone.trim(),
        password,
      });
      setPassword("");
      void rememberPhone(phone.trim());
      // Navigation happens via the auth-state effect above, including the
      // required temporary-password change flow.
    } catch (err) {
      // friendlyError keeps auth errors generic (no account-existence leaks)
      // and never shows Convex stack traces or request IDs.
      setError(friendlyError(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: t.bg }}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView
        contentContainerStyle={[s.wrap, { paddingTop: 24 + insets.top, paddingBottom: 24 + insets.bottom }]}
        keyboardShouldPersistTaps="handled"
        bounces={false}
      >
        <View style={s.inner}>
          <View style={s.brandBlock}>
            <Logo size={76} />
            <Text style={[s.title, { color: t.text }]}>Vol<Text style={[s.titleAccent, { color: t.auroraA }]}>ta</Text></Text>
            <Text style={[s.subtitle, { color: t.textMuted }]}>
              Tasks, meter scans and collections — on site.
            </Text>
          </View>

          <View style={s.form}>
          <TextField
            label="Phone number"
            placeholder="03-123456 or +961…"
            keyboardType="phone-pad"
            textContentType="telephoneNumber"
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="tel"
            value={phone}
            onChangeText={setPhone}
            returnKeyType="next"
            icon="call-outline"
          />
          <TextField
            label="Password"
            placeholder="••••••••"
            secureTextEntry={!showPw}
            textContentType="password"
            autoComplete="password"
            value={password}
            onChangeText={setPassword}
            onSubmitEditing={submit}
            returnKeyType="go"
            icon="lock-closed-outline"
            rightElement={
              <Pressable onPress={() => setShowPw((v) => !v)} accessibilityRole="button" accessibilityLabel={showPw ? "Hide password" : "Show password"} style={s.showPw}>
                <Ionicons name={showPw ? "eye-off-outline" : "eye-outline"} size={19} color={t.textMuted} />
              </Pressable>
            }
          />
          {error ? <ErrorText>{error}</ErrorText> : null}
          <Button
            title="Sign in"
            onPress={submit}
            disabled={!canSubmit}
            loading={submitting}
            icon="arrow-forward"
          />
            <Text style={[s.hint, { color: t.textMuted }]}>
              Use the same account the office gave you. Access is limited to
              your role automatically.
            </Text>
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  wrap: {
    flexGrow: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: 24,
    // Center the form vertically while letting it grow on small screens.
    gap: 36,
  },
  inner: { width: "100%", maxWidth: 420, gap: 28 },
  brandBlock: { alignItems: "center", gap: 12 },
  title: {
    fontSize: typeScale.title,
    fontWeight: "800",
    letterSpacing: -0.5,
  },
  titleAccent: {},
  subtitle: {
    fontSize: typeScale.md,
    textAlign: "center",
    maxWidth: 280,
  },
  form: { gap: 14 },
  showPw: { minWidth: 48, minHeight: 48, alignItems: "center", justifyContent: "center" },
  hint: {
    fontSize: typeScale.xs,
    textAlign: "center",
    marginTop: 8,
    lineHeight: 18,
  },
});
