import { useState } from "react";
import { Alert, FlatList, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useMutation, usePaginatedQuery } from "convex/react";
import { Redirect } from "expo-router";
import { Button, Card, Chip, Empty, ErrorText, Loading, ScreenHeader } from "@/components/ui";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { api, type Id } from "@/lib/api";
import { typeScale } from "@/lib/theme";
import { useTheme } from "@/lib/useTheme";
import { formatMoney, formatTotals, timeAgo, totalsByCurrency } from "@/lib/money";
import { friendlyError } from "@/lib/errors";
import { useCurrentUser } from "@/lib/useCurrentUser";
import { homeRouteForRole } from "@/lib/roles";

const PAGE_SIZE = 50;

/**
 * Admin approvals inbox — pending collections with approve/reject.
 * Server-side `payments.approve/reject` re-check the caller's role; this
 * screen renders a cursor-paginated, tenant-scoped pending-collection feed.
 */
export default function Approvals() {
  const { user } = useCurrentUser();
  const isAdmin = user?.role === "tenant_admin" || user?.role === "platform_admin";
  const insets = useSafeAreaInsets();
  const { t } = useTheme();
  const paymentPage = usePaginatedQuery(
    api.payments.listWithBillPage,
    isAdmin ? { status: "pending" } : "skip",
    { initialNumItems: PAGE_SIZE },
  );
  const payments = paymentPage.results;
  const approve = useMutation(api.payments.approve);
  const reject = useMutation(api.payments.reject);
  const approveMany = useMutation(api.payments.approveMany);

  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<{ id: string | "approve-all"; message: string } | null>(null);
  const [collectorFilter, setCollectorFilter] = useState("all");
  const [approvingAll, setApprovingAll] = useState(false);

  if (!isAdmin) return <Redirect href={homeRouteForRole(user?.role)} />;
  if (paymentPage.status === "LoadingFirstPage") return <Loading label="Loading pending collections…" />;

  const act = async (id: Id<"payments">, action: "approve" | "reject") => {
    setBusyId(id);
    setError(null);
    try {
      if (action === "approve") {
        await approve({ id });
      } else {
        await reject({ id });
      }
    } catch (err) {
      // Tie the message to the row so it stays visible AFTER the busy
      // spinner clears — a transient `busyId === id` gate would hide it.
      setError({ id, message: friendlyError(err) });
    } finally {
      setBusyId(null);
    }
  };

  const confirmReject = (id: Id<"payments">) => {
    Alert.alert("Reject collection", "The collector will see this payment was rejected.", [
      { text: "Cancel", style: "cancel" },
      { text: "Reject", style: "destructive", onPress: () => void act(id, "reject") },
    ]);
  };

  /** Approve only the currently loaded rows in the selected collector scope. */
  const confirmApproveLoaded = () => {
    const ids = visible.map((p) => p._id);
    if (ids.length === 0) return;
    const scope = collectorFilter === "all" ? " on this screen" : ` by ${collectorFilter} on this screen`;
    Alert.alert("Approve loaded", `Approve these ${ids.length} loaded pending collection${ids.length === 1 ? "" : "s"}${scope}?`, [
      { text: "Cancel", style: "cancel" },
      { text: "Approve", onPress: () => void approveLoaded(ids) },
    ]);
  };

  const approveLoaded = async (ids: Id<"payments">[]) => {
    setApprovingAll(true);
    setError(null);
    try {
      let approved = 0;
      let rejected = 0;
      for (let i = 0; i < ids.length; i += 500) {
        const res = await approveMany({ ids: ids.slice(i, i + 500) });
        approved += res.approved;
        rejected += res.rejected;
      }
      Alert.alert(
      "Done",
        `${approved} approved${rejected ? ` · ${rejected} rejected (exceed the remaining due)` : ""}.`,
      );
    } catch (err) {
      setError({ id: "approve-all", message: friendlyError(err) });
    } finally {
      setApprovingAll(false);
    }
  };

  // Approvals reviews field collections: only rows recorded by an actual
  // Collector role appear here. Collections entered by admins stay visible
  // in the web Collections screen; they are not this screen's concern.
  const collectorRows = payments.filter((p) => p.collectorRole === "collector");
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
              ? `${collectorRows.length}${paymentPage.status !== "Exhausted" ? " loaded" : ""} pending · ${formatTotals(totals)}`
                : "Collections recorded by your team appear here."
            } />
          {collectors.length > 1 && <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.collectorFilters}>
            <CollectorFilter label="All collectors" active={collectorFilter === "all"} onPress={() => setCollectorFilter("all")} />
            {collectors.map((collector) => <CollectorFilter key={collector} label={collector} active={collectorFilter === collector} onPress={() => setCollectorFilter(collector)} />)}
          </ScrollView>}
          {visible.length > 0 && (
            <View style={s.approveAllWrap}>
              <Button
                title={`Approve loaded (${visible.length} · ${formatTotals(visibleTotals)})`}
                icon="checkmark-done-outline"
                loading={approvingAll}
                disabled={approvingAll}
                onPress={confirmApproveLoaded}
              />
            </View>
          )}
          {error?.id === "approve-all" ? (
            <ErrorText>{error.message}</ErrorText>
          ) : null}
          </>
        }
        ListEmptyComponent={<Empty text={paymentPage.status !== "Exhausted" ? "No collector collections among loaded records." : "Nothing pending. All caught up. ✅"} />}
        ListFooterComponent={paymentPage.status === "CanLoadMore" || paymentPage.status === "LoadingMore" ? (
          <View style={s.loadMore}>
            <Text style={[s.meta, { color: t.textMuted }]}>Search and approve actions cover loaded records. Load more to include older pending collections.</Text>
            <Button
              title={paymentPage.status === "LoadingMore" ? "Loading…" : "Load more"}
              variant="outline"
              disabled={paymentPage.status === "LoadingMore"}
              onPress={() => paymentPage.loadMore(PAGE_SIZE)}
            />
          </View>
        ) : null}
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
            {error?.id === p._id ? <ErrorText>{error.message}</ErrorText> : null}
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
  loadMore: { gap: 10, paddingVertical: 16 },

  cardTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: 10 },
  amount: { fontSize: 24, fontWeight: "800" },
  meta: { fontSize: typeScale.sm },
  note: { fontSize: typeScale.sm, fontStyle: "italic", marginTop: 2 },
  actions: { flexDirection: "row", gap: 10, justifyContent: "flex-end", marginTop: 4 },
});
