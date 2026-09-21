import { useMemo, useState } from "react";
import { Alert, FlatList, Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { useMutation, useQuery } from "convex/react";
import { Ionicons } from "@expo/vector-icons";
import { Button, Card, Chip, Empty, ErrorText, Loading, ScreenHeader, SectionTitle, statusTone, TextField } from "@/components/ui";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { api, type Id } from "@/lib/api";
import { convex } from "@/lib/convex";
import { typeScale, radius } from "@/lib/theme";
import { useTheme } from "@/lib/useTheme";
import { formatMoney, monthLabel, parseAmountToCents, timeAgo } from "@/lib/money";
import { friendlyError } from "@/lib/errors";
import { paymentReceiptHtml, printReceiptsHtml } from "@/lib/receipt";

/**
 * Collector workflow: pick a billing period → see open/partial bills →
 * record a cash collection. Payments are created as `pending` and reviewed
 * by an admin (server-enforced) — the collector never handles approval.
 */
export default function Collections() {
  const insets = useSafeAreaInsets();
  const { t } = useTheme();
  const periods = useQuery(api.bills.listPeriods, {});
  const [periodIdx, setPeriodIdx] = useState(0);
  const period = periods?.[periodIdx];

  const bills = useQuery(
    api.bills.list,
    period ? { year: period.year, month: period.month } : "skip",
  );

  const record = useMutation(api.payments.record);

  const [collecting, setCollecting] = useState<string | null>(null); // bill id
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [printAfterCollect, setPrintAfterCollect] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const collectable = useMemo(
    () => (bills ?? []).filter((b) => b.status === "open" || b.status === "partial"),
    [bills],
  );

  if (periods === undefined || (period && bills === undefined)) {
    return <Loading label="Loading billing periods…" />;
  }

  const openCollect = (billId: string, dueCents: number, currency: string) => {
    setCollecting(billId);
    setAmount((dueCents / 100).toFixed(currency === "LBP" ? 0 : 2));
    setNote("");
    setError(null);
  };

  const submitCollect = async () => {
    if (!collecting || !period) return;
    const bill = bills?.find((b) => b._id === collecting);
    if (!bill) return;
    const cents = parseAmountToCents(amount);
    if (cents === null) {
      setError("Enter a valid amount, e.g. 12.50");
      return;
    }
    const due = bill.total - bill.paidAmount - bill.pendingAmount;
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

  const collectingBill = collecting ? bills?.find((b) => b._id === collecting) : null;
  const collectingDue =
    collectingBill && collectingBill.total - collectingBill.paidAmount - collectingBill.pendingAmount;

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <FlatList
        data={collectable}
        keyExtractor={(b) => b._id}
        contentContainerStyle={{ padding: 16, paddingTop: 16 + insets.top, gap: 10, paddingBottom: 120 }}
        ListHeaderComponent={
          <View style={{ gap: 12, marginBottom: 6 }}>
            <ScreenHeader title="Collect" />
            {/* Period switcher */}
            <View style={s.chipWrap}>
              {(periods ?? []).slice(0, 12).map((p, i) => (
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
              {(periods ?? []).length === 0 ? (
                <Text style={[s.muted, { color: t.textMuted }]}>No billing periods yet — the office generates bills monthly.</Text>
              ) : null}
            </View>
            <SectionTitle right={<Text style={[s.count, { color: t.textMuted }]}>{collectable.length} open</Text>}>
              Open bills
            </SectionTitle>
          </View>
        }
        ListEmptyComponent={<Empty text="No open bills in this period." />}
        renderItem={({ item: bill }) => {
          const due = bill.total - bill.paidAmount - bill.pendingAmount;
          return (
            <Card>
              <View style={s.cardTop}>
                <View style={{ flexShrink: 1, gap: 2 }}>
                  <Text style={[s.billNumber, { color: t.text }]} numberOfLines={1}>
                    {bill.number ? `#${bill.number}` : "Bill"} · {monthLabel(bill.year, bill.month)}
                  </Text>
                  <Text style={[s.muted, { color: t.textMuted }]} numberOfLines={1}>
                    {bill.currency} · updated {timeAgo(bill.updatedAt)}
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
                onPress={() => openCollect(bill._id, due, bill.currency)}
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
                Bill {collectingBill.number ? `#${collectingBill.number}` : ""} · due{" "}
                {formatMoney(collectingDue ?? 0, collectingBill.currency)}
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
  muted: { fontSize: typeScale.sm },
  cardTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: 10 },
  billNumber: { fontSize: typeScale.lg, fontWeight: "700" },
  amountRow: { flexDirection: "row", alignItems: "baseline", gap: 8 },
  amount: { fontSize: 26, fontWeight: "800" },
  dueLabel: { fontSize: typeScale.sm },
  pendingNote: { fontSize: typeScale.xs, fontWeight: "600" },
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
