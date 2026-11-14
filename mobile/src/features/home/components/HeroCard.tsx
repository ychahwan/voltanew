import { memo, useMemo } from "react";
import { StyleSheet, Text, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { formatMoney } from "@/lib/money";
import { PressableScale } from "@/ui/PressableScale";
import { useCountUp } from "@/ui/useCountUp";
import { useUiTheme, space, surface, type, withAlpha, type UiColors } from "@/ui/theme";
import type { CurrencyTotal } from "../types";

interface Props {
  firstName: string;
  roleLabel: string;
  stationStatus: "operational" | "maintenance" | "offline";
  periodLabel: string;
  collected: CurrencyTotal[];
  delta: number | null;
  animate: boolean;
  loading?: boolean;
  /** Opens the account sheet — the hero owns the avatar, not the shell. */
  onOpenAccount?: () => void;
}

const STATUS_TEXT: Record<Props["stationStatus"], string> = {
  operational: "Operational",
  maintenance: "Degraded",
  offline: "Down",
};

function greeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).slice(0, 2);
  return parts.map((part) => (part[0] ?? "").toUpperCase()).join("") || "•";
}

/**
 * Identity + the one "collected" number. No button, no orb: the only
 * interactive elements live in the sections below.
 */
export const HeroCard = memo(function HeroCard({
  firstName,
  roleLabel,
  stationStatus,
  periodLabel,
  collected,
  delta,
  animate,
  loading = false,
  onOpenAccount,
}: Props) {
  const { color, styles } = useUiTheme(createStyles);
  const statusColor: Record<Props["stationStatus"], string> = {
    operational: color.green,
    maintenance: color.amber,
    offline: color.rose,
  };
  const primary = collected[0];
  const secondary = collected.slice(1);
  const animated = useCountUp(primary?.total ?? 0, animate);
  const amount = loading
    ? "Loading…"
    : collected.length === 0
    ? "$0"
    : formatMoney(animated, primary.currency);
  const suffix = secondary.length
    ? secondary.map((entry) => formatMoney(entry.total, entry.currency)).join(" · ")
    : "";
  const deltaPositive = (delta ?? 0) >= 0;
  const greetingText = useMemo(() => `${greeting()}, ${firstName}`, [firstName]);

  return (
    <LinearGradient
      colors={[color.heroStart, color.heroEnd]}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={styles.hero}
    >
      <View style={styles.topRow}>
        <View style={styles.identity}>
          <Text style={styles.greeting} numberOfLines={1}>
            {greetingText}
          </Text>
          <Text style={styles.role} numberOfLines={1}>
            {roleLabel}
          </Text>
        </View>
        <PressableScale
          onPress={onOpenAccount}
          accessibilityLabel={`${initials(firstName)}, system status ${STATUS_TEXT[stationStatus]}. Account and settings`}
          style={styles.avatar}
        >
          <Text style={styles.avatarText}>{initials(firstName)}</Text>
          <View
            style={[
              styles.statusDot,
              { backgroundColor: statusColor[stationStatus] },
            ]}
          />
        </PressableScale>
      </View>

      <Text style={styles.amountLabel}>Collected {periodLabel}</Text>
      <View style={styles.amountRow}>
        <Text
          style={styles.amount}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.6}
          accessibilityLabel={`Collected ${periodLabel}: ${[amount, suffix].filter(Boolean).join(", ")}`}
        >
          {amount}
        </Text>
        {suffix ? <Text style={styles.secondary}>{suffix}</Text> : null}
      </View>

      {delta === null || loading ? null : (
        <View
          accessibilityLabel={`${Math.abs(delta)} percent ${deltaPositive ? "more" : "less"} than the previous period`}
          style={[
            styles.delta,
            {
              backgroundColor: withAlpha(
                deltaPositive ? color.green : color.rose,
                0.15,
              ),
            },
          ]}
        >
          <Ionicons
            name={deltaPositive ? "arrow-up" : "arrow-down"}
            size={12}
            color={deltaPositive ? color.green : color.rose}
          />
          <Text
            style={[
              styles.deltaText,
              { color: deltaPositive ? color.green : color.rose },
            ]}
          >
            {Math.abs(delta)}%
          </Text>
        </View>
      )}
    </LinearGradient>
  );
});

function createStyles(color: UiColors) {
  return StyleSheet.create({
  hero: {
    borderRadius: surface.hero,
    borderWidth: 1,
    borderColor: color.border,
    padding: space.xl,
    gap: space.xs,
  },
  topRow: { flexDirection: "row", alignItems: "center", gap: space.md },
  identity: { flex: 1, minWidth: 0, gap: 2 },
  greeting: { fontSize: 16, fontWeight: "600", color: color.text },
  role: { ...type.label, color: color.textDim },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: color.accent,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: { fontSize: 14, fontWeight: "800", color: color.onAccent },
  statusDot: {
    position: "absolute",
    right: -2,
    bottom: -2,
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: color.heroStart,
  },
  amountLabel: { ...type.label, color: color.textDim, marginTop: space.md },
  amountRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: space.sm,
    flexWrap: "wrap",
  },
  amount: { ...type.heroValue, color: color.text },
  secondary: { ...type.label, color: color.textDim, paddingBottom: 6 },
  delta: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    alignSelf: "flex-start",
    borderRadius: surface.pill,
    paddingHorizontal: space.sm,
    paddingVertical: 3,
    marginTop: space.sm,
  },
  deltaText: { fontSize: 12, fontWeight: "700" },
  });
}
