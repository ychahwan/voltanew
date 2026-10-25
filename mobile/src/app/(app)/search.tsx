import { useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { Ionicons } from "@expo/vector-icons";
import {
  Button,
  Card,
  Chip,
  Empty,
  ErrorText,
  Screen,
  ScreenHeader,
  statusTone,
} from "@/components/ui";
import { api, type Id } from "@/lib/api";
import { convex } from "@/lib/convex";
import { typeScale, radius } from "@/lib/theme";
import { useTheme } from "@/lib/useTheme";
import { formatBillBalance, formatMoney, monthLabel, parseAmountToCents } from "@/lib/money";
import { useCurrentUser } from "@/lib/useCurrentUser";
import { friendlyError } from "@/lib/errors";
import { receiptHtml, paymentReceiptHtml, printReceiptsHtml } from "@/lib/receipt";

type SearchClient = FunctionReturnType<typeof api.clients.quickSearch>["results"][number];

/**
 * Client search — a "Google search" for people and their bills.
 * Available to collectors + tenant/platform admin (staff). Type a name,
 * family name, phone or client code; tap a result to see their bill
 * history with balances. Collectors record payments; admins can approve
 * pending collections on the spot ("mark as paid").
 */
export default function ClientSearch() {
  const { user } = useCurrentUser();
  const { t } = useTheme();
  const [q, setQ] = useState("");
  const [selectedClient, setSelectedClient] = useState<SearchClient | null>(null);
  const selectedId = selectedClient?._id ?? null;
  const [payModal, setPayModal] = useState<{
    billId: Id<"bills">;
    label: string;
    due: number;
    currency: string;
  } | null>(null);
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [printingId, setPrintingId] = useState<string | null>(null);
  const [printAfterCollect, setPrintAfterCollect] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const isCollector = user?.role === "collector";
  const isAdmin =
    user?.role === "tenant_admin" || user?.role === "platform_admin";

  const search = useQuery(api.clients.quickSearch, { q });
  const results = search?.results;
  const bills = useQuery(
    api.bills.listForClientWithState,
    selectedId ? { clientId: selectedId } : "skip",
  );

  const recordPayment = useMutation(api.payments.record);
  const approvePayment = useMutation(api.payments.approve);

  const canSubmitPay = (() => {
    if (!payModal || busy) return false;
    // Strict: "12", "12.5", "12.50", "1,250.75" — rejects "1e3", "12.345", "-5".
    return parseAmountToCents(amount) !== null;
  })();

  const billHistoryAvailable = bills?.available === true;
  const openBillCount = (billHistoryAvailable ? bills.bills : []).filter(
    (b) => b.status === "open" || b.status === "partial",
  ).length;
  const hasOutstanding = billHistoryAvailable && bills.bills.some((bill) => bill.dueAmount > 0);
  const outstandingBalance = billHistoryAvailable ? formatBillBalance(bills.bills) : "Unavailable";

  const submitPayment = async () => {
    if (!payModal) return;
    const cents = parseAmountToCents(amount);
    if (cents === null) {
      setError("Enter a valid amount, e.g. 12.50");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await recordPayment({
        billId: payModal.billId,
        amount: cents,
        method: "cash",
      });
      // Optionally print the part-payment receipt — SAME paper format as the
      // web app's collect dialog. Bill data (client/tenant/approved-so-far)
      // comes from listForPrint; the just-recorded payment is pending, so its
      // paidAmount is exactly "paid on previous visits".
      if (printAfterCollect) {
        try {
          const rows = await convex.query(api.bills.listForPrint, {
            ids: [payModal.billId],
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
      setPayModal(null);
      setAmount("");
      Alert.alert(
        "Collection recorded",
        isAdmin
          ? "Pending payment created. Approve it below to mark the bill paid."
          : "Pending admin approval.",
      );
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setBusy(false);
    }
  };

  /**
   * Print a bill receipt with the SAME paper format as the web app's
   * "Print bill" (identical HTML/CSS — see lib/receipt.ts). Opens the
   * Android print dialog: physical printer or Save as PDF.
   */
  const printBill = async (billId: Id<"bills">) => {
    setPrintingId(billId);
    setError(null);
    try {
      const rows = await convex.query(api.bills.listForPrint, {
        ids: [billId],
      });
      const data = rows?.[0];
      if (!data) {
        setError("Bill could not be loaded for printing.");
        return;
      }
      await printReceiptsHtml(receiptHtml(data), "Bill receipt");
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setPrintingId(null);
    }
  };

  const approveNow = async (paymentId: Id<"payments">) => {
    setBusy(true);
    setError(null);
    try {
      await approvePayment({ id: paymentId });
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <ScreenHeader title="Find a client" subtitle="Search by name or family, or by phone/code prefix" />
      <View style={[s.searchWrap, { backgroundColor: t.surface, borderColor: t.border }]}>
        <Ionicons name="search" size={18} color={t.textMuted} />
        <TextInput
          value={q}
          onChangeText={(v) => {
            setQ(v);
            if (v.length < 2) setSelectedClient(null);
          }}
          placeholder="Name, family, phone or code…"
          placeholderTextColor={t.textMuted}
          style={[s.searchInput, { color: t.text }]}
          autoFocus
          autoCorrect={false}
          autoCapitalize="none"
          returnKeyType="search"
        />
        {q ? (
          <Pressable hitSlop={8} onPress={() => { setQ(""); setSelectedClient(null); }}>
            <Ionicons name="close-circle" size={18} color={t.textMuted} />
          </Pressable>
        ) : null}
      </View>

      {!selectedClient ? (
        <View style={{ gap: 8 }}>
          {q.trim().length < 2 ? (
            <Empty
              icon="people-outline"
              text="Type at least 2 characters — try a phone number, “Ali Hassan” or CL-0001."
            />
          ) : results === undefined ? (
            <ActivityIndicator color={t.auroraA} style={{ marginTop: 24 }} />
          ) : search?.available === false ? (
            <Empty icon="alert-circle-outline" text="Search is temporarily unavailable. Refine the search and try again." />
          ) : results.length === 0 ? (
            <Empty icon="search-outline" text={`No clients match “${q}”.`} />
          ) : (
            results.map((c) => (
              <Card key={c._id} onPress={() => setSelectedClient(c)}>
                <View style={s.resultRow}>
                  <View style={[s.resultAvatar, { backgroundColor: t.violetSoft }]}>
                    <Text style={[s.resultAvatarText, { color: t.violet }]}>
                      {(c.name[0] ?? "?").toUpperCase()}
                      {(c.family?.[0] ?? "").toUpperCase()}
                    </Text>
                  </View>
                  <View style={{ flex: 1, gap: 1 }}>
                    <Text style={[s.resultName, { color: t.text }]} numberOfLines={1}>
                      {c.name} {c.family ?? ""}
                    </Text>
                    <Text style={[s.resultSub, { color: t.textMuted }]} numberOfLines={1}>
                      {[c.code, c.phone].filter(Boolean).join(" · ")}
                    </Text>
                  </View>
                  {c.balanceByCurrency === null ? (
                    <Chip label="balance unavailable" tone="neutral" icon="help-circle" />
                  ) : c.balanceByCurrency.length > 0 ? (
                    <Chip
                      label={c.balanceByCurrency.map(({ amount, currency }) => formatMoney(amount, currency)).join(" · ")}
                      tone="warning"
                      icon="alert-circle"
                    />
                  ) : (
                    <Chip label="settled" tone="success" icon="checkmark-circle" />
                  )}
                </View>
              </Card>
            ))
          )}
        </View>
      ) : (
        <View style={{ gap: 10 }}>
          {/* Client header */}
          <Card>
            <View style={s.resultRow}>
              <View style={[s.resultAvatar, { backgroundColor: t.violetSoft }]}>
                <Text style={[s.resultAvatarText, { color: t.violet }]}>
                  {(selectedClient.name[0] ?? "?").toUpperCase()}
                </Text>
              </View>
              <View style={{ flex: 1, gap: 1 }}>
                <Text style={[s.resultName, { color: t.text }]} numberOfLines={1}>
                  {`${selectedClient.name} ${selectedClient.family ?? ""}`}
                </Text>
                <Text style={[s.resultSub, { color: t.textMuted }]} numberOfLines={1}>
                  {[selectedClient.code, selectedClient.phone].filter(Boolean).join(" · ")}
                </Text>
              </View>
              <Pressable onPress={() => setSelectedClient(null)} hitSlop={8}>
                <Ionicons name="close" size={20} color={t.textMuted} />
              </Pressable>
            </View>
            <View style={[s.balanceRow, { borderTopColor: t.border }]}>
              <View>
                <Text style={[s.balanceLabel, { color: t.textMuted }]}>Outstanding</Text>
                <Text style={[s.balanceValue, { color: t.text }, hasOutstanding && { color: t.warning }]}>
                  {outstandingBalance}
                </Text>
              </View>
              <Chip
                label={billHistoryAvailable ? `${openBillCount} open bill${openBillCount === 1 ? "" : "s"}` : "Bill summary unavailable"}
                tone={!billHistoryAvailable ? "neutral" : openBillCount > 0 ? "info" : "success"}
              />
            </View>
          </Card>

          {bills === undefined ? (
            <ActivityIndicator color={t.auroraA} style={{ marginTop: 12 }} />
          ) : !bills.available ? (
            <Empty
              icon="server-outline"
              text="This client has too many bills to display here."
            />
          ) : bills.bills.length === 0 ? (
            <Empty icon="receipt-outline" text="No bills for this client yet." />
          ) : (
            bills.bills.map((b) => {
              const pendingOnBill = b.pendingAmount > 0;
              return (
                <Card key={b._id}>
                  <View style={s.billHead}>
                    <View style={{ gap: 2 }}>
                      <Text style={[s.billTitle, { color: t.text }]}>
                        Bill #{b.number ?? "—"} · {monthLabel(b.year, b.month)}
                      </Text>
                      <Text style={[s.billSub, { color: t.textMuted }]}>
                        Total {formatMoney(b.total, b.currency)}
                        {b.paidAmount > 0
                          ? ` · paid ${formatMoney(b.paidAmount, b.currency)}`
                          : ""}
                        {pendingOnBill
                          ? ` · ${formatMoney(b.pendingAmount, b.currency)} pending`
                          : ""}
                      </Text>
                    </View>
                    <Chip label={b.status} tone={statusTone(b.status)} />
                  </View>

                  {(isCollector || isAdmin) && b.status !== "void" ? (
                    <View style={s.billActions}>
                      {b.dueAmount > 0 ? (
                        <Button
                          title={`Record payment · ${formatMoney(b.dueAmount, b.currency)}`}
                          small
                          icon="cash-outline"
                          style={{ flex: 1 }}
                          onPress={() => {
                            setPayModal({
                              billId: b._id,
                              label: `Bill #${b.number ?? "—"} · due ${formatMoney(b.dueAmount, b.currency)}`,
                              due: b.dueAmount,
                              currency: b.currency,
                            });
                            setAmount((b.dueAmount / 100).toFixed(b.currency === "LBP" ? 0 : 2));
                            setError(null);
                          }}
                        />
                      ) : null}
                      <Button
                        title="Print bill"
                        variant="outline"
                        small
                        icon="print-outline"
                        style={{ flex: 1 }}
                        loading={printingId === b._id}
                        onPress={() => void printBill(b._id)}
                      />
                    </View>
                  ) : null}

                  {/* Admin shortcut: approve this bill's pending payments now */}
                  {isAdmin && pendingOnBill ? (
                    <AdminApproveRow
                      billId={b._id}
                      onApprove={approveNow}
                      busy={busy}
                    />
                  ) : null}
                </Card>
              );
            })
          )}
        </View>
      )}

      {error && payModal ? <ErrorText>{error}</ErrorText> : null}

      {/* Record-payment modal */}
      <Modal
        visible={payModal !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setPayModal(null)}
      >
          <Pressable style={s.modalBackdropHit} onPress={() => setPayModal(null)}>
          <Pressable style={[s.modalSheet, { backgroundColor: t.surface, borderColor: t.border }]} onPress={() => {}}>
            {payModal ? (
              <>
                <Text style={[s.modalTitle, { color: t.text }]}>Record cash payment</Text>
                <Text style={[s.modalSub, { color: t.textMuted }]}>{payModal.label}</Text>
                <View style={[s.amountWrap, { borderColor: t.border, backgroundColor: t.surfaceAlt }]}>
                  <Text style={[s.amountPrefix, { color: t.auroraA }]}>{payModal.currency === "LBP" ? "£" : "$"}</Text>
                  <TextInput
                    value={amount}
                    onChangeText={setAmount}
                    keyboardType="decimal-pad"
                    style={[s.amountInput, { color: t.text }]}
                    selectTextOnFocus
                  />
                </View>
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
                <View style={{ flexDirection: "row", gap: 10, marginTop: 4 }}>
                  <Button
                    title="Cancel"
                    variant="outline"
                    onPress={() => setPayModal(null)}
                    style={{ flex: 1 }}
                  />
                  <Button
                    title="Record"
                    onPress={() => void submitPayment()}
                    loading={busy}
                    disabled={!canSubmitPay}
                    style={{ flex: 1 }}
                  />
                </View>
                <Text style={[s.modalFine, { color: t.textMuted }]}>
                  Payments need approval before the bill is marked paid.
                </Text>
              </>
            ) : null}
          </Pressable>
        </Pressable>
      </Modal>
    </Screen>
  );
}

/** Admin: list + instantly approve the pending payments on one bill. */
function AdminApproveRow({
  billId,
  onApprove,
  busy,
}: {
  billId: Id<"bills">;
  onApprove: (id: Id<"payments">) => void;
  busy: boolean;
}) {
  const pending = useQuery(api.payments.pendingForBill, { billId });
  const { t } = useTheme();
  if (pending === undefined) {
    return <ActivityIndicator color={t.auroraA} />;
  }
  if (!pending.available) {
    return <Text style={[s.approveText, { color: t.textMuted }]}>Pending collections are unavailable for this bill.</Text>;
  }
  const rows = pending.payments;
  if (rows.length === 0) return null;
  return (
    <View style={{ gap: 6 }}>
      {rows.map((p) => (
        <View key={p._id} style={[s.approveRow, { backgroundColor: t.primarySoft }]}>
          <Text style={[s.approveText, { color: t.text }]} numberOfLines={1}>
            {formatMoney(p.amount, p.currency)} · pending collection
          </Text>
          <Button
            title="Approve"
            small
            icon="checkmark"
            onPress={() => onApprove(p._id)}
            disabled={busy}
          />
        </View>
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  searchWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderWidth: 1,
    borderRadius: radius.full,
    paddingHorizontal: 16,
    paddingVertical: 12,
    marginBottom: 12,
  },
  searchInput: { flex: 1, fontSize: typeScale.md },
  resultRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  resultAvatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  resultAvatarText: { fontWeight: "800", fontSize: 14 },
  resultName: { fontSize: typeScale.md, fontWeight: "700" },
  resultSub: { fontSize: typeScale.xs },
  balanceRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
  },
  balanceLabel: { fontSize: typeScale.xs, fontWeight: "700", textTransform: "uppercase" },
  balanceValue: { fontSize: typeScale.xl, fontWeight: "800" },
  billHead: { flexDirection: "row", justifyContent: "space-between", gap: 10 },
  billTitle: { fontSize: typeScale.sm, fontWeight: "700" },
  billSub: { fontSize: typeScale.xs },
  billActions: { flexDirection: "row", gap: 10, marginTop: 4 },
  approveRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    borderRadius: radius.sm,
    padding: 8,
  },
  approveText: { fontSize: typeScale.sm, flex: 1 },
  modalBackdropHit: { flex: 1, justifyContent: "center" },
  modalSheet: {
    borderRadius: radius.lg,
    borderWidth: 1,
    padding: 18,
    gap: 10,
  },
  modalTitle: { fontSize: typeScale.lg, fontWeight: "800" },
  modalSub: { fontSize: typeScale.sm },
  amountWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: 14,
  },
  amountPrefix: { fontSize: typeScale.xl, fontWeight: "800" },
  amountInput: { flex: 1, fontSize: typeScale.xl, fontWeight: "800", paddingVertical: 12 },
  modalFine: { fontSize: typeScale.xs, textAlign: "center", lineHeight: 15 },
  printToggle: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 2 },
  printToggleText: { fontSize: typeScale.sm, fontWeight: "600" },
});
