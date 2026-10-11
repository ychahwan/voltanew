# Codex Task: Client Detail Module — Audit, Fixes, and Enhancements

## Objective

Review, fix, and enhance `src/pages/app/ClientDetail.tsx` and the directly related client, billing, network, settings, history, and account-linking flows. Protect customer data and financial accuracy while preserving established behavior.

The page displays and edits client details, account linkage, services/devices, bills and payment state, status history, bill overrides, and previous-balance settlement.

**Important rules:**
- Inspect client, bill, payment, network, and settings Convex functions and schemas before editing.
- Treat customer identity, contact, service, network, and billing information as tenant-confidential.
- Do not alter financial or status rules without backend evidence.
- Preserve historical records and existing routes.

---

## P0 — Security and Tenant Isolation

- [ ] Validate the route client ID before querying; replace `id as any` and broad `Detail = any` types.
- [ ] Verify client detail, bills, services, settings, and history are scoped to the authenticated tenant and, for customers, the correct linked account.
- [ ] Confirm update, unlink, bill override, previous settlement, and service status/waiver mutations enforce backend permissions.
- [ ] Prevent cross-tenant bill, switch, cable, user-link, or client IDs from being combined in mutations.
- [ ] Ensure sensitive contact/account details are not returned to unauthorized roles.
- [ ] Verify UI `isAdmin` checks never substitute for backend authorization.

## P0 — Financial and Historical Integrity

- [ ] Verify bill totals, paid/due amounts, payment state, and previous-balance calculations against authoritative backend records.
- [ ] Review unpaid, partial, paid, overpaid, voided, refunded/reversed, and adjusted states supported by the schema.
- [ ] Confirm `settlePrevious` cannot double-settle, settle the wrong bill, or race with another payment.
- [ ] Ensure status overrides are permissioned, auditable, and do not silently rewrite payment history.
- [ ] Verify bill print/view actions use the intended bill and handle inaccessible records.
- [ ] Preserve historical client and service context where finalized financial documents require it.

## P1 — Client and Service Correctness

- [ ] Verify client update validation for names, codes, phones, address fields, zone, status, and other editable data.
- [ ] Review unlink behavior so it cannot detach the wrong user or leave inconsistent account state.
- [ ] Confirm service status and waived-state changes target the correct cable/switch and follow backend rules.
- [ ] Prevent duplicate updates, settlements, overrides, and unlink actions.
- [ ] Handle concurrent deletion or changes to the client, bill, or network service.
- [ ] Verify tabs, counts, latest/previous bill selection, and status badges update correctly with Convex reactivity.

## P1 — Frontend UX, Accessibility, and i18n

- [ ] Distinguish invalid ID, loading, not found, unauthorized, error, and legitimate empty related data.
- [ ] Keep dialog state synchronized with the active client/bill/service after reactive updates.
- [ ] Provide explicit confirmation and recovery for unlinking, overrides, settlements, and service changes.
- [ ] Translate all client, service, billing, dialog, status, and validation text.
- [ ] Use locale-aware money, dates, and billing periods with correct RTL layout.
- [ ] Ensure tab semantics, tables, dialogs, badges, links, and icon controls are keyboard/screen-reader accessible.
- [ ] Handle long names, addresses, codes, and amounts responsively.

## P2 — Type Safety, Performance, and Maintainability

- [ ] Replace duplicated frontend bill/detail types and unsafe assertions with inferred generated types or verified adapters.
- [ ] Reuse authoritative financial/status helpers instead of duplicating business logic.
- [ ] Review broad network list queries and derived filtering for efficiency.
- [ ] Avoid stale closures and repeated whole-list scans.
- [ ] Extract sections only when it improves testability without altering behavior.

## P3 — Testing and Verification

- [ ] Test malformed, nonexistent, unauthorized, cross-tenant, and customer-account client IDs.
- [ ] Test client edits, unlinking, service status/waiver changes, and concurrent updates.
- [ ] Test every supported financial state, previous settlement, duplicate submission, and override permissions.
- [ ] Test reactive bill/service updates, empty states, and missing related records.
- [ ] Test locale/RTL, responsive layout, and accessibility-critical interactions.
- [ ] Run TypeScript validation, linting, applicable tests, and the production build.

## Required Execution Rules

1. Inspect complete client, service, and financial flows before editing.
2. Fix verified authorization and financial-integrity defects first.
3. Keep business rules and calculations authoritative on the backend.
4. Preserve historical accuracy and backward-compatible routes.
5. Avoid unrelated refactoring or migrations.

## Required Final Report

Report confirmed issues by severity, fixes, files modified, data-access protections, financial and historical verification, client/service lifecycle checks, actual tests, compatibility, and unresolved risks.

## Success Criteria

The page must expose only the authorized customer record, preserve accurate billing and service state, reject invalid/cross-tenant IDs, prevent duplicate sensitive actions, and retain the existing client-detail workflow.
