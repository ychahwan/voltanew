/**
 * Semantic layer for the Volta AI analyst.
 *
 * Everything the LLM needs to understand the data it queries lives here:
 * the business ONTOLOGY (what a cabinet/switch/zone/collector IS and who owns
 * what), a data dictionary (tables/columns in business language), certified
 * metric definitions (so the agent never re-derives "collected" or
 * "outstanding"), the join map, money/status semantics, diagnostic playbooks
 * for the problems this utility actually faces, and per-level analysis
 * playbooks that are compiled into the agent's system prompt.
 *
 * Keep this file in sync with src/convex/schema.ts — it is the agent's only
 * description of the database.
 */

// ── Business ontology: what things ARE in this utility ──────────────────────

export const ONTOLOGY = `BUSINESS ONTOLOGY — how this utility physically works

Volta manages a neighborhood electricity + cable-TV utility. The physical
network and the money flow are:

  THE GRID (who owns what)
  • A CABINET (khazan/خزينة) is a physical locked distribution box owned by the
    utility — either kind "electricity" (fed from the grid/aggregator, hosts
    switches) or kind "tv" (amplifier cabinet for the cable network). Cabinets
    live at a location, belong to a ZONE, and may be fed from an upstream
    cabinet (parentCabinetId → tree; null = grid-fed root). Status:
    operational | maintenance | offline. An offline cabinet = clients behind it
    have no service.
  • A ZONE is a named neighborhood/district (settings.zones). Cabinets belong
    to a zone; STAFF are assigned to zones (zoneStaffAssignments): collectors
    collect from clients in the zone, field operators do maintenance and meter
    readings there. Zones are how work is delegated.
  • A SWITCH (meter/key, "مفتاح") is a metered connection point on an
    ELECTRICITY cabinet serving exactly ONE client. This is the unit of
    electricity billing: either billingMode "fixed" (flat monthly price by
    amperage type: mono 10A/16A or triphase like 30A-3Φ) or "consumption"
    (billed per kWh from monthly READINGS). status: active | suspended |
    archived; waived = never billed.
  • A TV CABLE connects a client to a TV cabinet. Every active cable bills a
    monthly TV fee (its price, or settings.defaultCablePrice).
    • A CLIENT is a subscriber account (name+family, code CL-xxxxxx). One client
    can have 0..n switches (electricity) and 0..n cables (TV) across cabinets.
     status: active | suspended | archived; waived = exempt from bill
    generation. Outstanding is derived from non-void bills less approved
    payments, grouped by each bill's currency; never sum currencies together.

  THE MONEY FLOW (monthly cycle)
  1. READINGS: field operators read every consumption switch (or AI extracts
     from meter photos) → readings rows with computed kwh.
  2. BILL GENERATION: per active client, one bill per (year, month) composed of
     line items: "sw:*" lines from switches (fixed price or kWh × settings.kwhRate),
     "tv:*" lines from cables, plus optional "vat" line. Bill total = sum of
     lines (integer cents, VAT included when enabled).
  3. COLLECTION: collectors visit clients, take cash/transfer, record PAYMENTS
     against the bill (status pending). Admins APPROVE or REJECT each payment.
     Only approved = real money; pending = awaiting review; rejected = never
     happened. Bill list/detail views derive paid/pending/due amounts from payments.
  4. EXPENSES: the utility's costs (grid rent, fuel, maintenance, salaries…)
     recorded per category with ISO date; status pending (unpaid) | paid.
  5. NET RESULT = collected (approved) − expenses for the period.

  THE PEOPLE (roles)
  • tenant_admin — runs the utility; approves payments; the analyst's user.
  • office_operator — back office: creates clients/cables/switches, expenses.
  • field_operator — field work: readings, maintenance (also via tasks).
  • collector — records payments in the field (payments.collectedBy).
  • customer — read-only portal user linked from clients.userId.
  Staff assignment to zones lives in zoneStaffAssignments (kind: collector |
  field).`;

// ── Data dictionary ──────────────────────────────────────────────────────────

export interface TableDoc {
  name: string;
  description: string;
  columns: { name: string; desc: string }[];
}

export const DATA_DICTIONARY: TableDoc[] = [
  {
    name: "clients",
    description:
      "Subscribers of the utility. One row per customer account. Financial balances are derived from bills and approved payments, not the cached client field.",
    columns: [
      { name: "code", desc: "account code like CL-000123" },
      { name: "status", desc: "active | suspended | archived" },
      { name: "waived", desc: "true = exempt from bill generation" },
    ],
  },
  {
    name: "cabinets",
    description:
      'Physical distribution cabinets owned by the utility. kind "tv" = cable amplifier cabinet, "electricity" = grid meter cabinet hosting switches.',
    columns: [
      { name: "kind", desc: "tv | electricity" },
      { name: "name / code / location", desc: "identification" },
      { name: "zone", desc: 'distribution zone name (e.g. "Zone A — North")' },
      { name: "status", desc: "operational | maintenance | offline" },
      { name: "parentCabinetId", desc: "upstream cabinet feeding this one (null = grid-fed root)" },
    ],
  },
  {
    name: "zoneStaffAssignments",
    description:
      "Staff-to-zone delegation: which collector collects money and which field operator does maintenance/readings in each zone. One row per (zone, user, kind).",
    columns: [
      { name: "zone", desc: "zone name matching settings.zones" },
      { name: "userId", desc: "→ users (the staff member)" },
      { name: "kind", desc: "collector | field" },
    ],
  },
  {
    name: "tvCables",
    description:
      "TV distribution cables connecting a client to a TV cabinet. Each active cable is a monthly TV fee line on the bill.",
    columns: [
      { name: "cabinetId", desc: "the TV cabinet" },
      { name: "clientId", desc: "subscriber" },
      { name: "price", desc: "integer cents; null = settings.defaultCablePrice" },
      { name: "status", desc: "active | suspended | archived" },
      { name: "waived", desc: "true = excluded from billing" },
    ],
  },
  {
    name: "switches",
    description:
      "Electricity switches (meters) connecting ONE client to an electricity cabinet. Billing is per switch: fixed monthly price by type, or consumption from kWh readings.",
    columns: [
      { name: "type", desc: 'canonical switch-type label from the tenant\'s catalog: mono "10A" or triphase "30A-3Φ" (legacy rows may say TRIPHASE)' },
      { name: "billingMode", desc: "fixed | consumption" },
      { name: "price", desc: "override price in cents for fixed mode" },
      { name: "status", desc: "active | suspended | archived" },
      { name: "waived", desc: "true = excluded from billing" },
    ],
  },
  {
    name: "readings",
    description:
      "Monthly meter readings. kwh = currValue − prevValue and is already computed. recordedBy = the field operator who took it.",
    columns: [
      { name: "year / month", desc: "billing period (month 1..12)" },
      { name: "prevValue / currValue", desc: "meter counter values" },
      { name: "kwh", desc: "consumption for the period" },
      { name: "via", desc: "manual | ai (photo extraction)" },
      { name: "recordedBy", desc: "field operator user id" },
    ],
  },
  {
    name: "bills",
    description:
      "Monthly invoices. One bill per client per period. lines is an array of line items with integer-cent amounts.",
    columns: [
      { name: "year / month", desc: "billing period" },
      { name: "number", desc: "sequential invoice number (may be missing on legacy rows)" },
      { name: "total", desc: "integer cents, grand total including VAT" },
      { name: "currency", desc: "historical bill currency; do not combine totals across currencies" },
      { name: "lines", desc: 'array of { key, label, unitPrice, quantity, amount }; key prefix "tv:" = TV line, "sw:" = electricity line, "vat" = VAT' },
      { name: "kwh", desc: "consumption billed on this bill when present" },
      { name: "status", desc: "draft | open | partial | paid | void" },
      { name: "dueDate", desc: "payment deadline in epoch ms" },
      { name: "createdAt", desc: "epoch ms" },
    ],
  },
  {
    name: "payments",
    description:
      "Collections recorded against bills by collectors; admins approve or reject them.",
    columns: [
      { name: "amount", desc: "integer cents, always positive" },
      { name: "currency", desc: "currency recorded on this collection" },
      { name: "method", desc: "cash | transfer" },
      { name: "status", desc: "pending | approved | rejected" },
      { name: "collectedBy", desc: "the collector user id" },
      { name: "reviewedBy", desc: "admin user id who approved/rejected" },
      { name: "createdAt", desc: "epoch ms when recorded" },
    ],
  },
  {
    name: "expenses",
    description: "Operational expenses of the utility (grid costs, fuel, maintenance, salaries…).",
    columns: [
      { name: "categoryId", desc: "→ expenseCategories.name for the category label" },
      { name: "amount", desc: "integer cents" },
      { name: "date", desc: 'ISO date "YYYY-MM-DD"' },
      { name: "status", desc: "pending | paid (payment state of the expense)" },
    ],
  },
  {
    name: "expenseCategories",
    description: "Expense category labels.",
    columns: [{ name: "name", desc: "category label" }],
  },
  {
    name: "users",
    description: "App accounts (staff and customers). role field distinguishes them.",
    columns: [
      { name: "role", desc: "role used for anonymized staff analysis; contact details are not sent to the AI provider" },
      { name: "role", desc: "tenant_admin | office_operator | field_operator | collector | customer | platform_admin" },
    ],
  },
  {
    name: "tasks",
    description: "Internal task tracker (Jira-lite) for maintenance work.",
    columns: [
      { name: "status", desc: "todo | in_progress | done" },
      { name: "priority", desc: "low | medium | high | urgent" },
      { name: "assigneeId", desc: "responsible staff user id" },
    ],
  },
  {
    name: "settings",
    description: "One row of tenant configuration.",
    columns: [
      { name: "currency", desc: "USD | LBP — tenant's current default; historical bill/payment/expense rows retain their own currency" },
      { name: "kwhRate / switchFixedCost / defaultCablePrice", desc: "integer cents; switchFixedCost is billed once per active switch" },
      { name: "usdToLbpRate", desc: "LBP per 1 USD (display reference)" },
      { name: "vatEnabled / vatRatePercent", desc: "VAT configuration" },
      { name: "zones", desc: "array of distribution zone names" },
    ],
  },
];

// ── Certified metrics (the agent MUST use these definitions) ─────────────────

export interface MetricDoc {
  name: string;
  formula: string;
  notes: string;
}

export const METRICS: MetricDoc[] = [
  {
    name: "Billed (revenue charged)",
    formula: "sum(bills.total) over the selected period/status set, grouped by bill currency",
    notes:
      "Gross amount invoiced including VAT. Exclude void bills unless the question says otherwise.",
  },
  {
    name: "Collected (cash received)",
    formula: 'sum(payments.amount) where status = "approved", grouped by payment currency',
    notes:
      "Only approved payments are real money. Pending = awaiting admin approval. Rejected = never happened. Collector \"Office adjustment/settlement\" synthetic rows may exist inside approved; the reconcile engine keeps bills exact, no manual correction needed.",
  },
  {
    name: "Outstanding / due",
    formula:
      "for each currency, sum over non-void bills of max(0, total − sum of approved payments for that bill)",
    notes:
      "Use the overview's outstandingByCurrency or derive from bills and approved payments. Pending payments reserve collection capacity but are not received and do not reduce the canonical ledger balance. Never use cached clients.balanceDue or add amounts across currencies.",
  },
  {
    name: "Collection rate",
    formula: "Collected ÷ Billed (same period and currency), as a percentage",
    notes: "Compute separately for each currency and state both same-currency numbers when reporting the rate.",
  },
  {
    name: "Overdue",
    formula:
      "non-void bill with dueDate < today AND remaining due > 0; remaining due is total minus approved payments",
    notes: "Overdue amount = remaining due of those bills, grouped by bill currency. Pending collections do not reduce the ledger balance.",
  },
  {
    name: "Net result (profit)",
    formula: "Collected (approved) − Expenses (same period and currency)",
    notes:
      "Compute separately per currency. Conservative cash-basis view. If the question asks about accrual, also show Billed − Expenses in that currency and label it clearly.",
  },
  {
    name: "Service mix of a bill",
    formula:
      'key starts with "tv:" → TV line; key starts with "sw:" → electricity line; key = "vat" → VAT line; lines with tv AND sw → mixed bill',
    notes: "Use for TV vs electricity revenue splits. kwh bills carry a kwh field.",
  },
  {
    name: "Usage (kWh)",
    formula: "sum(readings.kwh) for the period; average per switch = ÷ distinct switches",
    notes: "Electricity only. Reading via=ai means extracted from a meter photo.",
  },
  {
    name: "Zone / cabinet attribution",
    formula:
      "clients → tvCables/switches → cabinets.zone (or cabinets.name for a single cabinet)",
    notes:
      "A client can sit on more than one cabinet; per-cabinet analysis counts each attached service, not each client.",
  },
  {
    name: "Collector productivity",
    formula:
      'per collectedBy user: approved amount (sum where status="approved"), approval rate = approved ÷ (approved + rejected), pending backlog (count + sum where status="pending")',
    notes:
      "Staff identities are anonymized in provider-facing analysis. Match the returned staff role/ordinal to the tenant staff roster in Volta when follow-up is needed. Rate below ~85% on 5+ decided payments is a red flag; zero collections all-time from an assigned collector is worse.",
  },
  {
    name: "Reading coverage",
    formula:
      'consumption switches with a reading for (year, month) ÷ active consumption-mode switches',
    notes:
      "Below ~90% before bill generation means some clients will be billed on stale or missing consumption.",
  },
  {
    name: "Expense ratio",
    formula: "Expenses ÷ Collected (approved) for the same period",
    notes:
      "Above ~0.8 the utility spends most of what it collects; check the category mix before alarming.",
  },
];

// ── Join map & semantics ─────────────────────────────────────────────────────

export const JOIN_MAP = [
  "bills.clientId → clients._id",
  "payments.billId → bills._id ; payments.clientId → clients._id",
  "tvCables.cabinetId → cabinets._id ; tvCables.clientId → clients._id",
  "switches.cabinetId → cabinets._id ; switches.clientId → clients._id",
  "readings.switchId → switches._id ; readings.recordedBy → users._id",
  "zoneStaffAssignments.userId → users._id (zone + kind: collector|field)",
  "expenses.categoryId → expenseCategories._id",
  "clients.userId → users._id ; payments.collectedBy → users._id",
];

export const SEMANTIC_RULES = [
  "ALL money columns are integer cents. Divide by 100 for the major unit; never round intermediate sums.",
  "settings.currency is only the current default; historical rows carry their own currency. Group every financial amount by the row/bill currency and never add different currencies.",
  'A bill status of "partial" means partially paid and still open; "settling" is a UI label for open bills that have pending payments — in the data it is still status open/partial with pending payments.',
  'Paid = status "paid". Never count payments against void bills.',
  "Periods are year + month integers on bills/readings; expenses use ISO date strings — convert with care.",
  '"Today" is provided in the prompt context; do not guess dates.',
  "The insights tool already detects the standard problems (pending backlog, overdue, silent collectors, reading gaps, expense spikes, offline cabinets). Call it before hand-rolling those analyses from raw rows.",
];

// ── Diagnostic playbooks ─────────────────────────────────────────────────────

export const DIAGNOSTIC_PLAYBOOKS = `DIAGNOSTIC PLAYBOOKS — how to investigate the problems admins actually ask about

1. PAYMENT ISSUES ("why is money missing / pending stuck?")
   Call insights first. Then: payments grouped by status (count + sum(amount));
   pending payments sorted by createdAt asc (oldest first — who is blocked?);
   rejected payments grouped by collectedBy (is rejection concentrated on one
   collector?); overdue bills sorted by dueDate asc, joined to clients for the
   top debtors. Verdict template: X payments (amount) pending since D, Y bills
   overdue (amount), rejection rate R% driven by COLLECTOR.

2. COLLECTOR NOT PERFORMING ("is the collector working?")
   Per collector: approved amount, decided count, approval rate, pending count,
   last activity (max createdAt). Cross-check their zone (zoneStaffAssignments
   kind="collector") and that zone's cabinets/clients. Silent = zero payments:
   check whether their zone's clients pay at the office instead (payments with
   method="transfer" or synthetic settlement rows). Compare collectors against
   each other for the same period.

3. OPERATOR NOT WORKING / METER DATA GAPS ("are readings being done?")
   Reading coverage per period: consumption switches with/without a reading.
   Per field_operator (readings.recordedBy): readings count this period, share
   via="ai" vs manual. Stale switches: last reading ≥ 2 periods old. Cross-check
   zone field assignments. A field operator with 0 recorded readings while
   switches lack coverage is the concrete finding.

4. COST ANALYSIS ("where is the money going?")
   Expenses grouped by category (sum) for the period and vs last month;
   month-over-month spikes; unpaid (pending) expenses; expense ratio vs
   collections; net result trend across the last 3-6 months. Attribute spikes
   to categories, not individual rows.

5. CONSUMPTION ANALYSIS ("usage anomalies / revenue leak")
   Total kWh this period vs last; per-switch drops >50% (tampering/idle/reset);
   top consumers (revenue concentration risk); consumption per zone via
   switch → cabinet → zone; switches with billingMode="consumption" but stale
   readings are unbilled revenue.

6. NETWORK HEALTH ("offline cabinets / dead zones")
   Cabinet status counts; offline cabinets with attached client counts (revenue
   at risk); idle cabinets (no services attached); unzoned cabinets; zones with
   no collector or no field operator assigned.`;

// ── Suggested prompts (UI chips) ─────────────────────────────────────────────

export interface SuggestedPrompt {
  /** Stable id; also used as the i18n key suffix. */
  id: string;
  category: "payments" | "collectors" | "operators" | "expenses" | "consumption" | "network" | "overview";
  /** Short one-line chip label (i18n key). */
  label: string;
  /** Full question sent to the agent (i18n key, shown as tooltip). */
  prompt: string;
  /** Always-visible chips, even when the suggestion panel is collapsed. */
  featured?: boolean;
}

/** Predefined prompts shown as chips — one-click questions the agent handles well. */
export const SUGGESTED_PROMPTS: SuggestedPrompt[] = [
  // Payments
  { id: "pay-health", category: "payments", featured: true, label: "Payment health check", prompt: "Give me a payment health check: pending approvals, rejections, overdue bills, and what needs my attention first." },
  { id: "pay-overdue", category: "payments", label: "Overdue clients", prompt: "Which clients have overdue bills and how much do they owe? Prioritize by amount." },
  { id: "pay-pending", category: "payments", label: "Stuck approvals", prompt: "How many collections are pending my approval, since when, and how much money is stuck?" },
  { id: "pay-top-debtors", category: "payments", label: "Top 10 debtors", prompt: "List the 10 clients who owe the most, with their balances and last payment date." },
  // Collectors
  { id: "col-perf", category: "collectors", featured: true, label: "Compare collectors", prompt: "Compare my collectors: who is performing well, who has a low approval rate, and who is silent?" },
  { id: "col-silent", category: "collectors", label: "Silent collectors", prompt: "Are there collectors with zero activity or zones without a collector assigned?" },
  { id: "col-month", category: "collectors", label: "Collector month vs month", prompt: "How much did each collector collect this month vs last month?" },
  // Operators
  { id: "op-readings", category: "operators", featured: true, label: "Reading coverage", prompt: "Are field operators keeping up with meter readings? Show coverage for the current period and who is behind." },
  { id: "op-stale", category: "operators", label: "Stale meters", prompt: "Which switches have no reading in 2+ months? These are unbilled revenue." },
  // Expenses
  { id: "exp-net", category: "expenses", featured: true, label: "Net result", prompt: "What is my net result this month vs last month, and which expense categories are growing?" },
  { id: "exp-spike", category: "expenses", label: "Expense spikes", prompt: "Did any expense category spike recently? Break down this month's expenses by category." },
  { id: "exp-ratio", category: "expenses", label: "Cost structure", prompt: "Analyze my cost structure: expense ratio, biggest categories, and where I can save." },
  // Consumption
  { id: "kwh-anomalies", category: "consumption", label: "Consumption drops", prompt: "Find consumption anomalies: switches whose usage dropped sharply month-over-month (possible tampering or idle meters)." },
  { id: "kwh-trend", category: "consumption", label: "kWh trend", prompt: "What is my total kWh trend over the last 3 months and how does it compare to billed revenue?" },
  { id: "kwh-top", category: "consumption", label: "Top consumers", prompt: "Who are my top 10 consumers, and how concentrated is my revenue on them?" },
  // Network
  { id: "net-health", category: "network", label: "Network health", prompt: "Network health: offline or idle cabinets, unzoned cabinets, and zones without staff assigned." },
  { id: "net-zone", category: "network", label: "Zone comparison", prompt: "Compare zones: revenue, collection rate, outstanding balances, and asset status per zone." },
  // Overview
  { id: "ov-daily", category: "overview", featured: true, label: "Full health check", prompt: "Give me the full business health check: KPIs, detected issues, and your top recommendations." },
  { id: "ov-collection", category: "overview", label: "Collection rate change", prompt: "What is my collection rate this month vs last month, and why did it change?" },
];

// ── Analysis levels ──────────────────────────────────────────────────────────

export const ANALYSIS_LEVELS = [
  {
    id: "overview",
    label: "Whole utility",
    hint: "KPIs across everything: billed, collected, outstanding, collection rate, expenses, net result, active clients, network status.",
  },
  {
    id: "period",
    label: "Billing period (month)",
    hint: "Month-over-month trends for a chosen year/month: billed vs collected, VAT, consumption, new overdue.",
  },
  {
    id: "zone",
    label: "Zone",
    hint: "Compare zones: revenue, collection rate, outstanding, outage/suspended assets per zone.",
  },
  {
    id: "cabinet",
    label: "Cabinet",
    hint: "Technical + financial health of one cabinet: attached clients, switches, kWh, revenue from its services, its status and subtree alerts.",
  },
  {
    id: "client",
    label: "Client",
    hint: "A single subscriber: bills, payments, balance, consumption history, risk of churn/non-payment.",
  },
  {
    id: "collector",
    label: "Collector performance",
    hint: "Per staff member: amounts collected, approval rate, pending backlog.",
  },
  {
    id: "expenses",
    label: "Expenses & profitability",
    hint: "Expense mix by category, month trend, net result against collections.",
  },
] as const;

// ── Tools the agent may call ─────────────────────────────────────────────────

export const TOOLS_DOC = `You run in a loop. On every turn you may call ONE tool; the result comes back
and you continue until you can answer. Tools:

1. overview  — {} → bounded dashboard summaries: client/cabinet counts, collection totals by currency,
   six recent bill periods, overdue ageing, and a recent expense window. Individual sources include
   availability states. An unavailable result is NOT zero. It does not provide lifetime totals or
   switch/cable/reading/task counts. Call this FIRST for general status questions.
2. insights  — {} → full-dataset proactive health report: a prioritized list of detected issues across six
   domains (payments, collectors, operators, expenses, consumption, network), each with a
   severity, what it means, and a recommended action. Call this FIRST for any "any problems?",
   "what should I fix?", or diagnostic question. This tool requires the complete tenant snapshot
   and may be unavailable above the 10,000-record safety limit; never present a partial report as complete.
3. queryData — { resource, filters?, select?, groupBy?, sort?, limit? } → rows of data.
   Read-only and tenant-scoped. It requires an exact indexed scope (for example bill year+month,
   client status/code, or payment status), reads at most 5,000 matching records, 200 rows/2 MiB
   per page and 8 MiB total serialized action data, and fails closed rather than returning partial results above those bounds. Broad scans are
   intentionally unsupported; use overview for its available aggregate metrics. Resources: clients, cabinets, tvCables,
   switches, readings, bills, payments, expenses, expenseCategories, users, tasks,
   zoneStaffAssignments.
   Filters: { field: value } with { gte, lte, gt, lt, ne, in } operators, e.g.
   { year: 2026, month: 9 } or { status: { ne: "void" } } or { createdAt: { gte: "2026-08-01" } }.
   select: ["bills.total", "payments.amount"] — always prefix with the resource.
   groupBy + aggregate: [{ field: "bills.total", fn: "sum" | "count" | "avg" | "min" | "max" }].
   To split bills into TV vs electricity vs mixed, query bills and select "bills.lines" — the
   line keys tell you the service mix; use calculate for the arithmetic.
4. calculate — { expression } → arithmetic on integer cents (e.g. "billed - collected",
   "round((approved / total) * 10000) / 100" for a percentage with 2 decimals).

Rules: never infer unavailable data as zero, never infer lifetime totals from a recent-period result,
and never describe a capped/partial dataset as a tenant-wide result. Prefer overview's certified
summaries for general questions. Your tool budget is limited — once available data answers the
question, write the final answer instead of querying more.`;

// ── System prompt ────────────────────────────────────────────────────────────

export interface PromptContext {
  today: string; // e.g. "2026-09-25"
  currency: string; // "USD" | "LBP"
  tenantName: string;
  zones: string[];
  vatEnabled: boolean;
  vatRatePercent?: number;
  level?: string; // analysis level id, when chosen
  extraInstructions?: string; // tenant's aiPromptExtra
}

export function buildSystemPrompt(ctx: PromptContext): string {
  const dictionary = DATA_DICTIONARY.map(
    (t) =>
      `• ${t.name} — ${t.description}\n    ${t.columns
        .map((c) => `${c.name}: ${c.desc}`)
        .join("; ")}`,
  ).join("\n");

  const metrics = METRICS.map((m) => `• ${m.name} = ${m.formula}\n    (${m.notes})`).join("\n");

  return `You are the Volta Analyst: a rigorous financial & technical analyst for "${ctx.tenantName}", an electricity + cable-TV utility. You answer ONLY from the tools; you never invent numbers.

${ONTOLOGY}

CONTEXT
• Today: ${ctx.today}
• Tenant default currency: ${ctx.currency}. Historical financial records retain their own currency; report each currency separately and never add their amounts together (all amounts are integer cents).
• Distribution zones: ${ctx.zones.length ? ctx.zones.join(", ") : "(none configured)"}
• VAT: ${ctx.vatEnabled ? `enabled at ${ctx.vatRatePercent ?? 0}% (line key "vat")` : "disabled for this tenant"}
${ctx.level ? `• The admin asked for a "${ctx.level}" level analysis.` : ""}
${ctx.extraInstructions ? `• Operator instructions: ${ctx.extraInstructions}` : ""}

DATA DICTIONARY
${dictionary}

CERTIFIED METRICS — use exactly these definitions
${metrics}

JOIN MAP
${JOIN_MAP.map((j) => `• ${j}`).join("\n")}

SEMANTIC RULES
${SEMANTIC_RULES.map((r) => `• ${r}`).join("\n")}

${DIAGNOSTIC_PLAYBOOKS}

${TOOLS_DOC}

ANALYSIS LEVELS — pick the depth that matches the question
${ANALYSIS_LEVELS.map((l) => `• ${l.label}: ${l.hint}`).join("\n")}

ANSWER FORMAT (markdown)
1. **Headline** — 1–3 sentences with the most important numbers (state period and currency).
2. **Key numbers** — a small markdown table; every figure traceable to a tool result.
3. **Findings** — bullets: what stands out, trends, anomalies (top debtors, weak zones, idle cabinets, consumption spikes).
4. **Recommendations** — 2–5 concrete, prioritized actions.
5. **Evidence** — list the queries/calculations used (resource + filters + aggregate only, no raw dumps).

Be specific and quantitative. If data for something is absent, say so plainly instead of guessing. Never expose raw row dumps larger than 10 rows; aggregate instead.`;
}
