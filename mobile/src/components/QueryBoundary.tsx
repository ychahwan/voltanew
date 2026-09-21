import { Component, Fragment, type ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Button } from "@/components/ui";
import { typeScale } from "@/lib/theme";
import { useTheme } from "@/lib/useTheme";
import { friendlyError } from "@/lib/errors";

type Props = { children: ReactNode };
type State = { error: Error | null; attempt: number };

/**
 * Scoped error boundary for one screen's data.
 *
 * A failed Convex query (server 500, missing function after a bad deploy)
 * throws during render — without this, one bad query blanks the ENTIRE app
 * through the root boundary. Here only the wrapped screen shows a compact
 * fallback, and "Try again" remounts the subtree (fresh query subscriptions)
 * instead of dropping the whole navigation state.
 */
export class QueryBoundary extends Component<Props, State> {
  state: State = { error: null, attempt: 0 };

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <BoundaryFallback
          message={friendlyError(this.state.error)}
          onRetry={() =>
            this.setState((st) => ({ error: null, attempt: st.attempt + 1 }))
          }
        />
      );
    }
    return <Fragment key={this.state.attempt}>{this.props.children}</Fragment>;
  }
}

/** Theme-aware fallback UI (hooks can't run inside the class component). */
function BoundaryFallback({ message, onRetry }: { message: string; onRetry: () => void }) {
  const { t } = useTheme();
  return (
    <View style={[s.wrap, { backgroundColor: t.bg }]}>
      <Text style={[s.title, { color: t.text }]}>This screen couldn't load its data</Text>
      <Text style={[s.body, { color: t.textMuted }]} numberOfLines={4}>
        {message}
      </Text>
      <Button title="Try again" onPress={onRetry} />
    </View>
  );
}

const s = StyleSheet.create({
  wrap: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
    padding: 28,
  },
  title: { fontSize: typeScale.lg, fontWeight: "800", textAlign: "center" },
  body: { fontSize: typeScale.sm, textAlign: "center", lineHeight: 19 },
});
