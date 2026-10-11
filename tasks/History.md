# Codex Task: Settings History Module — Audit, Fixes, and Enhancements

## Objective

Review, fix, and enhance `src/pages/app/History.tsx` and the directly related event-history queries and deletion mutations. Preserve the audit/history purpose of the page while ensuring authorized visibility, safe deletion, accurate parsing, and reliable filtering.

The page loads settings-change events, derives change kinds from summaries, filters records, selects rows, and deletes selected, filtered, or all history.

**Important rules:**
- Inspect `src/convex/events.ts`, event schema/indexes, event writers, auth policy, and shared table behavior before editing.
- Audit history is security- and operations-sensitive; do not weaken retention or delete records without explicit existing policy.
- Do not assume free-form summary text is a stable data model.
- Preserve existing filters and deletion semantics unless a defect is confirmed.

---

## P0 — Security and Audit Integrity

- [ ] Verify settings-history queries and all deletion mutations require the intended administrative role and tenant scope.
- [ ] Confirm event IDs are validated with generated Convex types and remove `selected as any`.
- [ ] Prevent cross-tenant event disclosure or deletion through crafted IDs or filter arguments.
- [ ] Ensure bulk deletion is backend-authorized per record and handles mixed invalid/unauthorized IDs safely.
- [ ] Verify actor identity, tenant, timestamp, and change metadata cannot be spoofed by client input.
- [ ] Confirm retention/deletion behavior complies with existing product policy; if unclear, preserve data and document the decision.

## P1 — Parsing, Filtering, and Deletion Correctness

- [ ] Review `kindOf` and `parseChange` against every event summary format currently written by the backend.
- [ ] Avoid presenting incorrectly parsed names/from/to values as authoritative structured data.
- [ ] Prefer structured event fields when available; preserve compatibility with legacy summaries.
- [ ] Verify timestamps, ordering, and relative-time display use the correct source and locale.
- [ ] Ensure selected rows remain valid across filters, pagination, reactive updates, and deletions.
- [ ] Confirm “delete filtered” deletes exactly the intended server-side record set or clearly represents client-visible scope.
- [ ] Prevent duplicate deletion operations and report partial/missing results accurately.
- [ ] Require distinct, clear confirmation for selected, filtered, and all-history deletion.

## P1 — Frontend UX, Accessibility, and i18n

- [ ] Distinguish loading, no history, filtered-empty, authorization failure, and backend error states.
- [ ] Provide safe recovery when deletion partially succeeds or the query updates concurrently.
- [ ] Translate event kinds, filters, dates, confirmations, errors, and empty states.
- [ ] Verify RTL layout and locale-aware absolute/relative dates.
- [ ] Ensure selection controls, filters, destructive dialogs, and timeline/table content are keyboard and screen-reader accessible.
- [ ] Do not rely on color alone to identify event kinds.

## P2 — Type Safety, Performance, and Maintainability

- [ ] Replace manual query assertions with generated Convex return types.
- [ ] Review unbounded history queries; add pagination/limits only if consistent with product and backend patterns.
- [ ] Avoid reparsing or refiltering the full list unnecessarily.
- [ ] Centralize event-kind mapping only if it matches the actual event contract.
- [ ] Keep legacy history display backward compatible.

## P3 — Testing and Verification

- [ ] Test unauthenticated, unauthorized, authorized, and cross-tenant history access/deletion.
- [ ] Test every currently emitted summary format plus malformed and legacy events.
- [ ] Test selected/filtered/all deletion, duplicates, missing IDs, concurrent changes, and partial failure.
- [ ] Test ordering, timestamps, filters, loading/error/empty states, RTL, and accessibility.
- [ ] Run TypeScript validation, linting, applicable tests, and the production build.

## Required Execution Rules

1. Inspect event writers and readers before changing parsing or deletion.
2. Fix verified access-control and audit-integrity defects first.
3. Preserve history when retention policy is ambiguous.
4. Keep authorization authoritative on the backend.
5. Avoid unrelated refactoring or event-format migration.

## Required Final Report

Report confirmed issues by severity, fixes, files modified, audit/tenant protections, parsing and deletion verification, tests actually run, compatibility with legacy events, and remaining policy questions.

## Success Criteria

The module must display only authorized history, represent events accurately, delete only explicitly intended records, preserve legacy compatibility, and remain usable for large or malformed histories.
