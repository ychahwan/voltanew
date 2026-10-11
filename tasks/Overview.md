# Codex Task: Overview Dashboard — Audit, Fixes, and Enhancements

## Objective

Review, fix, and enhance `src/pages/app/Overview.tsx` and its directly related billing analytics, expenses, ageing, clients, cabinets, network, readings, events, settings, and demo-data flows. Ensure dashboard metrics are authorized, financially accurate, performant, and clearly scoped.

The page renders role-specific dashboards, financial charts and summaries, operational counts, recent events, quick actions, customer services/readings, and demo-data creation.

**Important rules:**
- Inspect every backing Convex query/action, aggregation definition, money unit, role policy, and shared period/format utility before editing.
- Never recompute or reinterpret authoritative financial aggregates casually in the browser.
- Keep currencies and time periods explicit.
- Preserve existing role-specific workflows and chart library choices.

---

## P0 — Security and Tenant Isolation

- [ ] Verify each dashboard query enforces authentication, role authorization, and tenant/customer scope independently.
- [ ] Confirm customer overview returns only the linked customer's cables, switches, readings, bills, and allowed settings.
- [ ] Ensure financial analytics, expenses, ageing, event history, and tenant-wide counts are not exposed to unauthorized roles.
- [ ] Verify quick-action visibility matches backend permissions but is not treated as the security boundary.
- [ ] Restrict demo-data creation to intended environments/roles and prevent cross-tenant writes or production misuse.
- [ ] Replace manual `Analytics` and assertion-heavy models with generated return types or verified adapters.

## P0 — Financial and Metric Integrity

- [ ] Document and verify every metric's source, scope, period, currency, unit, and inclusion/exclusion rules.
- [ ] Confirm billed, collected, outstanding, overdue, ageing, expense, and outcome values reconcile with authoritative records.
- [ ] Keep different currencies separate; do not sum them without an explicit approved conversion source.
- [ ] Verify voided, partial, refunded/reversed, overpaid, adjusted, and deleted records are handled consistently.
- [ ] Check month/year boundaries and business timezone behavior.
- [ ] Ensure charts and summary cards use the same filters and definitions and do not present stale/partial data as complete.
- [ ] Verify short-money formatting does not materially misrepresent amounts or hide currency.

## P1 — Role-Specific UX and Reliability

- [ ] Distinguish loading, legitimate zero values, no data, unauthorized sections, and query failures.
- [ ] Ensure one failed query does not misleadingly zero unrelated metrics.
- [ ] Audit chart tooltip, legend, color, responsive sizing, and empty-series behavior.
- [ ] Verify quick-action links are valid for the role and current route structure.
- [ ] Handle missing settings, clients, cabinets, services, readings, and events gracefully.
- [ ] Prevent duplicate demo-data actions and clearly report partial/unknown outcomes.
- [ ] Verify Convex reactive updates do not cause chart flicker, selection loss, or inconsistent cross-widget snapshots.

## P1 — Accessibility and Internationalization

- [ ] Translate metric titles, chart labels/tooltips, statuses, quick actions, errors, and empty states.
- [ ] Use locale-aware money, dates, periods, and numbers while retaining explicit currency.
- [ ] Verify RTL dashboard order/alignment and chart readability.
- [ ] Provide accessible names/descriptions for charts and textual summaries of essential data.
- [ ] Ensure color palettes have adequate contrast and do not encode meaning without text/symbols.

## P2 — Performance and Maintainability

- [ ] Review duplicated queries (including customer subviews) and consolidate only where permissions and cache behavior remain correct.
- [ ] Ensure backend aggregations use appropriate indexes and avoid N+1 reads.
- [ ] Stabilize chart data and expensive derived values.
- [ ] Reuse shared metric, money, period, and status utilities.
- [ ] Split dashboard sections only when it improves testability or role separation without changing behavior.

## P3 — Testing and Verification

- [ ] Test every role, unauthenticated access, customer scoping, and cross-tenant attempts.
- [ ] Reconcile dashboard metrics against known fixture bills, payments, expenses, and ageing cases.
- [ ] Test partial/paid/void/refund/overpayment and multi-currency cases supported by the schema.
- [ ] Test period/timezone boundaries, empty datasets, partial query failures, and reactive updates.
- [ ] Test demo-data authorization/idempotency and production safeguards.
- [ ] Test charts, responsive layout, RTL, contrast, keyboard access, and textual alternatives.
- [ ] Run TypeScript validation, linting, applicable tests, and the production build.

## Required Execution Rules

1. Inspect all metric definitions and data sources before editing.
2. Fix verified access-control and financial-reporting defects first.
3. Keep aggregations authoritative on the backend and currencies explicit.
4. Preserve role-specific dashboards and current routes.
5. Avoid cosmetic refactors that do not improve correctness.

## Required Final Report

Report confirmed findings by severity, fixes, files modified, role/tenant protections, metric reconciliation, actual test results, compatibility, and unresolved definition/business questions.

## Success Criteria

The dashboard must expose only authorized metrics, reconcile with source records, clearly state period/currency/scope, remain resilient to partial data, and preserve existing role-specific workflows.
