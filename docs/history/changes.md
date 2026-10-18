# Engineering changes

## 2026-10-17 — Assignment roles restricted to operators/collectors; mobile approvals show collector rows only

- Follow-up: the backend change was pushed to the prod Convex deployment via `deploy:render:prod` (exit 0); `tasks.js:staffDirectory` confirmed in the prod function spec and the Render prod redeploy is `live`. The prod-APK assignee picker now agrees with the server-side assignable-role guard.

- Task assignment pickers (mobile edit sheet, web Tasks page, StatusTaskPrompt, template default assignee) now offer only field operators, collectors, and office operators. `tasks.staffDirectory` returns just those roles and the shared `requireAssignableAssignee` guard (create/template/update) enforces the same set server-side via the new `isAssignableTaskRole` helper, so a crafted client cannot assign work to an admin, platform admin, or customer. Deployed to dev; `staffDirectory` verified live to exclude the tenant admin. Regression tests cover create/template/update assignment to a tenant admin being rejected.
- The mobile Approvals inbox now lists only rows recorded by an actual Collector role (`collectorRole === "collector"`): collections entered by admins remain visible in the web Collections screen but no longer appear in, nor are they counted by, the mobile approval inbox, its chips, or "Approve all". Verified on-device: after the change the inbox showed only the Demo Collector row ("1 pending · $2.50") while three admin-entered pending collections remained pending server-side; confirming "Approve all" approved exactly that one row.
- On-device collector walkthrough completed with the rebuilt dev APK: the Collect worklist renders fully ("25 of 331 open", "Your zones: Zone A — North", Nov 2026 bills for Zone A — North clients with due/pending-approval amounts and Record cash payment actions), tabs are Tasks/Collect/Search (no Approvals for this role), and a `volta://approvals` deep-link attempt stayed on the collector's allowed screen.
- During verification a second collector row was recorded on dev ("filter-demo collector row", $2.50 on bill #11934). The three admin-entered pending rows ($21/$12/$6) created by testing were subsequently removed from dev through the product's own admin mutation (`payments.removeMany`, audited, "3 removed"), leaving the approvals inbox empty; the approved collector row and earlier approved history were untouched. No production deployment or data changed; both APKs rebuilt.

## 2026-10-17 — Prod backend push and on-device smoke test

- The full verified function set (including `bills.collectScope`) was deployed to the prod Convex deployment (scintillating-coyote-167) via `deploy:render:prod` (exit 0); `collectScope` confirmed present through `convex function-spec`, and the Render prod redeploy was started by the pipeline. No data, schema, or business rule changed — code-only push.
- On-device smoke test (emulator, dev APK): signed out a stale Collector session, then as the Demo Tenant Admin the Approvals screen rendered the new filter-aware "Approve all (2 · $172.60)" button with a confirm dialog; confirming approved both pending collections (server summary "2 approved."), leaving the inbox empty ("Nothing pending. All caught up."). The bottom tabs show no Collect entry for the tenant-admin role. As the Demo Customer, My bills shows $0 outstanding reflecting the just-approved collections; History lists Nov 2026 before Oct 2026 (newest period first) and every reserved/fully-paid bill shows the "paid" chip. During the run two login attempts failed only because of emulator text-entry artifacts (stray character in the fields), not app behavior.

## 2026-10-17 — Mobile approvals bulk approve, client-facing bill status, demo account passwords

- Mobile Approvals gains a filter-aware "Approve all": the button approves exactly what is visible (whole inbox, or one collector via the existing collector chips) through `payments.approveMany` — admin-only and tenant-guarded server-side, chunked at the 500-document mutation cap, with a confirm dialog and an approved/rejected summary. Per-bill due-limit logic is unchanged; rows exceeding the remaining due are rejected by the server and reported.
- Fixed a real runtime bug in the mobile Collect screen introduced earlier this week: convex-react 1.46 flattens paginated queries, so `results` is the row array — the screen was reading `results.page/zones/total`, which are undefined, meaning the worklist and zone note never rendered (a missing mobile `tsc` run masked it; Metro builds do not typecheck). `zones` and the matched count now come from a new bounded `bills.collectScope` query (same tenant/role/zone/search authorization as `listCollect`), with the scope logic factored into shared server helpers. Verified live on dev: collector gets its own zone scope (333 open bills in "Zone A — North"), tenant admin sees the whole tenant (1016), customers are rejected.
- Mobile "My bills" now renders a client-facing status model (`mobile/src/lib/billStatus.ts`): bills whose full total is reserved — backed by approved payments, or by pending collections awaiting approval — show as **Paid** to the customer instead of exposing internal states like "Payment pending"; the header Outstanding balance treats those as settled, and the Due row is hidden on such bills. Keeps partial/unpaid bills as "Due"/"Partially paid". Display-only, the DB and staff views still keep open|partial|paid|void plus pending amounts. History now lists newest period first (the server returns oldest-first for the staff accumulate-unpaid workflow).
- Demo accounts on the dev deployment (adept-butterfly-775): two accounts did not accept either given password; reset via the in-product admin flow (`users.resetPassword` as the demo tenant admin, then self-serve `changeMyPassword`) so all five demo accounts now sign in with `qqqq1111`. The collector's rotating old password `qqqq11111` now no longer applies. No user or tenant record other than those passwords was modified.
- Added regressions for the customer status mapping (`src/lib/__tests__/mobile-bill-status.test.ts`). Full suite green, typecheck and ESLint clean; dev and prod APKs rebuilt.

## 2026-10-14 — Prevent bill-number reuse after legacy imports

- Number allocation now takes the greater of the tenant counter and the highest existing tenant bill number from the indexed sequence. A missing or lagging counter cannot restart at `#1`; unsafe numeric history fails closed. Added tests for legacy, lagging, foreign-tenant and invalid-counter cases. No historical bill numbers were altered. The separate all-tenant numbering status/backfill still needs a bounded, chronology-preserving design.
- Public and internal numbering backfill now also respect a counter ahead of surviving bills, validate duplicate/unsafe legacy numbers and sequence overflow before assigning, and retain the existing period/creation-time order. This closes number reuse after a deletion without rewriting any existing number. Large-tenant backfill still needs an indexed pagination design.
- Numbering status now uses bounded sampling and indexed missing/highest-number reads. Public/internal historical backfill fails before writing when a tenant has more than 500 bills; the Bills UI states the manual-review requirement instead of offering an unsafe action. This is an operational limit pending a resumable backfill, not a claim that large histories are numbered.
- Numbering status also flags duplicate/invalid legacy numbers and unsafe counters for administrator review, even when no bill is unnumbered, instead of showing an invalid next number or an action that is guaranteed to fail.
- Filtered staff payment queries now apply their status predicate in the existing tenant/status index before joining collection display data. This reduces reads for pending-only approval views without changing all-history results or financial totals.
- Collection currency totals now query only pending/approved rows and reject malformed or overflowing minor-unit amounts rather than showing misleading financial summaries. Stored payments and billing policy were not changed.

## 2026-10-14 — Make bulk bill void reconcile client balances

- `bills.voidAllForPeriod` now recomputes each affected client's cached balance from non-void bills and approved payments in the same mutation instead of subtracting from a potentially stale cache. It uses a shared bounded history budget and smaller pages (default 25, max 50) to fail closed on oversized transactions. Bill payment-existence checks in void/delete paths read one indexed row rather than full payment histories.
- Added a handler regression with an intentionally stale cache and an unaffected earlier bill. No production bill or client balance was changed; Convex-runtime transaction-budget and concurrency verification remains open.
- Direct bill, print and period reads now fail closed on a foreign client link or inconsistent payment tenant/client/currency/amount. Added regressions for malformed legacy links; existing data was not altered.

## 2026-10-14 — Reconcile Bills overrides, tenant print scope and Collections actions

- Bills print/detail/client reads now require the active tenant and matching bill/client ownership even for platform administrators. Print lookups normalize malformed string IDs and omit inaccessible rows. Invalid year/month inputs are rejected server-side; the page skips invalid-period queries.
- Repeated Paid overrides include existing approved office settlements rather than creating another adjustment. Single-bill void refuses pending or approved collections and recalculates the client balance. Overdue cards use remaining due, exclude undated/zero-due bills, and separate currencies. Pending collection printouts are labeled as pending; generic bill printouts are statements.
- Collection notes cannot impersonate reserved office adjustment markers. Collections row review is per-record busy, uses generated payment IDs, and customer collection reads reject a legacy cross-tenant client link. The mobile Settings switch-type editor now stacks on narrow screens.
- User creation/password reset and tenant creation now block duplicate in-flight submissions and keep their dialogs open while awaiting the action. Their paired form fields also stack on narrow screens. Backend account/tenant authorization remains unchanged.
- Added handler and pure-render regressions. No production bill, collection, payment, balance, or deployment was changed. Local handler doubles do not establish Convex runtime concurrency behavior.

## 2026-10-14 — Add optional mobile task completion photos

- Mobile task completion now prompts for up to five camera/library photos, permits removal or completion without photos, and leaves task status unchanged on cancel. Photos are stored separately from the task's reference image. A task-visible upload URL and atomic status mutation enforce tenant/task authorization and consume each upload intent; task deletion and shared-storage checks include these photo records. Added backend tests for assignment authorization, cross-tenant denial, skipped photos, invalid references, and preservation of the original image.

## 2026-10-14 — Preserve expense category labels and separate currency totals

- Used categories can no longer be renamed, category icon/color values are backend-validated, and list joins hide category/recorder labels from other tenants. Expense top-category summaries now rank within each currency instead of adding unlike currency values. Client-side money parsing rejects unsafe integer cents, attachment IDs are normalized by Convex, and attachment type/size are checked before upload for faster feedback. Individual expense/category destructive actions and default restoration now require confirmation; the form uses local dates and preserves archived category selection during edits.

## 2026-10-14 — Restrict Collections collector filter to eligible roles

- The Collections collector filter now offers only recorded actors whose current role is collector or tenant administrator. Platform administrators and all other roles remain visible on historical rows but are excluded from the filter options. Options and row matching use user IDs, avoiding collisions between people with the same display name. The tenant-scoped payment query joins the actor role; no payment, balance, or authorization rule changed.

## 2026-10-13 — Route client TV-cable actions to the correct mutation

- Client Detail now passes the asset kind explicitly when changing cable/switch status or billing waiver. Previously it inferred kind from the optional cable `price` field, so cables without a price were sent to `updateSwitch` and failed with “Switch not found.” Added regression tests for unpriced cable and switch dispatch. No financial calculation or backend permission rule changed.

## 2026-10-13 — Search bills by client phone

- The Bills table now matches the client's contact phone as well as name. Search also matches phone digits without formatting; the displayed client column remains unchanged. A client ID map keeps per-row searches efficient.

## 2026-10-13 — Bulk-delete unapproved collections

- Tenant/platform admins can delete selected pending or rejected collections from the Collections screen after confirmation. The backend checks all IDs and statuses before writing, limits each call to 100, deduplicates IDs, and records actor-attributed audit events. Approved payments cannot be deleted because reversal and refund policy remains undefined.

## 2026-10-12 — Reject duplicate tenant names during admin onboarding

- The public platform-admin onboarding action now uses a dedicated internal mutation that rejects an already-existing normalized tenant name. This prevents the idempotent demo/seeder helper from silently returning an existing tenant and provisioning the requested admin in that workspace. The existing seeder helper remains idempotent. Tenant/Auth creation is still non-atomic and partial-failure recovery remains open.

## 2026-10-12 — Cover password-reset authorization boundaries

- Added action-boundary tests proving tenant admins cannot reset accounts in other workspaces or platform-admin credentials, and cannot reset passwords in an archived workspace. The active same-tenant path remains allowed and still forces a password change. No credentials were changed outside test doubles.

## 2026-10-12 — Strengthen client AI-photo provenance regressions

- Added client-detail regressions proving that a photo is not resolved for a proposal still awaiting review or an upload whose cabinet belongs to another tenant. This protects the existing staff-only photo display path; no storage object or production data was accessed.

## 2026-10-12 — Bound cron telemetry reads and cleanup

- Cron status reads are now limited to the retained recent-log window. Retention pruning inspects an oldest-first page of at most 2,001 rows and removes a bounded subset per tick, so a backlog larger than the Convex function limit can make forward progress. Tenant log cleanup now uses an additive `(tenantId, job)` index and reads/deletes at most 4,000 rows per mutation.
- Clear/purge now return `removed`/`hasMore`; the admin UI drains up to 20 chunks per action and reports when cleanup needs another run or stops partway. Job IDs are validated against the registered set, and admin views use generated Convex result types. Added bounds, tenant-isolation, and retry tests. Index rollout and cron runtime behavior were not deployed or smoke-tested.

## 2026-10-12 — Use canonical balance in reminder preview

- The WhatsApp reminder template preview now queries the scoped `clients.balance` result for its displayed recipient. It shows a loading marker or unavailable state rather than substituting the cached `clients.balanceDue`; dispatch still independently recomputes immediately before sending.
- Replaced the dialog's duplicated client row shape with the generated list return type. Added helper regressions for available, loading, and unavailable balances. No message was sent and no financial record changed.

## 2026-10-12 — Bound bulk task deletion into resumable batches

- The admin task cleanup mutation now deletes at most 100 tenant-owned tasks per transaction and reports whether more remain. The UI processes at most 20 batches per confirmation and reports partial progress so an interrupted or very large cleanup can be safely resumed. Each batch rechecks admin/tenant scope, and referenced shared images are still retained.
- Added mutation-handler tests for batch bounds, resume behavior, foreign-tenant preservation, and non-admin denial. No task or storage data was deleted during implementation.

## 2026-10-12 — Bound and index audit history reads

- Public event feed, settings history, and entity timeline limits are normalized and capped at 500. Client asset history now uses the additive `(clientId, entity)` index instead of scanning assigned assets and issuing one query per asset. Cabinet history expansion is bounded by asset and event budgets and fails rather than returning a silently incomplete timeline.
- Client-history clearing uses that same index to detach only the reviewed client's asset-event associations while retaining the original asset audit events. Added tests for caller-limit caps and client timeline clearing. No audit events were changed outside test fixtures.

## 2026-10-12 — Bound public bill generation into retry-safe client batches

- `bills.generateForPeriod` now requires at most 200 client IDs and reuses the existing indexed per-client generation path instead of collecting all tenant services/readings in one transaction. The Bills UI submits sequential batches and reports how much completed if a later batch fails; retrying is safe because existing non-void bills are skipped.
- Added public-mutation handler regressions for duplicate invocation and oversized-batch denial before writes. No scheduled invoice job exists in this repository; no bills or balances were generated or changed outside local test doubles.

## 2026-10-12 — Restore mobile upload-intent compatibility

- Dedicated mobile typechecking found the meter-photo and task-image clients still expected the old URL-only API and omitted the newly required upload-intent IDs. Both flows now carry the tenant/user/purpose-scoped intent through attachment, and upload response JSON is validated as `unknown` before extracting its storage ID.
- Task mutations normalize client-provided storage-ID strings server-side before consuming an intent; malformed values are rejected before writes. Added malformed-ID task create/update regressions. No upload, storage object, or production deployment was performed.

## 2026-10-12 — Use canonical balances in mobile client search

- Mobile collector search previously displayed `clients.balanceDue`, which may remain stale for legacy records. `clients.quickSearch` now derives matching-client balances from non-void bills and approved payments, sharing an 8,000-document history-read budget across the result page. Invalid or oversized histories are shown as unavailable rather than falling back to the cache. Removed two unused imports in the touched mobile screen.
- Added regression coverage for stale cached totals, per-client history overflow, and aggregate query-budget exhaustion. No client/payment data or external service was changed.

## 2026-10-12 — Preflight Render configuration before Convex deploy

- Both Render deploy commands now validate the target service ID, Render API key, and valid HTTPS Convex client/site URLs before invoking the Convex CLI. The Render script repeats validation before its first API mutation.
- Added five no-network Node tests for required settings, URL validation, preflight CLI behavior, and command ordering. No deploy command, Render API, or Convex deployment was invoked. Sequential external API failures can still leave a partially updated release and remain an operations risk.

## 2026-10-12 — Use authoritative balance on customer Overview

- Added an authenticated `clients.balance` query: customers can read only their linked client's canonical balance; recognized staff can read only an asset in the active tenant. It reuses the bounded bill/payment history calculation and returns an explicit unavailable state instead of a stale cache when legacy history cannot be safely verified.
- Customer Overview now shows this result with loading/unavailable states. Added customer ownership, same-tenant staff, cross-tenant denial, and oversized-history tests. No client cache or payment rows changed.

## 2026-10-12 — Derive AI Analyst outstanding from canonical history

- AI Analyst's outstanding KPI now groups the already-collected tenant bills/payments and uses the shared canonical balance formula, ignoring stale client cache values. Malformed financial source fields and unsafe totals fail closed.
- Replaced the month-payment bill lookup's repeated array scan with a bill-ID map. Added a regression with stale cached balance, partial/open/paid/void bills, pending payments, and current-period collections; no source data changed.

## 2026-10-12 — Align reminder recipients with visible client rows

- Client reminder dialogs now receive the complete table-visible client set, including DataTable search and status filters as well as zone/cabinet filters. This corrects the existing “Filtered clients” workflow that previously omitted the table's own filters.
- Added three tests for filtered, initial, and empty selections; the web build/typecheck passed. No reminders were sent.

## 2026-10-12 — Remove unsafe client-list frontend types

- The Clients page now derives client rows, cabinet records, and settings from generated Convex query types, and uses the generated client ID directly for mutations. Removed a stale unused mutation and filter state plus seven unused imports.
- Replaced the portal-role assertion with the validator-compatible literal. Client-page lint warnings fell from 10 to 0; no data or backend behavior changed.

## 2026-10-11 — Bound aggregate payment approval history reads

- Public, internal, and bulk approval now share an 8,000-document source-history budget between per-bill approved-payment totals and canonical client-balance recalculation. Oversized operations fail closed rather than exceeding Convex's aggregate read ceiling or falling back to cached balances.
- Added a two-bill regression proving aggregate-budget denial occurs before approval writes. No payment or balance data was changed. Convex-runtime read/OCC verification remains open.

## 2026-10-11 — Show verified AI reading photos on Client Detail

- Client Detail readings now show a thumbnail and accessible full-size dialog for approved AI readings with a verified same-tenant source upload/proposal. Cabinet photos are withheld from customer portal results because they may show neighboring meters.
- Client detail route IDs are normalized server-side; malformed IDs return not found. Replaced the detail page's `any` data/table records with generated Convex result types and removed its unused imports. Added four regression tests; no readings or files were modified.

## 2026-10-11 — Add scoped Client Detail history clearing

- Tenant/platform admins can clear the client detail timeline after confirmation. Direct client events are removed; assigned-asset events are detached from the client but retained in the asset audit history, including earlier assignment history. The bounded backend mutation writes a `client.history_cleared` audit event and preserves client, assets, readings, bills, and payments.
- Added role/tenant/scope/preservation tests. No history was deleted during implementation; product/legal retention policy remains unresolved.

## 2026-10-11 — Resolve WhatsApp reminder balances from canonical history

- Queued reminders retain the template and a non-financial placeholder until dispatch. Dispatch revalidates tenant-owned client association and renders the amount from non-void bills and approved payments; it records the exact rendered body after the attempt.
- Invalid or over-limit histories fail closed without calling the provider. Added regression tests for authoritative partial balance, cross-tenant association, and the 8,000-row limit. The optional schema field is additive; no messages or production data were changed.

## 2026-10-11 — Recover abandoned AI upload processing claims

- AI upload claims now set a 15-minute lease and optional attempt count. The cron reclaims stale worker claims and marks repeatedly abandoned uploads failed after three attempts rather than leaving them stuck forever.
- Added stale-claim, fresh-claim exclusivity, and retry-exhaustion tests. Schema change is additive; no deployment or upload records were modified.

## 2026-10-11 — Payment query and rejection authorization regressions

- Added backend handler tests proving staff payment reads/totals stay within the caller tenant, customers only see their linked client's non-rejected payments, and customers cannot read tenant-wide totals.
- Added rejection tests for collector denial before target lookup, cross-tenant denial, one-time pending-to-rejected transition, reviewer attribution, and audit event creation. No payment records were changed.
- Added collection-recording tests for server-derived associations, collector role/tenant boundaries, safe amounts, reserved due, and recent duplicate prevention.
- Consolidated collection-recording checks onto one indexed payment-history read and bounded per-bill approval totals at 8,000 rows; added fail-closed history and unsafe-cent validation.

## 2026-10-11 — Task assignee clear consistency

- Web task editing now sends the explicit `clearAssignee` signal when removing an existing assignee, matching mobile and Convex optional-argument semantics.
- Backend rejects contradictory clear-and-reassign input. Added helper and mutation regressions; no existing task records were changed.
- Replaced the task page's manual result shapes and unnecessary task-ID casts with generated Convex return types, removed unused declarations, and reduced the repository lint warning count from 225 to 212.

## 2026-10-11 — User and tenant authorization matrix tests

- Added handler tests for user-directory role and tenant scoping, platform-admin target selection, tenant enumeration, archive controls, and tenant-admin denial of tenant creation/workspace switching.
- No user roles, tenant state, or production records were changed.

## 2026-10-11 — Expense write ownership and category lifecycle

- Expense update/removal now have cross-tenant denial regression coverage; field operators are verified denied from creating expenses.
- Reassignment to archived categories is rejected, while existing expenses in archived categories remain editable to preserve historical workflows.
- No expense records were changed.

## 2026-10-11 — Expense calendar date validation

- Expense create/update now reject impossible calendar days/months for both expense and due dates while retaining the `YYYY-MM-DD` data format.
- Added valid leap-date and invalid calendar-date tests. Existing stored dates were not migrated or changed.

## 2026-10-11 — Settlement period isolation

- Office settlement now filters out later-period bills before checking for unresolved collections, so unrelated future pending payments cannot block the selected and earlier periods.
- Added a regression test proving target bills settle while the future bill and pending payment remain unchanged. No external or production financial operation was run.

## 2026-10-13 — Enforce AI reading eligibility at review time

- AI proposals now target only active consumption-billed switches; proposal persistence and approval revalidate that eligibility, including against status/billing changes since OCR.
- Meter-photo attachment rejects fractional months instead of leaving an invalid period that cannot be approved.
- Added regressions for suspended and fixed-billing switch approval. Focused AI tests passed (2 files, 17 tests); no AI provider, production job, billing, or deployment was run.

## 2026-10-11 — Tenant deletion pagination safety

- Tenant deletion now excludes platform-admin workspace-context rows before applying the bounded user-page limit, preventing tenant staff-account starvation and orphaned tenant references.
- Corrected archive comments to match enforcement: tenant members are blocked while platform admins retain restore access.
- Added a deterministic regression test for the one-user chunk edge case. No tenant deletion or production data operation was run.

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

## 2026-10-11 — Explicit legacy balance reconciliation

- Added an admin-only paginated preview and accessible confirmation flow for legacy client balance cache corrections. The server recomputes from current bills/payments, rejects changed snapshots, bounds reads, and records the correction event.
- Added regression tests for non-mutating previews, explicit application, audit history, tenant/role denial, stale source values, unsafe money, and read limits. No production balance records were changed.

## 2026-10-11 — Direct read-role enforcement and overview aggregation

- Client full-record/detail queries now match client-route roles; cabinet/network reads use the routed network-view roles, while mapping candidates remain manager-only.
- Replaced Overview's full client/cabinet subscriptions for count cards with a tenant-scoped aggregate-only result. The query still scans tenant rows; maintained counters remain a scaling decision, not part of this patch.
- Added denied-role and aggregate-privacy tests. No tenant data, generated production state, or live infrastructure was modified.

## 2026-10-11 — Task assignee role and access checks

- Task assignment now rejects customer and cross-tenant users, including template defaults and reassignment; per-task access requires a staff role before resource lookup.
- Filtered non-admin assigned/created task query results to the resolved tenant and removed an unsafe actor cast in notification creation.
- Added authorization regressions for denied and valid assignment paths. No task/customer data was modified.

## 2026-10-11 — Expense read-role enforcement

- Expense list, category list, and summary queries now apply the same `canManageExpenses` server-side role policy used by mutations; collectors and field operators can no longer bypass the web Expenses route to read operating costs.
- The web Expenses page now uses Convex-generated query return types and typed IDs instead of eight `any` casts; upload response JSON is checked before accepting its opaque storage ID.
- Added negative role tests and preserved admin/office reads. No financial rows or receipts were changed.

## 2026-10-11 — Expense receipt lifecycle cleanup

- Expense removal and receipt replacement now clean up unreferenced blobs through the shared cross-tenant reference guard; existing shared attachments are preserved.
- Added mutation-level deletion/replacement tests. No stored receipt was deleted during verification.

## 2026-10-12 — Secure temporary credentials and type tenant/user administration

- Replaced `Math.random()`-based temporary user passwords in the Users and Tenants screens with a shared UUID-backed source from the platform cryptographic RNG, bounded to the existing password field limit.
- Admin list and mutation payloads now use generated Convex result/ID types; tenant selection and assignable role values are narrowed from actual catalog records rather than unchecked casts. Tenant stats distinguish a pending query from a not-found result.
- Added deterministic helper coverage. Full local checks: typecheck passed, 78 Vitest files/666 tests passed, lint had 0 errors/177 warnings, production build passed, and `git diff --check` passed. Convex runtime/deployment checks were not run.

Historical provenance for entries before this dated change is unknown. Git history may contain earlier changes, but this document does not invent their intent.

## 2026-10-12 — Stop displaying cached client-directory balances

- The staff directory now requests current-page balances from indexed bill/payment history through a tenant-scoped batch query capped at 100 client IDs and one shared 8,000-document read budget. Missing/foreign clients and invalid or over-budget source histories never fall back to `clients.balanceDue`.
- Removed the legacy balance field from general `clients.list` and `clients.withMeta` results so picker/workflow consumers cannot accidentally present stale values. The Staff Clients table shows an explicit unavailable state; cached-value sorting and “Due > 0” filtering were removed because they could misclassify clients.
- Added regression coverage for canonical balances, cross-tenant redaction, bounded budget and page size, cache omission, and customer-role denial. This does not reconcile or modify stored customer balances; the audited Settings workflow remains manual.

## 2026-10-15 — Customer client-read tenant boundary

- Customer `clients.get`, `balance`, `detail`, and `myProfile`, plus `readings.listByClient`, `network.listTvCables`, and `network.listSwitches`, now require the linked client to belong to the authenticated customer's active tenant. This closes a conditional cross-tenant read if a legacy or otherwise inconsistent client/user link exists; the existing `clients.list` check already enforced both conditions.
- Client detail/profile, client readings, and network list results also omit related rows whose own tenant disagrees with the authorized client or cabinet; client detail does not expose a mismatched linked user's identity.
- Added regression coverage for mismatched links, mismatched related rows, and normal same-tenant customer access. No client links, readings, network assets, or financial records were modified.

## 2026-10-15 — Enforce temporary-password rotation on the backend

- Shared Convex user/tenant guards and the public admin, upload-processing, Analyst, and user-management entry points now reject ordinary operations while `mustChangePassword` is set. Sign-in, self-account/status probes, and `users.changeMyPassword` remain available so the user can complete rotation.
- `changeMyPassword` no longer clears the flag when the new password equals the current temporary password, current-password verification returns no account, or the verified account belongs to another user. Added denial and legitimate-rotation regressions. No stored credentials or customer data were changed during verification.

## 2026-10-15 — Mobile role-boundary and collection read hardening

- Tenant-wide payment list, enriched collection list, and aggregate totals now require collector or administrator role on the backend; customer self-payment access remains unchanged. Office/field operators can no longer fetch collection data by calling those public queries directly.
- Mobile navigation removes the office-operator Approvals tab and redirects direct links to hidden role-inappropriate screens. The admin Approvals screen also skips its collection query for non-admin roles. These are UX defense-in-depth; Convex authorization remains authoritative.
- Mobile collector Search now renders the selected-client header from the tenant-scoped quick-search result instead of calling `clients.get`, which intentionally denies collectors. No broader client-detail permission was granted.
- Added role-denial/payment-query tests and mobile role-tab tests. Convex runtime authorization/concurrency checks remain outstanding.

## 2026-10-17 — Mobile Collect worklist hardening

- The mobile Collect screen now loads bills through `bills.listCollect`, a paginated, zone-scoped, searchable worklist: staff with `zoneStaffAssignments` see only bills whose clients' first zoned cabinet (cables before switches) is in their own zones, unassigned staff see the whole tenant, customers are rejected, and only returned pages are payment-enriched. Regression tests cover scoping, search-cannot-widen-zone-scope, cursor pagination, and due-amount math.
- The (app)/ route layout guard is now fail-closed via shared `isRouteAllowed`: unknown or unlisted (app)/ route deep links redirect to the role home, so a future route file can never render outside a role's tab set; test coverage added to `mobileRoleTabs.test.ts`.
- Audit pass over the mobile-reachable API surface confirmed every screen's queries/mutations enforce role + tenant server-side (`payments.approve/reject` admin-only, `payments.record` collector/admin, meter uploads restricted to operator/admin roles, `clients.quickSearch` staff-only, settings stripped of secrets with a reduced customer projection); tokens live in SecureStore, sign-out revokes and cleans remembered identifiers, and `mustChangePassword` blocks every tenant-scoped handler until rotation completes.

## 2026-10-17 — Task read-role consistency

- The shared tenant resolver now rejects unrecognized non-empty roles as well as unassigned roles before any tenant-scoped handler proceeds; missing/unknown role tests verify no tenant lookup follows. Task list, staff directory, and template directory also use the recognized-staff predicate, matching direct task access; denied-role tests verify no task/directory table read occurs.
- Mobile only admits explicitly listed tenant roles; unassigned/malformed roles see a blocked screen, and platform administrators remain web-only. Added mobile-role regression coverage.

## 2026-10-17 — Mobile bill balance display

- Mobile collector Search and customer My Bills now display unpaid balances per currency instead of adding USD and LBP cents and labeling the sum as the first bill's currency. The shared mobile money helper keeps the existing `$0` empty state; no stored amounts or billing calculations changed.
- The mobile payment amount parser now rejects values above safe integer cents before submission, matching the backend's validation. Added mixed-currency, empty-state, and overflow regression tests.

## 2026-10-17 — Client Detail outstanding display

- Web Client Detail now renders its three outstanding/charges summaries from live per-bill due amounts grouped by currency. Previously it labeled a scalar sum of unlike currencies using the tenant's current settings currency. No bill, payment, cached client balance, or settlement mutation changed.
- Added pure grouping tests for mixed currencies, invalid amounts, and safe-integer overflow. The underlying single-currencyless client balance cache remains a documented policy/model risk rather than being silently migrated.

## 2026-10-17 — Collector quick-search currency breakdown

- The tenant-scoped, bounded client quick-search history read now also derives outstanding amounts by each bill's historical currency. Mobile Search uses that breakdown instead of labeling a currencyless scalar as USD. Mismatched-currency approved payment history fails the chip closed as unavailable; the search result, client identity, and bill workflow remain available.
- Preserved the existing scalar `balanceDue` response for compatibility and did not change persisted client balances or billing calculations. Added mixed-currency and malformed-history handler tests.

## 2026-10-17 — Financial arithmetic exactness guards

- Reading-chain inputs now reject unsafe integer meter values; cent parsing, conversion, addition, multiplication, and bill/collection aggregations reject malformed or overflowing results rather than silently losing precision.
- Added regression coverage for consumption kWh-to-cent conversion and approved/pending collection total overflow. Existing tariff selection, VAT rounding, stored units, and bill lifecycle remain unchanged.
- Verification: `rtk npx vitest run --maxWorkers=1` passed (94 files/799 tests); typecheck and production build passed; full lint completed with 0 errors/153 warnings; targeted lint on changed paths had 0 errors and 3 hook warnings in `NotifyClientsDialog.tsx`; `rtk git diff --check` passed. An initial parallel full-suite attempt hit Vitest worker-start timeouts, then the single-worker run passed. No E2E or live Convex-runtime test was run.

## 2026-10-18 — Collection approval and settlement aggregate guards

- Bulk payment approval now checks the cross-bill aggregate result total before writes; office settlement validates its bill/payment links and derives approved totals through the shared safe aggregator.
- Added deterministic handler tests for pre-write overflow denial and malformed collection history. Focused suite passed (6 files/55 tests); Convex OCC/rollback behavior remains unverified in a live disposable runtime.
