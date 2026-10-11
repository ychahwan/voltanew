# Engineering changes

## 2026-10-11 — AI meter reading review gate and bounded data access

- Replaced direct AI-created readings with review proposals; approval/rejection mutations enforce authorization, related-record scope, duplicate-period checks, and event recording.
- Added atomic upload claiming and bounded tenant-scoped upload listing; hardened OCR parsing and Analyst tool-argument validation.
- Reused existing tenant index for user lookups in user/settings/Analyst paths; removed an unused route helper cast.
- Updated regression fixtures/tests. No production deployment, migration, or external financial action was run.
- Verification at this audit stage: typecheck/build passed; the initial full test rerun exposed a stale test double that was fixed and later reverified. See current totals in `../quality/test-coverage.md`.

## 2026-10-11 — Financial lifecycle and reading chronology hardening

- Approved payments now transition bills to partial/paid, prevent over-collection, validate payment/bill/client/currency links, and recalculate cached client balances. Bulk approval deduplicates IDs; legacy approve-all is bounded.
- Office settlement refuses unresolved pending collections; a customer-visible fresh-period helper is role-restricted.
- Manual and AI reading writes/corrections/imports and reading/upload removal recalculate later meter deltas. Existing bill snapshots are not rewritten.
- Added focused handler and chronology regression tests. No provider transaction, production job, migration, deployment, or customer-data action was run.

## 2026-10-11 — Tenant-scoped manual AI worker and safe expense amounts

- Manual AI upload processing now scopes queue selection to the requesting active tenant; scheduled queue processing remains global. Added a tenant/status index and regression coverage.
- Expense minor-unit validation now rejects unsafe integers, preventing JavaScript precision loss.
- No production data, external AI call, job, or deployment was run as part of verification.

## 2026-10-11 — Archive guards and Analyst data minimization

- Tenant admins can no longer create users or reset passwords inside an archived tenant; stale Analyst-run cleanup respects the same archive guard.
- Analyst provider-facing tool fields now exclude direct names/contact data, cabinet locations, notes/descriptions, task titles, and raw document IDs. Insights use pseudonymous staff labels and cabinet codes.
- Added action-handler and field-whitelist regression tests; no external AI provider call was made.

## 2026-10-11 — Upload attachment ownership gates

- Added short-lived, single-use upload intents bound to authenticated user, tenant, and purpose for meter/cabinet photos, expense attachments, and task images; all attachment handlers enforce actual storage metadata and intent ownership.
- Corrected task image replacement to upload only once. Added helper regression coverage and documented the remaining limitation of Convex's bearer upload URLs and unassociated-upload cleanup.
- No production storage, migration, deployment, or customer data was modified.

## 2026-10-11 — Shared storage deletion safety

- Tenant, task, and AI-upload cleanup now checks indexed cabinet/upload/task/expense references before deleting a global storage object. Tenant deletion includes short-lived upload-intent rows.
- Added regression coverage for shared and unreferenced object deletion. No tenant deletion or production storage action was run.

## 2026-10-11 — Shared storage deletion safety

- Tenant, task, and AI-upload cleanup now checks indexed cabinet/upload/task/expense references before deleting a global storage object. Tenant deletion includes short-lived upload-intent rows.
- Added regression coverage for shared and unreferenced object deletion. No tenant deletion or production storage action was run.

Historical provenance before this entry is unknown. Git history may contain earlier changes, but this document does not invent their intent.
