# Codex Task: Tenant Administration Module — Audit, Fixes, and Enhancements

## Objective

Review, fix, and enhance `src/pages/app/Tenants.tsx` and its directly related tenant listing, creation, archive, statistics, deletion, user provisioning, and platform-administration functions. Treat tenant lifecycle operations as high-risk and preserve isolation and recoverability.

The page allows platform administrators to list/create tenants, inspect statistics, archive/unarchive tenants, and perform tenant deletion.

**Important rules:**
- Inspect tenant/user schemas, every tenant-scoped table, deletion action, auth/session behavior, indexes, storage, scheduled jobs, and platform-admin policy before editing.
- Tenant deletion is destructive; do not broaden or execute it without explicit verified safeguards.
- Preserve existing tenant IDs, ownership, and lifecycle semantics.
- Avoid database migrations or cascade changes unless required to fix a confirmed integrity defect.

---

## P0 — Platform Authorization and Isolation

- [ ] Verify tenant list, stats, create, archive, and delete operations require authenticated platform-admin authorization on the backend.
- [ ] Confirm a tenant admin cannot escalate through direct Convex calls or crafted `tenantId` arguments.
- [ ] Validate tenant IDs with generated `Id<"tenants">` types; remove `as any` casts and manual action result assertions.
- [ ] Ensure tenant stats read only the requested tenant after authorization and do not leak record samples or sensitive values.
- [ ] Verify tenant creation cannot assign unauthorized roles, collide with normalized identifiers, or expose initial credentials.
- [ ] Confirm sessions for archived/deleted tenants are revoked or denied according to current auth architecture.

## P0 — Archive and Deletion Integrity

- [ ] Document the authoritative meaning of archived versus deleted and enforce it consistently across authentication, queries, jobs, and mutations.
- [ ] Require explicit, high-friction confirmation for permanent deletion, including unambiguous tenant identity.
- [ ] Revalidate the target immediately before archive/delete and prevent self/critical-system deletion where applicable.
- [ ] Audit deletion coverage for every tenant-scoped table, indexes, storage files, scheduled work, external resources, and orphan references.
- [ ] Make deletion idempotent/restartable or transactional enough to handle partial failure safely.
- [ ] Report deletion results honestly; never claim completion while residual data remains unknown.
- [ ] Preserve required financial/audit records according to current retention policy; if policy is unclear, do not delete and document the blocker.
- [ ] Prevent concurrent create/archive/delete/stats operations from producing inconsistent lifecycle state.

## P1 — Creation and Statistics Correctness

- [ ] Validate normalized tenant name/slug/identifier uniqueness and required administrator data.
- [ ] Handle partial tenant-plus-admin creation safely and avoid orphan tenants/users.
- [ ] Ensure temporary credentials are communicated securely and not logged or retained in UI longer than necessary.
- [ ] Verify each statistics count against tenant-scoped authoritative queries, including archived/deleted records as intended.
- [ ] Distinguish loading, zero counts, partial stats errors, missing tenant, and unauthorized state.
- [ ] Prevent duplicate submissions and clearly surface unknown action outcomes.

## P1 — Accessibility and Internationalization

- [ ] Translate lifecycle statuses, statistics, form fields, confirmations, warnings, errors, and empty states.
- [ ] Use locale-aware dates/numbers and verify RTL layout.
- [ ] Ensure destructive dialogs clearly describe consequences and are keyboard/screen-reader accessible.
- [ ] Do not use color alone to distinguish active/archived/deleting states.

## P2 — Type Safety, Performance, and Maintainability

- [ ] Replace manual tenant/stats models with generated Convex types where possible.
- [ ] Avoid one unbounded stats query per tenant if it creates N+1 load; optimize without weakening authorization.
- [ ] Centralize lifecycle labels and confirmation rules.
- [ ] Keep platform and tenant-admin boundaries explicit in code.
- [ ] Preserve existing administrative routes and action contracts.

## P3 — Testing and Verification

- [ ] Test unauthenticated, tenant-admin, platform-admin, and crafted cross-tenant requests for every operation.
- [ ] Test create uniqueness, partial provisioning failure, credential handling, and duplicate submissions.
- [ ] Test archive/unarchive effects across login, queries, mutations, scheduled work, and existing sessions.
- [ ] Test deletion on populated tenants, every tenant-scoped table, storage, retries, partial failures, and protected targets.
- [ ] Test statistics accuracy, reactive lifecycle updates, RTL, and accessibility.
- [ ] Run TypeScript validation, linting, applicable tests, and the production build.

## Required Execution Rules

1. Inventory tenant ownership across the complete schema before changing lifecycle behavior.
2. Fix verified privilege-escalation and isolation defects first.
3. Treat permanent deletion as blocked when retention or cascade semantics are ambiguous; preserve data and report the decision.
4. Keep authorization and lifecycle enforcement authoritative on the backend.
5. Avoid unrelated refactoring.

## Required Final Report

Report findings by severity, fixes, files modified, platform authorization, isolation and lifecycle verification, deletion coverage/recoverability, actual tests, compatibility, and unresolved retention decisions.

## Success Criteria

Only platform administrators may manage tenants; archive/delete behavior must be explicit, isolated, and recoverable; provisioning and statistics must be accurate; and no tenant data or credentials may leak across boundaries.
