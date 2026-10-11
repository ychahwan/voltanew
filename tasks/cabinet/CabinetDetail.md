# Codex Task: Cabinet Detail Module — Audit, Fixes, and Enhancements

## Objective

Review, fix, and enhance `src/pages/app/CabinetDetail.tsx` and the directly related cabinet, network, upload, history, settings, and task-prompt flows. Preserve established network-management behavior while making the page secure, typed, reliable, and maintainable.

The page loads cabinet detail, clients, cabinets, switches, TV cables, settings, photos, topology information, status history, and network-management dialogs.

**Important rules:**
- Inspect `src/convex/cabinets.ts`, `src/convex/network.ts`, schema definitions, storage upload flow, auth policy, and reused components before editing.
- Do not assume client-side role checks provide security.
- Preserve topology relationships and status history.
- Do not rewrite working shared components or introduce dependencies without need.

---

## P0 — Security and Data Integrity

- [ ] Validate the route cabinet ID before executing queries or mutations; replace `id as any` with generated `Id<"cabinets">` handling.
- [ ] Verify cabinet detail, photos, switches, cables, clients, and settings are scoped to the authenticated tenant.
- [ ] Confirm create/update/remove/clear-history/photo operations enforce backend roles matching `canManageNetwork`.
- [ ] Ensure referenced client, cabinet, storage, switch, and cable IDs belong to the same tenant.
- [ ] Prevent a crafted request from moving a device across tenants or attaching another tenant's uploaded file.
- [ ] Review signed upload URL use, content validation, size limits, orphan cleanup, and error handling.
- [ ] Remove broad `Detail = any`, unsafe enum casts, and response assertions using generated types or narrow view models.

## P1 — Network and Topology Correctness

- [ ] Verify parent/child cabinet relationships cannot create self-links, cycles, or invalid hierarchy edges.
- [ ] Confirm moving switches and cables updates topology consistently and preserves device identity/history.
- [ ] Review status transitions, waived state, pricing mode, switch type, ports, and client assignment against backend validation.
- [ ] Ensure down-switch counts and cabinet tree state stay correct after reactive updates.
- [ ] Verify switch-history clearing targets only the intended authorized device and has adequate confirmation.
- [ ] Confirm status-triggered follow-up task prompts cannot create duplicate tasks or use missing tenant context.
- [ ] Handle deleted, inaccessible, or concurrently changed cabinets/devices without stale mutations.

## P1 — Frontend Reliability and UX

- [ ] Distinguish invalid route ID, loading, not found, unauthorized, query failure, and empty related data.
- [ ] Audit dialog state so edits always apply to the currently selected item.
- [ ] Disable repeated submissions for create, update, remove, photo, move, and status actions.
- [ ] Ensure upload previews and file inputs reset correctly after success, cancellation, or failure.
- [ ] Provide actionable recovery when an upload succeeds but the record update fails.
- [ ] Verify tab state, deep links, navigation, scrolling, and responsive behavior.
- [ ] Handle long names, addresses, codes, and topology labels without overflow.

## P1 — Accessibility and Internationalization

- [ ] Translate all user-facing status, topology, upload, confirmation, dialog, and empty-state text.
- [ ] Replace raw backend status/type values with localized human-readable labels.
- [ ] Verify RTL alignment for forms, tabs, tables, and topology details.
- [ ] Ensure image controls have meaningful labels/alt text and destructive actions are clearly described.
- [ ] Ensure dialogs and interactive rows are keyboard accessible and status is not color-only.

## P2 — Performance and Maintainability

- [ ] Review broad list queries and derived maps for unnecessary reads or repeated scans.
- [ ] Memoize only expensive stable derivations; avoid stale memo dependencies.
- [ ] Reuse generated Convex return types and shared network status helpers.
- [ ] Extract tightly scoped form or topology components only if it materially improves clarity.
- [ ] Preserve current routes, shared dialogs, and backend contracts.

## P3 — Testing and Verification

- [ ] Test malformed, nonexistent, cross-tenant, and unauthorized cabinet IDs.
- [ ] Test create/update/move/remove operations and invalid cross-tenant references.
- [ ] Test topology cycle prevention and reactive count/tree updates.
- [ ] Test photo upload, replacement, removal, failure recovery, file limits, and orphan handling.
- [ ] Test role permissions, status changes, history clearing, and follow-up task prompts.
- [ ] Run TypeScript validation, linting, applicable tests, and the production build.

## Required Execution Rules

1. Inspect all directly related frontend/backend flows before editing.
2. Fix verified authorization, ID-handling, and topology-integrity defects first.
3. Preserve existing device identity, history, and business rules.
4. Keep validation authoritative on the backend.
5. Avoid unrelated refactoring.

## Required Final Report

Report confirmed issues by severity, fixes implemented, files modified, tenant and role protections, topology/data-integrity checks, upload handling, tests actually run, compatibility, and remaining risks.

## Success Criteria

The page must expose and mutate only authorized tenant data, reject invalid references and topology changes, handle uploads safely, remain fully typed, and preserve the existing cabinet-detail workflow.
