# Remediation plan

## Next

1. Review tenant-scoped cached-vs-authoritative balances in Settings and apply only approved, per-client corrections. The preview/apply path is paginated, rechecks unchanged source/cached values, audits writes, and has not been run against production. Histories above 8,000 bill/payment rows need a separately reviewed aggregate approach. AI Analyst, customer Overview, WhatsApp dispatch, mobile `clients.quickSearch`, and the visible page of Staff Clients now use canonical calculations. `clients.list` no longer exposes the cache; bill-generation/cache-maintenance paths still consume or depend on it.
2. Continue handler-by-handler authorization review and add denied-access tests for users/tenants, remaining task mutations, expense mutation/attachment ownership, and history. Client detail, task assignment/access, expense reads, and selected cabinet/network reads now have targeted role-denial tests; the matrix remains partial and other handlers are not implied safe.
   - Tenant deletion chunk pagination now excludes platform-admin context rows before limiting the user page; a regression test covers the starvation case. The destructive flow still needs disposable Convex-runtime integration coverage before relying on deployment behavior.
   - Expense create/update reject impossible calendar dates; cross-tenant update/removal, field-role create denial, and archived-category reassignment now have handler tests. Full attachment-owner and Convex-runtime matrices remain incomplete.
   - User/tenant tests now cover user-directory tenant scoping, non-admin denial, tenant enumeration, archive control, password-reset tenant boundaries, and tenant-admin denial for tenant creation/workspace switching. Duplicate workspace names now fail before admin account provisioning; partial failure after tenant creation still needs integration coverage and a safe compensation design.
3. Add Convex-runtime integration tests for concurrent bill/payment/read operations, bulk approval, settlement, and retry behavior; current handler tests use local database doubles. Public bill generation now processes tenant clients in sequential batches of at most 200 and retries are per-client idempotent. No scheduled bill-generation job exists; do not add one without a durable job/continuation design and duplicate-run tests.
4. Evaluate whether stronger binding than native Convex bearer upload URLs is warranted, and define cleanup for failed/unattached uploads. A one-use short-lived tenant/user/purpose intent now gates attachment across AI readings, cabinets, expenses, and tasks; indexed reference checks protect shared blobs during asset/tenant deletion. See known issues for remaining limits.
5. Review Analyst provider retention/configuration, timeouts/retries, and adversarial prompt-injection cases; provider-field minimization and tenant scope are now enforced in code.
6. Confirm business rules for meter rollover, fractional meters, corrected readings vs already-open bills, overpayment credit, refunds, and audit retention.
7. Document and test client/infrastructure assignment, status transitions, and history-retention invariants.
8. Expand route inventory with each page's query/mutation dependencies, loading/error/empty behavior, and consumer tests.
9. Reduce lint warnings in focused batches; changed backend paths are currently warning-free. Avoid unrelated bulk cleanup.

10. Task assignment clearing is now consistent between web and mobile: web sends the explicit backend clear flag and conflicting clear/reassign payloads are rejected. Admin task cleanup now uses 100-row tenant batches and the UI reports partial progress for safe retry. Continue with remaining task mutation authorization/integration coverage and Convex-runtime mutation-volume checks.

11. Payment approval now shares an 8,000-document history-read budget across all bill validations and client balance recomputations, rejecting oversized batches before approval writes. Recording and single approvals also fail closed at bounded limits. Add Convex-runtime integration/concurrency verification before relying on large batches; current handler tests cannot prove transaction read accounting/OCC.

12. AI worker crashes no longer strand an upload indefinitely in `processing`: stale leases recover up to three attempts, then fail visibly. Verify additive schema deployment and lease concurrency against a disposable Convex runtime; handled provider failures still require the existing operator retry workflow.

13. Render deploy scripts now run a no-network configuration preflight before the Convex deploy step and revalidate before Render mutations. Define and test recovery for a failure between the Convex deploy and sequential Render API updates before using this flow for a production release.

14. Public audit history reads now clamp limits and use indexed client-asset history; cabinet fan-out is bounded. Bulk audit deletion fails safely above 500 selected IDs or 5,000 matched rows. If an administrator needs to clear more history than one safe transaction can handle, add a separately reviewed resumable workflow that preserves explicit-admin semantics and the unresolved audit-retention policy.

15. Cron telemetry status, retention, and admin cleanup now use bounded reads; tenant cleanup is indexed by `(tenantId, job)`, returns `hasMore`, and is resumed in bounded UI batches. Verify additive index rollout and prune progress on a disposable Convex runtime. No production cron was run.

The whole-repository Deep Security Scan did not complete because the scan provider stopped after three discovery-worker failures from an account usage limit. No successful findings manifest was produced. Resume a full scan when provider capacity is available.

Production migration/deployment/payment actions remain out of scope absent explicit approval.
