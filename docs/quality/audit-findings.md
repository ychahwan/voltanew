# Audit findings

## P1 — AI OCR output became billable without human review (fixed)

- Evidence: prior `aiReading` processing inserted into `readings`; billing consumes readings.
- Risk: OCR error could influence authoritative consumption/billing.
- Fix: persist review proposals; authorized approval creates readings atomically and is audited. Tests cover approval/rejection, tenant mismatch, duplicate period, and single claim.
- Scope: AI upload workflow; historical records were not altered.

## P2 — AI processing endpoint role boundary (fixed)

- Evidence: action trigger could be invoked by authenticated roles broader than upload managers, incurring provider work.
- Fix: explicit upload-manager role allowlist for process action and server-side checks.

## P2 — Unbounded upload history and user scans (partially fixed)

- Upload history now uses tenant index and max 50; user tenant lookups use existing `by_tenant` index in users/settings/Analyst collection paths.
- Other unbounded queries across the application have not been exhaustively audited.

## P2 — Untrusted Analyst tool args (fixed in targeted parser)

- Model tool arguments now parse from unknown and validate resource/filter/select/group/aggregate/sort/limit shape before execution.

## P1 — Approved partial payments left cached balances overstated (fixed)

- Evidence: `payments.approve` only subtracted the full bill total after final payment and left the bill `open`; canonical detail/override logic computes remaining due from approved payment totals.
- Risk: Client, Overview, and Analyst outstanding totals could overstate a partially paid account.
- Fix: single, bulk, and internal approval paths set `partial`/`paid` based on approved totals and recalculate client balance from non-void bills and approved payments. Approval validates payment/bill/client/currency linkage and prevents over-collection.
- Office settlement now refuses unresolved pending collections, preventing an office payment from overlapping a pending collector reservation.

## P1 — Out-of-order meter changes left downstream consumption stale (fixed)

- Evidence: manual entry, worksheet/import, AI approval, and deletion updated only the touched reading while later readings store `prevValue` and `kWh`.
- Risk: stale consumption could be used by a later bill.
- Fix: shared chronological validation/recalculation runs atomically on writes, corrections, and removals. Existing bill snapshots remain unchanged.

## P2 — Customer could read tenant-level bill period metadata (fixed)

- Evidence: `bills.firstFreshPeriod` returned a period derived from tenant bills without the customer guard used by adjacent period queries.
- Fix: customer callers now receive `null`.

## P1 — Manual AI processing could trigger another tenant's upload (fixed)

- Evidence: `aiReading.processNow` checked only the caller role, then invoked the same globally-scoped FIFO worker used by cron. A tenant operator could therefore cause AI-provider work against the oldest pending upload in any tenant.
- Risk: cross-tenant processing/cost boundary violation; source photo would be sent to the provider configured for its owning tenant.
- Fix: manual processing now requires an active caller tenant and passes that tenant into the worker. `nextPendingUpload` uses a new tenant/status compound index for scoped selection. Scheduled processing remains global by design.
- Tests: manual processing passes the caller tenant, archived tenants are denied, and scoped selection uses the compound index.

## P2 — Expense amounts accepted unsafe integer cents (fixed)

- Evidence: `expenses.requireCents` used `Number.isInteger`, which accepts integers above JavaScript's safe integer boundary.
- Risk: stored financial amounts could be rounded or misrepresented.
- Fix: require positive safe integer minor units; boundary tests cover maximum safe value and invalid/non-finite inputs.

## P2 — Archived tenant admins could still create users and reset passwords (fixed)

- Evidence: `users.createUser` and `users.resetPassword` are actions and did not run the active-tenant guard used by query/mutation handlers. `analyst.reapStaleRuns` similarly mutated tenant run state without checking archive status.
- Risk: tenant-scoped administration remained available after archive access was disabled.
- Fix: action paths now query tenant state before creating credentials or resetting tenant-admin-managed credentials; stale-run cleanup now checks active tenant state. Platform admins retain platform-level behavior.
- Tests: action-handler tests cover archived-tenant denial and active-tenant user creation.

## P2 — Analyst provider tool exposed unnecessary personal and internal fields (fixed)

- Evidence: `RESOURCE_FIELDS` allowed model-selected client names/phones, cabinet street locations, payment notes, expense descriptions, staff names/phones, task titles, and raw record IDs.
- Risk: provider requests could carry identity/contact/location details not needed for aggregate financial and operational analysis.
- Fix: provider query fields now use account/service codes and operational/financial fields; direct identity/contact fields and raw record IDs are rejected. Insights use staff ordinals and cabinet codes, and omit internal insight IDs.
- Tests: query validation rejects PII, free-text notes/descriptions, precise locations, and internal IDs.

## P2 — Uploaded storage IDs were attachable without an ownership workflow (partially fixed)

- Evidence: AI readings, cabinet photos, expense attachments, and task images accepted a storage ID after only metadata validation; upload URLs were not associated with an authenticated purpose.
- Risk: a caller who obtained another recent storage ID could try to associate it with a resource in their tenant, and the same storage object could be attached repeatedly.
- Fix: added expiring, single-use upload intents scoped to the authenticated user, tenant, and intended file purpose. Attachment verifies the intent, creation window, actual storage MIME/size, optional client MIME, and duplicate claims. The task edit path also no longer uploads a replacement image twice.
- Tests: intent tests cover valid claim, wrong tenant/user/purpose, expiry, replay, creation-time window, MIME and prior claim.
- Limitation: Convex native upload URLs are bearer capabilities, and the storage API does not provide cryptographic evidence linking a storage ID to the specific generated URL. This reduces unauthorized association paths but is not equivalent to a custom authenticated upload proxy. Failed unassociated uploads lack a discoverable storage ID for cleanup.

## P1 — Tenant/task/upload cleanup could delete shared storage blobs (fixed in code; runtime deployment not verified)

- Evidence: tenant deletion and task/AI upload deletion called `ctx.storage.delete` from one record without checking whether another tenant or asset row still referenced the same global storage ID. Tenant deletion also omitted the new `uploadIntents` table.
- Risk: removing one tenant's asset could break another tenant's photo/receipt, and tenant deletion could leave short-lived ownership rows behind.
- Fix: added storage-reference indexes and a shared deletion helper that only deletes after the source row is removed and no cabinet/upload/task/expense references remain. Tenant cleanup now includes intent rows. The same helper protects task replacement/removal and AI upload deletion.
- Tests: storage-reference tests verify each reference type prevents deletion and an unreferenced object is deleted. No destructive tenant deletion was executed.
- Verification limit: local type/tests/build only; Convex deployment/schema index application was not attempted.

## P2 — Audit retention policy unclear (open)

- Admin history deletion exists; retention requirements are unknown. No behavior changed.

## Coverage note

This is a partial evidence-based audit, not a declaration that all routes, Convex functions, or business workflows are secure or complete. The targeted finance/AI matrix is in `authorization-matrix.md`; other handlers remain to be reviewed.
