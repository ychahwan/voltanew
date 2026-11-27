import { useEffect, useMemo, useState } from "react";
import {
  Alert,
  FlatList,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useMutation, usePaginatedQuery, useQuery } from "convex/react";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import Animated, {
  runOnUI,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { api, type Id } from "@/lib/api";
import { convex } from "@/lib/convex";
import { formatMoney, monthLabel, parseAmountToCents } from "@/lib/money";
import { friendlyError } from "@/lib/errors";
import { paymentReceiptHtml, printReceiptsHtml } from "@/lib/receipt";
import { ScreenHeader } from "@/ui/ScreenHeader";
import { Button } from "@/ui/Button";
import { Chip } from "@/ui/Chip";
import { ChoiceChip } from "@/ui/ChoiceChip";
import { useUiTheme, space, surface, type, withAlpha, type UiColors } from "@/ui/theme";

const PAGE_SIZE = 25;

/** "$0.00 due" — a zero balance still states its unit and cents. */
function zeroDueLabel(currency: string): string {
  const money = formatMoney(0, currency);
  return `${money.includes(".") ? money : `${money}.00`} due`;
}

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
  const { color, styles } = useUiTheme(createStyles);
  const insets = useSafeAreaInsets();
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
  // Settled bills are filtered out client-side, so a page can render far fewer
  // than PAGE_SIZE rows and never trigger onEndReached. Keep loading until the
  // visible list fills or the data is exhausted.
  useEffect(() => {
    if (bills.status === "CanLoadMore" && billRows.length < PAGE_SIZE) {
      bills.loadMore(PAGE_SIZE);
    }
  }, [bills, billRows.length]);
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
    return (
      <View style={{ flex: 1, backgroundColor: color.bg }}>
        <View style={{ padding: space.lg, paddingTop: space.lg + insets.top }}>
          <ScreenHeader title="Collect" caption="Loading bills…" />
        </View>
        <CollectSkeleton />
      </View>
    );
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

  // ONE summary line under the title: the zones this collector covers and
  // how many bills are in scope for the selected period.
  const countLabel = worklistUnavailable
    ? "list unavailable"
    : totalInScope === null
      ? `${billRows.length} bill${billRows.length === 1 ? "" : "s"}`
      : `${totalInScope} bill${totalInScope === 1 ? "" : "s"}`;
  const zoneLabel = scopedZones.length > 0 ? scopedZones.join(" · ") : "All zones";
  const headerCaption = `${zoneLabel} · ${countLabel}`;

  return (
    <View style={{ flex: 1, backgroundColor: color.bg }}>
      <FlatList
        data={billRows}
        keyExtractor={(b) => b._id}
        onEndReached={() => {
          if (bills.status === "CanLoadMore") bills.loadMore(PAGE_SIZE);
        }}
        onEndReachedThreshold={0.4}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          padding: space.lg,
          paddingTop: space.lg + insets.top,
          gap: space.md,
          // Floating nav: its 16px offset + 68px height + 24px of breathing room.
          paddingBottom: 16 + 68 + 24,
        }}
        ListHeaderComponent={
          <View style={styles.header}>
            <ScreenHeader title="Collect" caption={headerCaption} />

            {/* Search by client name, family or phone */}
            <View style={styles.searchField}>
              <Ionicons name="search" size={18} color={color.textDim} />
              <TextInput
                value={search}
                onChangeText={setSearch}
                placeholder="Client name, family, or phone…"
                placeholderTextColor={color.textDim}
                style={styles.searchInput}
                autoCorrect={false}
                autoCapitalize="none"
                returnKeyType="search"
                accessibilityLabel="Search open bills"
              />
              {search ? (
                <Pressable
                  onPress={() => setSearch("")}
                  accessibilityRole="button"
                  accessibilityLabel="Clear search"
                  hitSlop={10}
                  style={styles.clearBtn}
                >
                  <Ionicons name="close-circle" size={18} color={color.textDim} />
                </Pressable>
              ) : null}
            </View>

            {/* Period switcher */}
            {periodResult.available === false ? (
              <View style={styles.manualCard}>
                <Text style={styles.caption}>
                  Billing history is too large to list every period. Browse a month directly.
                </Text>
                <View style={styles.manualRow}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Previous month"
                    onPress={() => shiftManualPeriod(-1)}
                    style={styles.manualBtn}
                  >
                    <Ionicons name="chevron-back" size={20} color={color.text} />
                  </Pressable>
                  <Text style={styles.manualValue}>
                    {monthLabel(manualPeriod.year, manualPeriod.month)}
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Next month"
                    onPress={() => shiftManualPeriod(1)}
                    style={styles.manualBtn}
                  >
                    <Ionicons name="chevron-forward" size={20} color={color.text} />
                  </Pressable>
                </View>
              </View>
            ) : periods.length > 0 ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.periodRow}
              >
                {periods.slice(0, 12).map((p, i) => (
                  <ChoiceChip
                    key={`${p.year}-${p.month}`}
                    label={monthLabel(p.year, p.month)}
                    selected={i === periodIdx}
                    onPress={() => setPeriodIdx(i)}
                    tone="neutral"
                  />
                ))}
              </ScrollView>
            ) : (
              <Text style={styles.caption}>
                No billing periods yet — the office generates bills monthly.
              </Text>
            )}

          </View>
        }
        ListEmptyComponent={
          bills.status !== "LoadingFirstPage" ? (
            <CollectEmpty
              title={searchQuery ? "No matching bills" : "Nothing to collect"}
              body={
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
            <Text style={styles.footer}>Loading more…</Text>
          ) : bills.status === "CanLoadMore" ? (
            <Button title="Load more" variant="outline" onPress={() => bills.loadMore(PAGE_SIZE)} />
          ) : bills.status === "Exhausted" && billRows.length > 0 ? (
            <Text style={styles.footer}>End of list ({billRows.length} shown).</Text>
          ) : null
        }
        renderItem={({ item: bill }) => {
          const due = bill.dueAmount;
          const clientName = bill.client
            ? `${bill.client.name}${bill.client.family ? ` ${bill.client.family}` : ""}`
            : "Client unknown";
          // Client identity stays prominent; the reference and connection
          // lines make it possible to distinguish clients with nearby codes.
          const reference = [
            bill.client?.code,
            bill.number ? `Bill #${bill.number}` : null,
          ]
            .filter(Boolean)
            .join(" · ");
          const phone = bill.client?.phone ?? null;

          return (
            <View style={styles.card}>
              <View style={styles.cardHead}>
                <Text style={styles.clientName} numberOfLines={1}>
                  {clientName}
                </Text>
                {due > 0 ? null : (
                  <Text style={styles.zeroDue}>{zeroDueLabel(bill.currency)}</Text>
                )}
              </View>

              <View style={styles.metaRow}>
                <Text style={styles.meta} numberOfLines={1}>
                  {reference}
                </Text>
                {phone ? (
                  <Button
                    title="Call"
                    variant="icon"
                    icon="call-outline"
                    accessibilityLabel={`Call ${clientName}`}
                    onPress={() => {
                      void Linking.openURL(`tel:${phone}`).catch(() => {});
                    }}
                  />
                ) : null}
              </View>

              {bill.connections.length > 0 ? (
                <View style={styles.connectionList}>
                  {bill.connections.map((connection) => (
                    <View key={`${connection.kind}-${connection.code}`} style={styles.connectionRow}>
                      <Ionicons
                        name={connection.kind === "electricity" ? "flash-outline" : "tv-outline"}
                        size={14}
                        color={color.accent}
                      />
                      <Text style={styles.connectionText} numberOfLines={2}>
                        {connection.kind === "electricity" ? "Switch" : "TV cable"} {connection.code}
                        {connection.type ? ` · ${connection.type}` : ""}
                        {` · ${connection.cabinetName} (${connection.cabinetCode})`}
                      </Text>
                    </View>
                  ))}
                  {bill.hasMoreConnections ? (
                    <Text style={styles.moreConnections}>More connected services</Text>
                  ) : null}
                </View>
              ) : null}

              {bill.pendingAmount > 0 ? (
                <View style={styles.badgeRow}>
                  <Chip
                    label={`${formatMoney(bill.pendingAmount, bill.currency)} awaiting approval`}
                    tone={color.amber}
                  />
                </View>
              ) : null}

              {/* Nothing to collect when the remaining due is zero (fully
                  paid, or already covered by a pending collection). */}
              {due > 0 ? (
                <>
                  <View style={styles.amountRow}>
                    <Text style={styles.amount}>{formatMoney(due, bill.currency)}</Text>
                    <Text style={styles.dueLabel}>due</Text>
                  </View>
                  <Button
                    title="Record cash payment"
                    icon="cash-outline"
                    onPress={() => openCollect(bill._id, due)}
                  />
                </>
              ) : null}
            </View>
          );
        }}
      />

      {/* Soft fade under the floating nav so cards never cut off abruptly. */}
      <LinearGradient
        pointerEvents="none"
            colors={[withAlpha(color.bg, 0), color.bg]}
        style={styles.navFade}
      />

      {/* Collect sheet */}
      <Modal
        visible={!!collecting}
        transparent
        animationType="slide"
        onRequestClose={() => setCollecting(null)}
      >
        <View style={styles.sheetBackdrop}>
          <View style={styles.sheet}>
            <View style={styles.sheetHead}>
              <Text style={styles.sheetTitle}>Record cash payment</Text>
              <Pressable
                onPress={() => setCollecting(null)}
                accessibilityRole="button"
                accessibilityLabel="Close"
                hitSlop={10}
                style={styles.clearBtn}
              >
                <Ionicons name="close" size={20} color={color.textDim} />
              </Pressable>
            </View>

            {collectingBill ? (
              <Text style={styles.sheetSub}>
                {collectingBill.client
                  ? `${collectingBill.client.name}${collectingBill.client.family ? ` ${collectingBill.client.family}` : ""} · `
                  : ""}
                Bill {collectingBill.number ? `#${collectingBill.number}` : ""} · due{" "}
                {formatMoney(collectingDue, collectingBill.currency)}
              </Text>
            ) : null}

            <View style={styles.field}>
              <Text style={styles.fieldLabel}>
                Amount ({collectingBill?.currency ?? "USD"})
              </Text>
              <TextInput
                keyboardType="decimal-pad"
                value={amount}
                onChangeText={setAmount}
                autoFocus
                style={styles.input}
                placeholderTextColor={color.textDim}
                accessibilityLabel={`Amount in ${collectingBill?.currency ?? "USD"}`}
              />
            </View>

            <View style={styles.field}>
              <Text style={styles.fieldLabel}>Note (optional)</Text>
              <TextInput
                value={note}
                onChangeText={setNote}
                placeholder="e.g. collected at client shop"
                placeholderTextColor={color.textDim}
                maxLength={140}
                style={styles.input}
                accessibilityLabel="Collection note"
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
                onPress={() => setCollecting(null)}
                disabled={busy}
                style={{ flex: 1 }}
              />
              <Button
                title="Record"
                onPress={() => void submitCollect()}
                loading={busy}
                disabled={busy}
                style={{ flex: 1 }}
              />
            </View>

            <Text style={styles.fine}>
              Payments need admin approval before the bill is marked paid.
            </Text>
          </View>
        </View>
      </Modal>
    </View>
  );
}

function CollectEmpty({ title, body }: { title: string; body: string }) {
  const { color, styles } = useUiTheme(createStyles);
  return (
    <View style={styles.empty}>
      <View style={styles.emptyIcon}>
        <Ionicons name="cash-outline" size={28} color={color.accent} />
      </View>
      <Text style={styles.emptyTitle}>{title}</Text>
      <Text style={styles.emptyBody}>{body}</Text>
    </View>
  );
}

/** Same shimmer language as the Home/Tasks skeletons — no spinner over content. */
function startShimmer(opacity: SharedValue<number>, animated: boolean) {
  "worklet";
  opacity.value = animated
    ? withRepeat(withTiming(0.8, { duration: 700 }), -1, true)
    : 0.6;
}

function Block({
  height,
  width,
  radius = surface.card,
}: {
  height: number;
  width?: number;
  radius?: number;
}) {
  const { color } = useUiTheme();
  const reduced = useReducedMotion();
  const opacity = useSharedValue(0.4);

  useEffect(() => {
    runOnUI(startShimmer)(opacity, !reduced);
  }, [opacity, reduced]);

  const style = useAnimatedStyle(() => ({ opacity: opacity.value }));

  return (
    <Animated.View
      style={[
        {
          height,
          width,
          borderRadius: radius,
          backgroundColor: color.card,
          borderWidth: 1,
          borderColor: color.border,
        },
        style,
      ]}
    />
  );
}

function CollectSkeleton() {
  const { styles } = useUiTheme(createStyles);
  return (
    <View style={styles.skeletonWrap}>
      <Block height={48} radius={surface.field} />
      <Block height={44} width={140} radius={surface.pill} />
      <Block height={172} />
      <Block height={172} />
    </View>
  );
}

function createStyles(color: UiColors) {
  return StyleSheet.create({
  header: { gap: space.lg, marginBottom: space.xs },
  caption: { ...type.body, color: color.textDim, flexShrink: 1 },

  // Search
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
  clearBtn: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },

  // Period
  periodRow: { gap: space.sm },
  manualCard: {
    borderRadius: surface.card,
    borderWidth: 1,
    borderColor: color.border,
    backgroundColor: color.card,
    padding: space.lg,
    gap: space.md,
  },
  manualRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  manualBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: color.border,
    alignItems: "center",
    justifyContent: "center",
  },
  manualValue: { ...type.rowTitle, color: color.text },

  zeroDue: { fontSize: 18, fontWeight: "600", color: color.textDim },
  metaRow: { flexDirection: "row", alignItems: "center", gap: space.sm },
  badgeRow: { flexDirection: "row" },
  navFade: { position: "absolute", left: 0, right: 0, bottom: 0, height: 120 },

  // Bill card
  card: {
    backgroundColor: color.card,
    borderRadius: surface.card,
    borderWidth: 1,
    borderColor: color.border,
    padding: space.lg,
    gap: space.sm,
  },
  cardHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.sm,
  },
  clientName: { ...type.cardTitle, color: color.text, flex: 1, minWidth: 0 },
  meta: { ...type.caption, color: color.textDim, flex: 1, minWidth: 0 },
  connectionList: { gap: space.xs, paddingVertical: space.xs },
  connectionRow: { flexDirection: "row", alignItems: "flex-start", gap: space.xs },
  connectionText: { ...type.caption, color: color.text, flex: 1, minWidth: 0 },
  moreConnections: { ...type.caption, color: color.textDim, paddingStart: 20 },
  amountRow: { flexDirection: "row", alignItems: "baseline", gap: 6 },
  amount: { ...type.kpiValue, color: color.text },
  dueLabel: { ...type.caption, color: color.textDim },

  footer: { ...type.caption, color: color.textDim, textAlign: "center", paddingVertical: space.sm },

  // Empty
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

  // Sheet
  sheetBackdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: color.modalBackdrop },
  sheet: {
    backgroundColor: color.card,
    borderTopLeftRadius: surface.hero,
    borderTopRightRadius: surface.hero,
    borderWidth: 1,
    borderColor: color.border,
    padding: space.xl,
    gap: space.md,
  },
  sheetHead: { flexDirection: "row", alignItems: "center", gap: space.sm },
  sheetTitle: { ...type.cardTitle, color: color.text, flex: 1, minWidth: 0 },
  sheetSub: { ...type.caption, color: color.textDim, marginTop: -space.xs },
  field: { gap: 6 },
  fieldLabel: { ...type.label, color: color.textDim, fontWeight: "600" },
  input: {
    minHeight: 48,
    borderRadius: surface.field,
    borderWidth: 1,
    borderColor: color.border,
    backgroundColor: color.inputBg,
    color: color.text,
    ...type.label,
    paddingHorizontal: space.lg,
    paddingVertical: 12,
  },
  printToggle: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    minHeight: 44,
  },
  printToggleText: { ...type.label, color: color.textDim, fontWeight: "600" },
  error: { ...type.caption, color: color.rose, lineHeight: 18 },
  sheetActions: { flexDirection: "row", alignItems: "center", gap: space.sm, marginTop: space.xs },
  fine: { ...type.caption, color: color.textDim, textAlign: "center", lineHeight: 18 },

  // Skeleton
  skeletonWrap: { padding: space.lg, paddingTop: 0, gap: space.md },
  });
}
