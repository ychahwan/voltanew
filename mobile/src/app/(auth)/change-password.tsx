import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Redirect } from "expo-router";
import { useAuthActions } from "@convex-dev/auth/react";
import { useAction } from "convex/react";
import { Button, ErrorText, Loading, TextField } from "@/components/ui";
import { typeScale } from "@/lib/theme";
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
    <View style={[s.wrap, { backgroundColor: t.bg }]}>
      <Text style={[s.title, { color: t.text }]}>Set your password</Text>
      <Text style={[s.sub, { color: t.textMuted }]}>
        Your account uses a temporary password. Choose a new one to continue.
      </Text>
      <TextField
        label="Temporary password"
        secureTextEntry
        value={current}
        onChangeText={setCurrent}
        autoCapitalize="none"
      />
      <TextField
        label="New password"
        secureTextEntry
        value={next}
        onChangeText={setNext}
        autoCapitalize="none"
      />
      <TextField
        label="Confirm new password"
        secureTextEntry
        value={confirm}
        onChangeText={setConfirm}
        onSubmitEditing={submit}
      />
      {error ? <ErrorText>{error}</ErrorText> : null}
      <Button title="Save and continue" onPress={submit} loading={busy} disabled={busy} />
      <Button
        title="Sign out instead"
        variant="ghost"
        onPress={() => void signOutAndReset(signOut)}
        small
      />
    </View>
  );
}

const s = StyleSheet.create({
  wrap: {
    flex: 1,
    padding: 24,
    justifyContent: "center",
    alignSelf: "center",
    width: "100%" as const,
    maxWidth: 420,
    gap: 14,
  },
  title: { fontSize: 26, fontWeight: "800" },
  sub: { fontSize: typeScale.sm, marginBottom: 12, lineHeight: 20 },
});
