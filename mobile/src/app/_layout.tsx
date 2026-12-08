import "../global.css";
import { Component, type ErrorInfo, type ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { ConvexRoot } from "@/lib/ConvexRoot";
import { ThemeProvider } from "@/lib/ThemeProvider";
import { useTheme } from "@/lib/useTheme";
import { useFrameworkReady } from "@/hooks/useFrameworkReady";
import { Button, Logo } from "@/components/ui";
import { typeScale } from "@/lib/theme";

/**
 * Root layout — Convex (auth + data) wraps the entire app, then the theme
 * provider (dark / light, persisted per device). Route guarding happens in
 * app/(app)/_layout.tsx after auth resolves. An ErrorBoundary keeps
 * query/render crashes user-friendly: a short explanation + retry, never a
 * raw stack trace or red screen.
 */
export default function RootLayout() {
  useFrameworkReady();
  return (
    <ConvexRoot>
      <ThemeProvider>
        <ThemedShell />
      </ThemeProvider>
    </ConvexRoot>
  );
}

/** Status bar + navigation background follow the active palette. */
function ThemedShell() {
  const { t, mode } = useTheme();
  return (
    <>
      {/* Dark text on the status bar only when the light theme is active. */}
      <StatusBar style={mode === "light" ? "dark" : "light"} />
      <ErrorBoundary>
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: t.bg },
            animation: "default",
          }}
        >
          <Stack.Screen name="index" />
          <Stack.Screen name="(auth)/login" />
          <Stack.Screen name="(app)" />
        </Stack>
      </ErrorBoundary>
    </>
  );
}

type BoundaryState = { error: Error | null };

class ErrorBoundary extends Component<{ children: ReactNode }, BoundaryState> {
  state: BoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): BoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // Surface for dev tooling only — users never see this.
    console.error("Unhandled app error:", error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return <BoundaryFallback onRetry={() => this.setState({ error: null })} />;
  }
}

/** Theme-aware fallback UI (hooks can't run inside the class component). */
function BoundaryFallback({ onRetry }: { onRetry: () => void }) {
  const { t } = useTheme();
  return (
    <View style={[s.wrap, { backgroundColor: t.bg }]}>
      <Logo size={64} />
      <Text style={[s.title, { color: t.text }]}>Something went wrong</Text>
      <Text style={[s.body, { color: t.textMuted }]}>
        The app hit an unexpected error. Your data is safe — try again, or
        sign in again if it keeps happening.
      </Text>
      <View style={s.actions}>
        <Button title="Try again" onPress={onRetry} />
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 32,
    gap: 14,
  },
  title: { fontSize: typeScale.xl, fontWeight: "800" },
  body: {
    fontSize: typeScale.sm,
    textAlign: "center",
    lineHeight: 20,
    maxWidth: 300,
  },
  actions: { marginTop: 10, width: "100%", maxWidth: 280 },
});
