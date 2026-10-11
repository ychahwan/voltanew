# Known issues and open questions

## P1

- Existing `clients.balanceDue` rows may retain stale overstatements from partial payments approved before the new canonical recalculation. No production/customer-data backfill was run. A reviewed tenant-scoped reconciliation is needed before relying on old cached totals as repaired.
- Convex-runtime OCC/concurrency tests are still not configured; local handler doubles do not prove serializable concurrent payment/read mutations.

## P2

- Browser uploads now require a short-lived one-use tenant/user/purpose upload intent before an object can be attached to AI meter uploads, cabinet photos, expenses, or task images. Convex's native `generateUploadUrl` remains a bearer capability: the backend can validate intent ownership, time window, MIME/size and one-time storage-ID claiming, but cannot cryptographically prove which generated URL produced a given storage ID. A custom proxy/callback would be needed for that stronger binding. Failed pre-attachment uploads can still leave unreferenced storage objects; cleanup policy needs a safe storage-ID registration lifecycle.
- Destructive cleanup checks indexed references across cabinets, uploads, tasks, and expenses before deleting storage blobs, and tenant deletion includes upload-intent rows. Tenant deletion remains irreversible and requires explicit platform-admin confirmation and recovery planning.
- Exhaustive public Convex function authorization matrix and cross-tenant denial tests are incomplete.
- AI provider retention terms, tenant key-provider policy, and adversarial prompt-injection behavior need review. Provider-facing query fields now exclude direct identity/contact/location and free-text fields; financial and service-code data still leave the tenant when an admin invokes analysis.
- `recalculateClientBalance` scans a client's bill/payment history; unusually large histories may exceed Convex query/read limits. Add bounded aggregation or a safe rollup if actual scale warrants it.
- Manual reading corrections/deletions rebase later readings but do not rewrite existing bill snapshots. Product policy must decide when open bills should be voided/regenerated; issued invoice handling remains unchanged.
- Event deletion is allowed to administrators; retention/legal/operational policy is unknown. Do not change without product/legal direction.
- Meter rollover/replacement, fractional manual meter readings, overpayment credit, refunds, and cash reconciliation rules are unspecified.

## P3

- No payment processor/webhook integration was identified in source; external operational processes are unknown.
- Global lint still has 241 warnings; see `../quality/test-coverage.md`. Do not treat unrelated warnings as fixed.
