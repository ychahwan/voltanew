/**
 * Proactive insights engine for the Volta AI analyst.
 *
 * Pure, deterministic functions that scan the tenant dataset for actionable
 * issues so the agent (and the UI) never has to re-derive them:
 *   • payment issues        — pending backlog, rejections, overdue bills
 *   • collector performance — silent collectors, low approval rates, backlog
 *   • operator performance  — reading coverage, AI-extraction reliance
 *   • expenses              — month spikes, category concentration, unpaid
 *   • consumption           — consumption drops / meter anomalies
 *   • network               — offline cabinets, idle cabinets, unassigned zones
 *
 * Every finding is data → verdict, with severities and copy designed for the
 * LLM: each insight carries an explicit `implication` ("what this means") so
 * the agent reasons from the system rather than guessing.
 */

export type Severity = "info" | "warning" | "critical";

export interface Insight {
  id: string;
  /** Domain: payments | collectors | operators | expenses | consumption | network */
  domain: string;
  title: string;
  detail: string;
  severity: Severity;
  /** What this means for the business — feeds the LLM's reasoning. */
  implication: string;
  /** Recommended action — feeds the agent's Recommendations section. */
  action: string;
}

// ── Minimal row shapes (structurally typed from Convex documents) ───────────

export interface InsightRow {
  [key: string]: unknown;
}

const num = (r: InsightRow, k: string): number =>
  typeof r[k] === "number" ? (r[k] as number) : 0;

const str = (r: InsightRow, k: string): string =>
  typeof r[k] === "string" ? (r[k] as string) : "";

/** Integer cents → major-unit string with no float drift. */
export function fmtMoneyCents(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(cents);
  return `${sign}${(abs / 100).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function pct(part: number, whole: number): number {
  if (whole <= 0) return 0;
  return Math.round((part / whole) * 1000) / 10;
}

type CurrencyTotals = Map<string, number>;
const UNKNOWN_CURRENCY = "unknown";

function currencyOf(row: InsightRow): string {
  return str(row, "currency").trim() || UNKNOWN_CURRENCY;
}

function sumByCurrency(
  rows: InsightRow[],
  amountOf: (row: InsightRow) => number = (row) => num(row, "amount"),
): CurrencyTotals {
  const totals: CurrencyTotals = new Map();
  for (const row of rows) {
    const currency = currencyOf(row);
    totals.set(currency, (totals.get(currency) ?? 0) + amountOf(row));
  }
  return totals;
}

function formatCurrencyTotals(totals: CurrencyTotals): string {
  return [...totals]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([currency, amount]) => currency === UNKNOWN_CURRENCY
      ? `${fmtMoneyCents(amount)} (currency unavailable)`
      : `${currency} ${fmtMoneyCents(amount)}`)
    .join(", ");
}

/** Preserve existing thresholds while applying each one within its currency. */
function largestCurrencyTotal(totals: CurrencyTotals): number {
  return Math.max(0, ...totals.values());
}

function currencyInsightId(base: string, currency: string, currencyCount: number): string {
  return currencyCount > 1 ? `${base}-${currency}` : base;
}

// ── 1. Payments ──────────────────────────────────────────────────────────────

function paymentInsights(
  data: Dataset,
  now: number,
  out: Insight[],
): void {
  const nonVoid = data.bills.filter((b) => str(b, "status") !== "void");
  const pending = data.payments.filter((p) => str(p, "status") === "pending");
  const rejected = data.payments.filter((p) => str(p, "status") === "rejected");

  // Pending backlog: money awaiting admin approval.
  const pendingByCurrency = sumByCurrency(pending);
  const pendingAmount = largestCurrencyTotal(pendingByCurrency);
  if (pending.length > 0) {
    const oldest = [...pending].sort((a, b) => num(a, "createdAt") - num(b, "createdAt"))[0];
    const days = Math.floor((now - num(oldest, "createdAt")) / 86_400_000);
    out.push({
      id: "payments-pending-backlog",
      domain: "payments",
      severity: days >= 7 || pendingAmount >= 5_000_00 ? "critical" : "warning",
      title: `${pending.length} collection${pending.length === 1 ? "" : "s"} worth ${formatCurrencyTotals(pendingByCurrency)} await admin approval`,
      detail: `Pending since as far back as ${days >= 1 ? `${days} day${days === 1 ? "" : "s"} ago` : "earlier today"}. Clients see these as unsettled even though collectors already recorded them.`,
      implication:
        "Pending payments block bills from reaching a clean 'paid' state and can cause duplicate collection attempts.",
      action:
        "Review and approve/reject the pending collections on the Collections page, oldest first.",
    });
  }

  // Rejection rate (min sample to avoid noise on tiny datasets).
  const decided = pending.length + rejected.length + data.payments.filter((p) => str(p, "status") === "approved").length;
  if (rejected.length >= 5 && decided > 0) {
    const rate = pct(rejected.length, decided);
    if (rate >= 10) {
      out.push({
        id: "payments-high-rejection-rate",
        domain: "payments",
        severity: rate >= 25 ? "critical" : "warning",
        title: `High rejection rate: ${rate}% of decided collections are rejected`,
        detail: `${rejected.length} of ${decided} decided payments were rejected by admins.`,
        implication:
          "Frequent rejections usually mean wrong amounts, double-recorded cash, or collectors recording payments without verifying with the client.",
        action:
          "Audit rejected payments with collectors to find the root cause (wrong amount, duplicate entry, or fake collection).",
      });
    }
  }

  // Overdue bills: past due date with remaining due > 0.
  const overdue = nonVoid.filter((b) => {
    const due = typeof b.dueDate === "number" ? (b.dueDate as number) : 0;
    const paid = num(b, "paidAmount");
    const pendingAmt = num(b, "pendingAmount");
    return (
      due > 0 &&
      due < now &&
      (str(b, "status") === "open" || str(b, "status") === "partial") &&
      num(b, "total") - paid - pendingAmt > 0
    );
  });
  if (overdue.length > 0) {
    const overdueByCurrency = sumByCurrency(
      overdue,
      (bill) => num(bill, "total") - num(bill, "paidAmount") - num(bill, "pendingAmount"),
    );
    const oldest = overdue.reduce((a, b) =>
      num(b, "dueDate") < num(a, "dueDate") ? b : a,
    );
    const days = Math.floor((now - num(oldest, "dueDate")) / 86_400_000);
    out.push({
      id: "payments-overdue-bills",
      domain: "payments",
      severity: days >= 30 ? "critical" : "warning",
      title: `${overdue.length} bill${overdue.length === 1 ? "" : "s"} overdue totaling ${formatCurrencyTotals(overdueByCurrency)}`,
      detail: `Oldest is ${days} day${days === 1 ? "" : "s"} past its due date. A bill becomes overdue when it passes its due date with remaining due > 0.`,
      implication:
        "Overdue bills are the main driver of bad debt; the longer they stay unpaid the lower the recovery probability.",
      action:
        "Send WhatsApp reminders or assign collection follow-ups for the overdue list, prioritized by amount.",
    });
  }

  // Partial bills: started paying, never finished.
  const partial = nonVoid.filter((b) => str(b, "status") === "partial");
  if (partial.length >= 3) {
    out.push({
      id: "payments-partial-bills",
      domain: "payments",
      severity: "info",
      title: `${partial.length} bills are partially paid`,
      detail: "These clients pay irregularly — some amount was collected but the bill is still open.",
      implication:
        "Partial payers often need a payment plan or repeated follow-ups; they are prone to becoming overdue.",
      action:
        "Review partial bills and consider payment plans or targeted reminders for those clients.",
    });
  }

  // Unbilled live totals drift: bills missing the materialized paid/pending
  // totals (pre-migration rows) would silently distort overdue math.
  const staleTotals = nonVoid.filter(
    (b) => typeof b.paidAmount !== "number" || typeof b.pendingAmount !== "number",
  );
  if (staleTotals.length > 0) {
    out.push({
      id: "payments-stale-bill-totals",
      domain: "payments",
      severity: "info",
      title: `${staleTotals.length} bills lack materialized paid/pending totals`,
      detail:
        "These predate the totals-sync engine; their overdue status is computed on the fly.",
      implication:
        "Mixed states make status filters and the analyst's certified metrics slightly inconsistent.",
      action:
        "Re-run the totals reconciliation or regenerate the affected period to backfill the totals.",
    });
  }
}

// ── 2. Collectors ────────────────────────────────────────────────────────────

function collectorInsights(data: Dataset, out: Insight[]): void {
  const collectors = data.users.filter((u) => str(u, "role") === "collector");
  const zoneCollectors = data.zoneStaffAssignments.filter(
    (z) => str(z, "kind") === "collector",
  );

  for (const collector of collectors) {
    const id = str(collector, "_id");
    const mine = data.payments.filter((p) => str(p, "collectedBy") === id);
    if (mine.length === 0) {
      // Silent collector: assigned (or exists) but no activity at all.
      const zones = zoneCollectors
        .filter((z) => str(z, "userId") === id)
        .map((z) => str(z, "zone"));
      out.push({
        id: `collector-silent-${id}`,
        domain: "collectors",
        severity: zones.length > 0 ? "warning" : "info",
        title: `Collector ${String(collector.name ?? "—")} has not recorded any collection`,
        detail: zones.length
          ? `Assigned to zone${zones.length === 1 ? "" : "s"}: ${zones.join(", ")}.`
          : "Not assigned to any zone either.",
        implication:
          "A collector with zero recorded collections is either newly onboarded, unassigned, or not working — revenue is being left on the table.",
        action: zones.length
          ? `Check on ${String(collector.name ?? "this collector")}: are clients in ${zones.join(", ")} paying directly at the office instead?`
          : `Assign ${String(collector.name ?? "this collector")} to a zone or confirm they are active.`,
      });
      continue;
    }

    const approved = mine.filter((p) => str(p, "status") === "approved");
    const pending = mine.filter((p) => str(p, "status") === "pending");
    const rejected = mine.filter((p) => str(p, "status") === "rejected");
    const totalByCurrency = sumByCurrency(mine);
    const approvedByCurrency = new Map([...totalByCurrency.keys()].map((currency) => [currency, 0]));
    for (const [currency, amount] of sumByCurrency(approved)) {
      approvedByCurrency.set(currency, amount);
    }

    // Approval rate on decided payments only.
    const decided = approved.length + rejected.length;
    if (decided >= 5) {
      const rate = pct(approved.length, decided);
      if (rate < 85) {
        out.push({
          id: `collector-low-approval-${id}`,
          domain: "collectors",
          severity: rate < 60 ? "critical" : "warning",
          title: `${String(collector.name ?? "Collector")} has a ${rate}% approval rate`,
          detail: `${rejected.length} of ${decided} decided collections were rejected; ${formatCurrencyTotals(approvedByCurrency)} approved of ${formatCurrencyTotals(totalByCurrency)} recorded.`,
          implication:
            "Low approval rates mean the admin is rejecting this collector's entries — a signal of sloppy or dishonest recording.",
          action: `Review ${String(collector.name ?? "this collector")}'s rejected payments and retrain or investigate.`,
        });
      }
    }

    if (pending.length >= 5) {
      const pendingByCurrency = sumByCurrency(pending);
      out.push({
          id: `collector-backlog-${id}`,
          domain: "collectors",
          severity: pending.length >= 15 ? "critical" : "warning",
          title: `${String(collector.name ?? "Collector")} has ${pending.length} collections awaiting approval (${formatCurrencyTotals(pendingByCurrency)})`,
        detail: "Recorded but not yet approved by an admin.",
        implication:
          "A growing per-collector backlog delays revenue recognition and client balance updates.",
        action: "Approve or reject their pending collections from the Collections page.",
      });
    }
  }

  // Zone coverage gaps: zones with clients but no assigned collector.
  const zones = (data.settings?.zones as string[] | undefined) ?? [];
  for (const zone of zones) {
    const hasCollector = zoneCollectors.some((z) => str(z, "zone") === zone);
    if (!hasCollector) {
      const zoneCabinets = data.cabinets.filter((c) => str(c, "zone") === zone);
      out.push({
        id: `collectors-zone-uncovered-${zone}`,
        domain: "collectors",
        severity: zoneCabinets.length > 0 ? "warning" : "info",
        title: `Zone "${zone}" has no collector assigned`,
        detail: `${zoneCabinets.length} cabinet${zoneCabinets.length === 1 ? "" : "s"} sit in this zone.`,
        implication:
          "Clients in unassigned zones typically pay late or not at all — nobody owns collection there.",
        action: `Assign a collector to "${zone}" in Settings → zone staff assignments.`,
      });
    }
  }
}

// ── 3. Operators ─────────────────────────────────────────────────────────────

function operatorInsights(data: Dataset, now: number, out: Insight[]): void {
  const period = { year: new Date(now).getFullYear(), month: new Date(now).getMonth() + 1 };
  const consumptionSwitches = data.switches.filter(
    (s) => str(s, "billingMode") === "consumption" && str(s, "status") === "active",
  );

  // Reading coverage: consumption switches missing a reading for the current
  // period (billing for them falls back to estimate/zero — revenue leak).
  const readSwitchIds = new Set(
    data.readings
      .filter((r) => num(r, "year") === period.year && num(r, "month") === period.month)
      .map((r) => str(r, "switchId")),
  );
  const missing = consumptionSwitches.filter((s) => !readSwitchIds.has(str(s, "_id")));
  if (consumptionSwitches.length > 0 && missing.length > 0) {
    const share = pct(missing.length, consumptionSwitches.length);
    if (share >= 10) {
      out.push({
        id: "operators-missing-readings",
        domain: "operators",
        severity: share >= 50 ? "critical" : "warning",
        title: `${missing.length} of ${consumptionSwitches.length} consumption switches have no reading for ${period.year}-${String(period.month).padStart(2, "0")}`,
        detail: `Reading coverage is ${100 - share}% for the current period.`,
        implication:
          "Without a reading, consumption billing either skips the client or bills a stale estimate — direct revenue loss and wrong bills.",
        action:
          "Dispatch field operators to take the missing readings (or use AI meter photos) before generating the month's bills.",
      });
    }
  }

  // AI-extraction reliance: if most readings come from photos, data quality
  // depends on the extraction job.
  const viaAi = data.readings.filter((r) => str(r, "via") === "ai").length;
  if (data.readings.length >= 20 && viaAi / data.readings.length >= 0.7) {
    out.push({
      id: "operators-ai-reliance",
      domain: "operators",
      severity: "info",
      title: `${Math.round((viaAi / data.readings.length) * 100)}% of readings are AI-extracted from photos`,
      detail: `${viaAi} of ${data.readings.length} readings were captured via AI meter-photo extraction.`,
      implication:
        "Convenient, but extraction errors flow straight into bills — spot-check a sample monthly.",
      action:
        "Spot-check a sample of AI readings against meter photos each period (Readings → AI Meter Photos).",
    });
  }

  // Reading backlog age: switches whose latest reading is older than 2 periods.
  const lastBySwitch = new Map<string, number>();
  for (const r of data.readings) {
    const key = str(r, "switchId");
    const p = num(r, "year") * 12 + (num(r, "month") - 1);
    if (p > (lastBySwitch.get(key) ?? -1)) lastBySwitch.set(key, p);
  }
  const curP = period.year * 12 + (period.month - 1);
  const stale = consumptionSwitches.filter((s) => {
    const last = lastBySwitch.get(str(s, "_id"));
    return last !== undefined && curP - last >= 2;
  });
  if (stale.length > 0) {
    out.push({
      id: "operators-stale-readings",
      domain: "operators",
      severity: stale.length >= 10 ? "critical" : "warning",
      title: `${stale.length} consumption switches have no reading in 2+ periods`,
      detail: "Their last reading is at least two months old.",
      implication:
        "Stale meters mean accumulating unbilled consumption and possible meter faults.",
      action: "Send field operators to check these meters — read, verify, or replace.",
    });
  }
}

// ── 4. Expenses ──────────────────────────────────────────────────────────────

function expenseInsights(data: Dataset, now: number, out: Insight[]): void {
  const period = { year: new Date(now).getFullYear(), month: new Date(now).getMonth() + 1 };
  const monthKey = `${period.year}-${String(period.month).padStart(2, "0")}`;

  const byMonth = new Map<string, number>();
  const currencies = new Set<string>();
  for (const e of data.expenses) {
    const d = str(e, "date");
    if (!d) continue;
    const currency = currencyOf(e);
    currencies.add(currency);
    const key = `${currency}\u0000${d.slice(0, 7)}`;
    byMonth.set(key, (byMonth.get(key) ?? 0) + num(e, "amount"));
  }

  // Month-over-month spike (>50% and > 200 major units).
  const prevKey = (() => {
    const d = new Date(Date.UTC(period.year, period.month - 2, 1));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
  })();
  const spikeCurrencies = [...currencies].filter((currency) => {
    const thisMonth = byMonth.get(`${currency}\u0000${monthKey}`) ?? 0;
    const prevMonth = byMonth.get(`${currency}\u0000${prevKey}`) ?? 0;
    return prevMonth > 20_000 && thisMonth > prevMonth * 1.5;
  });
  for (const currency of spikeCurrencies) {
    const thisMonth = byMonth.get(`${currency}\u0000${monthKey}`) ?? 0;
    const prevMonth = byMonth.get(`${currency}\u0000${prevKey}`) ?? 0;
    const rise = pct(thisMonth - prevMonth, prevMonth);
    out.push({
      id: currencyInsightId("expenses-month-spike", currency, spikeCurrencies.length),
      domain: "expenses",
      severity: rise >= 100 ? "critical" : "warning",
      title: `Expenses up ${rise}% vs last month (${formatCurrencyTotals(new Map([[currency, thisMonth]]))} vs ${formatCurrencyTotals(new Map([[currency, prevMonth]]))})`,
      detail: `Compared to ${prevKey} in ${currency === UNKNOWN_CURRENCY ? "an unspecified currency" : currency}.`,
      implication:
        "Cost spikes eat the month's margin; worth checking which category drove it before it becomes the new normal.",
      action: "Open Expenses, filter to this month, and identify which category caused the jump.",
    });
  }

  // Category concentration: one category > 60% of this month's spend.
  const catByCurrency = new Map<string, Map<string, number>>();
  for (const e of data.expenses) {
    if (str(e, "date").startsWith(monthKey)) {
      const currency = currencyOf(e);
      const cat = str(e, "categoryId");
      const catThisMonth = catByCurrency.get(currency) ?? new Map<string, number>();
      catThisMonth.set(cat, (catThisMonth.get(cat) ?? 0) + num(e, "amount"));
      catByCurrency.set(currency, catThisMonth);
    }
  }
  const concentrationCurrencies = [...catByCurrency].filter(([, categories]) => {
    const total = [...categories.values()].reduce((a, b) => a + b, 0);
    const top = Math.max(0, ...categories.values());
    return total > 0 && categories.size >= 2 && pct(top, total) >= 60;
  });
  for (const [currency, catThisMonth] of concentrationCurrencies) {
    const catTotal = [...catThisMonth.values()].reduce((a, b) => a + b, 0);
    const [topCat, topAmt] = [...catThisMonth.entries()].sort((a, b) => b[1] - a[1])[0];
    const share = pct(topAmt, catTotal);
    const catName = String(
      data.expenseCategories.find((c) => str(c, "_id") === topCat)?.name ?? topCat,
    );
    out.push({
      id: currencyInsightId("expenses-category-concentration", currency, concentrationCurrencies.length),
      domain: "expenses",
      severity: "info",
      title: `${catName} is ${share}% of this month's ${currency === UNKNOWN_CURRENCY ? "expenses (currency unavailable)" : `${currency} expenses`}`,
      detail: `${formatCurrencyTotals(new Map([[currency, topAmt]]))} of ${formatCurrencyTotals(new Map([[currency, catTotal]]))} spent this month.`,
      implication:
        "Single-category concentration is normal for grid rent months but worth confirming it is planned, not runaway cost.",
      action: `Verify the ${catName} spending is planned (contracted) and not duplicated entries.`,
    });
  }

  // Unpaid (pending) expenses piling up.
  const unpaid = data.expenses.filter((e) => str(e, "status") === "pending");
  if (unpaid.length >= 3) {
    const unpaidByCurrency = sumByCurrency(unpaid);
    const largestUnpaidCurrencyTotal = largestCurrencyTotal(unpaidByCurrency);
    out.push({
      id: "expenses-unpaid",
      domain: "expenses",
      severity: largestUnpaidCurrencyTotal >= 5_000_00 ? "critical" : "warning",
      title: `${unpaid.length} unpaid expenses totaling ${formatCurrencyTotals(unpaidByCurrency)}`,
      detail: "Recorded but not yet paid — these are liabilities accruing.",
      implication:
        "Unpaid expenses distort the net-result picture and can strain supplier relationships.",
      action: "Settle or schedule the pending expenses; keep the cash-basis net result honest.",
    });
  }
}

// ── 5. Consumption ───────────────────────────────────────────────────────────

function consumptionInsights(data: Dataset, now: number, out: Insight[]): void {
  const period = { year: new Date(now).getFullYear(), month: new Date(now).getMonth() + 1 };
  const curP = period.year * 12 + (period.month - 1);

  // Per-switch month-over-month drop detection (two consecutive periods).
  const bySwitch = new Map<string, { p: number; kwh: number }>();
  for (const r of data.readings) {
    const key = str(r, "switchId");
    const p = num(r, "year") * 12 + (num(r, "month") - 1);
    if (!bySwitch.has(key) || p > bySwitch.get(key)!.p) {
      bySwitch.set(key, { p, kwh: num(r, "kwh") });
    }
  }
  const prevOf = new Map<string, number>();
  for (const r of data.readings) {
    const key = str(r, "switchId");
    const p = num(r, "year") * 12 + (num(r, "month") - 1);
    const cur = bySwitch.get(key)!;
    if (key && p === cur.p - 1) prevOf.set(key, num(r, "kwh"));
  }

  const dropped: { code: string; from: number; to: number }[] = [];
  for (const [id, cur] of bySwitch) {
    const prev = prevOf.get(id);
    if (prev === undefined) continue;
    const sw = data.switches.find((s) => str(s, "_id") === id);
    if (!sw || str(sw, "billingMode") !== "consumption") continue;
    if (prev >= 50 && cur.kwh < prev * 0.5) {
      dropped.push({
        code: String(sw.code ?? id),
        from: Math.round(prev),
        to: Math.round(cur.kwh),
      });
    }
  }
  if (dropped.length > 0) {
    const sample = dropped.slice(0, 5).map((d) => `${d.code}: ${d.from}→${d.to} kWh`);
    out.push({
      id: "consumption-drops",
      domain: "consumption",
      severity: dropped.length >= 5 ? "warning" : "info",
      title: `${dropped.length} switch${dropped.length === 1 ? "" : "es"} dropped >50% consumption month-over-month`,
      detail: `e.g. ${sample.join(", ")}`,
      implication:
        "Sudden drops usually mean meter tampering, an idle business, or a missed/reset reading — all worth checking before billing.",
      action:
        "Review these switches' readings before bill generation; verify with a site visit if the drop persists.",
    });
  }

  // Aggregate consumption trend.
  const total = (p: number) =>
    data.readings
      .filter((r) => num(r, "year") * 12 + (num(r, "month") - 1) === p)
      .reduce((a, r) => a + num(r, "kwh"), 0);
  const curTotal = total(curP);
  const prevTotal = total(curP - 1);
  if (prevTotal >= 5_000 && curTotal > 0 && curTotal < prevTotal * 0.6) {
    const drop = pct(prevTotal - curTotal, prevTotal);
    out.push({
      id: "consumption-aggregate-drop",
      domain: "consumption",
      severity: "warning",
      title: `Total consumption down ${drop}% month-over-month`,
      detail: `${Math.round(curTotal)} kWh vs ${Math.round(prevTotal)} kWh.`,
      implication:
        "Network-wide consumption drops point to outages, offline cabinets, or mass suspensions.",
      action: "Cross-check cabinet statuses and outage history for the period.",
    });
  }
}

// ── 6. Network ───────────────────────────────────────────────────────────────

function networkInsights(data: Dataset, out: Insight[]): void {
  const offline = data.cabinets.filter((c) => str(c, "status") === "offline");
  if (offline.length > 0) {
    out.push({
      id: "network-offline-cabinets",
      domain: "network",
      severity: "critical",
      title: `${offline.length} cabinet${offline.length === 1 ? "" : "s"} offline`,
      detail: `e.g. ${offline.slice(0, 5).map((c) => String(c.name ?? c.code ?? "—")).join(", ")}`,
      implication:
        "Offline cabinets mean clients without service still being billed — churn and dispute risk.",
      action: "Restore service or suspend billing for affected clients until restored.",
    });
  }

  const maintenance = data.cabinets.filter((c) => str(c, "status") === "maintenance");
  if (maintenance.length > 0) {
    out.push({
      id: "network-maintenance-cabinets",
      domain: "network",
      severity: "info",
      title: `${maintenance.length} cabinet${maintenance.length === 1 ? "" : "s"} under maintenance`,
      detail: `e.g. ${maintenance.slice(0, 5).map((c) => String(c.name ?? c.code ?? "—")).join(", ")}`,
      implication: "Planned works — make sure tasks exist and clients were notified.",
      action: "Confirm open tasks cover each cabinet under maintenance.",
    });
  }

  // Idle cabinets: no attached services at all.
  const usedCabinetIds = new Set<string>([
    ...data.tvCables.map((c) => str(c, "cabinetId")),
    ...data.switches.map((s) => str(s, "cabinetId")),
  ]);
  const idle = data.cabinets.filter((c) => !usedCabinetIds.has(str(c, "_id")));
  if (idle.length > 0) {
    out.push({
      id: "network-idle-cabinets",
      domain: "network",
      severity: "info",
      title: `${idle.length} cabinet${idle.length === 1 ? "" : "s"} have no clients attached`,
      detail: `e.g. ${idle.slice(0, 5).map((c) => String(c.name ?? c.code ?? "—")).join(", ")}`,
      implication: "Dead infrastructure or a data-entry gap — either way it cannot generate revenue.",
      action: "Retire unused cabinets or attach the intended clients.",
    });
  }

  // Cabinets missing a zone assignment.
  const unzoned = data.cabinets.filter((c) => !str(c, "zone"));
  if (unzoned.length > 0) {
    out.push({
      id: "network-unzoned-cabinets",
      domain: "network",
      severity: "info",
      title: `${unzoned.length} cabinet${unzoned.length === 1 ? "" : "s"} have no zone assigned`,
      detail: "Zone-unassigned cabinets fall out of zone-scoped analytics and collector assignment.",
      implication: "Zone analytics and collector coverage silently exclude these cabinets.",
      action: "Assign zones in Cabinets so coverage analysis is complete.",
    });
  }
}

// ── Dataset & entry point ────────────────────────────────────────────────────

export interface Dataset {
  clients: InsightRow[];
  cabinets: InsightRow[];
  tvCables: InsightRow[];
  switches: InsightRow[];
  readings: InsightRow[];
  bills: InsightRow[];
  payments: InsightRow[];
  expenses: InsightRow[];
  expenseCategories: InsightRow[];
  users: InsightRow[];
  tasks: InsightRow[];
  zoneStaffAssignments: InsightRow[];
  settings?: Record<string, unknown>;
}

export function computeInsights(data: Dataset, now: number): Insight[] {
  const out: Insight[] = [];
  paymentInsights(data, now, out);
  collectorInsights(data, out);
  const sevRank = { critical: 0, warning: 1, info: 2 } as const;
  operatorInsights(data, now, out);
  expenseInsights(data, now, out);
  consumptionInsights(data, now, out);
  networkInsights(data, out);
  // Critical first, then warnings, then informational; stable within band.
  return out.sort((a, b) => sevRank[a.severity] - sevRank[b.severity]);
}
