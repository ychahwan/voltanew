# Codex Task: Meter Readings Module — Audit, Fixes, and Enhancements

## Objective

Review, fix, and enhance `src/pages/app/Readings.tsx` and its directly related reading, switch, client, billing-period, validation, and authorization logic. Preserve current manual reading workflows while ensuring tenant isolation, valid chronology, and billing-safe data.

The page lists readings by period and supports recording, editing, and removing readings associated with switches and clients.

**Important rules:**
- Inspect reading/network/billing schemas and Convex functions, period hooks, authorization, and downstream bill generation before editing.
- Meter readings can affect financial records; do not change validation or derived consumption rules without evidence.
- Preserve audit/history expectations and finalized-bill integrity.
- Avoid unnecessary dependencies or schema changes.

---

## P0 — Security and Tenant Isolation

- [ ] Verify reading, switch, and client queries require authentication and tenant scoping.
- [ ] Confirm record/update/remove mutations enforce intended roles on the backend.
- [ ] Validate reading and switch IDs with generated Convex types; remove `as any` casts and manual response models where possible.
- [ ] Prevent cross-tenant switch/client/reading combinations through crafted mutation arguments.
- [ ] Ensure customers cannot read or mutate other customers' meter data.
- [ ] Verify sensitive operational/pricing fields are not returned unnecessarily.

## P0 — Reading and Billing Integrity

- [ ] Verify one-reading-per-switch/period uniqueness and concurrency handling.
- [ ] Validate current values for finite numbers, precision, allowed range, rollover/reset rules, and negative consumption according to existing policy.
- [ ] Confirm previous-reading selection is chronological and tenant/device correct.
- [ ] Review behavior when editing/removing readings used by generated or finalized bills.
- [ ] Ensure mutations do not silently invalidate historical bill calculations; block or use the established correction workflow.
- [ ] Preserve original timestamps/actors and required audit history on edits.
- [ ] Prevent duplicate recording from repeated submissions or concurrent users.

## P1 — Period and Frontend Correctness

- [ ] Validate year/month inputs and business timezone boundaries.
- [ ] Distinguish loading, no switches, no readings for period, filtered-empty, unauthorized, and error states.
- [ ] Audit edit/delete dialog state for stale records after reactive updates.
- [ ] Revalidate the live reading before update/removal and handle conflicts clearly.
- [ ] Disable repeated save/delete actions and report unknown outcomes safely.
- [ ] Verify switch-client labels, sorting, filtering, period navigation, and consumption display.
- [ ] Handle unassigned switches, missing clients, missing previous readings, and deleted related records.

## P1 — Accessibility and Internationalization

- [ ] Translate all fields, validation messages, periods, statuses, confirmations, errors, and empty states.
- [ ] Use locale-aware numbers/dates without accepting ambiguous numeric input.
- [ ] Verify RTL forms/tables and numeric-column alignment.
- [ ] Ensure dialogs, inputs, row actions, and destructive confirmations are keyboard/screen-reader accessible.
- [ ] Do not use color alone for validation or reading state.

## P2 — Performance and Maintainability

- [ ] Replace unsafe query assertions with generated types or narrow view models.
- [ ] Review broad switch/client queries and repeated joins for efficiency.
- [ ] Reuse central reading validation and period helpers across manual and worksheet flows.
- [ ] Keep validation authoritative on the backend and avoid duplicated divergent formulas.
- [ ] Preserve existing routes and bill-generation contracts.

## P3 — Testing and Verification

- [ ] Test all roles, unauthenticated access, customer scoping, and cross-tenant IDs.
- [ ] Test duplicate period readings, concurrency, malformed IDs, and stale edits.
- [ ] Test zero, negative, decimal, huge, rollover/reset, missing-previous, and out-of-order readings according to policy.
- [ ] Test edit/remove constraints after bill generation and historical audit behavior.
- [ ] Test period boundaries, reactive updates, loading/error/empty states, RTL, and accessibility.
- [ ] Run TypeScript validation, linting, applicable tests, and the production build.

## Required Execution Rules

1. Inspect reading-to-billing behavior before editing.
2. Fix verified authorization and billing-integrity defects first.
3. Preserve finalized financial history and existing reading rules.
4. Keep validation authoritative on the backend.
5. Avoid unrelated refactoring.

## Required Final Report

Report confirmed findings by severity, fixes, files modified, tenant/role protections, reading and billing-integrity verification, actual tests, compatibility, and unresolved meter-policy questions.

## Success Criteria

The module must manage only authorized readings, enforce valid device/period relationships, prevent duplicates and unsafe historical edits, and preserve compatibility with existing billing generation.
