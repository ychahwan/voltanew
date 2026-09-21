import { useState } from "react";
import { Alert, FlatList, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useMutation, useQuery } from "convex/react";
import { Button, Card, Chip, Empty, ErrorText, Loading, ScreenHeader, SectionTitle, statusTone } from "@/components/ui";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { api } from "@/lib/api";
import { typeScale } from "@/lib/theme";
import { useTheme } from "@/lib/useTheme";
import { formatMoney, formatTotals, monthLabel, timeAgo, totalsByCurrency } from "@/lib/money";
import { friendlyError } from "@/lib/errors";

/**
 * Admin approvals inbox — pending collections with approve/reject.
 * Server-side `payments.approve/reject` re-check the caller's role; this
 * screen simply renders the same `payments.listWithBill` feed the web uses.
 */
export default function Approvals() {
  const insets = useSafeAreaInsets();
  const { t } = useTheme();
  const payments = useQuery(api.payments.listWithBill, { status: "pending" });
  const approve = useMutation(api.payments.approve);
  const reject = useMutation(api.payments.reject);

  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [collectorFilter, setCollectorFilter] = useState("all");

  if (payments === undefined) return <Loading label="Loading pending collections…" />;

  const act = async (id: string, action: "approve" | "reject") => {
    setBusyId(id);
    setError(null);
    try {
      if (action === "approve") {
        await approve({ id: id as never });
      } else {
        await reject({ id: id as never });
      }
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setBusyId(null);
    }
  };

  const confirmReject = (id: string) => {
    Alert.alert("Reject collection", "The collector will see this payment was rejected.", [
      { text: "Cancel", style: "cancel" },
      { text: "Reject", style: "destructive", onPress: () => void act(id, "reject") },
    ]);
  };

  const totals = totalsByCurrency(payments ?? []);
  const collectors = [...new Set((payments ?? []).map((p) => p.collectorName).filter(Boolean))] as string[];
  const visiblePayments = (payments ?? []).filter((p) => collectorFilter === "all" || p.collectorName === collectorFilter);

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <FlatList
        data={visiblePayments}
        keyExtractor={(p) => p._id}
        contentContainerStyle={{ padding: 16, paddingTop: 16 + insets.top, gap: 10, paddingBottom: 120 }}
        ListHeaderComponent={
          <>
          <ScreenHeader title="Approvals" subtitle={
              (payments ?? []).length > 0
                ? `${payments.length} pending · ${formatTotals(totals)}`
                : "Collections recorded by your team appear here."
            } />
          {collectors.length > 1 && <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.collectorFilters}>
            <CollectorFilter label="All collectors" active={collectorFilter === "all"} onPress={() => setCollectorFilter("all")} />
            {collectors.map((collector) => <CollectorFilter key={collector} label={collector} active={collectorFilter === collector} onPress={() => setCollectorFilter(collector)} />)}
          </ScrollView>}
          </>
        }
        ListEmptyComponent={<Empty text="Nothing pending. All caught up. ✅" />}
        renderItem={({ item: p }) => (
          <Card>
            <View style={s.cardTop}>
              <View style={{ flexShrink: 1, gap: 2 }}>
                <Text style={[s.amount, { color: t.primary }]}>{formatMoney(p.amount, p.currency)}</Text>
                <Text style={[s.meta, { color: t.textMuted }]} numberOfLines={2}>
                  Bill {p.billNumber ? `#${p.billNumber}` : `(${p.billYear}/${p.billMonth})`}
                  {p.clientZone ? ` · ${p.clientZone}` : ""}
                </Text>
                <Text style={[s.meta, { color: t.textMuted }]}>
                  by {p.collectorName} · {timeAgo(p.createdAt)}
                </Text>
                {p.note ? (
                  <Text style={[s.note, { color: t.text }]} numberOfLines={2}>“{p.note}”</Text>
                ) : null}
              </View>
              <Chip label={p.method} tone={p.method === "cash" ? "primary" : "info"} />
            </View>
            {error && busyId === p._id ? <ErrorText>{error}</ErrorText> : null}
            <View style={s.actions}>
              <Button
                title="Reject"
                variant="danger"
                small
                loading={busyId === p._id}
                onPress={() => confirmReject(p._id)}
              />
              <Button
                title="Approve"
                small
                loading={busyId === p._id}
                onPress={() => void act(p._id, "approve")}
              />
            </View>
          </Card>
        )}
      />
    </View>
  );
}

function CollectorFilter({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  const { t } = useTheme();
  return <Pressable onPress={onPress} style={[s.collectorFilter, { borderColor: t.border }, active && { backgroundColor: t.primarySoft, borderColor: t.primary }]}><Text style={{ color: active ? t.primary : t.textMuted, fontWeight: "700", fontSize: typeScale.xs }}>{label}</Text></Pressable>;
}

const s = StyleSheet.create({

  collectorFilters: { gap: 8, paddingBottom: 14, paddingRight: 16 },
  collectorFilter: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7 },

  cardTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: 10 },
  amount: { fontSize: 24, fontWeight: "800" },
  meta: { fontSize: typeScale.sm },
  note: { fontSize: typeScale.sm, fontStyle: "italic", marginTop: 2 },
  actions: { flexDirection: "row", gap: 10, justifyContent: "flex-end", marginTop: 4 },
});
