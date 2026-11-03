import { useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { api, type Id } from "@/lib/api";
import { convex } from "@/lib/convex";
import { formatBillBalance, formatMoney, monthLabel, parseAmountToCents } from "@/lib/money";
import { useCurrentUser } from "@/lib/useCurrentUser";
import { friendlyError } from "@/lib/errors";
import { collectableBillAmount } from "@/lib/collectionAmount";
import { receiptHtml, paymentReceiptHtml, printReceiptsHtml } from "@/lib/receipt";
import { ScreenHeader } from "@/ui/ScreenHeader";
import { Button } from "@/ui/Button";
import { Chip } from "@/ui/Chip";
import { PressableScale } from "@/ui/PressableScale";
import { useUiTheme, space, surface, type, withAlpha, type UiColors } from "@/ui/theme";

type SearchClient = FunctionReturnType<typeof api.clients.quickSearch>["results"][number];

/** Bill status → tone (colour always paired with the status text). */
function statusTone(status: string, color: UiColors): string {
  switch (status) {
    case "paid":
      return color.green;
    case "partial":
      return color.amber;
    case "void":
    case "cancelled":
      return color.textDim;
    default:
      return color.blue;
  }
}

function initials(...parts: (string | null | undefined)[]): string {
  const text = parts.filter(Boolean).join(" ").trim();
  if (!text) return "?";
  return (
    text
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => (part[0] ?? "").toUpperCase())
      .join("") || "?"
  );
}

/**
 * Client search — a "Google search" for people and their bills.
 * Available to collectors + tenant/platform admin (staff). Type a name,
 * family name, phone or client code; tap a result to see their bill
 * history with balances. Collectors record payments; admins can approve
 * pending collections on the spot ("mark as paid").
 */
export default function ClientSearch() {
  const { color, styles } = useUiTheme(createStyles);
  const { user } = useCurrentUser();
  const insets = useSafeAreaInsets();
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
   * "Print bill" (identical HTML/CSS — see lib/receipt.ts).
   * Opens the Android print dialog: physical printer or Save as PDF.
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
    <View style={{ flex: 1, backgroundColor: color.bg }}>
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingTop: space.lg + insets.top },
        ]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <ScreenHeader title="Find a client" caption="Search by name, family, phone or code" />

        <View style={styles.searchField}>
          <Ionicons name="search" size={18} color={color.textDim} />
          <TextInput
            value={q}
            onChangeText={(v) => {
              setQ(v);
              if (v.length < 2) setSelectedClient(null);
            }}
            placeholder="Name, family, phone or code…"
            placeholderTextColor={color.textDim}
            style={styles.searchInput}
            autoFocus
            autoCorrect={false}
            autoCapitalize="none"
            returnKeyType="search"
            accessibilityLabel="Search clients"
          />
          {q ? (
            <Pressable
              onPress={() => {
                setQ("");
                setSelectedClient(null);
              }}
              accessibilityRole="button"
              accessibilityLabel="Clear search"
              hitSlop={10}
              style={styles.iconBtn}
            >
              <Ionicons name="close-circle" size={18} color={color.textDim} />
            </Pressable>
          ) : null}
        </View>

        {!selectedClient ? (
          <View style={styles.list}>
            {q.trim().length < 2 ? (
              <SearchEmpty
                icon="people-outline"
                title="Who are you looking for?"
                body="Type at least 2 characters — try a phone number, “Ali Hassan” or CL-0001."
              />
            ) : results === undefined ? (
              <ActivityIndicator color={color.accent} style={styles.spinner} />
            ) : search?.available === false ? (
              <SearchEmpty
                icon="alert-circle-outline"
                title="Search unavailable"
                body="Search is temporarily unavailable. Refine the search and try again."
              />
            ) : results.length === 0 ? (
              <SearchEmpty
                icon="search-outline"
                title="No matches"
                body={`No clients match “${q}”.`}
              />
            ) : (
              results.map((c) => (
                <PressableScale
                  key={c._id}
                  onPress={() => setSelectedClient(c)}
                  accessibilityLabel={`Open ${c.name} ${c.family ?? ""}`}
                  style={styles.resultCard}
                >
                  <View style={styles.resultAvatar}>
                    <Text style={styles.resultAvatarText}>
                      {initials(c.name, c.family)}
                    </Text>
                  </View>
                  <View style={styles.resultText}>
                    <Text style={styles.resultName} numberOfLines={1}>
                      {c.name} {c.family ?? ""}
                    </Text>
                    <Text style={styles.meta} numberOfLines={1}>
                      {[c.code, c.phone].filter(Boolean).join(" · ")}
                    </Text>
                  </View>
                  {c.balanceByCurrency === null ? (
                    <Chip label="Balance unavailable" tone={color.textDim} icon="help-circle" />
                  ) : c.balanceByCurrency.length > 0 ? (
                    <Chip
                      label={c.balanceByCurrency
                        .map(({ amount, currency }) => formatMoney(amount, currency))
                        .join(" · ")}
                      tone={color.amber}
                      icon="alert-circle"
                    />
                  ) : (
                    <Chip label="Settled" tone={color.green} icon="checkmark-circle" />
                  )}
                  <Ionicons name="chevron-forward" size={16} color={color.textDim} />
                </PressableScale>
              ))
            )}
          </View>
        ) : (
          <View style={styles.list}>
            {/* Client header */}
            <View style={styles.card}>
              <View style={styles.cardHead}>
                <View style={styles.resultAvatar}>
                  <Text style={styles.resultAvatarText}>
                    {initials(selectedClient.name, selectedClient.family)}
                  </Text>
                </View>
                <View style={styles.resultText}>
                  <Text style={styles.clientName} numberOfLines={1}>
                    {`${selectedClient.name} ${selectedClient.family ?? ""}`.trim()}
                  </Text>
                  <Text style={styles.meta} numberOfLines={1}>
                    {[selectedClient.code, selectedClient.phone].filter(Boolean).join(" · ")}
                  </Text>
                </View>
                <Pressable
                  onPress={() => setSelectedClient(null)}
                  accessibilityRole="button"
                  accessibilityLabel="Close client"
                  hitSlop={10}
                  style={styles.iconBtn}
                >
                  <Ionicons name="close" size={20} color={color.textDim} />
                </Pressable>
              </View>

              <View style={styles.balanceRow}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.balanceLabel}>Outstanding</Text>
                  <Text
                    style={[
                      styles.balanceValue,
                      { color: hasOutstanding ? color.amber : color.text },
                    ]}
                  >
                    {outstandingBalance}
                  </Text>
                </View>
                <Chip
                  label={
                    billHistoryAvailable
                      ? `${openBillCount} open bill${openBillCount === 1 ? "" : "s"}`
                      : "Bill summary unavailable"
                  }
                  tone={
                    !billHistoryAvailable
                      ? color.textDim
                      : openBillCount > 0
                        ? color.blue
                        : color.green
                  }
                />
              </View>
            </View>

            {bills === undefined ? (
              <ActivityIndicator color={color.accent} style={styles.spinner} />
            ) : !bills.available ? (
              <SearchEmpty
                icon="server-outline"
                title="Too many bills"
                body="This client has too many bills to display here."
              />
            ) : bills.bills.length === 0 ? (
              <SearchEmpty
                icon="receipt-outline"
                title="No bills yet"
                body="No bills for this client yet."
              />
            ) : (
              bills.bills.map((b) => {
                const pendingOnBill = b.pendingAmount > 0;
                const collectableAmount = collectableBillAmount(b);
                return (
                  <View key={b._id} style={styles.card}>
                    <View style={styles.billHead}>
                      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                        <Text style={styles.billTitle} numberOfLines={1}>
                          Bill #{b.number ?? "—"} · {monthLabel(b.year, b.month)}
                        </Text>
                        <Text style={styles.meta}>
                          Total {formatMoney(b.total, b.currency)}
                          {b.paidAmount > 0
                            ? ` · paid ${formatMoney(b.paidAmount, b.currency)}`
                            : ""}
                          {pendingOnBill
                            ? ` · ${formatMoney(b.pendingAmount, b.currency)} pending`
                            : ""}
                        </Text>
                      </View>
                      <Chip label={b.status} tone={statusTone(b.status, color)} capitalize />
                    </View>

                    {(isCollector || isAdmin) && b.status !== "void" ? (
                      <View style={styles.billActions}>
                        {collectableAmount > 0 ? (
                          <Button
                            title={`Record payment · ${formatMoney(collectableAmount, b.currency)}`}
                            icon="cash-outline"
                            style={{ flex: 1.4 }}
                            onPress={() => {
                              setPayModal({
                                billId: b._id,
                                label: `Bill #${b.number ?? "—"} · available to collect ${formatMoney(collectableAmount, b.currency)}`,
                                due: collectableAmount,
                                currency: b.currency,
                              });
                              setAmount((collectableAmount / 100).toFixed(b.currency === "LBP" ? 0 : 2));
                              setError(null);
                            }}
                          />
                        ) : null}
                        <Button
                          title="Print bill"
                          variant="outline"
                          icon="print-outline"
                          style={{ flex: 1 }}
                          loading={printingId === b._id}
                          onPress={() => void printBill(b._id)}
                        />
                      </View>
                    ) : null}

                    {/* Admin shortcut: approve this bill's pending payments now */}
                    {isAdmin && pendingOnBill ? (
                      <AdminApproveRow billId={b._id} onApprove={approveNow} busy={busy} />
                    ) : null}
                  </View>
                );
              })
            )}
          </View>
        )}

        {error && !payModal ? (
          <Text style={styles.error} accessibilityRole="alert">
            {error}
          </Text>
        ) : null}
      </ScrollView>

      {/* Record-payment modal */}
      <Modal
        visible={payModal !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setPayModal(null)}
      >
        <Pressable style={styles.modalBackdrop} onPress={() => setPayModal(null)}>
          <Pressable style={styles.modalSheet} onPress={() => {}}>
            {payModal ? (
              <>
                <View style={styles.sheetHead}>
                  <Text style={styles.sheetTitle}>Record cash payment</Text>
                  <Pressable
                    onPress={() => setPayModal(null)}
                    accessibilityRole="button"
                    accessibilityLabel="Close"
                    hitSlop={10}
                    style={styles.iconBtn}
                  >
                    <Ionicons name="close" size={20} color={color.textDim} />
                  </Pressable>
                </View>
                <Text style={styles.sheetSub}>{payModal.label}</Text>

                <View style={[styles.amountWrap]}>
                  <Text style={styles.amountPrefix}>
                    {payModal.currency === "LBP" ? "£" : "$"}
                  </Text>
                  <TextInput
                    value={amount}
                    onChangeText={setAmount}
                    keyboardType="decimal-pad"
                    style={styles.amountInput}
                    selectTextOnFocus
                    accessibilityLabel="Amount"
                    placeholderTextColor={color.textDim}
                  />
                </View>

                <Pressable
                  style={styles.printToggle}
                  onPress={() => setPrintAfterCollect((v) => !v)}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: printAfterCollect }}
                  accessibilityLabel="Print part-payment receipt"
                >
                  <Ionicons
                    name={printAfterCollect ? "checkbox" : "square-outline"}
                    size={19}
                    color={printAfterCollect ? color.accent : color.textDim}
                  />
                  <Text style={styles.printToggleText}>Print part-payment receipt</Text>
                </Pressable>

                {error ? (
                  <Text style={styles.error} accessibilityRole="alert">
                    {error}
                  </Text>
                ) : null}

                <View style={styles.sheetActions}>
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
                <Text style={styles.fine}>
                  Payments need approval before the bill is marked paid.
                </Text>
              </>
            ) : null}
          </Pressable>
        </Pressable>
      </Modal>
    </View>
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
  const { color, styles } = useUiTheme(createStyles);
  const pending = useQuery(api.payments.pendingForBill, { billId });
  if (pending === undefined) {
    return <ActivityIndicator color={color.accent} style={{ marginVertical: space.sm }} />;
  }
  if (!pending.available) {
    return <Text style={styles.meta}>Pending collections are unavailable for this bill.</Text>;
  }
  const rows = pending.payments;
  if (rows.length === 0) return null;
  return (
    <View style={styles.pendingList}>
      {rows.map((p) => (
        <View key={p._id} style={styles.pendingRow}>
          <Text style={styles.pendingText} numberOfLines={1}>
            {formatMoney(p.amount, p.currency)} · pending collection
          </Text>
          <Button
            title="Approve"
            icon="checkmark"
            onPress={() => onApprove(p._id)}
            disabled={busy}
          />
        </View>
      ))}
    </View>
  );
}

function SearchEmpty({
  icon,
  title,
  body,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  title: string;
  body: string;
}) {
  const { color, styles } = useUiTheme(createStyles);
  return (
    <View style={styles.empty}>
      <View style={styles.emptyIcon}>
        <Ionicons name={icon} size={28} color={color.accent} />
      </View>
      <Text style={styles.emptyTitle}>{title}</Text>
      <Text style={styles.emptyBody}>{body}</Text>
    </View>
  );
}

function createStyles(color: UiColors) {
  return StyleSheet.create({
  content: { padding: space.lg, gap: space.lg, paddingBottom: 120 },

  searchField: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    minHeight: 48,
    borderRadius: surface.field,
    borderWidth: 1,
    borderColor: color.border,
    backgroundColor: color.inputBg,
    paddingHorizontal: space.lg,
  },
  searchInput: { flex: 1, minWidth: 0, ...type.label, color: color.text, paddingVertical: 12 },
  iconBtn: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },

  list: { gap: space.md },
  spinner: { marginVertical: space.xxl },

  resultCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    backgroundColor: color.card,
    borderRadius: surface.card,
    borderWidth: 1,
    borderColor: color.border,
    padding: space.md,
    minHeight: 64,
  },
  resultAvatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: withAlpha(color.purple, 0.18),
  },
  resultAvatarText: { fontSize: 14, fontWeight: "800", color: color.purple },
  resultText: { flex: 1, minWidth: 0, gap: 1 },
  resultName: { ...type.rowTitle, color: color.text },
  meta: { ...type.caption, color: color.textDim },

  card: {
    backgroundColor: color.card,
    borderRadius: surface.card,
    borderWidth: 1,
    borderColor: color.border,
    padding: space.lg,
    gap: space.sm,
  },
  cardHead: { flexDirection: "row", alignItems: "center", gap: space.md },
  clientName: { ...type.cardTitle, color: color.text },

  balanceRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    marginTop: space.sm,
    paddingTop: space.md,
    borderTopWidth: 1,
    borderTopColor: color.border,
  },
  balanceLabel: {
    ...type.caption,
    color: color.textDim,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 0.6,
  },
  balanceValue: { ...type.kpiValue, marginTop: 2 },

  billHead: { flexDirection: "row", alignItems: "flex-start", gap: space.sm },
  billTitle: { ...type.rowTitle, color: color.text },
  billActions: { flexDirection: "row", alignItems: "center", gap: space.sm, marginTop: space.xs },

  pendingList: { gap: space.sm },
  pendingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    borderRadius: surface.field,
    backgroundColor: withAlpha(color.accent, 0.12),
    paddingLeft: space.md,
    paddingRight: space.xs,
    paddingVertical: space.xs,
    minHeight: 52,
  },
  pendingText: { ...type.label, color: color.text, flex: 1, minWidth: 0 },

  empty: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 48,
    gap: space.sm,
    paddingHorizontal: space.lg,
  },
  emptyIcon: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: withAlpha(color.accent, 0.15),
    marginBottom: space.xs,
  },
  emptyTitle: { ...type.cardTitle, color: color.text },
  emptyBody: { ...type.body, color: color.textDim, textAlign: "center", lineHeight: 20 },

  error: { ...type.caption, color: color.rose, lineHeight: 18 },

  modalBackdrop: {
    flex: 1,
    justifyContent: "center",
    padding: space.lg,
    backgroundColor: color.modalBackdrop,
  },
  modalSheet: {
    backgroundColor: color.card,
    borderRadius: surface.card,
    borderWidth: 1,
    borderColor: color.border,
    padding: space.lg,
    gap: space.md,
  },
  sheetHead: { flexDirection: "row", alignItems: "center", gap: space.sm },
  sheetTitle: { ...type.cardTitle, color: color.text, flex: 1, minWidth: 0 },
  sheetSub: { ...type.caption, color: color.textDim, marginTop: -space.xs },
  amountWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 56,
    borderRadius: surface.field,
    borderWidth: 1,
    borderColor: withAlpha(color.accent, 0.35),
    backgroundColor: color.inputBg,
    paddingHorizontal: space.lg,
  },
  amountPrefix: { ...type.kpiValue, color: color.accent },
  amountInput: { flex: 1, minWidth: 0, ...type.kpiValue, color: color.text, paddingVertical: 10 },
  printToggle: { flexDirection: "row", alignItems: "center", gap: space.sm, minHeight: 44 },
  printToggleText: { ...type.label, color: color.textDim, fontWeight: "600" },
  sheetActions: { flexDirection: "row", alignItems: "center", gap: space.sm },
  fine: { ...type.caption, color: color.textDim, textAlign: "center", lineHeight: 18 },
  });
}
