# Codex Task: Bills Module — Audit, Fixes, and Enhancements

## Objective

Review, fix, and enhance `src/pages/app/Bills.tsx` and its directly related Convex billing, payment, numbering, settings, and printing functions. Deliver production-grade financial correctness without changing established business rules without evidence.

The page generates bills, lists billing periods, records payments, prints records, assigns bill numbers, overrides statuses, and voids or deletes bills. It also displays overdue and ageing summaries.

**Important rules:**
- Inspect bill/payment schemas, generation logic, status derivation, numbering, currency units, and authorization before editing.
- Never treat frontend calculations as authoritative when backend records exist.
- Preserve historical bill and payment accuracy.
- Do not conflate a bill, payment receipt, and account statement.
- Reuse existing formatting and UI conventions; avoid unnecessary migrations or dependencies.

---

## P0 — Security and Tenant Isolation

- [ ] Verify authentication, role authorization, and tenant scoping for every bills, payments, settings, clients, and bill-number operation used by this page.
- [ ] Confirm customers see only their own bills and cannot manipulate period or ID arguments to access another account.
- [ ] Confirm collectors and office operators cannot perform admin-only generation, numbering, override, void, or delete operations.
- [ ] Validate all bill, client, and payment IDs with generated Convex types; remove `as any` ID casts.
- [ ] Ensure mixed-tenant or inaccessible IDs fail safely in single and batch operations.
- [ ] Verify frontend role checks mirror backend policy but are never the security boundary.

## P0 — Financial Integrity

- [ ] Verify stored money units, supported currencies, rounding, and formatting end to end.
- [ ] Confirm bill totals, paid amounts, due amounts, overdue totals, and ageing buckets come from consistent authoritative records.
- [ ] Review status derivation for unpaid, partial, paid, overpaid, voided, refunded, reversed, adjusted, and deleted records.
- [ ] Ensure payment recording is idempotent or otherwise protected from accidental double submission.
- [ ] Verify a collection cannot exceed allowed amounts unless overpayment is an intentional business rule.
- [ ] Confirm voiding or deleting a bill with payments cannot corrupt ledgers or historical references.
- [ ] Verify overrides are permissioned, auditable, explicit, and do not silently rewrite transaction history.
- [ ] Confirm bill generation cannot create duplicates for the same client, service, and period during retries or concurrent requests.

## P1 — Numbering, Periods, and Lifecycle

- [ ] Verify bill numbers are unique in the correct tenant scope and stable after assignment.
- [ ] Review missing-number assignment for concurrency, partial failure, and repeat execution.
- [ ] Validate year/month input and prevent invalid, future, duplicate, or incomplete periods according to current rules.
- [ ] Confirm bulk void and generation operations report partial failures accurately.
- [ ] Preserve explicit confirmation for destructive bulk actions and prevent duplicate clicks.
- [ ] Verify deleted and voided records are represented consistently across lists, print views, summaries, and client detail.

## P1 — Frontend Correctness and UX

- [ ] Replace unsafe query-response assertions with inferred generated types or narrow adapters.
- [ ] Audit hooks, dialog state, selected rows, and reactive updates for stale data or operations against the wrong bill.
- [ ] Ensure payment and override dialogs revalidate the live bill before submission.
- [ ] Distinguish loading, empty periods, query failure, authorization failure, and successful zero-value results.
- [ ] Provide clear busy states and disable repeated generation, collection, numbering, void, and delete operations.
- [ ] Verify receipt/print navigation uses valid IDs and handles missing or inaccessible records.
- [ ] Check filters, sorting, selection, pagination, responsive tables, and long client/bill identifiers.

## P1 — Internationalization and Accessibility

- [ ] Translate all headings, statuses, confirmations, validation messages, and financial labels.
- [ ] Use locale-aware dates, periods, numbers, and currency display without changing stored values.
- [ ] Verify RTL layouts and financial-column alignment.
- [ ] Ensure dialogs have labels/descriptions, actions are keyboard accessible, and status is not conveyed by color alone.

## P2 — Maintainability and Performance

- [ ] Centralize bill status and financial display logic only where an existing authoritative helper can be reused.
- [ ] Avoid duplicate client/payment lookups and N+1 backend reads.
- [ ] Stabilize query arguments and derived collections.
- [ ] Split oversized presentation sections only when it improves verification and does not change behavior.
- [ ] Keep batch limits and existing routes backward compatible unless a confirmed defect requires change.

## P3 — Testing and Verification

- [ ] Test tenant isolation and every role's allowed/denied operations.
- [ ] Test bill generation retries/concurrency, numbering, voiding, deletion rules, and status overrides.
- [ ] Test unpaid, partial, paid, overpaid, voided, refunded/reversed, and multi-currency cases supported by the schema.
- [ ] Test payment duplicate prevention and authoritative balance updates.
- [ ] Test print integration, invalid IDs, missing records, and reactive updates.
- [ ] Run TypeScript validation, linting, applicable tests, and the production build.

## Required Execution Rules

1. Inspect complete frontend/backend billing and payment flows before editing.
2. Fix confirmed security and financial-integrity defects first.
3. Do not invent or alter accounting rules without evidence; preserve safe current behavior and document ambiguity.
4. Keep calculations authoritative on the backend.
5. Avoid unrelated refactoring and unnecessary schema changes.

## Required Final Report

Report confirmed issues by severity, fixes implemented, files modified, security and tenant-isolation verification, financial calculations and statuses checked, actual test results, compatibility, and unresolved business decisions.

## Success Criteria

The module must expose only authorized bills, prevent duplicate or invalid financial operations, preserve stable identifiers and history, display authoritative balances and statuses, and remain compatible with existing billing, collection, and printing workflows.
