# Convex functions

Convex modules live in `src/convex/*.ts`; schema/index source is `src/convex/schema.ts`, generated types/API are under `_generated/`. Important audited modules include `roles.ts`, `aiReading.ts`, `analyst.ts`, `payments.ts`, `settings.ts`, `users.ts`, `cabinets.ts`, and `network.ts`.

The public/internal function registry is not yet a complete function-by-function access matrix. For each handler, record public/internal boundary, validator, auth helper, tenant scope, indexed access path, tables, writes/side effects, and tests. Never treat UI role checks as server authorization.

`src/convex/clientBalance.ts` also exports `previewReconciliation` (bounded paginated admin query) and `applyReconciliation` (explicit one-client admin mutation). The mutation re-reads bills/payments, verifies both previewed values, updates only the balance cache, and writes an audit event. Its execution is operator-driven; no production run occurred.

`src/convex/clients.ts` exports `balance`, a read-only query scoped to the caller's linked client (customer) or active tenant (staff). It uses the same canonical formula and bounded history reader, returning an unavailable state rather than a cached amount when the source history is invalid or over the read cap.

Tenant setup has two intentionally distinct internal entry points: `tenants.createInternal` remains idempotent for demo/seeding workflows, while `tenants.createForAdminInternal` rejects duplicate normalized names for the platform-admin onboarding action. The new tenant is created in one mutation before Auth account creation; that cross-system sequence is not atomic and still needs failure-recovery integration coverage.

`clients.quickSearch` is consumed by mobile client search and returns at most eight matches. Its displayed balance is now derived from bill/payment history using one shared 8,000-document budget; an invalid or over-budget balance is returned as `null`, not from `clients.balanceDue`. The tenant client candidate scan remains a separate scalability concern.

`clients.balancesForPage` is consumed by the Staff Clients table. It accepts no more than 100 same-tenant client IDs and shares one 8,000-document history-read budget across the request. It returns `amount: null` for an unavailable or unauthorized ID, and the general `clients.list`/`withMeta` projections omit the stale denormalized balance entirely. The table requests only its current visible page; its global “Due > 0” filter and cached-value sorting were removed.

Audit history queries clamp caller-provided limits to 500. Client timelines use the additive `events.by_client_entity` index instead of per-asset fan-out; cabinet timelines are capped at 200 related assets and 5,000 expanded event rows and fail explicitly above those bounds. `events.removeMany` caps explicit ID batches at 500, while `events.removeAll` rejects above 5,000 rows before writes; a resumable workflow is still needed if an administrator must clear more than one safe transaction can handle.

`jobLogs.jobStatus` now reads a bounded recent window, and the retention worker prunes oldest rows in bounded pages. Admin clear/purge uses the `by_tenant_and_job` or `by_job` index, deletes up to 4,000 rows per mutation, and returns `hasMore`; the UI resumes a maximum of 20 batches per action. The additive index and cron behavior remain unverified against a deployed/disposable Convex runtime.
