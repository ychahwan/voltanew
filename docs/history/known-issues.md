# Known issues and open questions

## P1

- Historical bill numbering above 500 bills is intentionally blocked before writes. A resumable backfill needs an explicit policy for reserved government numbers if an old bill is deleted or changed after reservation, plus a decision on whether new bill generation may continue during the run. Do not implement partial numbering or reuse a reserved number by assumption. No production numbering audit/backfill has run.
- Existing `clients.balanceDue` rows may retain stale values from historical partial payments. The admin Settings page offers a tenant-scoped preview and one-client-at-a-time audited correction; no production/customer-data reconciliation was run. The Staff Clients table and mobile search now derive displayed amounts from bill/payment history and fail closed when a bounded read cannot verify them. Remaining bill-generation/cache-maintenance paths still use `balanceDue`; validate through reconciliation before changing legacy rows.
- Convex-runtime OCC/concurrency tests are still not configured; local handler doubles do not prove serializable concurrent payment/read mutations.
- AI upload lease recovery has handler coverage only. Its optional attempt-count schema field has not been applied to any deployment, and cron recovery/OCC behavior remains unverified in Convex runtime.

## P2

- Render deployment preflight now rejects missing service credentials/IDs and malformed or non-HTTPS Convex URLs before `convex deploy`. The deployment still performs Convex then multiple sequential Render API mutations; an API failure mid-sequence can leave backend/frontend versions mismatched. No rollback/snapshot recovery is implemented, and no deployment was executed.
- Browser uploads now require a short-lived one-use tenant/user/purpose upload intent before an object can be attached to AI meter uploads, cabinet photos, expenses, or task images. Convex's native `generateUploadUrl` remains a bearer capability: the backend can validate intent ownership, time window, MIME/size and one-time storage-ID claiming, but cannot cryptographically prove which generated URL produced a given storage ID. A custom proxy/callback would be needed for that stronger binding. Failed pre-attachment uploads can still leave unreferenced storage objects; cleanup policy needs a safe storage-ID registration lifecycle.
- Destructive cleanup checks indexed references across cabinets, uploads, tasks, and expenses before deleting storage blobs, and tenant deletion includes upload-intent rows. Tenant deletion remains irreversible and requires explicit platform-admin confirmation and recovery planning.
- Exhaustive public Convex function authorization matrix and cross-tenant denial tests are incomplete.
- Tenant creation now rejects duplicate normalized workspace names before creating a new admin account. The tenant row and Auth account are still created in separate operations; a failure between them can leave an incomplete workspace until a tested compensation workflow exists.
- AI provider retention terms, tenant key-provider policy, and adversarial prompt-injection behavior need review. Provider-facing query fields now exclude direct identity/contact/location and free-text fields; financial and service-code data still leave the tenant when an admin invokes analysis.
- Balance recomputation reads are capped at 8,000 bill/payment records per client and fail closed above that threshold. Large histories need a reviewed aggregate/rollup design; do not increase the limit blindly because Convex has transaction read and byte limits.
- Message-log rows queued before `templateBody` was added contain only pre-rendered text. During rollout, review/drain any old pending reminders before deploying this change; the original template cannot be reconstructed reliably from the historical row.
- Manual reading corrections/deletions rebase later readings but do not rewrite existing bill snapshots. Product policy must decide when open bills should be voided/regenerated; issued invoice handling remains unchanged.
- Event deletion is allowed to administrators; retention/legal/operational policy is unknown. Do not change without product/legal direction.
- Meter rollover/replacement, fractional manual meter readings, overpayment credit, refunds, and cash reconciliation rules are unspecified.

## P3

- No payment processor/webhook integration was identified in source; external operational processes are unknown.
- Global lint currently has 159 warnings in the latest recorded full run; see `../quality/test-coverage.md`. Do not treat unrelated warnings as fixed.
