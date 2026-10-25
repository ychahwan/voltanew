/**
 * Pure view logic for the Collections page (TDD: covered by
 * collections-view.test.ts).
 *
 * The totals card and bulk-approve scope must agree with exactly the rows
 * the DataTable shows. The table reports its visible row keys upward (see
 * DataTable's onVisibleRowsChange), so the page consumes the table's result
 * instead of re-implementing its filter/search semantics. Only the shared
 * helpers below (client index, age buckets, totals fallback, scope rule)
 * live here.
 */
import type { CurrencyTotals } from "@/lib/payments";
import { clientFullName } from "@/lib/client-name";
import type { Role } from "@/convex/schema";
import { ROLES } from "@/convex/schema";

export interface PaymentRow {
  _id: string;
  billId: string;
  clientId: string;
  amount: number;
  currency: string;
  method: "cash" | "transfer";
  status: "pending" | "approved" | "rejected";
  createdAt: number;
  // joined by payments.listWithBillPage
  billYear?: number;
  billMonth?: number;
  billNumber?: number;
  collectorName?: string;
  collectorRole?: Role;
  collectedBy: string;
  clientZone?: string;
}

export interface ClientLike {
  _id: string;
  name: string;
  family?: string;
  code: string;
}

export function collectorFilterOptions(
  payments: Pick<PaymentRow, "collectedBy" | "collectorName" | "collectorRole">[] | undefined,
): { value: string; label: string }[] {
  const byId = new Map<string, string>();
  for (const payment of payments ?? []) {
    if (
      (payment.collectorRole === ROLES.COLLECTOR || payment.collectorRole === ROLES.TENANT_ADMIN) &&
      payment.collectedBy && payment.collectorName && payment.collectorName !== "—"
    ) {
      byId.set(payment.collectedBy, payment.collectorName);
    }
  }
  return [...byId].map(([value, label]) => ({ value, label }))
    .sort((a, b) => a.label.localeCompare(b.label) || a.value.localeCompare(b.value));
}

export function matchesCollectorFilter(
  payment: Pick<PaymentRow, "collectedBy">,
  collectorId: string,
): boolean {
  return payment.collectedBy === collectorId;
}

// ── Client lookups ───────────────────────────────────────────────────────────

/**
 * Index clients by id once per query result instead of `find`-ing per row
 * (client name/code are resolved for every payment on every keystroke).
 */
export function buildClientIndex(
  clients: ClientLike[] | undefined,
): Map<string, ClientLike> {
  return new Map((clients ?? []).map((c) => [c._id, c]));
}

/** Display name from the index (fallback "—" when unknown). */
export function clientLabelFromIndex(
  index: Map<string, ClientLike>,
  id: string,
): string {
  return clientFullName(index.get(id));
}

/** Account code from the index ("" when unknown). */
export function clientCodeFromIndex(
  index: Map<string, ClientLike>,
  id: string,
): string {
  return index.get(id)?.code ?? "";
}

// ── Age buckets ──────────────────────────────────────────────────────────────

/** "Recorded" age-bucket matcher used by the page's table filter config. */
export function recordedMatch(p: PaymentRow, v: string): boolean {
  const age = Date.now() - p.createdAt;
  if (v === "today") return age < 24 * 3600_000;
  if (v === "7d") return age < 7 * 24 * 3600_000;
  if (v === "30d") return age < 30 * 24 * 3600_000;
  return age >= 30 * 24 * 3600_000;
}

// ── Totals ───────────────────────────────────────────────────────────────────

/**
 * Map visible totals onto the all-time currency list: currencies with no
 * visible rows keep rendering (zeros) so the summary card never vanishes when
 * a filter excludes everything the user was looking at. Order follows the
 * all-time list (USD-first via paymentTotals), so test selectors stay stable.
 */
export function totalsWithFallback(
  allTotals: CurrencyTotals[],
  visibleTotals: CurrencyTotals[],
): CurrencyTotals[] {
  return allTotals.map(
    (tt) =>
      visibleTotals.find((v) => v.currency === tt.currency) ?? {
        currency: tt.currency,
        pending: 0,
        approved: 0,
        total: 0,
      },
  );
}

/** True when the collection grid's current query is narrower than the ledger. */
export function isPaymentViewNarrowed(input: {
  visibleReady: boolean;
  visibleCount: number;
  loadedCount: number;
  search: string;
  filters: Readonly<Record<string, string>>;
}): boolean {
  return (
    input.search.trim() !== "" ||
    Object.values(input.filters).some(Boolean) ||
    (input.visibleReady && input.visibleCount < input.loadedCount)
  );
}

// ── Bulk-approve scope ───────────────────────────────────────────────────────

export type BulkScope = "selection" | "filtered" | "loaded" | "all";

/**
 * Explicit selection wins, then filtered rows, then loaded rows. "All" is
 * only safe once pagination is complete. A filtered-out selection cannot
 * silently drive the scope.
 */
export function resolveBulkScope(
  selectedVisiblePendingCount: number,
  narrowed: boolean,
  hasMore = false,
): BulkScope {
  if (selectedVisiblePendingCount > 0) return "selection";
  if (narrowed) return "filtered";
  return hasMore ? "loaded" : "all";
}
