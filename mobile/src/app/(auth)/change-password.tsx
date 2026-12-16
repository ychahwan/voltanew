import { useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from "react-native";
import { Redirect } from "expo-router";
import { useAuthActions } from "@convex-dev/auth/react";
import { useAction } from "convex/react";
import { Button, ErrorText, Loading, TextField } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import { typeScale, radius } from "@/lib/theme";
import { useTheme } from "@/lib/useTheme";
import { api } from "@/lib/api";
import { homeRouteForRole } from "@/lib/roles";
import { useCurrentUser } from "@/lib/useCurrentUser";
import { signOutAndReset } from "@/lib/session";
import { friendlyError } from "@/lib/errors";

/**
 * Forced password change (mirrors the web /auth?changePassword=1 flow).
 * Users created by an admin arrive with a temporary password and
 * mustChangePassword=true — they cannot proceed until they set their own.
 */
export default function ChangePassword() {
  const { t } = useTheme();
  const { isLoading, isAuthenticated, user } = useCurrentUser();
  const { signOut } = useAuthActions();
  const change = useAction(api.users.changeMyPassword);

  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (next !== confirm) {
      setError("New passwords do not match");
      return;
    }
    if (next.length < 8) {
      setError("New password must be at least 8 characters");
      return;
    }
    if (next === current) {
      setError("New password must be different from the temporary one");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await change({ currentPassword: current, newPassword: next });
      // The action updates both the account credentials and
      // mustChangePassword. Keep this valid session; once the users query
      // refreshes, the guard below moves the user into their workspace.
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setBusy(false);
    }
  };

  if (isLoading) return <Loading label="Checking account…" />;
  if (!isAuthenticated) return <Redirect href="/(auth)/login" />;
  if (!user?.mustChangePassword) {
    return <Redirect href={homeRouteForRole(user?.role)} />;
  }

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: t.bg }}
      behavior={Platform.OS === "ios" ? "padding" : "height"}
    >
      <ScrollView
        contentContainerStyle={s.center}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* Card — mirrors the web /auth change-password screen */}
        <View style={[s.card, { backgroundColor: t.surface, borderColor: t.border }]}>
          <View style={[s.iconWrap, { backgroundColor: t.primarySoft }]}>
            <Ionicons name="key-outline" size={30} color={t.primary} />
          </View>
          <Text style={[s.title, { color: t.text }]}>Set a new password</Text>
          <Text style={[s.sub, { color: t.textMuted }]}>
            You signed in with a temporary password. Choose a new one to
            continue.
          </Text>
          <TextField
            label="Temporary password"
            placeholder="The one you signed in with"
            secureTextEntry
            value={current}
            onChangeText={setCurrent}
            autoCapitalize="none"
            icon="lock-closed-outline"
          />
          <TextField
            label="New password"
            placeholder="At least 8 characters"
            secureTextEntry
            value={next}
            onChangeText={setNext}
            autoCapitalize="none"
            icon="lock-closed-outline"
          />
          <TextField
            label="Confirm new password"
            placeholder="Repeat the new password"
            secureTextEntry
            value={confirm}
            onChangeText={setConfirm}
            onSubmitEditing={submit}
            icon="lock-closed-outline"
          />
          {error ? <ErrorText>{error}</ErrorText> : null}
          <Button
            title="Save & continue"
            icon="shield-checkmark-outline"
            onPress={submit}
            loading={busy}
            disabled={busy}
          />
          <Button
            title="Cancel and sign out"
            variant="ghost"
            onPress={() => void signOutAndReset(signOut)}
          />
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  center: {
    flexGrow: 1,
    justifyContent: "center",
    padding: 24,
  },
  card: {
    alignSelf: "center",
    width: "100%" as const,
    maxWidth: 420,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 28,
    // Stretch, not center: fields and the primary button share one width so
    // every input box is exactly the same size and left-aligned.
    alignItems: "stretch",
    gap: 16,
  },
  iconWrap: {
    alignSelf: "center",
    width: 64,
    height: 64,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 2,
  },
  title: { fontSize: 26, fontWeight: "800", textAlign: "center" },
  sub: {
    fontSize: typeScale.sm,
    textAlign: "center",
    lineHeight: 20,
    marginBottom: 6,
  },
});
