import { useState } from "react";
import { Alert, FlatList, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useMutation, useQuery } from "convex/react";
import { Redirect } from "expo-router";
import { Button, Card, Chip, Empty, ErrorText, Loading, ScreenHeader } from "@/components/ui";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { api } from "@/lib/api";
import { typeScale } from "@/lib/theme";
import { useTheme } from "@/lib/useTheme";
import { formatMoney, formatTotals, timeAgo, totalsByCurrency } from "@/lib/money";
import { friendlyError } from "@/lib/errors";
import { useCurrentUser } from "@/lib/useCurrentUser";
import { homeRouteForRole } from "@/lib/roles";

/**
 * Admin approvals inbox — pending collections with approve/reject.
 * Server-side `payments.approve/reject` re-check the caller's role; this
 * screen simply renders the same `payments.listWithBill` feed the web uses.
 */
export default function Approvals() {
  const { user } = useCurrentUser();
  const isAdmin = user?.role === "tenant_admin" || user?.role === "platform_admin";
  const insets = useSafeAreaInsets();
  const { t } = useTheme();
  const payments = useQuery(api.payments.listWithBill, isAdmin ? { status: "pending" } : "skip");
  const approve = useMutation(api.payments.approve);
  const reject = useMutation(api.payments.reject);
  const approveMany = useMutation(api.payments.approveMany);

  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [collectorFilter, setCollectorFilter] = useState("all");
  const [approvingAll, setApprovingAll] = useState(false);

  if (!isAdmin) return <Redirect href={homeRouteForRole(user?.role)} />;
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

  /**
   * Approve everything the admin is currently looking at — "All collectors"
   * approves the whole inbox; a collector chip approves only that collector's
   * rows. Uses payments.approveMany (admin-only, tenant-guarded, capped at
   * 500 per call — chunked here for larger inboxes). Same per-bill due checks
   * as isolated approval; rows that would over-cover the bill are rejected
   * by the server and reported in the summary.
   */
  const confirmApproveAll = () => {
    const ids = visible.map((p) => p._id);
    if (ids.length === 0) return;
    const scope = collectorFilter === "all" ? "" : ` by ${collectorFilter}`;
    Alert.alert("Approve all", `Approve all ${ids.length} pending collection${ids.length === 1 ? "" : "s"}${scope}?`, [
      { text: "Cancel", style: "cancel" },
      { text: "Approve", onPress: () => void approveAll(ids) },
    ]);
  };

  const approveAll = async (ids: string[]) => {
    setApprovingAll(true);
    setError(null);
    try {
      let approved = 0;
      let rejected = 0;
      for (let i = 0; i < ids.length; i += 500) {
        const res = await approveMany({ ids: ids.slice(i, i + 500) as never });
        approved += res.approved;
        rejected += res.rejected;
      }
      Alert.alert(
        "Done",
        `${approved} approved${rejected ? ` · ${rejected} rejected (exceed the remaining due)` : ""}.`,
      );
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setApprovingAll(false);
    }
  };

  // Approvals reviews field collections: only rows recorded by an actual
  // Collector role appear here. Collections entered by admins stay visible
  // in the web Collections screen; they are not this screen's concern.
  const collectorRows = (payments ?? []).filter((p) => p.collectorRole === "collector");
  const totals = totalsByCurrency(collectorRows);
  const collectors = [...new Set(collectorRows.map((p) => p.collectorName).filter(Boolean))] as string[];
  const visible = collectorRows.filter((p) => collectorFilter === "all" || p.collectorName === collectorFilter);
  const visibleTotals = totalsByCurrency(visible);

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <FlatList
        data={visible}
        keyExtractor={(p) => p._id}
        contentContainerStyle={{ padding: 16, paddingTop: 16 + insets.top, gap: 10, paddingBottom: 120 }}
        ListHeaderComponent={
          <>
          <ScreenHeader title="Approvals" subtitle={
              collectorRows.length > 0
                ? `${collectorRows.length} pending · ${formatTotals(totals)}`
                : "Collections recorded by your team appear here."
            } />
          {collectors.length > 1 && <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.collectorFilters}>
            <CollectorFilter label="All collectors" active={collectorFilter === "all"} onPress={() => setCollectorFilter("all")} />
            {collectors.map((collector) => <CollectorFilter key={collector} label={collector} active={collectorFilter === collector} onPress={() => setCollectorFilter(collector)} />)}
          </ScrollView>}
          {visible.length > 0 && (
            <View style={s.approveAllWrap}>
              <Button
                title={`Approve all (${visible.length} · ${formatTotals(visibleTotals)})`}
                icon="checkmark-done-outline"
                loading={approvingAll}
                disabled={approvingAll}
                onPress={confirmApproveAll}
              />
            </View>
          )}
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
  approveAllWrap: { marginBottom: 14 },

  cardTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: 10 },
  amount: { fontSize: 24, fontWeight: "800" },
  meta: { fontSize: typeScale.sm },
  note: { fontSize: typeScale.sm, fontStyle: "italic", marginTop: 2 },
  actions: { flexDirection: "row", gap: 10, justifyContent: "flex-end", marginTop: 4 },
});
