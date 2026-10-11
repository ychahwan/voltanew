# Codex Task: Collections Module — Audit, Fixes, and Enhancements

## Objective

Review, fix, and enhance `src/pages/app/Collections.tsx` and the directly related payment, bill, client, authorization, and financial-summary logic. Make collection review accurate, tenant-safe, concurrency-safe, and auditable without changing established payment rules.

The page lists payments with bills, computes totals by currency, filters pending records, and supports single or bulk approval and rejection.

**Important rules:**
- Inspect payment/bill schemas and Convex functions, status transitions, totals utilities, indexes, and auth helpers before editing.
- Backend payment records are authoritative.
- Do not merge currencies, silently alter money units, or rewrite payment history.
- Preserve the current review workflow and batch behavior unless a defect is confirmed.

---

## P0 — Security and Tenant Isolation

- [ ] Verify authentication and tenant scoping for payment lists, client lookups, totals, approval, bulk approval, and rejection.
- [ ] Confirm only authorized reviewer roles can approve/reject and that direct mutation calls enforce this.
- [ ] Validate payment IDs with generated Convex types; remove `as any` bulk and single-ID casts.
- [ ] Ensure a batch containing cross-tenant, missing, duplicate, or unauthorized IDs cannot leak information or partially bypass policy.
- [ ] Verify client and bill details returned with payments belong to the same tenant and are field-minimized for the viewer.
- [ ] Confirm customer/collector roles cannot access administrative aggregate data unless explicitly intended.

## P0 — Financial and Status Integrity

- [ ] Verify each payment amount, currency, bill association, and status against authoritative backend records.
- [ ] Confirm totals are grouped by currency and use consistent integer units and rounding.
- [ ] Review pending, approved, rejected, refunded, reversed, duplicate, and deleted states supported by the schema.
- [ ] Ensure approval/rejection is idempotent or rejects stale status transitions safely.
- [ ] Prevent double approval from concurrent reviewers, bulk/single overlap, retries, or repeated clicks.
- [ ] Verify approving a payment updates bill paid/due/status values transactionally and cannot overstate received funds.
- [ ] Ensure rejection reasons and reviewer metadata are preserved as required for auditability.
- [ ] Confirm totals and visible summaries label their scope accurately and do not mix filtered, visible, and global values.

## P1 — Batch and Frontend Correctness

- [ ] Preserve deterministic selected-row behavior across filtering, sorting, pagination, and reactive updates.
- [ ] Detect duplicate, stale, missing, or already-processed IDs before and during bulk operations.
- [ ] Report partial batch outcomes accurately instead of presenting all-or-nothing success when not true.
- [ ] Review the 500-item chunking behavior for ordering, retry safety, and concurrent status changes.
- [ ] Disable repeated approval/rejection actions while pending and avoid conflicting single/bulk operations.
- [ ] Distinguish loading, empty, filtered-empty, authorization failure, and backend error states.
- [ ] Keep bill popups tied to the correct live record and handle deleted/inaccessible bills.

## P1 — Accessibility and Internationalization

- [ ] Translate statuses, totals, currencies, confirmations, filters, rejection reasons, and result messages.
- [ ] Format money and dates with established locale utilities while preserving exact values.
- [ ] Verify RTL tables and right-aligned monetary columns.
- [ ] Ensure selection controls, bulk actions, dialogs, and status badges are screen-reader and keyboard accessible.
- [ ] Avoid conveying approval state by color alone.

## P2 — Type Safety, Performance, and Maintainability

- [ ] Replace duplicated `Payment`/`Client` response models and assertions with generated types or narrow adapters.
- [ ] Review client-side maps and visible-row computations for correctness and stable dependencies.
- [ ] Avoid redundant totals queries or expensive whole-list scans where backend aggregation is authoritative.
- [ ] Reuse payment total/status utilities consistently.
- [ ] Keep batch limits and API contracts backward compatible.

## P3 — Testing and Verification

- [ ] Test reviewer/non-reviewer permissions, tenant isolation, and mixed-tenant batches.
- [ ] Test single and bulk approval/rejection, duplicates, stale states, retries, concurrent reviewers, and partial failure.
- [ ] Test bill balance/status updates for partial, full, overpayment, refund/reversal, and multi-currency scenarios supported by the schema.
- [ ] Test totals under filters, pagination, selection changes, and reactive updates.
- [ ] Test malformed IDs, missing bills/clients, empty/error states, and accessibility.
- [ ] Run TypeScript validation, linting, applicable tests, and the production build.

## Required Execution Rules

1. Inspect the complete payment-to-bill flow before editing.
2. Fix verified authorization and financial-integrity defects first.
3. Keep payment state transitions and totals authoritative on the backend.
4. Preserve audit history and existing batch semantics.
5. Avoid unrelated refactoring or schema changes.

## Required Final Report

Report findings by severity, fixes, files modified, role/tenant protections, financial and concurrency verification, batch behavior, tests actually run, compatibility, and remaining risks.

## Success Criteria

The module must expose only authorized payments, apply each review decision once, update bills accurately, report batch outcomes honestly, keep currencies separate, and preserve the existing collections workflow.
