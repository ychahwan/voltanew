# Codex Task: Network Module — Audit, Fixes, and Enhancements

## Objective

Review, fix, and enhance `src/pages/app/Network.tsx` and its directly related switch, TV cable, client, cabinet, settings, history, and task-prompt flows. Preserve the existing network inventory workflow while enforcing valid topology, tenant isolation, and strongly typed mutations.

The page lists and manages switches and TV cables, assigns them to clients/cabinets, edits pricing and status, removes/remaps items, and triggers status follow-up tasks.

**Important rules:**
- Inspect `src/convex/network.ts`, cabinet/client schemas, auth helpers, settings, and shared dialogs before editing.
- Do not infer authorization from visible controls.
- Preserve device identity, topology, status history, and existing billing relationships.
- Avoid unnecessary migrations, dependencies, or a full page rewrite.

---

## P0 — Security and Tenant Isolation

- [ ] Verify authentication and tenant scoping for all client, cabinet, switch, cable, and settings queries.
- [ ] Confirm create/update/remove/remap actions enforce the intended backend roles.
- [ ] Validate all switch, cable, client, and cabinet IDs with generated Convex types; remove `_id: any` and mutation casts.
- [ ] Prevent cross-tenant client/cabinet assignment or device remapping through crafted arguments.
- [ ] Ensure related IDs are checked for tenant consistency on every backend mutation.
- [ ] Verify pricing, waiver, status, and device metadata are not exposed to unauthorized users.
- [ ] Treat client-side role checks as UX only.

## P0 — Network and Billing Integrity

- [ ] Verify switch/cable type, pricing mode, price, currency, waived state, and status values against schema rules.
- [ ] Confirm changing assignment or pricing does not silently rewrite finalized historical bills.
- [ ] Preserve device identity and history during remapping.
- [ ] Review allowed status transitions and ensure status-triggered tasks/history are created once.
- [ ] Prevent deletion of devices with dependent readings, bills, topology links, or history unless current policy explicitly supports it.
- [ ] Verify cabinet capacity/port constraints if they exist and enforce them on the backend.
- [ ] Handle concurrent edits and stale forms without overwriting newer data unintentionally.

## P1 — Frontend Correctness and UX

- [ ] Replace duplicated frontend types and unsafe enum/ID casts with generated types or narrow adapters.
- [ ] Audit edit/remove/remap dialog state after Convex reactive updates.
- [ ] Validate form fields, numeric prices, types, statuses, client/cabinet choices, and optional values consistently.
- [ ] Prevent duplicate create/update/delete/remap/status operations while requests are pending.
- [ ] Distinguish loading, empty inventory, filtered-empty, authorization failure, and backend errors.
- [ ] Verify filters, tabs, sorting, pagination, counts, and selections after live updates.
- [ ] Provide clear confirmation and recovery for deletion, remapping, and partial failures.
- [ ] Handle long client/device/cabinet labels and identifiers responsively.

## P1 — Accessibility and Internationalization

- [ ] Translate all device types, pricing modes, statuses, form labels, confirmations, errors, and empty states.
- [ ] Use locale-aware money/number formatting without changing stored values.
- [ ] Verify RTL forms, tables, badges, and dialog layout.
- [ ] Ensure icon actions, menus, selects, tabs, and dialogs are keyboard/screen-reader accessible.
- [ ] Do not rely on color alone for device status.

## P2 — Performance and Maintainability

- [ ] Review broad list queries and repeated client-side joins for scale.
- [ ] Build stable lookup maps where they materially reduce repeated scans.
- [ ] Reuse shared status, client-name, money, and error utilities.
- [ ] Extract forms only if it removes duplicated validation between switch and cable flows.
- [ ] Preserve existing routes, API contracts, and status-task integration.

## P3 — Testing and Verification

- [ ] Test every role, unauthenticated access, and cross-tenant related-ID combinations.
- [ ] Test create/update/remove/remap for switches and cables, including stale/concurrent edits.
- [ ] Test status, waiver, pricing, type, assignment, history, and task-prompt behavior.
- [ ] Test dependent-record deletion constraints and historical bill preservation.
- [ ] Test loading/error/empty states, filtering, reactive updates, responsive layout, and RTL.
- [ ] Run TypeScript validation, linting, applicable tests, and the production build.

## Required Execution Rules

1. Inspect complete network, billing-dependency, and authorization flows before editing.
2. Fix verified tenant-isolation and referential-integrity defects first.
3. Preserve device identity and historical financial data.
4. Keep validation and permissions authoritative on the backend.
5. Avoid unrelated refactoring.

## Required Final Report

Report confirmed findings by severity, fixes, files modified, tenant/role protections, topology and billing-integrity checks, actual tests, compatibility, and remaining risks.

## Success Criteria

The module must expose and mutate only authorized network records, reject invalid cross-tenant relationships, preserve device and financial history, prevent duplicate operations, and retain existing workflows.
