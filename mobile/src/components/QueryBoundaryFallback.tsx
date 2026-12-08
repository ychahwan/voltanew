import { StyleSheet, Text, View } from "react-native";
import { Button } from "@/components/ui";
import { typeScale } from "@/lib/theme";
import { useTheme } from "@/lib/useTheme";

/** Theme-aware fallback UI (hooks can't run inside the class component). */
export function QueryBoundaryFallback({ message, onRetry }: { message: string; onRetry: () => void }) {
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
