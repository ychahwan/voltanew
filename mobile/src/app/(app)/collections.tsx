import { useEffect, useMemo, useState } from "react";
import { Alert, FlatList, Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { useMutation, usePaginatedQuery, useQuery } from "convex/react";
import { Ionicons } from "@expo/vector-icons";
import { Button, Card, Chip, Empty, ErrorText, Loading, ScreenHeader, SectionTitle, statusTone, TextField } from "@/components/ui";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { api, type Id } from "@/lib/api";
import { convex } from "@/lib/convex";
import { typeScale, radius } from "@/lib/theme";
import { useTheme } from "@/lib/useTheme";
import { formatMoney, monthLabel, parseAmountToCents } from "@/lib/money";
import { friendlyError } from "@/lib/errors";
import { paymentReceiptHtml, printReceiptsHtml } from "@/lib/receipt";

const PAGE_SIZE = 25;

/**
 * Collector workflow: pick a billing period → see open/partial bills →
 * record a cash collection. Bills are loaded progressively (25 at a time)
 * and are filtered server-side to the zones assigned to the signed-in
 * collector (staff without zone assignments see the whole tenant). A search
 * field narrows the worklist by client name, family, phone, or code.
 * Payments are created as `pending` and reviewed by an admin
 * (server-enforced) — the collector never handles approval.
 */
export default function Collections() {
  const insets = useSafeAreaInsets();
  const { t } = useTheme();
  const periodResult = useQuery(api.bills.listPeriods, {});
  const [periodIdx, setPeriodIdx] = useState(0);
  const [manualPeriod, setManualPeriod] = useState(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() + 1 };
  });
  const periods = periodResult?.available ? periodResult.periods : [];
  const period = periodResult?.available === false ? manualPeriod : periods[periodIdx];

  const shiftManualPeriod = (delta: number) => {
    setManualPeriod((current) => {
      const next = new Date(current.year, current.month - 1 + delta, 1);
      return { year: next.getFullYear(), month: next.getMonth() + 1 };
    });
  };

  // Search-as-you-type, debounced so each keystroke doesn't refetch a page.
  const [search, setSearch] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setSearchQuery(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);

  const bills = usePaginatedQuery(
    api.bills.listCollect,
    period ? { year: period.year, month: period.month, q: searchQuery || undefined } : "skip",
    { initialNumItems: PAGE_SIZE },
  );
  // convex-react flattens paginated queries: `results` IS the row array
  // (chunks of `page` concatenated), NOT an object with page/zones/total.
  // Zone scope and the matched count come from the separate collectScope
  // query (same server-side zone/search filters as listCollect).
  const billRows = useMemo(
    () =>
      (bills.results ?? []).filter((b) => b.status === "open" || b.status === "partial"),
    [bills.results],
  );
  const scope = useQuery(
    api.bills.collectScope,
    period ? { year: period.year, month: period.month, q: searchQuery || undefined } : "skip",
  );

  const record = useMutation(api.payments.record);

  const [collecting, setCollecting] = useState<string | null>(null); // bill id
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [printAfterCollect, setPrintAfterCollect] = useState(true);
  const [error, setError] = useState<string | null>(null);

  if (periodResult === undefined || (period && bills.status === "LoadingFirstPage")) {
    return <Loading label="Loading billing periods…" />;
  }

  const openCollect = (billId: string, dueCents: number) => {
    setCollecting(billId);
    // Prefill must never exceed the bill's remaining due:
    // - whole amounts (always true for LBP) → plain number, matching the
    //   whole-LBP display convention in money.ts
    // - partial cents → the exact value with 2 decimals; a toFixed(0) round
    //   could round UP past the due check and fail the prefill instantly.
    const whole = Math.floor(dueCents / 100);
    const frac = dueCents % 100;
    setAmount(frac === 0 ? String(whole) : (dueCents / 100).toFixed(2));
    setNote("");
    setError(null);
  };

  const submitCollect = async () => {
    if (!collecting || !period) return;
    const bill = billRows.find((b) => b._id === collecting);
    if (!bill) return;
    const cents = parseAmountToCents(amount);
    if (cents === null) {
      setError("Enter a valid amount, e.g. 12.50");
      return;
    }
    const due = bill.dueAmount;
    if (cents > due) {
      setError(`Amount exceeds remaining due (${formatMoney(due, bill.currency)})`);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await record({
        billId: bill._id,
        amount: cents,
        method: "cash",
        note: note.trim() || undefined,
      });
      // Optionally print the part-payment receipt — SAME paper format as the
      // web app's collect dialog (see lib/receipt.ts). Bill data (client,
      // tenant, approved-so-far) comes from listForPrint; the just-recorded
      // payment is pending, so its paidAmount is exactly "paid on previous
      // visits".
      if (printAfterCollect) {
        try {
          const rows = await convex.query(api.bills.listForPrint, {
            ids: [bill._id as Id<"bills">],
          });
          const data = rows?.[0];
          if (data) {
            await printReceiptsHtml(
              paymentReceiptHtml({ bill: data, amountReceived: cents, method: "Cash" }),
              "Payment receipt",
            );
          }
        } catch {
          // Printing is best-effort — the collection itself is already saved.
        }
      }
      setCollecting(null);
      Alert.alert(
        "Collection recorded",
        `${formatMoney(cents, bill.currency)} is pending admin approval.`,
      );
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setBusy(false);
    }
  };

  const collectingBill = collecting ? billRows.find((b) => b._id === collecting) ?? null : null;
  const collectingDue = collectingBill?.dueAmount ?? 0;
  const scopedZones = scope?.zones ?? [];
  const totalInScope =
    scope?.available && typeof scope.total === "number" ? scope.total : null;
  const worklistUnavailable = scope?.available === false || (
    scope?.available === true &&
    typeof scope.total === "number" &&
    scope.total > 0 &&
    bills.status === "Exhausted" &&
    billRows.length === 0
  );

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <FlatList
        data={billRows}
        keyExtractor={(b) => b._id}
        onEndReached={() => {
          if (bills.status === "CanLoadMore") bills.loadMore(PAGE_SIZE);
        }}
        onEndReachedThreshold={0.4}
        contentContainerStyle={{ padding: 16, paddingTop: 16 + insets.top, gap: 10, paddingBottom: 120 }}
        ListHeaderComponent={
          <View style={{ gap: 12, marginBottom: 6 }}>
            <ScreenHeader title="Collect" />
            {/* Search by client name or phone */}
            <TextField
              label="Search"
              placeholder="Client name, family, or phone…"
              value={search}
              onChangeText={setSearch}
              autoCorrect={false}
              autoCapitalize="none"
              clearButtonMode="while-editing"
            />
            {/* Period switcher */}
            {periodResult.available === false ? (
              <View style={{ gap: 8, borderWidth: 1, borderColor: t.border, borderRadius: radius.md, padding: 12, backgroundColor: t.surface }}>
                <Text style={[s.muted, { color: t.textMuted }]}>
                  Billing history is too large to list every period. Browse a month directly.
                </Text>
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                  <Pressable accessibilityRole="button" accessibilityLabel="Previous month" onPress={() => shiftManualPeriod(-1)} style={[s.chip, { borderColor: t.border, backgroundColor: t.surfaceAlt }]}>
                    <Text style={{ color: t.text }}>‹</Text>
                  </Pressable>
                  <Text style={[s.chip, { color: t.onPrimary, backgroundColor: t.primary, borderColor: t.primary }]}>
                    {monthLabel(manualPeriod.year, manualPeriod.month)}
                  </Text>
                  <Pressable accessibilityRole="button" accessibilityLabel="Next month" onPress={() => shiftManualPeriod(1)} style={[s.chip, { borderColor: t.border, backgroundColor: t.surfaceAlt }]}>
                    <Text style={{ color: t.text }}>›</Text>
                  </Pressable>
                </View>
              </View>
            ) : (
              <View style={s.chipWrap}>
                {periods.slice(0, 12).map((p, i) => (
                  <Text
                    key={`${p.year}-${p.month}`}
                    onPress={() => setPeriodIdx(i)}
                    style={[
                      s.chip,
                      { color: t.text, borderColor: t.border, backgroundColor: t.surfaceAlt },
                      i === periodIdx && { color: t.onPrimary, backgroundColor: t.primary, borderColor: t.primary },
                    ]}
                  >
                    {monthLabel(p.year, p.month)}
                  </Text>
                ))}
                {periods.length === 0 ? (
                  <Text style={[s.muted, { color: t.textMuted }]}>No billing periods yet — the office generates bills monthly.</Text>
                ) : null}
              </View>
            )}
            {scopedZones.length > 0 ? (
              <Text style={[s.zoneNote, { color: t.textMuted }]} numberOfLines={2}>
                Your zones: {scopedZones.join(" · ")}
              </Text>
            ) : null}
            <SectionTitle right={<Text style={[s.count, { color: t.textMuted }]}>
              {worklistUnavailable
                ? "Unavailable"
                : totalInScope === null
                  ? `${billRows.length} loaded`
                  : `${billRows.length} of ${totalInScope} open`}
            </Text>}>
              Open bills
            </SectionTitle>
          </View>
        }
        ListEmptyComponent={
          bills.status !== "LoadingFirstPage" ? (
            <Empty
              text={
                worklistUnavailable
                  ? "This collection list exceeds the safe data limit. Narrow the billing period or contact an administrator."
                  : (bills.status === "CanLoadMore" || bills.status === "LoadingMore")
                  ? "No matching open bills in the loaded portion. Load more to continue."
                  : searchQuery
                  ? `No open bills match “${searchQuery}”.`
                  : "No open bills in this period."
              }
            />
          ) : null
        }
        ListFooterComponent={
          bills.status === "LoadingMore" ? (
            <Text style={[s.footer, { color: t.textMuted }]}>Loading more…</Text>
          ) : bills.status === "CanLoadMore" ? (
            <Button title="Load more" small variant="outline" onPress={() => bills.loadMore(PAGE_SIZE)} />
          ) : bills.status === "Exhausted" && billRows.length > 0 ? (
            <Text style={[s.footer, { color: t.textMuted }]}>End of list ({billRows.length} shown).</Text>
          ) : null
        }
        renderItem={({ item: bill }) => {
          const due = bill.dueAmount;
          return (
            <Card>
              <View style={s.cardTop}>
                <View style={{ flexShrink: 1, gap: 2 }}>
                  <Text style={[s.billNumber, { color: t.text }]} numberOfLines={1}>
                    {bill.number ? `#${bill.number}` : "Bill"} · {monthLabel(bill.year, bill.month)}
                  </Text>
                  <Text style={[s.muted, { color: t.text }]} numberOfLines={1}>
                    {bill.client
                      ? `${bill.client.name}${bill.client.family ? ` ${bill.client.family}` : ""}`
                      : "Client unknown"}
                  </Text>
                  <Text style={[s.muted, { color: t.textMuted }]} numberOfLines={1}>
                    {bill.client?.code ? `${bill.client.code}` : ""}
                    {bill.client?.phone ? ` · ${bill.client.phone}` : ""}
                    {bill.zone ? ` · ${bill.zone}` : ""}
                  </Text>
                </View>
                <Chip label={bill.status} tone={statusTone(bill.status)} />
              </View>
              <View style={s.amountRow}>
                <Text style={[s.amount, { color: t.primary }]}>{formatMoney(due, bill.currency)}</Text>
                <Text style={[s.dueLabel, { color: t.textMuted }]}>due</Text>
              </View>
              {bill.pendingAmount > 0 ? (
                <Text style={[s.pendingNote, { color: t.warning }]}>
                  {formatMoney(bill.pendingAmount, bill.currency)} pending approval
                </Text>
              ) : null}
              <Button
                title="Record cash payment"
                small
                onPress={() => openCollect(bill._id, due)}
              />
            </Card>
          );
        }}
      />

      {/* Collect sheet */}
      <Modal visible={!!collecting} transparent animationType="slide" onRequestClose={() => setCollecting(null)}>
        <View style={[s.sheetBackdrop, { backgroundColor: t.modalBackdrop }]}>
          <View style={[s.sheet, { backgroundColor: t.surface, borderColor: t.border }]}>
            <Text style={[s.sheetTitle, { color: t.text }]}>Record cash payment</Text>
            {collectingBill ? (
              <Text style={[s.sheetSub, { color: t.textMuted }]}>
                {collectingBill.client
                  ? `${collectingBill.client.name}${collectingBill.client.family ? ` ${collectingBill.client.family}` : ""} · `
                  : ""}
                Bill {collectingBill.number ? `#${collectingBill.number}` : ""} · due{" "}
                {formatMoney(collectingDue, collectingBill.currency)}
              </Text>
            ) : null}
            <TextField
              label={`Amount (${collectingBill?.currency ?? "USD"})`}
              keyboardType="decimal-pad"
              value={amount}
              onChangeText={setAmount}
              autoFocus
            />
            <TextField
              label="Note (optional)"
              value={note}
              onChangeText={setNote}
              placeholder="e.g. collected at client shop"
              maxLength={140}
            />
            <Pressable
              style={s.printToggle}
              onPress={() => setPrintAfterCollect((v) => !v)}
              hitSlop={6}
            >
              <Ionicons
                name={printAfterCollect ? "checkbox" : "square-outline"}
                size={18}
                color={printAfterCollect ? t.primary : t.textMuted}
              />
              <Text style={[s.printToggleText, { color: t.textMuted }]}>Print part-payment receipt</Text>
            </Pressable>
            {error ? <ErrorText>{error}</ErrorText> : null}
            <View style={{ flexDirection: "row", gap: 10, marginTop: 6 }}>
              <Button title="Cancel" variant="outline" onPress={() => setCollecting(null)} disabled={busy} />
              <Button title="Record" onPress={() => void submitCollect()} loading={busy} disabled={busy} />
            </View>
            <Text style={[s.fine, { color: t.textMuted }]}>
              Payments need admin approval before the bill is marked paid.
            </Text>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const s = StyleSheet.create({
  count: { fontSize: typeScale.sm, fontWeight: "600" },
  chipWrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: {
    fontSize: typeScale.sm,
    fontWeight: "700",
    borderWidth: 1,
    borderRadius: radius.full,
    paddingHorizontal: 12,
    paddingVertical: 6,
    overflow: "hidden",
  },
  zoneNote: { fontSize: typeScale.xs, fontWeight: "600" },
  muted: { fontSize: typeScale.sm },
  cardTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: 10 },
  billNumber: { fontSize: typeScale.lg, fontWeight: "700" },
  amountRow: { flexDirection: "row", alignItems: "baseline", gap: 8 },
  amount: { fontSize: 26, fontWeight: "800" },
  dueLabel: { fontSize: typeScale.sm },
  pendingNote: { fontSize: typeScale.xs, fontWeight: "600" },
  footer: { fontSize: typeScale.sm, textAlign: "center", paddingVertical: 8 },
  sheetBackdrop: { flex: 1, justifyContent: "flex-end" },
  sheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 22,
    gap: 12,
    borderWidth: 1,
  },
  sheetTitle: { fontSize: typeScale.xl, fontWeight: "800" },
  sheetSub: { fontSize: typeScale.sm, marginTop: -6 },
  printToggle: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: -2 },
  printToggleText: { fontSize: typeScale.sm, fontWeight: "600" },
  fine: { fontSize: typeScale.xs, textAlign: "center" },
});
