import { useMemo, useState } from "react";
import { FlatList, StyleSheet, Text, View } from "react-native";
import { useQuery } from "convex/react";
import { Card, Chip, Empty, Loading, Row, ScreenHeader, SectionTitle, statusTone } from "@/components/ui";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { api } from "@/lib/api";
import { typeScale } from "@/lib/theme";
import { useTheme } from "@/lib/useTheme";
import { formatMoney, monthLabel, timeAgo } from "@/lib/money";
import { useCurrentUser } from "@/lib/useCurrentUser";

/**
 * Customer view — read-only bills for the client account linked to this user
 * (all server-scoped). Switches between current month and history.
 */
export default function MyBills() {
  const insets = useSafeAreaInsets();
  const { t } = useTheme();
  const { user } = useCurrentUser();
  const now = new Date();
  const [view, setView] = useState<"current" | "history">("current");

  // Resolve the client account linked to this user (server returns only the
  // caller's own client when role=customer).
  const clients = useQuery(api.clients.list, {});
  const clientId = clients?.[0]?._id;
  const bills = useQuery(
    api.bills.listForClientWithState,
    clientId ? { clientId } : "skip",
  );

  const current = useMemo(
    () =>
      (bills ?? []).filter(
        (b) => b.year === now.getFullYear() && b.month === now.getMonth() + 1,
      ),
    [bills],
  );
  const rows = view === "current" ? current : (bills ?? []);

  const balanceDue = useMemo(
    () => (bills ?? []).reduce((s, b) => s + (b.dueAmount ?? 0), 0),
    [bills],
  );

  if (clients === undefined || (clientId && bills === undefined)) {
    return <Loading label="Loading your bills…" />;
  }

  const currency = (bills ?? [])[0]?.currency ?? "USD";

  return (
    <FlatList
      style={{ flex: 1, backgroundColor: t.bg }}
      data={rows}
      keyExtractor={(b) => b._id}
      contentContainerStyle={{ padding: 16, paddingTop: 16 + insets.top, gap: 10, paddingBottom: 120 }}
      ListHeaderComponent={
        <View style={{ gap: 12, marginBottom: 6 }}>
          <ScreenHeader title="My bills" />
          <Card style={{ backgroundColor: t.primarySoft, borderColor: t.primary }}>
            <Text style={[s.balanceLabel, { color: t.textMuted }]}>Outstanding balance</Text>
            <Text style={[s.balance, { color: t.primary }]}>{formatMoney(balanceDue, currency)}</Text>
          </Card>
          <View style={s.tabs}>
            <TabBtn label="This month" active={view === "current"} onPress={() => setView("current")} />
            <TabBtn label="History" active={view === "history"} onPress={() => setView("history")} />
          </View>
        </View>
      }
      ListEmptyComponent={
        clientId ? (
          <Empty
            icon="receipt-outline"
            text={view === "current" ? "No bill for this month yet." : "No bills on file."}
          />
        ) : (
          <Empty icon="person-outline" text="No client account is linked to this login." />
        )
      }
      renderItem={({ item: b }) => (
        <Card>
          <View style={s.cardTop}>
            <View style={{ flexShrink: 1, gap: 2 }}>
              <Text style={[s.billTitle, { color: t.text }]}>
                {b.number ? `Bill #${b.number}` : "Bill"} · {monthLabel(b.year, b.month)}
              </Text>
              <Text style={[s.muted, { color: t.textMuted }]}>updated {timeAgo(b.createdAt)}</Text>
            </View>
            <Chip label={b.status} tone={statusTone(b.status)} />
          </View>
          <View style={{ marginTop: 6 }}>
            <Row label="Total" value={formatMoney(b.total, b.currency)} />
            {b.paidAmount > 0 ? (
              <Row label="Paid" value={formatMoney(b.paidAmount, b.currency)} tone="success" />
            ) : null}
            {(b.dueAmount ?? 0) > 0 ? (
              <Row label="Due" value={formatMoney(b.dueAmount, b.currency)} tone="warning" />
            ) : null}
          </View>
        </Card>
      )}
    />
  );
}

function TabBtn({
  label,
  active,
  onPress,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
}) {
  const { t } = useTheme();
  return (
    <Text
      onPress={onPress}
      style={[
        s.tabBtn,
        { color: t.textMuted, borderColor: t.border },
        active && { color: t.onPrimary, backgroundColor: t.primary, borderColor: t.primary },
      ]}
    >
      {label}
    </Text>
  );
}

const s = StyleSheet.create({
  balanceLabel: { fontSize: typeScale.sm, fontWeight: "600" },
  balance: { fontSize: 30, fontWeight: "800", marginTop: 2 },
  tabs: { flexDirection: "row", gap: 8 },
  tabBtn: {
    fontSize: typeScale.sm,
    fontWeight: "700",
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 6,
    overflow: "hidden",
  },
  cardTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: 10 },
  billTitle: { fontSize: typeScale.lg, fontWeight: "700" },
  muted: { fontSize: typeScale.xs },
});
