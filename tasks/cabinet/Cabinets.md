# Codex Task: Cabinets Module — Audit, Fixes, and Enhancements

## Objective

Review, fix, and enhance `src/pages/app/Cabinets.tsx` and its directly related cabinet, connection, settings, status-task, and authorization logic. Preserve existing cabinet management while ensuring tenant isolation, valid topology, reliable actions, and strong typing.

The page lists cabinets and device counts, creates and edits cabinets, changes status, removes cabinets, and displays cabinet connections.

**Important rules:**
- Inspect cabinet/network Convex functions, schema indexes, auth helpers, limits, and shared components before editing.
- Confirm backend behavior before treating frontend casts or state as defects.
- Preserve established status and hierarchy rules.
- Avoid unnecessary migrations, dependencies, and visual rewrites.

---

## P0 — Security and Tenant Isolation

- [ ] Verify every cabinet list, count, connection, create, update, status, and remove operation requires authentication and tenant scoping.
- [ ] Confirm backend role enforcement matches the intended tenant admin, platform admin, and office operator policy.
- [ ] Validate parent cabinet IDs and all mutation IDs with generated Convex types.
- [ ] Prevent cross-tenant parent assignment, status changes, deletion, or connection disclosure.
- [ ] Remove unsafe `as any` mutation payloads and duplicated response types where generated types suffice.
- [ ] Ensure UI permissions are presentation only and cannot be bypassed with direct Convex calls.

## P1 — Hierarchy and Lifecycle Correctness

- [ ] Verify cabinet parent assignment cannot create self-parenting, cycles, or orphaned hierarchy.
- [ ] Confirm deletion behavior for cabinets that contain devices, child cabinets, or active connections.
- [ ] Review status transition rules and ensure client/device status is not accidentally implied or overwritten.
- [ ] Confirm device counts and connection summaries remain correct after reactive updates.
- [ ] Verify create/edit forms distinguish omitted, null, and unchanged parent/status values correctly.
- [ ] Prevent duplicate create/update/status/delete operations while requests are in flight.
- [ ] Confirm status-triggered task creation uses valid tenant context and cannot duplicate prompts unexpectedly.

## P1 — Frontend Correctness and UX

- [ ] Distinguish loading, empty list, authorization failure, and backend error states.
- [ ] Audit selected/editing/deleting state for stale rows after live query updates.
- [ ] Validate required fields, normalized names/codes, zone values, coordinates, and limits consistently with the backend.
- [ ] Provide clear confirmation and recovery for destructive operations.
- [ ] Verify search, sorting, pagination, connection view, responsive layout, and long labels.
- [ ] Ensure link targets remain valid when records are deleted or inaccessible.

## P1 — Accessibility and Internationalization

- [ ] Translate headings, form labels, status text, confirmations, validation, and empty/error messages.
- [ ] Use human-readable localized status labels instead of raw backend values.
- [ ] Verify RTL form/table alignment.
- [ ] Ensure dialogs are labelled, icon actions have accessible names, and status is not color-only.
- [ ] Preserve keyboard access for rows, menus, search, and destructive confirmations.

## P2 — Performance and Maintainability

- [ ] Review whether list, counts, and connections queries duplicate work or return excess data.
- [ ] Stabilize derived option lists and avoid repeated whole-list scans where meaningful.
- [ ] Reuse schema-derived types and shared status formatting.
- [ ] Keep the page readable by extracting components only where behavior boundaries are clear.
- [ ] Preserve existing routes and backend contracts.

## P3 — Testing and Verification

- [ ] Test all roles, unauthenticated access, and cross-tenant ID attempts.
- [ ] Test create/edit validation, parent cycles, device/child deletion constraints, and status transitions.
- [ ] Test reactive device counts and connection rendering.
- [ ] Test duplicate-submit prevention and concurrent record changes.
- [ ] Test loading, empty, error, long-content, mobile, and RTL states.
- [ ] Run TypeScript validation, linting, applicable tests, and the production build.

## Required Execution Rules

1. Inspect related frontend/backend topology and authorization code before editing.
2. Fix verified tenant-isolation and hierarchy-integrity issues first.
3. Preserve established cabinet lifecycle rules.
4. Keep validation authoritative on the backend.
5. Avoid unrelated refactoring.

## Required Final Report

Report confirmed issues by severity, fixes, files modified, authorization/tenant protections, hierarchy and lifecycle verification, actual test results, compatibility, and remaining risks.

## Success Criteria

The module must list and mutate only authorized cabinets, preserve a valid hierarchy, represent device connections accurately, prevent duplicate/destructive mistakes, and remain compatible with existing cabinet workflows.
