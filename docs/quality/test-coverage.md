# Verification and test coverage

2026-11-15: Dora demo coordinate helpers cover zone bounds, deterministic bounded jitter, invalid zone indexes, and same-kind electricity/TV parent selection (2 files / 6 tests passed). The live dev seed snapshot is additionally checked after recreation for all 51 cabinet GPS points, two roots, 49 parent links, no broken/foreign links, and no parent-kind mismatches.

2026-11-12: Bills keeps its table/search controls visible for unmatched client searches and filtered-empty results; the other-period notice appears only for an unfiltered empty period. `bill-period-empty-state.test.ts` covers the conditions; the focused test, changed-file ESLint, and production build passed.

2026-11-12: The cabinet GPS editor now links directly to meter photo capture while preserving the selected cabinet ID. A focused Node regression test verifies the route params; mobile TypeScript and scoped ESLint passed.

2026-11-12: Fixed task details hiding photos captured while completing a task. Mobile upload and Convex completion-photo storage were already wired, but the web detail dialog rendered only the optional task reference `imageUrl`, not `completionPhotoUrls`. The new `TaskPhotoGallery.test.ts` covers showing completion photos without a reference image. Focused verification passed (3 files / 19 tests); production build and scoped ESLint passed with 0 errors. Root typecheck remains blocked by the existing `cabinet-location.test.ts:33` permission-error fixture mismatch.

2026-11-08: Spider expansion, amperage-driven node scaling, radial spacing, focus-scoped cabinet trees, and bounded topology summaries are covered by `network-topology-layout.test.ts`, `cabinet-tree.test.ts`, and `networkTopologyStatsRuntime.test.ts` (3 files / 32 tests passed). Local browser verification confirmed a spider node click expands its 10 direct children and opens its relationship inspector; Cabinet Detail opened TV-006 from directory page 3, loaded all 51 cabinets, and focused the tree on TV-006 with its upstream EL-031 shown. The full test suite passed (230 files / 1,636 tests), including the map-tooltip regression after its fixture explicitly selected the Leaflet Map tab. Scoped ESLint and the web production build passed. Root typecheck remains blocked by the pre-existing `cabinet-location.test.ts:33` permission-error fixture mismatch. Render/Convex deployment and APK upload were completed later on the same day.

2026-11-08: Network picker runtime regressions verify cabinet name and bare-code searches plus client phone search within the active tenant (3 files / 23 tests passed, including i18n dictionary coverage). Chrome verified the switch dialog at desktop and narrow widths without horizontal overflow, and opened an AI meter photo in a modal while remaining on `/app/uploads`; the image loaded at 1448×1086. Mobile TypeScript passed. Scoped ESLint passed with 0 errors / 3 existing Fast Refresh warnings. Root typecheck reports only the existing `src/lib/cabinet-location.test.ts:33` permission-error fixture mismatch. `git diff --check` passed.

2026-11-08: Network topology tests cover vertical, radial, and horizontal parent-child positioning, filtered ancestor context, auto-expanded matches, primary-axis zoom fitting, compact size scaling, dense spider-ring separation, and the selected cabinet's full upstream/downstream path. Focused topology and i18n suites passed (2 files / 18 tests). Browser verification on the authenticated local map confirmed compact inline counts, readable status colors, spider zoom increments, fullscreen entry/exit, all 51 expanded nodes, and hand-pan translation while scrollbars were hidden. Scoped ESLint passed with 0 errors (3 existing Fast Refresh warnings); root typecheck remains blocked by the existing `src/lib/cabinet-location.test.ts` permission-error fixture missing `name` and `message`. No hosted deployment or production data was changed.

2026-10-31: `whatsappDispatchClaims.test.ts` now exercises a stale pending message through `retryPendingSweep`, asserting the dispatch claim, resolved payload, provider result accounting, and terminal message update. `cronRegistration.test.ts` confirms the one-minute recovery schedule. Focused suites passed (2 files / 12 tests); no provider request or deployment was performed.

2026-10-31: `analystSnapshotRuntime.test.ts` exercises concurrent same-user AI Analyst run creation through registered mutations: one run wins, a duplicate is rejected, and a different authorized administrator remains independent. The preflight uses the indexed active-run range. Focused Analyst suites passed (3 files / 27 tests); hosted Convex OCC remains unverified.

2026-10-31: `whatsappReminderAudienceRuntime.test.ts` verifies the active audience beyond the 25-row grid page, lower-bound filtered previews, resumable delivery to all 205 fixture clients across 10-recipient batches, phone-less skips, full filtered search processing with name/family deduplication, cross-tenant individual rejection, and field-operator denial. `whatsappActionAuthorizationRuntime.test.ts` and `whatsappDispatchClaims.test.ts` cover the public action boundary and tenant lifecycle/claim checks. Focused WhatsApp runtime and message-template suites passed (4 files / 37 tests); no real provider requests are made. Hosted scheduler throughput and provider-rate behavior remain unverified.

2026-10-31: Updated the reminder dialog to state there is no recipient cap, clarify that 201+ is a bounded preview rather than a delivery cap, wrap count text on narrow layouts, and show actionable disabled-button labels. Focused WhatsApp audience and i18n suites passed (2 files / 15 tests); root typecheck and production build passed; scoped ESLint had 0 errors / 3 existing Fast Refresh warnings; `git diff --check` passed. Authenticated dialog screenshot verification was unavailable because the local app redirected to sign-in.

2026-10-31: Added a regression for status-only expense updates after `backfillExpenseAnalytics`: exact pending/paid directory counts now move with the source expense. Focused expense aggregate, analytics, and pagination suites passed (3 files / 9 tests); full Vitest passed (215 files / 1,562 tests), typecheck and build passed, full lint had 0 errors / 24 warnings, and diff check passed. Build retains existing Zod annotation and empty Convex chunk warnings.

2026-10-31: The full suite identified two missing Arabic translations for the DataTable resize separator's accessible label and tooltip. Added translations preserving the column placeholder; focused i18n tests passed (1 file / 8 tests), and the complete rerun passed (215 files / 1,562 tests). Typecheck/build passed, full lint had 0 errors / 24 warnings, and diff check passed.

2026-10-31: Latest full `pnpm test` after task-photo task-binding validation passed (215 files / 1,557 tests in 94.06 seconds). Focused task/storage tests passed (4 files / 54 tests), root typecheck, mobile `tsc --noEmit`, scoped ESLint, and `git diff --check` passed. The suite emitted the existing edge-runtime `localStorage` experimental warnings.

2026-10-31: Task completion-photo intents are now checked against their target task. The focused task/storage regression run passed (4 files / 54 tests), root typecheck, mobile `tsc --noEmit`, scoped ESLint, and `git diff --check`. `tasksCompletionPhotos.test.ts` verifies a mismatched task-bound intent remains unconsumed and produces no status/photo writes.

2026-10-31: Latest full `pnpm test` run passed (215 files / 1,556 tests) after adding expense attachment-intent ownership and category-role denial coverage. Root typecheck passed; scoped ESLint and `git diff --check` passed. The suite emitted existing Node edge-runtime `localStorage` experimental warnings. This updates the earlier 1,553-test run below.

2026-10-31: The canonical `pnpm test` command runs isolated Vitest files on a two-worker thread pool. It avoids the intermittent fork-worker startup timeout observed in the prior run while retaining per-file isolation. Both the direct command and exact `pnpm test` script passed 215 files / 1,553 tests (93.22 and 93.15 seconds respectively). Node emitted existing edge-runtime `localStorage` experimental warnings.

2026-10-31: Current follow-up verification passed the focused cabinet-impact, Settings legacy-row, and bill-destructive authorization suites (3 files / 35 tests), plus the isolated `usersTenantlessScopeRuntime.test.ts` file (1 file / 5 tests). Root typecheck, production build, full ESLint (0 errors / 24 warnings), and `git diff --check` passed. A full-suite run completed 1,547 tests across 214 files but Vitest failed to start the worker for `usersTenantlessScopeRuntime.test.ts` because of a worker startup timeout; the isolated rerun passed. Do not describe that full-suite invocation as fully green. The Settings form was confirmed in the authenticated `127.0.0.1` browser session; `localhost` uses a separate browser origin/session. No screenshot was captured for the revised map summary card.

2026-10-31: `cabinet-impact.test.ts` covers multi-cabinet outage simulation, shared downstream deduplication, and unknown simulated IDs. `networkTopologyStatsRuntime.test.ts` verifies the underlying tenant-scoped summary behavior. Full browser interaction and map marker rendering still require authenticated UI verification.

2026-10-31: Final serialized Vitest run passed (213 files / 1,546 tests) after repairing the stale expense-upload ownership fixture and increasing only two timeout budgets whose tests passed in isolation (the cabinet photo test under one second; overdue aggregate test about three seconds). Root typecheck and production build passed; full ESLint passed with 0 errors / 24 warnings, and `git diff --check` passed. Build reports existing third-party Zod annotation and empty `convex-vendor` chunk warnings.

2026-10-31: `consumeUploadIntent` now fails closed unless the authenticated upload action set `ownershipVerifiedAt`; a live legacy intent containing a caller-selected storage ID can no longer attach. Added explicit legacy-intent denial coverage and updated successful upload fixtures to represent server-bound ownership. Focused upload/attachment/URL suites passed (6 files / 62 tests). The preceding task authorization suite passed (1 file / 9 tests); typecheck, scoped ESLint, and diff check passed. Hosted storage behavior remains unverified.

2026-10-31: Expanded registered Convex task authorization coverage: an assigned office operator who is not the creator cannot edit details or delete the task, non-admin roles cannot invoke bulk deletion, and tenant-admin bulk deletion removes only the active tenant's task. Focused `tasksAuthorizationRuntime.test.ts` passed (1 file / 9 tests); typecheck, scoped ESLint, and `git diff --check` passed. No task authorization policy changed.

2026-10-31: Added registered Convex endpoint coverage denying field-operator expense create/update/delete and asserting the local expense rows are unchanged. Expense auth/integrity suites passed (3 files / 27 tests); typecheck, scoped ESLint, and `git diff --check` passed. Hosted Convex authorization/OCC remains unverified.

2026-10-31: `usersDelete.test.ts` passed (1 file / 13 tests), and related tenant/user authorization suites passed (6 files / 66 tests). The complete serialized Vitest suite passed (213 files / 1,540 tests). Registered Convex action/mutation coverage verifies atomic session/refresh-token removal and fail-closed no-write behavior at the 50-session and 500-token limits. Root typecheck, production build, full ESLint (0 errors / 24 warnings), and `git diff --check` passed. All lint warnings are Fast Refresh export warnings or unused suppression comments in generated Convex files; generated files remain unedited. Hosted Convex OCC/write-budget behavior remains unverified.

2026-10-31: The authenticated local Readings page accessibility tree confirms the worksheet link and record action remain available after grouping the header controls. A visual screenshot was not captured; typecheck, scoped lint, diff check, and production build passed.

2026-10-31: Full serialized Vitest initially found three absent Arabic translations in current Network Map status text. Added those translations; the post-fix full serialized run passed (213 files / 1,538 tests).

2026-10-31: Client, cable, and switch registered-handler tests cover bare code-token searches with tenant and filter scoping. Focused directory tests passed (3 files / 21 tests); root typecheck, scoped ESLint, and `git diff --check` passed. The local `convex-test` matcher uses whitespace-token fixtures; hosted punctuation tokenization and deployment index backfill are not verified here.

## Full Network expansion camera (2026-10-30)

- `network-force.test.ts` verifies pre-expansion zoom is capped while preserving the current viewport center, and that an already zoomed-out view is unchanged. Browser review verified Collapse all → Expand all on the authenticated 51-cabinet fixture: the graph remained in frame at 72% during and after force settling. Focused graph/force tests passed (2 files / 25 tests), root typecheck, scoped ESLint, and `git diff --check` passed. A rendered 575-cabinet browser check remains unverified.

## Full Network browser usability follow-up (2026-10-30)

- Authenticated browser review verified Full Network on the 51-cabinet Dora fixture: Expand all shows 51/51 connected cabinets; Collapse all followed by searching `EL-027` selects the cabinet and reopens its route; fullscreen and cabinet-details hide/show work. Rendered link direction markers were inspected. Graph/force/i18n suites passed (3 files / 29 tests), root typecheck and scoped ESLint passed, and `git diff --check` passed. The 575-cabinet case remains algorithm-tested, not browser-rendered.

## Full Network fit bounds (2026-10-30)

- `network-graph.test.ts` verifies the camera applies safe-area margins once and centers the measured graph content. Focused graph/force tests passed (2 files / 23 tests); the authenticated browser showed the expanded 51-cabinet graph and fullscreen layout. Full suite passed 214 files / 1,555 tests during this batch; typecheck, scoped ESLint, post-change production build, and diff check passed. The 575-cabinet layout remains algorithm-tested but not browser-rendered.

## Full Network fit timing (2026-10-30)

- `network-force.test.ts` verifies fitting waits while new expansion nodes settle, but not when a collapse retains visible cabinet positions; settled expansions and reduced-motion layouts fit immediately. This covers the delayed tiny graph observed in browser review. It does not replace a rendered 575-cabinet stress test.

## AI Analyst history authorization runtime (2026-10-29)

- `analystHistoryAuthorization.test.ts` invokes public run-history handlers through registered Convex endpoints. It verifies that anonymous users, office operators, collectors, and customers cannot list history; tenant admins see only their own tenant's runs; a tenant admin cannot delete a foreign run; and same-tenant deletion preserves foreign history. Source authorization was already present; this closes a direct runtime-coverage gap. Hosted Convex authorization/OCC behavior remains unverified.

## AI meter proposal review authorization runtime (2026-10-29)

- `aiReadingReviewAuthorizationRuntime.test.ts` invokes the public approve/reject mutations through registered Convex handlers. It verifies unauthenticated, collector, and customer denials; tenant A cannot review tenant B's upload; denied calls create neither readings nor events; and an authorized field operator can reject a proposal with actor-attributed history and no reading. `aiReadingApprovalAggregateRuntime.test.ts` separately covers successful and concurrent tenant-admin approval. Hosted Convex authorization/OCC behavior remains unverified.

## Payment review read authorization (2026-10-29)

- `paymentsReviewReadsRuntime.test.ts` invokes the paginated review feed, `pendingForBill`, and `collectorOptions` through registered Convex queries. It verifies anonymous/office/field denial for the admin feed; collectors receive only their own rows and cannot select a different collector; tenant admins see only their tenant and cannot filter by a foreign account; and pending/payment-option queries remain tenant/role scoped. This in-memory Convex runtime does not establish hosted OCC or deployment behavior.

## Client lookup balance projection (2026-10-28)

- `clientsCustomerTenantIsolation.test.ts` verifies that both a linked customer and a tenant administrator can still read their authorized client through `clients.get`, but the returned projection omits the currencyless cached `balanceDue`. This guards presentation/API correctness; it does not migrate the stored cache or establish a canonical multi-currency account balance.

## Full Network force updates (2026-10-30)

- `network-force.test.ts` verifies lens-dependent bubble radii update the active collision and link-distance forces without raising simulation alpha, link springs attract linked cabinets, scattered feeder groups compact toward the canvas, and a fully connected 575-node graph remains finite. `network-graph.test.ts` verifies fitted nodes stay clear of floating controls/legend. Authenticated browser review verified normal/fullscreen layouts, 51/51 cabinet expansion, and hideable details. No 575-node browser benchmark or dark/reduced-motion visual pass was run.

## Current verification snapshot (2026-10-30)

- Full serialized Vitest passed 214 files / 1,555 tests. Current focused Network Map tests passed 2 files / 23 tests; root typecheck passed, full ESLint completed with 0 errors / 24 warnings, and post-change production build passed with existing Zod annotation and empty `convex-vendor` chunk warnings. Authenticated browser review on the local dev app verified the 51-cabinet Full Network in standard and fullscreen modes, expand-all to 51/51, and details-panel hide/show. Hosted Convex OCC, deployment/index rollout, provider behavior, a rendered 575-cabinet graph, dark/reduced-motion visual behavior, and production-scale throughput remain unverified.

## Network Map flow view (2026-10-28)

- Replaced the force-positioned bubble layout with a deterministic left-to-right recorded-cabinet flow layout. Tests cover stable depth and sibling order, finite positions for a 575-cabinet chain, roll-up totals, cycles, duplicate cabinet codes, pagination, topology summary authorization, and Arabic labels. Focused run passed: 4 files / 32 tests. Root typecheck and production build passed. Scoped ESLint reported 0 errors and 3 existing i18n Fast Refresh warnings. Authenticated local accessibility inspection verified visible link labels and cabinet roll-up values; pixel screenshot comparison was unavailable because isolated Playwright showed the unauthenticated loading state. No schema, tenant, or financial rules changed.

## Network viewport, duplicate demo-seed, and financial purge follow-up (2026-10-28)

- Focused graph geometry and demo-seed guard tests passed (3 files / 28 tests). A subsequent full-suite run exposed one deterministic payment aggregate cleanup failure. `platform.purgeChunkInternal` now removes each payment, bill, and expense rollup directly before deleting its row while retaining trigger-free cross-table deletion. Focused purge, tenant-deletion, payment aggregate, and graph suites passed (4 files / 28 tests). Full Vitest then passed (208 files / 1,526 tests); root typecheck, production build, full ESLint, and `git diff --check` passed. Full ESLint reports 0 errors and 24 warnings (Fast Refresh notices and unused generated-file directives).
- `NetworkExplorer` maps its SVG viewBox to the measured CSS viewport and refits after summaries are exhausted or the metric lens changes. A wide-viewport graph-fit regression passes. Authenticated rendered comparison remains pending.

## Full-suite regression check (2026-10-27)

- Root `pnpm run typecheck` passed. The focused network authorization/mapping/pagination suites passed (3 files / 30 tests), scoped ESLint and `git diff --check` passed. The production build and full lint results recorded in the storage batch above predate this check.
- Full `vitest run --maxWorkers=1 --reporter=dot` did not pass: 4 tests timed out (bill-period directory rollup, client-balance rollup recovery, expense aggregate scale, payment aggregate scale), while 1,511 tests passed across 206 files. The expense scale test also timed out when run alone after reporting its backfill and all final assertions complete; the timeout appears associated with scheduler/timer completion, but its cause is not yet established. A parallel run was less reliable (12 timeouts and a worker-start error). Do not treat the earlier 206-file passing run as current full-suite verification; these scale-test failures need diagnosis and repair.

## Full-suite timeout diagnosis and Network Map flow explorer (2026-10-28)

- The four aggregate-scale timeouts were traced to Vitest fake timers advancing large deterministic backfill schedules; all final assertions complete only after very large simulated timer durations. The affected scale tests now have explicit 600-second bounds; the client-balance recovery test uses 1,200 seconds after measured simulated execution exceeded 600 seconds. No assertions or test logic were skipped. Full suite passed using `vitest run --pool=threads --maxWorkers=1 --reporter=dot`: 206 files / 1,515 tests. The prior fork-pool attempt passed 205 files / 1,510 assertions before failing to start the final worker; that runner failure is superseded by the complete threads-pool run.
- Network Map's directed graph model, production D3 force configuration, and bounded server summary query are covered by `network-graph.test.ts`, `network-force.test.ts`, `networkTopologyStatsRuntime.test.ts`, and `networkPagination.test.ts`. Graph tests cover directed recorded links, cycle-edge omission, isolated nodes, distinct downstream roll-up, missing metric propagation, collapsed branch counts, compact/large graph fit, spring attraction, reduced-motion alpha behavior, and finite positions for 575 fully expanded cabinets. Runtime query tests cover exact configured switch capacity, distinct linked customer counts, tenant denial, and fail-closed per-cabinet asset caps. Do not interpret configured switch ratings as measured current. Authenticated browser verification remains pending.

## Network asset mutation authorization boundary (2026-10-27)

- Registered `convex-test` calls to `network.updateTvCable` and `network.updateSwitch` verify office-operator access; anonymous, field-operator, collector, and opposite-tenant administrator denial; foreign asset/client/cabinet rejection; cabinet-kind compatibility; and no asset/history writes on denied requests. The focused network authorization, mapping, and pagination suites passed (3 files / 30 tests). Changed-file ESLint and `git diff --check` passed. The full suite count above predates this test-only addition; hosted OCC remains unverified.

## Authenticated storage upload transport (2026-10-26)

- Replaced native client-generated upload URLs in web/mobile callers with the authenticated `/storage-upload` HTTP action. Local coverage verifies unauthenticated denial, request-body size bounds, signature mismatch, server-created storage-ID binding, purpose-role checks, task ownership/open-state checks, and deletion of a newly stored blob if the intent bind fails. Legacy caller-selected IDs cannot be claimed through `verifyContent`; abandonment preserves unproven blobs and removes only server-bound unreferenced ones.
- Focused verification passed: 5 files / 56 tests, root typecheck, mobile `tsc --noEmit`, changed-path ESLint, and `git diff --check`. Full Vitest passed (206 files / 1,513 tests), full lint completed with 0 errors / 24 warnings, and the production build passed with existing Zod annotation and empty Convex chunk warnings. The Convex dev deployment completed successfully; direct hosted checks returned 204 for CORS `OPTIONS` and 401 for an unauthenticated `POST`. These checks do not establish accepted Convex Auth tokens, successful storage writes, action interruption, or hosted OCC. Web and mobile clients must be released with the backend change because legacy native-upload clients are no longer accepted. No production deployment or data cleanup was performed.

## Full verification after billing, task-auth, and translation updates (2026-10-26)

- Complete serialized Vitest run passed: 205 files / 1,503 tests. The first attempt found two already-present Arabic dictionary entries formatted across lines that the dictionary integrity test did not recognize; formatting was aligned with the dictionary's existing same-line convention, and the full rerun passed.
- Root `pnpm run typecheck`, `pnpm run build`, and `pnpm run lint` passed. Full lint reported 0 errors and 24 warnings (Fast Refresh warnings plus unused generated-file eslint directives). Build completed with existing Zod annotation and empty Convex vendor chunk warnings. `git diff --check` passed.

## Bill settlement and bulk void registered-mutation coverage (2026-10-26)

- `billsSettlementRuntime.test.ts` exercises `bills.settlePrevious` through the registered Convex mutation, including the office-settlement remainder, preserved existing payments, ignoring future-period pending payments, retry idempotency, and in-period pending-payment denial before writes. `billsBulkVoidRuntime.test.ts` exercises cursor traversal across open and partial bills while preserving paid, payment-bearing, and archived-client bills and checking balance/event outcomes.
- `billsDestructiveAuthorizationRuntime.test.ts` exercises registered `bills.voidBill` and `bills.deleteBill` endpoints: anonymous, office, and collector denial; cross-tenant denial; and preservation of a pending collection, bill, client balance, and audit history when destructive operations are refused.
- `settingsAuthorization.test.ts` verifies that legacy tenant settings without the optional `aiProvider` field are projected with the existing Gemini default so the admin page does not confuse a valid settings row with a missing workspace.
- The focused bill set passed (6 files / 41 tests), including settlement, bulk void, financial concurrency, integrity, and payment aggregate scale. Root typecheck, targeted ESLint, and `git diff --check` passed. The latest full suite remains the preceding 202-file / 1,495-test run; these new tests have not yet been included in a full-suite run. Hosted Convex OCC/read-budget behavior is not established by the local harness.

## Concurrent bill-number backfill and generation (2026-10-26)

- `billGenerationJobsRuntime.test.ts` now races the registered tenant-admin legacy number backfill against bill generation for a separate client. It verifies both operations complete with unique positive numbers and the persisted tenant counter equals the highest issued number. The runtime file passed (1 file / 9 tests) and root typecheck passed. `convex-test` is not hosted Convex OCC verification; large-history backfill and numbering-repair policy remain unresolved.

## Task creation authorization and generated assignee IDs (2026-10-26)

- `tasksAuthorizationRuntime.test.ts` invokes registered create endpoints and verifies a field operator cannot use the admin/office blank-task endpoint, a customer cannot create follow-up work, the authorized field follow-up path stays available, and an admin cannot assign to a staff account in another tenant. Removed an unnecessary cast from the validated assignee ID in task updates. Focused tests passed (1 file / 7 tests), along with root typecheck and scoped ESLint.

## Financial override planner ID preservation (2026-10-26)

- `overrideReconcile.ts` now preserves the input payment-ID type through its plan, allowing `bills.overrideStatus` to patch and audit payment IDs without casts. Replaced the optional partial-collected assertion with a defensive required-value guard. No amount calculation or state-transition policy changed. Override planner, bill concurrency, integrity, and generation runtime suites passed (4 files / 45 tests); root typecheck and scoped ESLint passed. The broader full-suite run preceded this type-only refactor.

## Demo seeder remaining-due query (2026-10-26)

- `demoDataRemainingDue.test.ts` exercises the internal query against registered schema/indexes. It checks that pending and approved reservations reduce the due amount, rejected records do not, >200 reservations fail closed to zero, and tenant/currency-inconsistent rows are rejected. The new test file passed (1 file / 3 tests), root typecheck and scoped ESLint passed. This validates only the bounded helper; the full demo provisioning action and external auth-provider behavior were not run.

## Payment mutation authorization through registered Convex endpoints (2026-10-26)

- `paymentsMutationAuthorizationRuntime.test.ts` verifies unauthenticated denial, office-operator denial for recording/approval, collector denial for approval, and tenant-admin cross-tenant denial for recording/approval. It confirms denied calls leave payment, bill, client balance, and event records unchanged. Focused runtime run passed (1 file / 3 tests); root typecheck, scoped ESLint, and diff check passed. The last complete suite ran immediately before adding this test file.
- Combined payment financial, authorization, scale/concurrency, rejection, removal, and new registered-mutation suites passed (6 files / 83 tests).

## Stale infrastructure asset mapping (2026-10-26)

- `networkMappingCompareAndSet.test.ts` invokes the registered TV-cable and switch update mutations. Stale expected-source cabinet IDs are denied with no asset or event changes; matching current-source IDs transfer successfully. Focused run passed (1 file / 2 tests). The harness registers the existing table aggregate components; this test does not claim hosted OCC verification.

## Latest full local verification (2026-10-26)

- After the network mapping, tenant statistics, and phone/password typing changes, serialized Vitest passed all 202 files and 1,495 tests. Root typecheck and production build passed. Repository lint completed with 0 errors and 24 warnings (Fast Refresh warnings plus unused generated-file eslint directives). `git diff --check` passed. Convex hosted/OCC behavior and production rollout remain unverified.

## Tenant statistics endpoint authorization (2026-10-26)

- `tenantStatsAuthorizationRuntime.test.ts` calls the registered `tenantAdmin.stats` query with two tenant fixtures. It verifies unauthenticated and tenant-admin cross-tenant attempts are denied and platform-admin results are scoped to the explicitly selected tenant. Focused test passed (1 file / 2 tests), along with root typecheck, scoped ESLint, and `git diff --check`.

## Phone/password provider typing (2026-10-26)

- `phone.test.ts`, `auth-error.test.ts`, and `usersPasswordAuthorization.test.ts` passed (3 files / 43 tests) after replacing the auth SDK result's `any` type with `Awaited<ReturnType<typeof retrieveAccount>>`. Root TypeScript check, scoped ESLint, and diff check passed. The credential flow's runtime behavior was not changed.

## Network Map dual-view graph and client-link authorization (2026-10-26)

- Network Map uses one shared tenant-scoped topology dataset for Cabinet Focus and Full Network, with automatic cursor loading, progress/pause/resume, selected-cabinet context, and projected topology rows. `network-graph.test.ts` covers direct and multi-level links, cycles, isolated nodes, and graph mapping. Registered query pagination tests cover complete cursor traversal, authorization, and bounded page size. Client link concurrency and unlink authorization regressions passed as part of the full suite. Focused topology and client authorization runs passed (4 files / 22 tests); authenticated browser verification was completed earlier at local preview for a 65-cabinet dataset. Full serialized suite: 200 files / 1,491 tests passed.


## Shared app header controls (2026-10-25)

- Navigation regressions assert language and sign-out remain within the account dropdown, role context is shown once, and platform tenant context remains visible beside the workspace selector. Focused nav/i18n tests passed (2 files / 17 tests); typecheck and production build passed; scoped ESLint had 0 errors and 4 existing Fast Refresh warnings; `git diff --check` passed. Authenticated browser viewport verification is unavailable because the local preview has no active test session.


## Overview dashboard UI refinement (2026-10-25)

- Overview analytics/runtime, financial data, navigation, and i18n suites passed (5 files / 31 tests); root TypeScript check, production build, and changed-file ESLint passed. Full lint passed with 24 warnings and no errors. Browser-based dashboard rendering remains unverified: the local unauthenticated `/app` route showed only the auth/loading state, so no authenticated responsive screenshots were available. No chart data, authorization, or backend behavior changed.


## Large client-balance reconciliation (2026-10-25)

- `clientBalanceRollupRecovery.test.ts` exercises an 8,001-bill client through actual registered backfills and per-bill payment validation, then verifies Settings preview and reviewed apply use the validated per-client/currency rollup beyond the 8,000-document history fallback. Focused reconciliation/rollup suites passed (2 files / 10 tests); full Vitest passed (197 files / 1,475 tests), root typecheck and production build passed, changed-file ESLint passed, and `git diff --check` passed. Hosted migration, OCC, and production reconciliation remain unverified.


## Mobile task completion photo gate (2026-10-25)

- The mobile completion sheet keeps status unchanged when camera/library selection is cancelled and only exposes the completion action after photo selection. Removing a photo revokes its pending upload intent. Mobile `tsc --noEmit` and focused ESLint passed. No React Native UI test harness is configured for this flow; emulator behavior and native upload failure/retry remain unverified. The web status workflow and backend optional-photo policy were not changed.


## Storage upload content verification (2026-10-25)

- `storageUploads.test.ts` checks JPEG/PNG/WebP/PDF signatures, rejects unknown and MIME-mismatched content, requires verification before attachment, binds the file to the authenticated intent owner, and rejects verification by another authenticated user. Upload-path suites cover AI meter photos, cabinet photos, task images/completion photos, expense attachments, abandonment, and authorized storage URLs. Focused verification passed (7 files / 56 tests); complete local verification passed (197 files / 1,474 tests), root typecheck, mobile `tsc --noEmit`, production build, root lint (0 errors / 24 warnings), mobile lint (0 errors / 5 warnings), and `git diff --check`. Hosted Convex storage-ID-to-minted-URL cryptographic binding and orphan cleanup remain unresolved as documented in `../history/known-issues.md`.


## Bill generation cache repair after client-balance rollup readiness (2026-10-25)

- `billGenerationJobsRuntime.test.ts` completes the required bill/payment/client-balance migrations, seeds an intentionally stale cache with a partial USD bill and an LBP bill, and verifies generation recomputes the existing USD+LBP scalar from the rollup before adding the new bill. The generation job and idempotency suites passed (2 files / 14 tests); full Vitest passed (196 files / 1,457 tests), along with root typecheck, targeted ESLint, production build, and `git diff --check`. Hosted migration/OCC behavior remains unverified.

## Bill type classification for legacy aggregate electricity lines (2026-10-25)

- `billing.test.ts` verifies `elec:fixed` and `elec:consumption` classify as electricity, and that combining either with TV lines classifies as mixed. The calculator's emitted legacy line keys are the source contract. Focused tests passed (2 files / 47 tests); full Vitest passed (196 files / 1,455 tests), root typecheck/build passed, full lint had 0 errors / 24 warnings, mobile typecheck passed, and mobile lint had 0 errors / 5 warnings. `git diff --check` passed. Hosted Convex and browser UI behavior remain outside this local verification.

## Archived-client internal collection guard (2026-10-25)

- `paymentsAggregateScale.test.ts` exercises `payments.recordInternal` and `payments.approveInternal` through registered Convex test runtime and verifies an archived client's bill cannot receive a new pending payment, approve an existing pending payment, alter the bill/client balance, or emit an event. Full Vitest passed (196 files / 1,456 tests) before the final approval assertion was added; the expanded focused file passed (1 file / 9 tests), plus root typecheck, targeted ESLint, and `git diff --check`. Hosted runtime behavior remains unverified.

## Archived-client actions, internal note deletion, and client history tabs (2026-10-25)

- `clientsArchiveRuntime.test.ts` verifies a tenant admin cannot atomically archive and change a client's waiver; prior archive tests cover archived client waiver denial, preservation of linked financial history, and role constraints. `billsIntegrity.test.ts`, `networkAuthorization.test.ts`, `paymentsFinancial.test.ts`, `paymentsRejectRuntime.test.ts`, and `paymentsRemoveMany.test.ts` cover archived-client bill, asset-waiver, and collection mutation guards. `internalNotes.test.ts` verifies client/cabinet note deletion is parent- and tenant-scoped and audit logged; `clientsHistory.test.ts` covers the client history backend. Focused run passed (8 files / 95 tests); full Vitest passed (196 files / 1,452 tests), typecheck/build passed, full lint had 0 errors / 24 warnings, and `git diff --check` passed. Browser-specific rendering and hosted Convex behavior remain unverified.

## Ambiguous Bills collector search topology bounds (2026-10-25)

- `billsCollectPaginationScale.test.ts` invokes registered `bills.collectScope` and `bills.listCollect` with an ambiguous partial search in a tenant containing 2,001 unrelated cabinets; the in-zone client remains discoverable without reading tenant topology. `billsCollectScoping.test.ts` verifies a matching client's over-limit topology makes both count and page unavailable without partial rows. Focused run passed (2 files / 15 tests); subsequent full Vitest passed (196 files / 1,455 tests), root typecheck/build passed, full lint had 0 errors / 24 warnings, and `git diff --check` passed. Hosted Convex read budgets/OCC are not simulated.

## Candidate-scoped mobile collector quick-search (2026-10-25)

- `clientsDirectoryRuntime.test.ts` exercises registered `clients.quickSearch`: a zone-assigned collector still finds a matching in-zone client after 2,001 unrelated tenant cabinets are added, while a client with over 100 cables returns `available: false` and no partial result. Existing tests cover tenant filtering, names/family, code/phone prefixes, role denial, and the small identity/balance projection. `clientsQuickSearchBalance.test.ts` verifies the structured `{available, results}` response and per-currency financial projection. Focused tests passed (3 files / 33 tests); root/mobile typecheck, targeted ESLint, and diff check passed. Hosted Convex query read budgets and device rendering remain unverified.

## Collector topology page scope and scale (2026-10-25)

- billsCollectPaginationScale.test.ts seeds 2,001 unrelated tenant cabinets plus one North-scoped client and confirms both bills.listCollect and Web bills.list return the authorized bill without scanning/capping on whole-tenant topology size. billsCollectScoping.test.ts verifies assigned-zone rows, unique name search, tenant isolation, null zone totals, and fail-closed behavior when one client's asset topology exceeds 100 records/table. Focused collection, bill-list, and quick-search verification passed (4 files / 27 tests); typecheck and targeted ESLint passed. Hosted query budgets and mobile rendering are not covered.

## Mobile collection worklist cursor scale (2026-10-25)

- `billsCollectPaginationScale.test.ts` invokes registered `bills.listCollect` against 1,005 open and 2 partial bills and follows the actual Convex cursor until completion; all 1,007 unique rows are returned in 41 requests, beyond the prior per-status 1,000-row cap. `billsCollectScoping.test.ts` covers the indexed-period cursor and status filtering. Combined with internal notes and cabinet retention regressions, focused verification passed (4 files / 27 tests); project typecheck, targeted ESLint, and `git diff --check` passed. The scale fixture does not establish hosted Convex read budgets, concurrent period mutations, sparse-page mobile UX, or deployed aggregate readiness.

## Mobile route and backend authorization follow-up (2026-10-25)

- Reviewed the Expo route allowlist/guard and its mobile-used Convex paths for task feeds/status/photo completion, collection recording/zone-scoped bills, customer bill/profile reads, collector search, and AI meter upload. The UI guard is defense-in-depth; the handlers derive tenant scope and enforce roles/resource ownership. No role bypass was confirmed in this source pass. Focused verification passed: `mobile-roles.test.ts`, `tasksAuthorizationRuntime.test.ts`, `tasksCompletionPhotos.test.ts`, and `aiReadingUploadAuthorization.test.ts` (4 files / 27 tests); mobile `tsc --noEmit` and `git diff --check` passed. This does not verify device-level deep links, authenticated UI behavior, or hosted Convex authorization/OCC.

## AI meter worker lease recovery (2026-10-25)

- `aiReadingLeaseRuntime.test.ts` exercises registered internal Convex handlers with schema-aware fixtures. It covers stale lease recovery and exclusive retry, terminal failure at the crash retry limit, active-lease non-reclaim, and archived-tenant exclusion. `cronRegistration.test.ts` confirms the one-minute schedule targets `processOneUpload`. Focused verification passed (2 files / 4 tests), typecheck and `git diff --check` passed. Hosted cron execution, OCC, and provider interruption recovery remain unverified.

## Mixed-tenant bulk collection approval (2026-10-25)

- `paymentsAggregateScale.test.ts` invokes registered `payments.approveMany` with one local and one foreign pending payment ID. It verifies the local selection follows existing approval behavior while the foreign payment, bill, client balance, and event history remain unchanged. The focused payment aggregate suite passed (1 file / 8 tests). Foreign IDs continue to be skipped by the established endpoint contract; hosted Convex OCC remains unverified.

## Tenant archive/restore authorization and audit (2026-10-25)

- `tenantArchiveAuthorization.test.ts` exercises the registered mutation and verifies unauthenticated and tenant-admin denial, actor-attributed archive/restore events, no duplicate event/timestamp changes for repeated state requests, and deletion-lock refusal without writes. Focused suite passed (1 file / 3 tests); the combined tenant authorization suites passed (2 files / 19 tests); full Vitest passed (194 files / 1,435 tests), typecheck/build passed, targeted ESLint passed, and `git diff --check` passed. Hosted Convex authorization/OCC remains unverified.

## Tenant administrator deletion concurrency (2026-10-25)

- `usersDelete.test.ts` now concurrently invokes the registered `deleteUserInternal` mutation to remove both admins from a tenant containing exactly two. The test verifies the transactional recheck allows exactly one deletion and leaves at least one tenant administrator. Focused suite passed (1 file / 11 tests). This verifies the database mutation invariant in `convex-test`; hosted Convex OCC remains unverified.

## First platform-admin claim concurrency (2026-10-25)

- `usersBootstrapBounds.test.ts` concurrently invokes registered `users.bootstrapAdmin` mutations for two role-less accounts and verifies exactly one becomes platform admin. Focused suite passed (1 file / 3 tests). This is local Convex transaction evidence; hosted OCC remains unverified.

Internal client/cabinet notes are covered by `src/convex/__tests__/internalNotes.test.ts`: role and unauthenticated denial, cross-tenant reads/writes/deletes, field-operator cabinet access, parent/kind binding, empty/oversized input, add/edit/delete persistence, and actor-attributed audit without body disclosure. Tenant cleanup coverage includes `internalNotes` in `tenantDeletion.test.ts`; platform purge table coverage derives from the schema. UI visual behavior and hosted Convex behavior remain unverified.

Task template endpoint authorization is covered through registered public handlers in `tasksAuthorizationRuntime.test.ts`: office operators cannot create/update/remove templates, tenant admins cannot mutate another tenant's template, customers receive no template directory and cannot instantiate tasks, and cross-tenant template IDs cannot create tasks. Same-tenant admin creation remains allowed. Focused runtime suite passed (1 file / 6 tests); typecheck and targeted ESLint passed. Hosted Convex authorization/OCC remains unverified.

Financial mutation concurrency is covered locally by `billGenerationJobsRuntime.test.ts` and `billsFinancialConcurrency.test.ts`: competing new bill numbers for different clients remain unique with one counter; concurrent same-client retries create one bill; repeated concurrent paid overrides create one office adjustment; concurrent voids leave one void event and one recomputed balance. `paymentsAggregateScale.test.ts` invokes single and bulk approvals through registered handlers, checking concurrent over-approval and oldest-first bulk allocation with audit events. These `convex-test` cases do not establish hosted Convex OCC, transaction limits, or production-scale performance.

## Client history tenant-leading event ranges (2026-10-25)

- `eventsAuthorization.test.ts` invokes the registered `events.forEntity` and `clients.clearHistory` handlers with 101 deliberately corrupt foreign-tenant event rows carrying a local client ID. It verifies those rows cannot crowd out the local asset event, are not exposed or modified, and that local clear-history behavior still works. It also checks unauthenticated, office, field, collector, and customer denial and platform-admin active-tenant scope. `cabinetHistoryClearBounds.test.ts` covers tenant-leading event ranges while keeping cross-tenant asset corruption fail-closed. Focused verification passed (4 files / 24 tests); full Vitest passed (191 files / 1,420 tests); typecheck, production build, and full ESLint (0 errors / 24 warnings) passed; `git diff --check` passed. The additive index requires deployment rollout; no hosted query-budget test was run.

## Collection total rollup at the legacy limit (2026-10-25)

- `paymentsAggregateScale.test.ts` seeds 8,001 payments. It verifies `totalsByCurrency` returns unavailable before backfill, then runs the registered `backfillPayments` migration and verifies exact row count and amount from the tenant-namespaced aggregate. It then rejects and deletes a payment, verifying the aggregate status sum and record count update correctly. A registered-handler cleanup scenario confirms tenant deletion and platform purge subtract payment contributions while preserving a second tenant's aggregate until its own purge. Focused suite passed (1 file / 6 tests); full Vitest passed (191 files / 1,417 tests); TypeScript and targeted ESLint passed; and `git diff --check` passed. This validates handler/migration wiring in `convex-test`, not deployed migration throughput, direct database write behavior, OCC, or reconciliation against production data.

## Cabinet photo mutation access (2026-10-25)

- `cabinetPhotoAuthorization.test.ts` invokes the registered photo mutations to verify field/customer denial, platform-admin cross-tenant denial before intent consumption, foreign-user and wrong-purpose intent denial, and that clearing a photo preserves the underlying storage object. The helper-level upload tests continue to verify actual file metadata/size/purpose checks; the `convex-test` runtime fixture cannot reproduce the generated upload URL's content-type metadata for a successful attach. Focused suite passed (1 file / 6 tests); combined navigation/cabinet verification passed (3 files / 22 tests); full Vitest passed (191 files / 1,416 tests); typecheck passed; changed-file ESLint had 0 errors / 1 existing Fast Refresh warning; and `git diff --check` passed. Native upload URL-to-storage-ID binding remains unresolved.

## Cabinet note deletion retention (2026-10-25)

- `cabinetHierarchyValidation.test.ts` invokes `cabinets.remove` with a cabinet-linked internal note and confirms deletion fails while both records remain unchanged. The focused cabinet and notes suites passed (2 files / 14 tests); full Vitest passed (194 files / 1,436 tests), typecheck, production build, targeted ESLint, and `git diff --check` passed. Hosted Convex behavior is unverified.

## Header role label and cabinet hierarchy boundary (2026-10-25)

- `nav.test.ts` verifies role context is grouped with account controls, appears for distinct role/name pairs, and is suppressed when it would duplicate the account identity. `cabinetHierarchyValidation.test.ts` invokes registered mutations and confirms a cycle beyond 50 ancestors, removal of a referenced parent, non-admin role attempts, a platform-admin cross-tenant attempt, status-only field-operator updates, and office-operator active-tenant behavior. Full Vitest passed (191 files / 1,420 tests), typecheck and production build passed, and full ESLint completed with 0 errors / 24 warnings. Authenticated header rendering and legacy deep-hierarchy repair remain unverified.

## Client portal cross-tenant phone privacy (2026-10-25)

- `clientsSecurity.test.ts` exercises the real `linkUser` handler and verifies that a foreign-tenant phone and an unregistered phone produce the same error, leave foreign account/client state unchanged, and do not place the phone in the link audit summary. Focused client authorization suites passed (3 files / 34 tests); integrated Vitest passed (190 files / 1,408 tests), typecheck/build passed, full ESLint completed with 0 errors / 24 warnings, and `git diff --check` passed.

## Concurrent client portal linking (2026-10-26)

- `clientsLinkConcurrency.test.ts` invokes the registered public `clients.linkUser` and internal seed `clients.linkUserInternal` mutations concurrently, attempting to attach one customer account to two different clients. Both paths leave exactly one linked client; the public path also writes exactly one link audit event. Focused test passed (1 file / 2 tests). This is local `convex-test` coverage and does not establish hosted Convex OCC behavior.

## Client portal unlink authorization (2026-10-26)

- `clientsUnlinkAuthorization.test.ts` invokes the registered `clients.unlinkUser` mutation and verifies unauthenticated, collector, field-operator, customer, and cross-tenant calls leave links/events unchanged. It also verifies the authorized office-operator path removes only the requested link with one actor-attributed event, and that an already-unlinked client creates no event. Focused test passed (1 file / 7 tests); hosted Convex authorization remains unverified.

## Header role duplication, Analyst budgets, and expense aggregate test drain (2026-10-25)

- `nav.test.ts` verifies canonical role duplicate handling across translated labels; `analyst-query.test.ts` verifies per-run query row/byte budgets and exhaustion; `analystSnapshotRuntime.test.ts` verifies the internal page-size contract; provider tests verify custom timeout enforcement; `analystOverviewScale.test.ts` verifies the Analyst passes a bounded timeout. `expensesAggregateScale.test.ts` now drains its two migration workflows with an explicit 100-function ceiling, preventing recurring scheduled work from advancing fake time indefinitely without increasing the 90-second timeout. Focused verification passed (6 files / 58 tests); full Vitest passed (189 files / 1,398 tests); root typecheck and production build passed; full ESLint completed with 0 errors / 24 warnings; `git diff --check` passed. Authenticated browser rendering is unavailable.

## Mobile collector bill-history zone boundary (2026-10-25)

- `clientBillHistoryPagination.test.ts` now uses registered Convex handlers to verify a collector can read bill/payment history for an in-zone client and receives an empty result for a same-tenant out-of-zone client ID. Focused bills/history verification passed (3 files / 35 tests); full Vitest passed (189 files / 1,396 tests), root typecheck and production build passed, full ESLint completed with 0 errors / 24 warnings, and `git diff --check` passed. No hosted Convex deployment was used.

## Collector bill access and responsive account header (2026-10-25)

- `billsIntegrity.test.ts` and `billsListPagination.test.ts` verify collectors without zone assignments retain tenant-wide bill statements, while zone-assigned collectors can list/read/print in-zone bills but receive empty/not-found results for out-of-zone client history, bill detail, and statements. Focused verification passed (4 files / 65 tests); full Vitest passed (189 files / 1,395 tests). Root TypeScript check and production build passed. Full ESLint completed with 0 errors / 24 warnings (Fast Refresh notices and generated-file directives); `git diff --check` passed.
- Header role context is placed beside the identity/sign-out controls at `2xl`; duplicate role/name labels are suppressed. Tenant and “Operating as tenant” stay with the workspace switcher. Narrow headers can wrap the controls. Authenticated browser screenshot verification remains unavailable.

## Filtered Tasks/Bills/Collections scope (2026-10-25)

- `collections-view.test.ts` verifies server search and server-side status/collector filters count as narrowed even when the page's loaded rows are all visible. The shared exact-count helper verifies unfiltered totals are hidden for active filters/unavailable aggregates. Focused verification passed (2 files / 31 tests); full Vitest passed (189 files / 1,390 tests), typecheck passed, full ESLint completed with 0 errors / 24 warnings, production build passed, and `git diff --check` passed.

## Filtered directory totals (2026-10-25)

- Shared pagination coverage verifies exact workspace aggregates are shown only for unfiltered table queries. Clients, Cabinets, TV Cables, and Switches hide aggregate totals during active searches/selectors; filtered query counts remain unavailable rather than misleading. The focused helper suite passed (2 files / 19 tests); full Vitest passed (189 files / 1,388 tests), typecheck and production build passed, full ESLint completed with 0 errors / 24 warnings, and `git diff --check` passed. Browser verification remains outstanding.

## AI reading rollup and concurrent approval (2026-10-25)

- `aiReadingApprovalAggregateRuntime.test.ts` uses registered Convex handlers and the Aggregate test component. Concurrent approval attempts produce one reading/event, update the reading-period count to one, and deleting the upload plus linked reading returns both records and the count to zero. Focused AI verification passed (3 files / 23 tests); full Vitest passed (189 files / 1,386 tests), typecheck/build passed, full lint completed with 0 errors / 24 warnings, and `git diff --check` passed.

## Header identity label duplication (2026-10-25)

- `nav.test.ts` verifies the header does not render the role badge when it duplicates the account identity, including case and surrounding whitespace, while retaining distinct role labels. The account label truncates and Sign out stays adjacent; the overall header wraps on narrow viewports. This supersedes the earlier single-row layout. Focused test passed (1 file / 6 tests); project typecheck and production build passed, targeted ESLint had 0 errors/1 existing Fast Refresh warning, and diff check passed. Authenticated browser rendering remains unavailable.

## Bill statement payment detail (2026-10-24)

- `billsIntegrity.test.ts` verifies statement data separates approved collections from office adjustments and excludes pending rows; `receipt.test.ts` verifies a partially paid bill settled by an office adjustment prints both amounts, the full paid total/status, and an explicit notice when history is truncated. Focused verification passed (2 files / 25 tests). The same batch's full Vitest passed (188 files / 1,384 tests), typecheck and production build passed, and full lint completed with 0 errors / 24 warnings. Browser print preview remains unverified.

## User-directory deletion-lock enforcement (2026-10-24)

- `usersTenantsAuthorization.test.ts` now covers `users.list` and `users.listPage` when a platform admin explicitly selects a tenant whose irreversible deletion has started. Both queries reject before reading directory rows, whether the platform admin is tenantless or operating in another tenant. Archived-but-not-deleting tenant access is preserved. Focused suite passed (1 file / 16 tests); full Vitest passed (188 files / 1,350 tests), typecheck passed, full ESLint completed with 0 errors / 24 warnings, production build passed, and `git diff --check` passed.

## Expense endpoint and attachment authorization (2026-10-24)

- Added schema-aware public-endpoint coverage for expense list pagination, upload URL creation, creation/update/removal tenant guards, category ownership, and attachment URL resolution. The test stores PDF blobs in the Convex test runtime and verifies that only a consumed same-tenant expense claim produces a URL; a foreign-tenant/wrong-purpose claim remains unavailable. Focused suite passed (1 file / 5 tests); full Vitest then passed (188 files / 1,348 tests), typecheck and changed-file ESLint passed, and `git diff --check` passed. No production data or attachment policy changed.

## Client balance rollup recovery (2026-10-24)

- `clientBalanceRollupRecovery.test.ts` covers both sides of client-balance rollup recovery. It fails a bill backfill after partial contributions and confirms the query uses current canonical source history; it also fails an approved-payment backfill on an invalid amount and confirms the query returns unavailable instead of a partial balance. Repair and retry yield the exact 101-bill net balance. Full Vitest passed (186 files / 1,338 tests), typecheck passed, and full ESLint completed with 0 errors / 24 warnings. Hosted migration scheduling, production-sized throughput, and OCC remain unverified.

## Overview activity role boundary (2026-10-24)

- `eventsAuthorization.test.ts` calls registered audit queries and verifies tenant/platform admins receive only active-tenant recent/settings history while office operators, field operators, collectors, and customers receive no tenant-wide audit details. It also covers entity-history role/resource boundaries. The Overview skips its recent-event subscription and hides the feed for limited roles. Focused event verification is recorded with this follow-up; deletion retention policy remains unresolved.
- Follow-up: the same suite now asserts unauthenticated requests are rejected by all four tenant-wide audit feeds (`recent`, `settingsChanges`, `settingsChangesPage`, and `settingsChangesCount`). Focused verification passed (1 file / 8 tests); the subsequent full Vitest run passed (186 files / 1,339 tests).

## Collection event actor attribution (2026-10-24)

- `paymentsFinancial.test.ts` asserts that public collection creation, single approval, bulk approval, and bulk rejection events carry the caller's user ID. `paymentsRejectRuntime.test.ts` exercises single rejection and actor attribution through `convex-test`; `paymentsAggregateScale.test.ts` checks the validated collector identity on internal demo recording. Focused suites passed (3 files / 31 tests); after the change, full Vitest passed (185 files / 1,333 tests), typecheck/build passed, targeted ESLint passed, and `git diff --check` passed. No collection state or approval policy changed.

## Expense mutation audit trail (2026-10-24)

- `expensesMutationAuthorization.test.ts` verifies tenant-scoped actor attribution for expense creation and deletion, exact amount/currency/date history on edits, exclusion of description/reference free text, and no events for denied cross-tenant edits/deletes. Focused expense mutation, amount/date, and storage suites passed (3 files / 23 tests); full Vitest passed (185 files / 1,333 tests), typecheck/build passed, targeted ESLint passed, and `git diff --check` passed. Prettier check flags formatting in the four checked TypeScript files; no whole-file formatting was applied to avoid unrelated churn. Event retention and paginated expense-history UI are not covered because current policy and product surface do not define them.

## Task description validation (2026-10-24)

- `tasksAuthorization.test.ts` verifies 500-character descriptions are accepted after trimming and over-limit task, template, and edit requests fail before database writes. Focused task suites passed (3 files / 40 tests); full Vitest passed (185 files / 1,330 tests), typecheck/build passed, full ESLint completed with 0 errors / 24 warnings, and `git diff --check` passed.

## Task public-handler authorization (2026-10-24)

- Added schema-aware `convex-test` coverage for `tasks.imageUrl`, `updateStatus`, `generateUploadUrl`, and `remove`. It verifies unauthenticated denial, same-tenant unrelated-operator denial, foreign-task denial for a tenant admin, and allowed assigned-operator/admin status changes through registered Convex endpoints. Focused suite passed (1 file / 4 tests); full Vitest then passed (187 files / 1,343 tests), typecheck and changed-file ESLint passed, and `git diff --check` passed. No task policy changed.

## Collection rejection authorization and actor audit (2026-10-24)

- `paymentsRejectRuntime.test.ts` invokes `api.payments.reject` through `convex-test`. It verifies authorized rejection persists reviewer/reason and actor-attributed event history, collectors and tenant admins targeting a foreign payment are denied without changing payment or event state, mismatched linked records fail closed, archived-client rejection is denied, and active-client missing-bill payments can still be rejected.
- `paymentsRemoveMany.test.ts` verifies archived-client pending/rejected collections cannot be deleted through the admin mutation even if the caller bypasses the Collections UI.
- The suite passed with the payment scale and financial regression suites (3 files / 31 tests). Full Vitest passed (185 files / 1,326 tests), typecheck/build passed, full ESLint completed with 0 errors / 24 warnings, and `git diff --check` passed. Hosted Convex runtime/OCC behavior remains unverified.

## Client profile server validation (2026-10-24)

- `clientsProfileValidation.test.ts` exercises actual public create/update and internal create/batch handlers. It covers blank and oversized required fields, normalized whitespace and phone values, invalid phone input, optional-field clearing, and validation failure before client-code reservation.
- Focused suite passed (3 files / 12 tests); full Vitest passed (184 files / 1,321 tests), including the translation dictionary coverage for the new header fallback. These `convex-test` cases verify local handler behavior, not hosted Convex OCC or production import traffic.

## Client lifecycle role boundary (2026-10-24)

- `clientsArchiveRuntime.test.ts` verifies that office operators cannot archive or reactivate archived clients through `clients.update`, denied mutations leave status unchanged, and a tenant admin can reactivate. Existing `clients.remove` tests continue to cover the dedicated admin archive path and preservation of bills/payments.
- Verification after this authorization change: full Vitest passed (183 files / 1,317 tests), root typecheck/build passed, full lint had 0 errors / 24 warnings, and `git diff --check` passed. Authenticated browser verification remains unavailable.

## Internal client portal link integrity (2026-10-24)

- `clientsInternalLinkIntegrity.test.ts` runs the actual registered internal mutation and verifies same-tenant customer linking, role/tenant preservation, rejection of foreign users and staff, and prevention of duplicate client ownership. `clientsSecurity.test.ts` covers the public linking path, including a duplicate legacy link when the current client is first in the index range.

## Translation dictionary key extraction (2026-10-24)

- `i18n.test.ts` now recognizes single-quoted dictionary keys and decodes escaped quotes in dictionary and call-site keys before comparing them. This prevents false missing-translation failures for already translated keys.

## Client directory family-name search (2026-10-24)

- `clientsDirectoryRuntime.test.ts` verifies indexed family-name results, status filtering, and foreign-tenant exclusion through the registered `directoryPage` handler. The Clients page merges and de-duplicates the first-name and family-name cursor streams. Focused tests passed (1 file / 6 tests); full Vitest passed (182 files / 1,310 tests), typecheck/build passed, and lint completed with 0 errors / 24 warnings. Browser combined-pagination and visual search behavior, plus deployment index rollout, remain unverified.

## Client exact search with network filters (2026-10-25)

- `clientsDirectoryRuntime.test.ts` verifies exact client-code and normalized phone matches when zone/cabinet filters are active, including status mismatch and wrong-cabinet exclusion. This avoids cursor-walking for a known identifier; general zone/cabinet filter pagination remains local and unverified at large tenant sizes. Focused suite passed (1 file / 7 tests); full Vitest passed (191 files / 1,421 tests), root typecheck/build passed, full ESLint completed with 0 errors / 24 warnings, and `git diff --check` passed.

## Upload abandonment ownership claim (2026-10-24)

- Superseded by the ownership-binding review below: `storageAbandon.test.ts` now verifies that abandonment revokes only the original user's pending intent and never probes or deletes a blob, including when passed a foreign-looking recent storage ID.

## Upload abandonment without verifiable blob ownership (2026-10-24)

- `storageAbandon.test.ts` verifies only the original intent owner can revoke a pending intent, consumed intents cannot be revoked, malformed IDs fail before mutation, and no blob metadata or deletion call occurs. This intentionally leaves failed pre-attachment blobs for a future ownership-bound cleanup workflow.

## Stable remote-search refresh layout (2026-10-24)

- `data-table-pagination.test.ts` verifies placeholders match the previous visible page height during search refresh, including partial and over-page result counts. Focused and full checks are recorded in `../history/changes.md`; no browser-based authenticated focus/scroll test is configured.

## Network directory indexed filters and bounded navigation (2026-10-24)

- `networkPagination.test.ts` verifies TV cable status/search filtering, combined switch type/billing/status/code search, disjoint cursor continuation across a filtered 53-row result, and foreign-tenant exclusion. Full-suite and build verification for this batch is recorded in `../history/changes.md`; hosted index rollout/read-budget testing remains unverified.

## Cabinets list bounded cursor navigation (2026-10-24)

- The existing `cabinetDirectoryPagination.test.ts` and `data-table-pagination.test.ts` cover backend cursor/filter behavior and cursor history reset/backtracking. The page now uses a direct cursor query for the list; the topology graph remains separately paginated. Focused suites passed (2 files / 17 tests); full Vitest passed (181 files / 1,290 tests), typecheck/build passed, and ESLint completed with 0 errors / 34 warnings. Frontend DOM interaction is not covered by the configured test infrastructure.

## Users and Clients directory pagination/search (2026-10-24)

- `data-table-pagination.test.ts` covers cursor reset on query-scope changes, backward navigation, and forward branching after going back. `usersTenantlessScopeRuntime.test.ts` verifies disjoint bounded pages, tenant isolation, and two-digit phone prefix search. `clientsDirectoryRuntime.test.ts` verifies the same phone-prefix behavior against the client directory while excluding a foreign tenant's result. Final focused tests passed (3 files / 23 tests); full Vitest passed (181 files / 1,290 tests), typecheck/build passed, ESLint completed with 0 errors / 34 warnings, and `git diff --check` passed. Browser focus/scroll behavior remains unverified because no authenticated browser test session is available.

## Network invalid search terms (2026-10-24)

- `networkPagination.test.ts` verifies that free-text terms with spaces return an empty terminal page for both TV-cable and switch code-prefix feeds, rather than an unrelated unfiltered first page. Full Vitest passed (181 files / 1,287 tests), root typecheck/build and targeted Network ESLint passed, and `git diff --check` passed. This is local `convex-test` query-handler coverage; hosted index latency and interactive table behavior remain unverified.

## Remote directory search threshold (2026-10-24)

- `server-search.test.ts` verifies trimmed terms, the two-character minimum, Unicode character counting, and explicit/invalid threshold handling. DataTable source behavior now uses this normalizer for remote-search callbacks and avoids filtering the loaded cursor page locally. Full Vitest passed (181 files / 1,287 tests), root typecheck/build passed, and full lint had 0 errors / 34 warnings. DOM-level focus and hint rendering are not covered because no React DOM test harness is configured.

## Tasks search refresh stability (2026-10-24)

- Source review found the Tasks page replaced its entire content whenever `usePaginatedQuery` entered `LoadingFirstPage`, including after debounced title-search argument changes. The loading branch was removed; the list grid retains its in-place skeleton and the board retains its layout with an accessible loading announcement. No DOM/browser test harness is configured for focus retention; interactive verification remains outstanding.

## Expense filter pagination (2026-10-24)

- expensesDirectorySearch.test.ts verifies year/month/currency filtering before pagination, combination with description search, exclusion of a foreign-tenant duplicate, and rejection of month without a year. expensesPagination.test.ts preserves the existing tenant cursor coverage. Focused tests passed (2 files / 4 tests); full suite passed (180 files / 1,283 tests), typecheck/build passed, and lint had 0 errors / 34 warnings. Hosted index rollout and browser behavior remain unverified.

## Users directory role filtering (2026-10-24)

- `usersTenantlessScopeRuntime.test.ts` verifies tenant role filtering reaches records beyond page one, combines with name and phone search, and excludes a foreign tenant's duplicate name/phone. Full suite passed (180 files / 1,282 tests); typecheck/build passed; full lint had 0 errors / 34 warnings. Additive hosted index rollout and browser behavior remain unverified.

## Bill deletion ownership (2026-10-24)

- `billsIntegrity.test.ts` rejects deletion when a bill references a client in another tenant and verifies the bill and its audit history remain untouched. This is a source-handler regression test; hosted Convex transaction behavior remains unverified.

## Cron telemetry authorization matrix (2026-10-24)

- `jobLogsBounds.test.ts` directly exercises public status, delete, clear, and purge handlers. Unauthenticated users; office, field, collector, customer, and unassigned roles; tenantless admins; and admins of archived tenants are denied, with denied mutations leaving logs unchanged. Tenant-admin cleanup leaves foreign/global rows intact; platform-admin cleanup uses the documented global scope.
- Focused run passed (1 file / 12 tests). This uses the repository's handler fixture; it does not verify deployed Convex authorization or write-conflict behavior.

## Billing and collection search refresh (2026-10-24)

- `billsDirectorySearch.test.ts` and `paymentsDirectorySearch.test.ts` cover tenant-scoped name/family, client-code, and phone resolution followed by direct related-record pagination; foreign-tenant duplicate names/identifiers do not leak results, and ambiguous in-tenant names return no arbitrary client.
- `data-table-pagination.test.ts` verifies loading placeholders retain the active page footprint and are omitted when rows are visible or loading is false.
- Focused tests passed (4 files / 23 tests); full Vitest passed before the final ambiguity case (180 files / 1,267 tests), then the final search/table suites passed (3 files / 19 tests). Root typecheck, production build, changed-file ESLint, and `git diff --check` passed. No browser DOM harness is configured, so visual search/reflow behavior remains to be verified interactively.

## Profile name validation — 2026-10-24

- `temporaryPasswordDirectGuards.test.ts` verifies unauthenticated profile updates stop before account reads; blank and 61-character names are rejected without writes; a padded valid name is stored trimmed; and forced-rotation denial remains covered. Focused suite passed (1 file / 6 tests); full Vitest passed (179 files / 1,258 tests), typecheck/build passed, and targeted ESLint reported no warnings.

## Client-code sequence role denial — 2026-10-24

- `clientsAuthorization.test.ts` calls the actual `clients.nextCode` handler for missing, unrecognized, field, collector, and customer roles and asserts denial before any database query. Focused suite passed (1 file / 21 tests); full Vitest passed (179 files / 1,256 tests), typecheck passed, and targeted ESLint reported no warnings. The endpoint's tenant-admin/platform-admin/office policy is unchanged.

## Settings query contract typing — 2026-10-24

- No runtime behavior changed, so no new behavioral test was added. Generated return types now statically check the Settings and zone-staff query consumers; the customer settings projection is narrowed explicitly.
- Settings form state is now initialized from the generated settings query result and remounted on settings-record identity changes. Typecheck/build/targeted lint passed after the final edit; full Vitest passed (179 files / 1,251 tests) before a final defaults-preserving adjustment for absent optional rates. Browser tenant-switch and credential-indicator behavior remains unverified.

## Shared storage upload response validation — 2026-10-24

- `storage-upload.test.ts` verifies the runtime guard accepts a nonempty storage ID and rejects nullish values, primitives, missing fields, and empty/whitespace-only IDs.
- `storageUploads.test.ts` and `storageAbandon.test.ts` were run with the focused suite to retain coverage for upload-intent ownership, tenant scope, and safe abandonment.
- These are local unit/Convex-test checks. They do not verify hosted storage upload URL behavior or orphan cleanup.
- Full repository verification for this batch: `pnpm exec vitest run` passed (179 files / 1,251 tests); `pnpm run typecheck`, `pnpm run build`, and `git diff --check` passed. `pnpm run lint` completed with 0 errors / 41 warnings. There is no package `test` script; `pnpm test -- --run` was an invalid invocation and is not counted as a test run.

## Concurrent meter-reading chain insertion — 2026-10-24

- `readingsChainBounds.test.ts` invokes adjacent-month `readings.record` mutations concurrently and races a middle-period `readings.remove` against a later-period `readings.update` in `convex-test`. Both tests verify the final chronological `prevValue`/`kwh` chain; the removal/correction race and initial-insert tests passed (1 file / 3 tests). Hosted Convex OCC/resource behavior remains unverified.

## Concurrent payment recording and approval — 2026-10-24

- `paymentsAggregateScale.test.ts` invokes actual public mutations concurrently through `convex-test`. It verifies that simultaneous identical submissions from one collector produce one pending row; two submissions that would exceed bill total also produce one reservation; concurrent approvals still permit only one settlement. Focused suite passed (1 file / 5 tests); full Vitest passed (179 files / 1,252 tests), typecheck passed, and targeted ESLint reported no warnings. Hosted Convex OCC and production-scale read/write costs are not established by this in-memory runtime.

## Platform tenant administration authorization — 2026-10-24

- `usersTenantsAuthorization.test.ts` now verifies `tenants.getForPlatform` returns the requested label to a platform admin and rejects a tenant admin before reading the caller-selected foreign tenant ID. The broader tenant lifecycle tests cover archive, stats, deletion role checks, and resumable deletion bounds. Full Vitest passed (178 files / 1,241 tests), typecheck, focused ESLint, and diff check passed. Deployed Convex behavior and the full handler matrix remain unverified.

## Tenant-wide directory search — 2026-10-24

- First-page loading/unmount behavior for the shared search input is source-reviewed and fixed with an in-table loading state; Tasks also exposes the loading state without replacing its table. Automated DOM-level debounce testing is not configured, and browser verification remains pending.

- `clientsDirectoryRuntime.test.ts` also verifies status filtering occurs before pagination, including combined code search, so a matching client is returned without traversing rows in other statuses.

- `clientsDirectoryRuntime.test.ts`, `cabinetDirectoryPagination.test.ts`, and `networkPagination.test.ts` verify code/name searches find records beyond initial pages and remain tenant-scoped.
- `billsDirectorySearch.test.ts` and `paymentsDirectorySearch.test.ts` verify bill/payment lookup by client code and phone beyond earlier records, with foreign-tenant duplicates excluded. Collection filter options are limited to same-tenant collectors and tenant admins; limited roles are denied.
- `usersTenantlessScopeRuntime.test.ts` covers name, phone, and email user search. `tasksSearch.test.ts` covers tenant-scoped task-title search. `expensesDirectorySearch.test.ts` covers tenant-scoped description search.
- The tests use `convex-test`; hosted search-index rollout, full-text 1,024-result boundaries, and browser debounce/pagination remain unverified. Exact count for filtered/search scopes is not guaranteed.
- Current verification after keeping searchable grids mounted: full Vitest passed (178 files / 1,240 tests), `pnpm run typecheck` passed, full lint completed with 0 errors / 41 warnings, production build passed with existing dependency annotation/empty-chunk warnings, and `git diff --check` passed. Focused directory tests passed (4 files / 14 tests). DOM-level debounce and browser behavior remain unverified.

## Tenant switch state and bill-job concurrency — 2026-10-24

- `tenant-scope-key.test.ts` covers distinct active-tenant and platform-overview subtree keys; browser state-remount behavior remains unverified.
- `billGenerationJobsRuntime.test.ts` now starts two generation jobs concurrently and verifies both requests return one job ID, one request creates it, and only one job row exists. This is `convex-test` concurrency coverage; hosted Convex OCC behavior remains unverified.

## Tenant context state reset — 2026-10-24

- `tenant-scope-key.test.ts` verifies separate React subtree keys for each active workspace and for the platform overview. The routed app subtree is keyed with this value so cursors, selections, dialogs, and forms are remounted on a tenant switch. Browser-level switch interaction remains unverified.

## Cursor-backed grid pagination — 2026-10-24

- `src/lib/data-table-pagination.test.ts` covers loaded-page counts, selection reset isolation, advancing loaded pages, requesting the next server cursor, and retaining a filtered partial page while more rows load.
- Cursor-backed DataTables now default to the corresponding paginated query's initial batch and preserve the Rows per page selector. Exact total counts before cursor exhaustion remain domain-specific aggregate work; partial datasets must continue to be labeled as loaded/lower-bound.
- `overviewAggregateScale.test.ts` verifies client totals through backfill and live status changes. `billPeriodDirectoryScale.test.ts` verifies exact period counts with and without its rollup. `paymentsAggregateScale.test.ts` and `paymentsAuthorization.test.ts` verify tenant-scoped payment counts, including rejected records, live insert/status changes, and the bounded unavailable state. `usersTenantlessScopeRuntime.test.ts` verifies an exact count above 1,000 in tenant scope, exclusion of platform accounts from tenant totals, and global platform overview count.
- `expensesAggregateScale.test.ts` verifies bounded fallback counts, year/month/currency/status filtering, tenant isolation, a separate historical count backfill, and live update/delete count changes across USD/LBP records.
- `networkPagination.test.ts` verifies exact TV-cable and switch counts remain tenant-scoped; `readingsPeriodPagination.test.ts` verifies exact selected-period counts and customer denial; `tasksListPagination.test.ts` verifies task totals are tenant/user-scoped and de-duplicate tasks both assigned to and created by the caller. `settingsChangesCount` remains bounded at 5,000 and follows the History page's admin-only scope.
- Development workspace backfills were started/resumed for client/cabinet counts, payment totals, bill-period charts and directory counts, payment validation, overdue totals, expense charts, network assets, and reading-period counts. The overdue backfill failed once while its required validation was still running, then resumed after validation completed. Verify final status before relying on every Overview tile; no production backfill was run.

## Overview rollup notice, paginated grid totals, and reminder submission — 2026-10-24

- Existing `overviewAggregateScale.test.ts` verifies exact client/cabinet counts are unavailable before the resumable backfills, then exact after completion and live status changes. `billPeriodAnalyticsScale.test.ts`, `overdueAggregateScale.test.ts`, and `expensesAggregateScale.test.ts` cover the matching aggregate-backed chart/report gates. The Overview now identifies the required operations step in one dashboard notice; no hosted backfill was run.
- `DataTable` shows an exact dataset record/page total only after its cursor is exhausted; while more rows exist it reports loaded records and a lower-bound page count. Standalone cursor summaries follow the same rule. Exact total counts before exhausting a cursor need maintained count aggregates for each query/filter scope; no all-history scan was added.
- Focused tests passed (6 files / 49 tests); full Vitest passed (171 files / 1,221 tests), root typecheck, production build, full lint (0 errors / 41 warnings), and `git diff --check` passed. Lint warnings remain across unrelated modules.

## AI Analyst stale-run authorization — 2026-10-24

- `analystReaperAuthorization.test.ts` invokes the public mutation through `convex-test`. It verifies unauthenticated and limited-role denial, tenant-local reaping, preservation of fresh/completed runs, tenantless platform-admin no-op, and platform-admin scope when operating with a stored tenant context. Full Vitest passed (171 files/1,219 tests), root typecheck, changed-file ESLint, and `git diff --check` passed. This does not establish concurrent hosted Convex OCC behavior.

## Dashboard summaries and cursor-grid totals — 2026-10-24

- Existing overview scale tests verify pre-rollup states remain explicitly unavailable and exact tenant-scoped totals become available after resumable rollups. Overdue scale and integrity tests verify overflow reports `rollup_required` without partial totals and exact totals after backfill. `data-table-pagination.test.ts` covers Next behavior at complete, partial, pending, and exhausted pages plus loaded display-page counts. The footer-only follow-up passed the full suite (170 files / 1,215 tests), root typecheck, targeted ESLint (0 errors / 4 warnings), and `git diff --check`; production build was not rerun after this change. One concurrent full-suite attempt timed out in the existing expense-scale fixture; that test passed alone and the sequential full-suite rerun passed. No hosted backfill was run.

## DataTable selection reset — 2026-10-24

- `data-table-pagination.test.ts` verifies a changed reset key immediately resolves the previous selection to empty and that updates under the active key preserve/add IDs correctly. Focused pagination/i18n tests passed (2 files/16 tests), typecheck and touched-file ESLint passed with no warnings, and full Vitest passed (170 files/1,217 tests). Production build, full repository ESLint (0 errors/44 warnings), and `git diff --check` passed. No browser-level timing test exists yet.

## Tenant onboarding partial outcomes — 2026-10-23

- `usersPasswordAuthorization.test.ts` verifies blank tenant/admin names fail before side effects, trimmed names reach provisioning, uncertain Auth creation returns an incomplete account stage, and settings failure after Auth success returns an incomplete setup stage. Focused suite passed (1 file/24 tests); full Vitest passed (170 files/1,213 tests), root TypeScript and production build passed, targeted ESLint had zero errors/3 existing Fast Refresh warnings, and `git diff --check` passed. No actual Auth provider or tenant record was used.

## User provisioning authorization — 2026-10-23

- `usersPasswordAuthorization.test.ts` now tests `users.createUser` through its actual action handler: office-operator denial, tenant/platform admin role-escalation denial, tenant-admin foreign-tenant argument resistance, platform-admin explicit tenant targeting, and deletion-lock denial before Auth account creation. Focused suite passed (1 file/19 tests); full Vitest passed (170 files/1,208 tests) with a 10-second per-test timeout; root typecheck, targeted ESLint, and diff check passed. No real account was created.

## Mobile role-route policy — 2026-10-23

- `mobile-roles.test.ts` verifies the registered app route set, the role-to-screen matrix, disallowed deep links, and blocking for platform-admin/unknown roles. Focused Vitest passed (1 file/8 tests); full Vitest passed (170 files/1,202 tests); web and mobile TypeScript, targeted ESLint, and `git diff --check` passed. This covers the UI navigation guard only; Convex handlers remain the authorization boundary.

## AI Analyst tenant deletion lock — 2026-10-23

- `analystSnapshotRuntime.test.ts` verifies internal dataset reads and new run creation fail after deletion starts, and that heartbeats/late answer writes do not persist after the lock. Focused Analyst runtime/overview tests passed (2 files/5 tests); full Vitest passed (169 files/1,194 tests); root TypeScript and production build passed; full lint completed with 0 errors/45 warnings; `git diff --check` passed. No hosted provider or Convex runtime call was made.

## Current local verification — 2026-10-23

- After the demo actor-scope and orphaned-tenant guard fixes, full Vitest passed (167 files/1,183 tests), root TypeScript typecheck passed, full ESLint completed with 0 errors and 45 warnings, production build passed, and `git diff --check` passed. Build retains dependency annotation and empty `convex-vendor` notices. No hosted Convex runtime, migration, deployment, or destructive workflow was run.
- The 45 remaining lint warnings are not all cosmetic; current output includes effect-driven state updates, hook dependency warnings, Fast Refresh export warnings, and unused declarations. Their remediation requires targeted ownership and regression checks. The full current handler authorization matrix and hosted scale/reconciliation verification remain incomplete.
- The shared tenant guard initially exposed five expected older-fixture failures plus one foreign-tenant fixture failure because those tests omitted tenant rows; fixtures now include the required workspace records and all three affected files pass alongside the full suite.

## Full verification after bounded-query/type-safety batch — 2026-10-23

- Full Vitest passed (166 files/1,172 tests) with a 10-second per-test timeout; root TypeScript, production build, full ESLint, and `git diff --check` passed. ESLint reports 72 warnings and zero errors. Build retains dependency annotation and empty-chunk notices. No hosted Convex runtime, deployment, migration, or destructive operation was run.

## Status task prompt typing — 2026-10-23

- `tasksAuthorization.test.ts`, `tasksCompletionPhotos.test.ts`, and `status-task.test.ts` passed (3 files/47 tests); typecheck and changed-file ESLint passed after replacing unsafe IDs and effect-driven prompt resets. Existing Playwright task-template scenarios were not run because they create/update records in the configured Convex development workspace.
- `adminSetTempPassword.test.ts` verifies internal credential maintenance rejects weak passwords before side effects, handles missing accounts without changing credentials, and persists the forced-rotation gate before the credential provider is called. `usersPasswordAuthorization.test.ts` covers the same ordering for public admin reset and preserves the gate if provider outcome is uncertain. Both focused suites passed (2 files/30 tests).
- `ai-providers.test.ts` passed (1 file/26 tests), including malformed Gemini/OpenAI payloads, tool-call shapes and argument JSON, plus existing timeout/retry/request-body behavior. These tests stub `fetch`; they do not contact providers or exercise model semantics.
- Integrated verification after the task prompt and tenant deletion type-safety updates: full Vitest passed (166 files/1,172 tests), root typecheck, production build, full ESLint (0 errors/66 warnings), and `git diff --check` passed. Build emits existing dependency annotation and empty `convex-vendor` notices.

## Demo zone-assignment bounds — 2026-10-23

- `demoDataZoneAssignmentsBounds.test.ts` verifies an indexed 1,001-row probe, fail-closed behavior above the 1,000-row cap, and idempotent duplicate assignment behavior.
- `tenantInternalListBounds.test.ts` verifies the internal tenant directory returns complete results through 500 and fails closed at 501 with only a 501-row probe.

## Typed tenant deletion reads — 2026-10-23

- `tenantDeletion.test.ts`, `tenantDeletionAction.test.ts`, `tenantStatsBounds.test.ts`, and `platformPurge.test.ts` passed after replacing dynamic untyped table queries with exhaustive typed table/index queries. Coverage retains tenant-scoped deletion, resumable auth-child/context cleanup, bounded stats, and shared-storage reference handling.

## Bounded internal platform counts — 2026-10-23

- `platformCountsBounds.test.ts` verifies the allowlisted one-row purge probe, exact counts under 500, capped statistics above 500, and rejection of unknown table names.

## WhatsApp template scope and bounds — 2026-10-23

- `whatsappTemplatesBounds.test.ts` verifies field operators, collectors, and customers cannot read templates; a 500-row tenant directory returns complete results and 501 rows fail closed; create/rename collisions use the indexed tenant/name lookup and fail before writes. Focused WhatsApp tests passed (4 files/21 tests); combined full Vitest passed (163 files/1,163 tests), root typecheck/build and diff check passed, and full ESLint completed with 0 errors/84 warnings. The additive index is not deployed or hosted-verified.

## Expense category directory bounds — 2026-10-23

- `expensesCategoryBounds.test.ts` verifies exact retrieval at 500 categories, fail-closed behavior at 501, and that template seeding/restoration do not write when the tenant directory exceeds its bound. Focused expense tests passed (3 files/12 tests); full Vitest passed (162 files/1,156 tests), root typecheck/build and diff check passed, and full ESLint completed with 0 errors/84 warnings. No category data changed.

## Bounded tenant deletion finalization — 2026-10-23

- `tenantDeletion.test.ts` verifies 120 platform-admin workspace contexts are cleared in two 100-row-bounded indexed mutations and that the tenant remains until finalization completes. `tenantDeletionAction.test.ts` verifies an incomplete finalization is returned as resumable. Focused deletion tests passed (2 files/10 tests); full Vitest passed (161 files/1,152 tests), root typecheck and production build passed, full ESLint completed with 0 errors/84 warnings, and `git diff --check` passed. No tenant data was deleted or hosted runtime exercised.

## Password reset versus tenant deletion lock — 2026-10-23

- `usersPasswordAuthorization.test.ts` verifies a platform admin cannot reset a tenant user's password after irreversible deletion starts, and that the action fails before calling Auth or mutation side effects. It also verifies archived workspaces remain manageable by platform admins. Focused user-password/deletion suites passed (3 files / 26 tests); full Vitest passed (161 files / 1,148 tests); root typecheck, production build, full ESLint (0 errors / 85 warnings), and `git diff --check` passed. No hosted Auth/Convex race test was run.

## Bounded tenant deletion of auth child records — 2026-10-23

- `tenantDeletion.test.ts` verifies 30 session refresh tokens and 30 account verification codes are deleted in 25-row pages, and their session/account/user parent records remain until child cleanup is complete. Tenant deletion, action-resume, and purge focused suites passed (3 files / 10 tests); full Vitest passed (161 files / 1,146 tests); root typecheck and production build passed; full ESLint completed with 0 errors / 85 warnings; changed-path ESLint had 0 errors and the existing 13 `no-explicit-any` warnings in `tenantAdmin.ts`; `git diff --check` passed. No destructive tenant operation or hosted runtime was performed.

## Entity timeline authorization — 2026-10-23

- `eventsAuthorization.test.ts` verifies client histories are admin/office only, field operators retain routed cabinet/switch/cable histories, collectors are denied, foreign/nonexistent resources return no history, and a foreign actor attached to a corrupt local event is redacted. `eventsLimits.test.ts` verifies a valid local target still queries the tenant-first event index before filtering results. Focused History suites passed (3 files / 14 tests); full Vitest passed (161 files / 1,144 tests); root TypeScript, changed-path and full ESLint (0 errors / 85 warnings), production build, and `git diff --check` passed. No hosted Convex query-budget test was run.

## Audit history deletion tenant boundaries — 2026-10-23

- `eventsAuthorization.test.ts` exercises the registered Convex mutations: admin-selected deletion ignores foreign IDs, type-filtered and unfiltered bulk deletion only affect the active tenant, and office operators cannot invoke either deletion path. Combined History suites passed (3 files / 12 tests); full Vitest passed (161 files / 1,142 tests), root TypeScript and targeted ESLint passed, and `git diff --check` passed. This does not settle whether audit events may be permanently deleted; the retention/legal policy remains unknown.

## Bulk collection rejection audit — 2026-10-23

- `paymentsFinancial.test.ts` verifies bulk approval automatically rejects payments whose linked bill is missing or void and records a tenant/payment/client-attributed `payment.rejected` event. Focused payment/authorization/generation tests passed (3 files / 44 tests); full Vitest passed (160 files / 1,139 tests); root TypeScript, full ESLint (0 errors / 85 warnings), production build, and `git diff --check` passed. No hosted Convex runtime was used.

## Reading roles, switch eligibility, and corrupt-link protection — 2026-10-23

- `readingsAuthorization.test.ts` covers routed reader-role allow/deny across period lists, worksheet, switch picker/history; linked-customer self-scope versus manager-only staff history; foreign switch refusal; fixed/suspended reading-write denial; malformed periods; the legacy 250-row overflow refusal; and update/removal refusing a corrupt foreign switch link without changing either tenant's row. Focused reading suites passed (6 files / 16 tests); full Vitest passed (160 files / 1,137 tests), root typecheck, full lint (0 errors / 85 warnings), production build, and `git diff --check` passed. Runtime fixtures do not model Convex OCC under simultaneous corrections.

## User deletion and tenant purge lock — 2026-10-23

- `usersDelete.test.ts` now invokes `users.deleteUser` through Convex runtime and verifies the real action-to-internal-call path archives/unlinks a customer while retaining its bill, rejects cross-tenant targeting before account cleanup, and refuses a target tenant whose irreversible deletion has started. Direct internal-mutation coverage confirms the lock is rechecked transactionally. Focused tests passed (1 file / 10 tests); full Vitest passed (159 files / 1,131 tests), root typecheck, full lint (0 errors / 85 warnings), production build, and `git diff --check` passed. Hosted Convex OCC and deletion/purge concurrency remain unverified.

## Storage download URL provenance — 2026-10-23

- `storageUrlAccess.test.ts` verifies a URL is returned only for a unique consumed upload-intent claim matching tenant and purpose; missing, foreign-tenant, wrong-purpose, pending, and duplicate claims fail closed. Client-reading, expense, cabinet, task, and AI upload query readers use the shared helper. Focused reader/access tests passed (7 files / 52 tests); full suite passed (159 files / 1,127 tests), root and mobile TypeScript, changed-file ESLint, production build, and `git diff --check` passed. Full repository lint completed with 0 errors / 85 warnings. The only runtime `storage.getUrl` call is in the shared verifier. This does not revoke previously issued URLs or validate hosted storage delivery.

## Upload abandonment and reference protection — 2026-10-23

- `storageAbandon.test.ts` verifies only the intent owner can request cleanup, consumed uploads cannot be abandoned, unreferenced blobs and their intent are deleted, and any existing app reference preserves the blob and intent. `storageUploads.test.ts` continues to cover purpose/tenant/user mismatch, expiry, content metadata, and reuse. Focused tests passed (2 files / 13 tests); full Vitest passed (158 files / 1,121 tests), root typecheck, mobile TypeScript, changed-file ESLint, production build, and `git diff --check` passed. Full-repository lint has not been rerun in this batch; its last observed count was 0 errors / 86 warnings.

## Expense summary date boundaries — 2026-10-23

- `expensesSummaryDateBounds.test.ts` verifies current-date inclusion, future-date exclusion, and fail-closed handling of malformed date history in the bounded fallback. `expensesAggregateScale.test.ts` verifies the Aggregate summary excludes future-dated expenses while the lifetime category total still includes them. Focused tests passed (2 files / 3 tests); full Vitest passed (157 files / 1,117 tests), typecheck and production build passed, full ESLint completed with 0 errors / 86 warnings, and `git diff --check` passed. Build output contains existing Zod annotation and empty `convex-vendor` chunk warnings.

## Tenant lifecycle workspace switching — 2026-10-23

- `usersTenantsAuthorization.test.ts` verifies the internal active-tenant mutation refuses a tenant after irreversible deletion starts and does not patch the platform-admin user. Focused test passed (1 file / 13 tests); root typecheck, targeted ESLint, and `git diff --check` passed. Archived tenant selection remains allowed for platform administration.

## Collection deletion relationship integrity — 2026-10-23

- `paymentsRemoveMany.test.ts` verifies foreign client, foreign bill, mismatched relationship, and non-finite amount rows fail before any selected payment or audit event is written. Focused suite passed (1 file / 9 tests); full Vitest passed (156 files / 1,114 tests), typecheck passed, full ESLint completed with 0 errors / 86 warnings, production build, and `git diff --check` passed.

## Task notification tenancy — 2026-10-23

- `notificationsRuntime.test.ts` verifies the shared task-notification writer skips stale cross-tenant creator links and customer recipients. Existing notification tests continue to cover per-user read ownership and bounded unread pagination.
- Focused notification/helper/task-authorization tests passed (3 files / 36 tests); full Vitest passed (155 files / 1,110 tests); root typecheck passed; full ESLint completed with 0 errors / 86 warnings; production build and `git diff --check` passed. This verifies local handler behavior only, not the prevalence of malformed legacy task links in hosted data.

## Client archive authorization — 2026-10-23

- `clientsArchiveRuntime.test.ts` verifies office-role denial, tenant-admin cross-tenant denial, and authorized soft-archive behavior that preserves bill/payment rows and writes an archival event. Focused runtime tests passed (1 file / 3 tests); full Vitest passed (156 files / 1,113 tests), root typecheck passed, full ESLint completed with 0 errors / 86 warnings, production build and `git diff --check` passed. Hosted authorization/OCC behavior remains unverified.

## Expense attachment provenance — 2026-10-23

- `expensesAttachmentAccess.test.ts` verifies attachment URLs are returned only for a consumed same-tenant `expenseAttachment` claim; foreign-tenant, wrong-purpose, and missing claims keep the expense row but withhold the URL. `storageUploads.test.ts` covers pending-only expiry cleanup and the consumed state; `storageReferences.test.ts` covers deleting ownership metadata only after the blob is unreferenced and deletion succeeds.
- Focused tests passed (4 files / 19 tests); full Vitest passed (153 files / 1,095 tests); root TypeScript passed; targeted ESLint reported 0 errors and 3 existing Fast Refresh warnings in `i18n.tsx`; production build passed with existing Zod annotation and empty `convex-vendor` chunk warnings; `git diff --check` passed. Legacy attachment access is intentionally fail-closed when provenance is missing; rows and files are not deleted.
- Full repository ESLint passed with 0 errors and 87 warnings after replacing `DataTable`'s dynamic `any` property reads with a guarded `Reflect.get` helper. Warning categories before that cleanup were: 37 `no-explicit-any`, 20 React Fast Refresh exports, 14 unused declarations, 11 synchronous state updates in effects, 4 parser warnings, 2 hook dependency warnings, 1 render-purity warning, and 1 empty-object-type warning. This removes three `any` warnings; remaining project lint debt is not cleared by this batch.

## Task template directory bounds — 2026-10-23

- `tasksTemplateDirectory.test.ts` proves the public tenant-scoped picker returns the complete directory at 500 entries, queries only one overflow probe, and fails closed when the directory exceeds the supported limit. `tasksAuthorization.test.ts` continues to cover customer and unrecognized-role denial before the template query.
- Focused verification passed (2 files / 28 tests); full Vitest passed (154 files / 1,097 tests); TypeScript, production build, targeted ESLint, and `git diff --check` passed. Full repository lint completed with 0 errors/87 warnings. No schema or business permission changes.

## Collector tenant-wide payment-feed denial — 2026-10-23

- `paymentsAuthorization.test.ts` verifies collectors can retrieve only their own rows through legacy `payments.list` and are denied from enriched legacy/paginated review feeds, tenant-wide currency totals, and dashboard activity. Customer linked-client history and admin review behavior remain covered.
- Focused authorization/pagination/customer-history verification passed (5 files / 52 tests); the full suite passed (152 files / 1,092 tests), root typecheck passed, and changed-file ESLint passed. No live collection or hosted service was used.

## Collector quick-search zone scope — 2026-10-23

- `clientsDirectoryRuntime.test.ts` now verifies that a collector assigned to North can search a North client but cannot retrieve a South client, while existing search tests continue to cover tenant isolation, bounded result counts, sensitive projection fields, and role denial. Collection worklist zone tests continue to exercise the shared resolver's existing behavior.
- Focused collector search/worklist/payment tests passed (3 files / 34 tests); full Vitest passed (152 files / 1,091 tests), root typecheck and production build passed, full ESLint completed with 0 errors / 90 warnings, and `git diff --check` passed. No hosted data or service was accessed.

## Tenant cleanup inventory — 2026-10-23

- `tenantDeletion.test.ts` verifies deletion of target-tenant bill-generation jobs and completion photos, preservation of foreign-tenant rows, and deletion of a completion-photo blob only when no foreign row still references it. `platformPurge.test.ts` verifies newer-table registry coverage plus shared/orphan blob behavior. Together with `storageReferences.test.ts`, the focused run passed 3 files/11 tests. Targeted ESLint had 0 errors (13 existing `no-explicit-any` warnings in `tenantAdmin.ts`); root typecheck and `git diff --check` passed. No destructive tenant action, full reset, or deployment was run; the new `taskCompletionPhotos.by_tenant` index still needs deployment verification.

## Cron job-log tenant projection — 2026-10-23

- `jobLogsBounds.test.ts` verifies tenant admins receive sanitized global heartbeat rows (without global message/detail/upload IDs), while their own tenant log details remain visible and deletable. Changed-path ESLint, the focused job-log/security suites (2 files/29 tests), and root TypeScript passed. Full suite/build and hosted Convex runtime are not covered by this focused verification.
- Latest broad rerun: full Vitest passed 146/147 files (1,041 tests) but `overdueAggregateScale.test.ts` hit its 90-second timeout; rerunning that test alone passed (1 test/7.28 seconds). Record this as a suite-level timeout, not a full-suite pass. Root typecheck and production build passed, full ESLint had 0 errors/92 warnings, and `git diff --check` passed. Build retained existing Zod Rollup annotation notices and empty `convex-vendor` chunk notice.
- `aiReadingScope.test.ts` verifies only tenant/platform admins can invoke the public manual-processing action, tenant admins are scoped to their own tenant, platform admins retain global scope, and the action refuses archived/temporary-password accounts. Upload access roles remain unchanged. Combined focused AI-scope, job-log, and security-access tests passed 3 files/38 tests; changed-file ESLint, root TypeScript, and `git diff --check` passed.

## Current full local verification — 2026-10-22

- Full Vitest: `pnpm exec vitest run --maxWorkers=1 --reporter=dot` passed 147 files / 1,041 tests after the Cron Jobs and task-photo fixes. The migration-recovery test emits expected error logging for its inconsistent-link fixture, then verifies the migration remains unavailable and recovers after repair.
- `pnpm run typecheck`, `pnpm exec tsc --noEmit -p mobile/tsconfig.json`, `pnpm run build`, and `git diff --check` passed on this worktree after the code changes. Full `pnpm run lint` completed afterward with 0 errors and 92 warnings, down from 93 after removing an impure `Date.now()` render fallback. Remaining warnings include unsafe `any` types and React hook diagnostics; no rules were disabled.
- This local suite/build does not verify hosted Convex index readiness, aggregate backfill reconciliation, OCC/runtime limits, browser workflows, or production-sized throughput.

## Task completion-photo cleanup bounds — 2026-10-22

- `tasksCompletionPhotos.test.ts` verifies an already-completed task refuses a six-row legacy photo set and a foreign-tenant photo link before status writes; successful authorized and idempotent photo completion remain covered. `tasksBulkDelete.test.ts` verifies a foreign-tenant completion-photo link blocks tenant-wide task deletion before deleting the task.
- Combined task completion/photo, task authorization, and bulk-deletion suites passed 3 files / 30 tests after the change. Targeted ESLint and root TypeScript passed; the final full suite subsequently passed 147 files / 1,041 tests.

## Zone staffing assignee tenant integrity — 2026-10-21

- `settingsAuthorization.test.ts` now rejects a zone assignment whose assignee is a field operator from a different tenant, preventing an identity label from leaking through stale/corrupt assignment data. Focused test passed (1 file/10 tests); full suite passed 145 files/1,031 tests, root typecheck and production build passed, changed-file ESLint and `git diff --check` passed. This is local handler-mock coverage; no repair/mutation of legacy assignments or hosted data was performed.

## User-directory scope denial for tenant-less admins — 2026-10-21

- `usersTenantsAuthorization.test.ts` and `usersTenantlessScopeRuntime.test.ts` verify that a tenant-admin account without a tenant assignment is rejected before the global `users` query, while a tenant-less platform admin retains its explicit global-overview path. Focused run passed 2 files/13 tests; full suite passed 145 files/1,031 tests, root typecheck and production build passed, full ESLint reported 0 errors/93 warnings, and `git diff --check` passed. This does not substitute for deployed Convex authorization verification.

## Tenant-aware customer portal link resolution — 2026-10-21

- `clientsMyProfileRuntime.test.ts` verifies a foreign legacy client row cannot shadow the authenticated customer's valid same-tenant link across client profile/list, bills, and payment feeds; duplicate local links return no account data. `clientsCustomerTenantIsolation.test.ts` and client bill-history pagination tests cover tenant-bound reads. Focused run passed 3 files/16 tests; full Vitest passed 144 files/1,028 tests, TypeScript and production build passed, full ESLint reported 0 errors/93 warnings, changed-file ESLint passed, and `git diff --check` passed. This tests handler behavior on local Convex-compatible storage, not hosted index rollout or OCC.

## AI Analyst history cleanup bounds — 2026-10-20

- `analystHistoryClearBounds.test.ts` verifies 205 same-tenant runs are removed through 100-row cursor mutations, foreign-tenant history is preserved, and an office operator is denied before any deletion. Focused run passed 2 tests; the full suite passed 137 files/989 tests; TypeScript and production build passed; changed-path ESLint had 0 errors and 5 warnings in existing Analyst/i18n patterns. The UI partial-progress state has type/build verification but no render-level test.

## Expense aggregate scale and authorization — 2026-10-20

- `expensesAggregateScale.test.ts` seeds 1,501 tenant expenses plus a foreign-tenant record, verifies summary/chart fail closed before migration readiness, runs `backfillExpenseAnalytics`, then checks exact USD/LBP rolling totals, USD category totals, tenant isolation, and aggregate updates after date/currency/category change and deletion. `expensesAnalytics.test.ts` verifies field operators and collectors cannot read expense-derived Overview analytics. This Convex-test coverage validates handler/component wiring and a history beyond the legacy 1,500-row cap; it does not measure hosted migration throughput or production OCC/CPU.

## High-volume invoice-period and client-balance rollups — 2026-10-20

- `billPeriodAnalyticsScale.test.ts` seeds 251 current-period bills (above the analytics' 250-row fallback limit), a second-period partial bill/payment, a void bill, and foreign-tenant data. It verifies bounded fallback refusal, exact totals after period rollup backfill, and live payment approval, status, void, and delete deltas. `clientBalanceQuery.test.ts` separately verifies the 8,001-row balance fallback refusal.
- Current verification: expense-focused scale/authorization suite passed 9 files/39 tests. The complete Vitest rerun passed 136 files/987 tests after increasing the 8,001-bill scale test timeout to 180 seconds (observed runtime ~94 seconds). `pnpm run typecheck` and mobile TypeScript passed; changed-path ESLint passed; full ESLint completed with 0 errors/94 warnings; production build and `git diff --check` passed. The tests exercise ledger rows in `convex-test`, not production transaction limits, migration duration, OCC contention, or million-row throughput. No deployment or hosted backfill was run.

## Bill/payment write-path and rollup validation — 2026-10-21

- Source scan confirms current app bill/payment writes use aggregate-wrapped mutation builders. The internal `recordInternal` validation has integration coverage for resource mismatch, invalid cents, and exceeding pending+approved reservations, and its valid record/approval path is verified against aggregate deltas.
- Latest verification after this change: full Vitest suite passed (141 files/1,014 tests), root typecheck and production build passed, full ESLint reported 0 errors/94 warnings, and `git diff --check` passed. No hosted migration, production data access, OCC stress test, or million-row benchmark was run.

## High-volume overdue ageing rollup — 2026-10-20

- `overdueAggregateScale.test.ts` seeds 501 overdue bills to cross the former per-status cap, checks the bounded fallback before readiness, runs the prerequisite payment backfill/validation and overdue backfill, then verifies exact per-currency ageing and live approved-payment, void, and delete deltas. Date-boundary unit coverage remains in `bill-status.test.ts`.
- This is deterministic handler/component regression coverage, not a hosted Convex migration/load test. Backfill throughput, component contention, OCC, deployed keyspace compatibility, and reconciliation at million-bill scale remain unverified.

## Internal meter-reading seed integrity — 2026-10-21

- `readingsInternalIntegrity.test.ts` executes the internal mutation through `convex-test`; it verifies foreign switch/client rejection, unauthorized customer attribution, invalid month/reading values, duplicate switch-period refusal, and preservation of the demo seed's explicit initial `prevValue` baseline. `readingsChainBounds.test.ts` also remains green. This is local handler verification, not a hosted concurrent-write/OCC test.
- Post-change quality gates: complete Vitest suite passed (144 files/1,018 tests), root TypeScript passed, production build passed, full ESLint completed with 0 errors/94 warnings, changed-path ESLint passed, and `git diff --check` passed. Build warnings concern dependency annotations/empty chunk; lint warnings are existing outside the changed backend path.

## Bounded mobile task feeds and dashboard summary — 2026-10-18

- `tasksListPagination.test.ts` covers indexed tenant/identity filters, assigned/created deduplication, overdue count, bounded refusal, and legacy-feed overflow, in addition to paginated feed behavior. `tasksSummaryRuntime.test.ts` verifies the registered query against `convex-test`, including actual index use, tenant isolation, staff visibility, and 1,001-row fail-closed behavior. Focused suite: 11 tests passed. Full suite: 122 files/943 tests; root/mobile typechecks and production build passed; changed-path lint passed; full lint had 0 errors/102 warnings; `git diff --check` passed.

## Assignable-staff directory scale guard — 2026-10-20

- `tasksAuthorization.test.ts` verifies only the three assignable roles are queried through the tenant/role index, each query is bounded at 501 rows, and a roster above the 500-per-role response limit fails closed. Focused authorization suite passed (19 tests); root typecheck, changed-path ESLint, and `git diff --check` passed. No live Convex runtime was used.

## AI reading cabinet-size guard — 2026-10-20

- `aiReadingScale.test.ts` verifies exact cabinet/code index lookup, safe refusal of the case-insensitive fallback above 1,000 switches, the 1,000-switch upload-context cap (1,001-row probe), and failed-state recovery for an oversized upload. The focused scale and task-authorization suites passed (23 tests). A combined run with the image-processing and review suites hit a Vitest worker-start timeout after 19 tests had passed; its overall result is not considered clean. Root typecheck, changed-file ESLint, production build, and `git diff --check` passed. No AI provider or production upload was invoked.

## AI Analyst lazy overview — 2026-10-20

- `analystOverviewScale.test.ts` verifies a general overview action invokes the five bounded dashboard summary sources without invoking `analyst.collectPage`; it also proves one failed source stays unavailable without replacing other source metrics. Snapshot bound/runtime and canonical outstanding tests passed in the same focused run (4 files/7 tests). Root typecheck, changed-file ESLint, production build, and `git diff --check` passed. Detailed query/insight tools remain capped; no full suite or provider call was run.

## Large-history mutation and audit bounds — 2026-10-18

- `readingsChainBounds.test.ts` inserts 1,001 switch readings and proves both write and chain-rebase helpers reject the history without altering stored rows. `billsIntegrity.test.ts` checks oversized override payment history rejects before payment/status changes. `paymentsAuthorization.test.ts` rejects oversized legacy one-shot lists; `paymentsPagination.test.ts` proves rejected customer rows are skipped only within each bounded source page. `cabinetHistoryClearBounds.test.ts` verifies the 5,000-event cap preflights before deletion, corrupt foreign-tenant event/asset links are refused, and a small same-tenant clear still audits. Focused verification passed: 46 tests across five files. Full suite/build/typecheck are recorded in the adjacent history entry after rerun.
- `aiReadingReview.test.ts` verifies oversized and cross-tenant upload-linked readings are not partially deleted; `networkHistoryClearBounds.test.ts` invokes the registered mutation against 5,001 events and verifies no deletion on overflow. Focused verification: 7 files / 62 tests passed. Integrated verification: 121 files / 937 tests passed; typecheck/build passed; changed-path ESLint passed cleanly; repository lint had 0 errors / 102 warnings; `git diff --check` passed. No deployed Convex index build/load test was run.

## Client bill-history pagination — 2026-10-18

- `clientBillHistoryPagination.test.ts` runs the registered query against `convex-test`: it traverses 1,205 bills at the server-enforced 25-row page size, validates exact approved/pending/due values, checks cross-tenant customer denial, and proves a 3,501-payment bill withholds all payment-derived values instead of returning a partial amount. Focused verification: 22 tests passed across four client history/authorization files; the full suite passed (118 files/927 tests), typecheck and production build passed, lint completed with 0 errors/102 warnings (changed paths had only 3 existing React Refresh warnings in `i18n.tsx`), and `git diff --check` passed. No service-level OCC/read-budget, authenticated browser, or deployed-index verification was run.

## Large-tenant bounded reads — 2026-10-18

- `cabinetDetailPagination.test.ts`, `clientsMyProfileRuntime.test.ts`, and `readingsImportScale.test.ts` cover bounded Cabinet Detail asset/topology reads, customer service-profile reads without tenant-wide cabinet scans, and indexed spreadsheet code resolution in a tenant with 1,200 unrelated switches. Reading imports reject duplicate legacy switch-code matches. Mobile Bills does not render zero balances when its bounded source history is unavailable.
- Final verification for this change set: `rtk pnpm exec vitest run` passed (116 files/918 tests); `rtk pnpm run typecheck`, `rtk pnpm exec tsc --noEmit -p mobile/tsconfig.json`, and `rtk pnpm run build` passed; full lint completed with 0 errors/111 warnings; changed-path ESLint and `rtk git diff --check` passed. No deployed Convex index rollout, production read-budget measurement, browser E2E, or 100k-customer/million-bill load test was performed.
- Bill print integrity adds coverage that `listForPrint` fails closed when its linked payment rows exceed the shared 8,000-document ceiling. The focused `billsIntegrity.test.ts` suite passed (16 tests) and typecheck passed after this addition; the complete suite/build/lint are rerun in the current batch below when available.
- Complete verification after the print-history cap: `rtk pnpm exec vitest run` passed (116 files/919 tests); web and mobile TypeScript checks passed; `rtk pnpm run build` passed; `rtk pnpm run lint` completed with 0 errors/108 warnings; `rtk git diff --check` passed. The warning count decreased by three after stabilizing the mobile Bills list, but repository-wide warnings remain.
- Integrated verification after Client Detail mapping search: full Vitest passed (116 files/920 tests), typecheck/build passed, full lint completed with 0 errors/103 warnings, and `rtk git diff --check` passed. The lint baseline fell by five more warnings in the touched UI paths; remaining repository warnings are not all classified or resolved.

## Meter worksheet cursor pagination — 2026-10-18

- `readingsWorksheetPagination.test.ts` runs the real handler in `convex-test`, requests 5,000 rows and verifies server clamping to 25, deterministic switch-code ordering, cursor continuation, tenant-safe client/cabinet/collector joins, current plus previous-period reading values, and foreign-tenant exclusion. Full suite passed (110 files/897 tests), typecheck and production build passed, changed-path ESLint had 0 errors and 3 existing i18n Fast Refresh warnings, and `git diff --check` passed. It does not exercise UI exports, 100k switches, deployed index rollout, or Convex production read/byte accounting.

## Client code allocation at directory scale — 2026-10-18

- `clientCodeCounterRuntime.test.ts` seeds 2,000 clients and verifies indexed first-use high-water initialization, next-code preview, two concurrent authenticated client creates, contiguous demo batch codes, and fail-closed handling of a malformed legacy `CL-` value. Together with bill generation/period lookup regressions, focused tests passed (3 files/9 tests) and typecheck passed. `convex-test` does not prove production OCC retry behavior or all legacy imported code formats.

## High-volume bill generation and period lookup — 2026-10-18

- Bill-generation tests now check explicit client subset scope, the 10-client public/internal bound, durable job page progression/retry, and legacy direct idempotency. `firstFreshPeriodRuntime.test.ts` seeds 2,000 historical bills plus every current-period status and verifies the next period is chosen. Four focused files passed (11 tests); complete suite passed (108 files/894 tests), TypeScript typecheck and production build passed, changed-path lint had 0 errors and 3 existing warnings in `demoData.ts`, and `git diff --check` passed. These deterministic tests validate query logic but do not simulate Convex production read/byte budgets, scheduler throughput, 100k customers, or million-bill contention.

## Resumable bill-generation job — 2026-10-18

- `billGenerationJobsRuntime.test.ts` runs registered Convex handlers against the schema-aware test runtime. It checks active duplicate-start reuse, authorized progress reads, three cursor pages over 23 same-tenant clients, cross-tenant client exclusion, generated bill page identity enrichment, restart after completion with zero duplicate bills, and office-operator denial. `billGenerationIdempotency.test.ts` preserves direct legacy batch retry and validation coverage. These are functional cursor tests, not a 100k-client throughput test; `convex-test` does not prove deployed scheduler rate, OCC, transaction limits, or rollback under concurrency.
- Verification after this batch: full Vitest suite passed (107 files/892 tests), focused generation/bill-history regressions passed (28 tests/4 files), web typecheck and mobile typecheck passed, full lint reported 0 errors/151 warnings, production build passed, and `git diff --check` passed. No browser, disposable Convex backend, or 100k-customer load test was run.

## Bounded collection-page enrichment — 2026-10-18

- `paymentsPagination.test.ts` checks the 50-row server cap, same-tenant client identity, tenant cursor/status behavior, role denial, suppression of identity on a corrupt foreign-client link, and explicit zone-metadata unavailability when a client's asset fan-out exceeds the bound. Together with `clientsDirectoryRuntime.test.ts`, the focused Convex handler tests passed (8 tests). These mocks do not simulate deployed Convex read accounting or production volume.

## Client directory pagination — 2026-10-18

- `clientsDirectoryRuntime.test.ts` executes the registered query against the schema-aware `convex-test` runtime. It verifies a requested 5,000-row page is clamped to 25, cursors cover every seeded record exactly once, cached balances are omitted, same-tenant network metadata is returned, cross-tenant linked assets are hidden, and customer access is denied. Fixture size is 120; it verifies bounded page behavior, not a 100k-record load test or deployed Convex read accounting.

## AI Analyst financial consistency — 2026-10-18

- `analystOutstanding.test.ts` verifies stale client cache is ignored, USD/LBP totals remain separate, approved partial payments reduce due and overdue amounts, pending rows do not reduce ledger balances, and collection/expense totals are grouped by currency. `analyst-query.test.ts` verifies `clients.balanceDue` is not selectable. Targeted suite passed (3 files/19 tests); full-suite results are recorded in `docs/history/changes.md`. Tests are deterministic and do not validate provider behavior or live transaction concurrency.

## Bounded all-time collection totals — 2026-10-18

- `paymentsAuthorization.test.ts` verifies tenant-scoped indexed totals, malformed amount behavior, and the explicit no-partial-results response above 8,000 approved or pending rows. Web and mobile show totals as unavailable rather than implying a truncated amount. Targeted verification and final full-suite results are recorded in `docs/history/changes.md`.

## Overview billed-period totals — 2026-10-18

- `billsTotalsByPeriod.test.ts` verifies USD/LBP separation, void and tenant exclusion, safe-money validation, and explicit unavailability above the 8,000-bill bound. The Overview formats each currency independently. Targeted tests passed (3 tests); full verification is recorded in the change history.
- Final verification after this batch: `rtk npx vitest run --maxWorkers=1` passed **825 tests across 97 files**; `rtk npm run typecheck`, `rtk npx tsc --noEmit -p mobile/tsconfig.json`, `rtk npm run lint` (0 errors/149 warnings), `rtk npm run build`, and `rtk git diff --check` passed. No browser/E2E or disposable Convex runtime/OCC test was run.

## Bounded Bills worklist — 2026-10-18

- `billsListPagination.test.ts` covers tenant/customer boundaries, bounded 25-row cursor progression, payment-status aggregation, shared per-page history budget, and withholding totals rather than returning partial results when that budget is exhausted. Focused tests passed (4 files/25 tests); full suite passed (**830 tests across 98 files**). Web/mobile typechecks, full lint (0 errors/149 warnings), production build, and diff check passed. Browser/E2E and live Convex-runtime checks remain unrun.

## Bounded overdue ageing — 2026-10-18

- `billsIntegrity.test.ts` verifies remaining overdue due by original currency, no partial output above overdue-bill/linked-payment bounds, and that unrelated tenant-wide payment volume does not hide a small overdue summary. Summary reads use tenant/status/due and bill/status indexes. The Overview uses generated Convex return types and renders each currency independently. This batch: 20 focused billing/analytics tests passed; web typecheck and changed-path lint passed; no E2E or live Convex runtime/OCC load test was run.

## Bounded bill-period directory — 2026-10-18

- `billPeriods.test.ts` verifies tenant-only grouping and ordering, customer empty results, and explicit unavailable behavior above 8,000 bills. The web and mobile period controls handle the unavailable state without treating it as an empty tenant. Focused period/overdue/list suite passed (3 files/22 tests); full suite passed (**835 tests across 99 files**). Web/mobile TypeScript, lint (0 errors/148 warnings), production build, and diff check passed. No browser/E2E or live Convex-runtime/OCC test was run.

## Scaled bill-period directory — 2026-10-20

- `billPeriodDirectoryScale.test.ts` verifies the legacy fail-closed response before aggregate readiness, exact aggregate-backed period counts, inclusion of void bills (matching existing directory semantics), exclusion of foreign-tenant bills, and live void/delete updates after backfill. Its integration fixture is intentionally bounded to keep local Convex tests reliable; it does not simulate a million-row backfill. `billPeriods.test.ts` covers fail-closed behavior over the legacy 8,000-row cap. Focused directory/fallback tests passed (2 files/4 tests). Full-suite/build/lint results for this batch are recorded in `docs/history/changes.md`; hosted throughput, OCC contention, and million-bill reconciliation remain unverified.

## Bounded, currency-safe Overview bill analytics — 2026-10-18

- `billsAnalytics.test.ts` verifies exact single-currency chart values, no cross-currency aggregation, the six-month per-period bill cap, the approved-payment cap, and fail-closed behavior for inconsistent payment-to-bill associations. Focused tests passed (3 files/22 tests); full suite passed (**840 tests across 100 files**). Web/mobile TypeScript, lint (0 errors/148 warnings), production build, and diff check passed. The test uses a local handler context and does not prove Convex OCC, platform transaction limits, or browser rendering.

## Bounded Overview expense-category chart — 2026-10-18

- `expensesAnalytics.test.ts` verifies USD-only totals, tenant filtering, bounded expense history, invalid/unsafe amount rejection, foreign category rejection, and the customer empty response. Focused tests passed (2 files/9 tests); full suite passed (**844 tests across 101 files**). Web/mobile TypeScript, lint (0 errors/148 warnings), production build, and diff check passed. Changed-path lint had only 3 React Refresh warnings in `src/lib/i18n.tsx`. The handler uses deterministic local DB doubles; it does not prove Convex runtime read/byte accounting.

## Bounded office settlement history — 2026-10-18

- `billsSettlement.test.ts` verifies bill-history and shared bill/payment-history caps reject settlement before creating payments/events, while preserving earlier-period settlement despite later pending rows and refusing malformed history. Focused tests passed (2 files/18 tests); full suite passed (**846 tests across 101 files**). Web/mobile TypeScript, lint (0 errors/148 warnings), production build, and diff check passed. The local handler double cannot validate Convex transaction rollback or OCC.

## Bounded Overview aggregate counts — 2026-10-18

- `overviewAuthorization.test.ts` verifies aggregate-only tenant staff output, the customer zero result, and explicit unavailable results when client or cabinet history exceeds 1,000 rows. Focused tests passed (1 file/4 tests); full suite passed (**848 tests across 101 files**) using one worker after a parallel worker-start timeout. Web/mobile TypeScript, lint (0 errors/148 warnings), production build, and diff check passed. Local handler tests do not prove live Convex read-byte accounting.

## Billing conversion and consumption metadata — 2026-10-18

- `billing.test.ts` covers exact decimal percentage-to-cent rounding (including scientific notation and large safe cent values), invalid VAT percentages, and malformed quantities. `billGenerationIdempotency.test.ts` covers reading → per-switch kWh charge → VAT → generated bill metadata → client balance, then verifies retry idempotency. Full verification: `rtk npx vitest run --maxWorkers=1` passed **821 tests across 96 files**; `rtk npm run typecheck`, `rtk npx tsc --noEmit -p mobile/tsconfig.json`, `rtk npm run lint` (0 errors/149 warnings), `rtk npm run build`, and `rtk git diff --check` passed. No live Convex OCC or production data validation was run.

## Assignment roles + collector-only approvals — 2026-10-17

- Added three regressions to `tasksAuthorization.test.ts` (create/template-default/update-details assigning the tenant admin are all rejected with "Assignee not found"); full suite `npx vitest run` passed **787 tests**. Root `tsc -b`, `npx tsc -p mobile/tsconfig.json --noEmit`, and ESLint on the changed files passed (0 errors). `deploy:render:dev` exit 0; live `tasks.staffDirectory` verified to return only office/field operators and collectors. On-device: collector-scoped "Approve all" approved only the Demo Collector row while admin-entered pending rows remained untouched; collector Collect worklist and deep-link guard verified on the emulator. Both APKs rebuilt.
- Follow-up: the assignment-roles change was pushed to prod (`deploy:render:prod` exit 0; `tasks.js:staffDirectory` confirmed in the prod function spec; Render prod redeploy `live`). The mobile task edit sheet was verified on-device as the tenant admin: the ASSIGNEE chips list only office/field operators and collectors (plus Unassigned) — no tenant/platform-admin chip — and the sheet was closed via Cancel without modifying the task. No unexecuted items remain for this change; a live prod data-level assignment attempt was not made (no prod demo accounts, and no prod data writes were requested).

## Mobile approvals bulk approve, client bill status & Collect pagination fix — 2026-10-17

- `mobile-bill-status.test.ts` covers paid/settling/pending-reserved bills collapsing to "Paid", partially-paid and untouched bills staying as-is, void exclusion, and outstanding-balance aggregation via `customerOutstanding`. `rtk npx vitest run` passed **784 tests across 94 files**; root `tsc -b`, `tsc -p mobile/tsconfig.json --noEmit`, and ESLint on the changed files (0 errors) passed. The Collect-screen pagination fix is verified against the live dev deployment by role and by server function behavior (collector zone square vs tenant-wide admin vs customer rejection); native-device UI of "Approve all", My-bills badges and the Collect worklist, plus Convex-runtime concurrency of chunked `approveMany` calls from one admin session, remain unexecuted.
- Follow-up (same day, emulator on-device): the stagnant native-device items above were executed on an Android 16 emulator with the rebuilt dev APK. Tenant Admin sign-in → Approvals rendered "Approve all (2 · $172.60)", confirm dialog approved both pending collections (server summary "2 approved."), inbox showed "Nothing pending"; no Collect tab for the admin role. Demo Customer sign-in → My bills showed $0 outstanding after the approvals and History ordered Nov 2026 above Oct 2026 with "paid" chips on reserved/fully-paid bills. `bills.collectScope` was also deployed to prod (`deploy:render:prod`, exit 0; confirmed via `convex function-spec`). Remaining unexecuted: collector role device walkthrough (zone-scoped worklist) and Convex-runtime concurrency of chunked `approveMany` calls from one admin session.

## Mobile role-boundary continuation — 2026-10-17

- `rtk npx vitest run` passed **761 tests across 90 files**; `rtk npm run typecheck`, `rtk npx tsc -p mobile/tsconfig.json --noEmit`, and `rtk npm run build` passed. `rtk npm run lint` passed with **0 errors/155 warnings** (previous recorded count 159). Added payment-query office/field/unknown-role denials, malformed-role tenant-scope denial, task-list/directory denial, and mobile role-tab tests. Native device/deep-link UI tests, authenticated E2E, and Convex-runtime authorization/OCC remain unexecuted.

- Mobile bill-balance follow-up: `mobileMoney.test.ts` covers mixed USD/LBP outstanding display, settled/empty state, and safe-integer input overflow. `rtk npx vitest run` passed **764 tests across 91 files**; root and mobile TypeScript checks, lint (0 errors/155 warnings), web build, and `git diff --check` passed. Native-device rendering remains unverified.

- Web Client Detail balance follow-up: `rtk npx vitest run` passed **766 tests across 92 files**; root TypeScript, lint (0 errors/155 warnings), web build, and `git diff --check` passed. `amountsByCurrency.test.ts` covers mixed-currency grouping, invalid amounts, and overflow. This is display evidence, not a migration or validation of existing mixed-currency client cache rows. Convex-runtime concurrency and authenticated E2E remain unexecuted.

- Collector quick-search currency follow-up: `rtk npx vitest run` passed **768 tests across 92 files**; root/mobile TypeScript, lint (0 errors/155 warnings), web build, and `git diff --check` passed. `clientsQuickSearchBalance.test.ts` verifies per-currency bill dues and fail-closed mismatched approved-payment currency under the existing bounded tenant history read. Native-device and Convex-runtime concurrency tests remain unexecuted.

## Current Bills/Collections audit run — 2026-10-14

- Collection-total and numbering-status continuation (2026-10-15): `rtk npm run typecheck`, `rtk npm run build`, and `rtk git diff --check` passed; `rtk npx vitest run --maxWorkers=1` passed **734 tests across 87 files**; `rtk npm run lint` passed with 0 errors/159 warnings. `paymentsAuthorization.test.ts` covers indexed pending/approved total reads, ignored malformed rejected history, invalid active amounts, and safe-integer overflow. `billNumbersIntegrity.test.ts` now checks duplicate-history, unsafe-counter, role denial and tenant isolation for status. No Convex runtime or authenticated E2E was run.

- Bounded numbering and payment-query continuation (2026-10-15): `rtk npm run typecheck` passed; `rtk npx vitest run --maxWorkers=1` passed **731 tests across 87 files**; `rtk npm run lint` passed with 0 errors/159 warnings; `rtk npm run build` and `rtk git diff --check` passed. Added public/internal large-history fail-closed, indexed numbering status, indexed pending-payment filter, and customer payment-status tests. These handler fixtures do not model Convex query budgets or concurrent transactions; no live/production backfill was run.

- Numbering backfill continuation (2026-10-15): `rtk npm run typecheck` passed; `rtk npx vitest run --maxWorkers=1` passed **727 tests across 87 files**; `rtk npm run lint` passed with 0 errors/159 warnings; `rtk npm run build` and `rtk git diff --check` passed. `billNumbersIntegrity.test.ts` now covers public/internal counter-ahead backfill, duplicate-number denial, office-role denial, and foreign-tenant preservation. No Convex runtime, production numbering audit or E2E was run.

- Numbering continuation: `rtk npx vitest run --maxWorkers=1` passed **722 tests across 87 files** after the indexed bill-number allocation change. A prior `--maxWorkers=2` attempt failed on a test-double missing `.order()` and also saw two worker-start timeouts; the double was fixed, focused tests passed, and the complete one-worker rerun passed. TypeScript, production build and `git diff --check` passed; lint finished with 0 errors and 159 warnings. This is handler-level evidence, not Convex-runtime concurrency proof.

- Continuation: after canonical bulk-void and bill-link checks, the full Vitest suite passed **719 tests across 86 files**, TypeScript passed, lint passed with 0 errors/160 warnings, the production build passed, and `git diff --check` passed. Bulk-void handler tests verify stale-cache replacement and invalid page-size denial; direct-read tests verify foreign client/payment links fail closed. No disposable Convex runtime, authenticated browser, E2E, or production smoke test was run.

- `rtk npm run typecheck`: passed after the final source/test edits.
- `rtk npx vitest run --maxWorkers=2`: 86 files, 715 tests passed. New `billsIntegrity.test.ts` and `receipt.test.ts` cover override replay, tenant print scope, void/pending protection, overdue due/currency views, and pending-vs-receipt print language. Expanded payment/client handler tests cover reserved-note spoofing, foreign joins and legacy cross-tenant customer links.
- `rtk npm run lint`: passed with 0 errors and 160 warnings (prior documented baseline 177). Most remaining warnings are outside this batch; affected Bills/Settings files still have existing React effect warnings.
- `rtk npm run build` and `rtk git diff --check`: passed. Build still reports an empty `convex-vendor` chunk. No authenticated browser/mobile RTL, Convex-runtime OCC/load, E2E or production smoke test was run. These results do not establish production readiness.

## Commands available

- `rtk npm run typecheck` (`tsc -b`)
- `rtk npm run lint` (`eslint .`)
- `rtk npm run build` (`vite build`)
- `rtk npx vitest run --maxWorkers=2` (package has no `test` script)

## Current run — 2026-10-13

- Bills phone-search and Collections bulk-delete changes: web typecheck passed; Vitest passed (80 files, 682 tests); full lint completed with 0 errors and 177 warnings (unchanged baseline); production build passed; `git diff --check` passed. `paymentsRemoveMany.test.ts` verifies authorized deletion of pending/rejected rows, per-row audit events, unchanged approved balances, platform-admin access, unauthenticated and role/tenant denials, approved-row protection, full-batch prevalidation, duplicate IDs, stale IDs, and the 100-row cap. The Bills filter uses the existing DataTable search against a tenant-scoped client name/phone value; there is no authenticated browser interaction test for that screen.

- Latest full verification after canonical staff client-directory balances: web typecheck passed; Vitest passed (79 files, 672 tests); lint passed with 0 errors and 177 warnings; production build passed with the existing empty `convex-vendor` chunk notice; `git diff --check` passed. `clientsListBalances.test.ts` verifies canonical directory balances, cross-tenant redaction, the shared read ceiling, batch bound, cache omission, and customer-role denial. Full lint warnings remain across the repository and are not a production-readiness sign-off. The additive Convex index has not been deployed or runtime-smoke-tested.
- `tenantCreation.test.ts` and `usersPasswordAuthorization.test.ts` cover duplicate-name rejection before account creation as well as cross-tenant/platform-admin/archived-workspace reset denial and allowed same-tenant reset. `clientReadingPhotos.test.ts` verifies pending proposals and cross-tenant cabinet associations do not resolve storage URLs. `jobLogsBounds.test.ts` verifies bounded cleanup/pruning/status reads and `job-status.test.ts` verifies the 20-call cleanup ceiling.
- Cron telemetry regressions verify tenant/job cleanup proceeds in bounded 4,000-row chunks, preserves foreign-tenant and unrelated-job logs, retention pruning advances from a bounded oldest-first page, and status queries limit global/tenant log reads. Cleanup orchestration is capped at 20 calls and returns unfinished state; current tests use handler doubles and do not prove deployed index or Convex runtime behavior.
- Latest full verification after reminder-preview and task-deletion changes: web typecheck passed; Vitest passed (74 files, 651 tests); lint passed with 0 errors and 183 warnings; production build passed with existing Rollup annotation and empty `convex-vendor` chunk notices; `git diff --check` passed. `messages.test.ts` verifies available/loading/unavailable preview balances; canonical query and dispatch behavior remain covered by `clientBalanceQuery.test.ts` and `whatsappBalance.test.ts`. `npm run test` is not configured; the actual suite command is `npx vitest run --maxWorkers=2`.
- `tasksBulkDelete.test.ts` verifies a 203-task tenant removal spans 100/100/3 bounded calls, leaves three foreign-tenant tasks untouched, and denies office-operator access before querying task rows. The client-side loop caps each confirmation at 20 calls and reports partial progress; component-level UI interaction coverage is not present.
- Audit-history focused tests cover query limit caps, cabinet expansion overflow, oversized bulk deletion denial before writes, non-admin delete denial, and preserving underlying asset history when a client's timeline is cleared.
- `usersPasswordAuthorization.test.ts` exercises the public password-reset action seam: cross-tenant and platform-admin targets are denied before credential mutation, archived workspaces are denied, and active same-tenant reset remains functional.
- `clientsListBalances.test.ts` verifies canonical directory balances, foreign-tenant redaction, the shared 8,000-document batch budget, the 100-ID bound, cache omission from `clients.list`, and denial of customer access to the staff batch query.

- Latest full verification for bounded audit history: web typecheck passed; Vitest passed (73 files, 646 tests); lint passed with 0 errors and 189 warnings; production web build passed with existing Rollup annotation and empty `convex-vendor` chunk notices; `git diff --check` passed. `eventsLimits.test.ts` covers public query caps, foreign resource denial before event scans, cabinet expansion bounds, oversized deletion denial before writes, and non-admin deletion denial. No mobile native build or Convex-runtime index/concurrency test was run.
- Previous full verification for mobile quick-search balance integrity and upload-intent compatibility: Vitest passed (71 files, 636 tests); lint had 0 errors and 189 warnings. The changed mobile search screen's two unused-import warnings were removed.

- WhatsApp financial messaging regressions: queued reminder dispatch derives `{{balance}}` from current bills/approved payments rather than stale `clients.balanceDue`, rejects a cross-tenant client association, and fails closed above the bounded history limit. Audience tests verify indexed active-client selection, fail-before-write at 201 recipients, bounded exact-ID selection, and cross-tenant/duplicate/oversized audience rejection. These tests do not send messages or exercise the external provider.
- WhatsApp retry reliability: `whatsappDispatchClaims.test.ts` uses Convex runtime mutations to verify only one active claim, stale lease reclamation, stale-worker completion rejection, and no claims for terminal logs. It does not simulate a provider accepting a message while the response is lost; that path remains at-least-once.
- User administration audit tests: `usersAdminAccountAudit.test.ts` verifies tenant/role enforcement and secret-free create/reset events; action tests verify that a failed separate audit write is surfaced as an audit warning while credential creation/reset remains reported as successful.
- Reading import scale/runtime regressions verify indexed matching with 1,200 unrelated switches, duplicate legacy-code denial, row-local meter-chain validation without changing the invalid chain, invalid periods, and that a seven-chain import is stopped before the conservative aggregate write budget is exceeded. The `convex-test` adapter does not reproduce Convex service read/write accounting, rollback, or OCC; verify these budgets against a disposable deployment before high-volume operations.
- Render deploy safety: `rtk node --test scripts/deploy-render-config.test.mjs` passed (5 tests). Required Render and Convex environment values are validated by a no-network preflight; the package scripts assert preflight precedes Convex deployment. The real deploy commands were not run.

- Typecheck: passed after client balance reconciliation, Settings UI, settings/role hardening, client/network authorization changes, tenant deletion pagination hardening, settlement period isolation, strict expense calendar dates, expense write-authorization coverage, user/tenant authorization tests, aggregate payment-history budgeting, and generated client-list type cleanup.
- Build: passed after current changes; bundler emitted dependency annotation notices and an empty `convex-vendor` chunk notice.
- Current focused Client Detail history coverage verifies the timeline before/after clearing, tenant-admin role boundaries, cross-tenant no-op behavior, retained cable/switch audit rows with detached client association, preserved earlier-owner associations, and retained readings/bills/payments. AI source-image tests verify approved-proposal provenance and customer redaction. Client balance query tests verify linked-customer and same-tenant staff access, unlinked customer and foreign-tenant denial, and unavailable state above the safe history cap. AI Analyst overview tests verify outstanding is derived from canonical bills/approved payments rather than stale client caches and month collections join via bill identity. The client table helper tests verify that notification recipients follow visible table row IDs, preserve the initial unreported set, and treat an empty visible set as empty. New authorization coverage denies client financial-detail reads to field operators/collectors, expense reads to field operators/collectors/customers, network/topology reads to collectors, verifies overview returns aggregate-only data, rejects customer/cross-tenant task assignments and customer task access, and filters cross-tenant rows reached by task user indexes. Expense mutation tests cover field-role create denial, cross-tenant update/removal, and archived-category reassignment while preserving edits to existing history. User/tenant tests cover directory scoping, platform-admin tenant selection, tenant enumeration, archive controls, and denial of tenant creation/context switching by tenant admins. Tenant deletion pagination has a regression for platform-admin context row starvation. Office settlement coverage verifies later-period pending collections do not block earlier settlement and remain unchanged. Expense date validation covers real calendar dates and rejects impossible day/month values. Expense receipt cleanup tests verify deletion, replacement, and preservation of blobs referenced from another tenant. Reconciliation coverage includes read-only preview, admin/tenant denial, explicit apply and audit, rejection of stale cached/source values, unsafe money, and the per-client history cap. WhatsApp reminder tests verify canonical dispatch-time balances, cross-tenant rejection, and fail-closed oversized history. Task editor coverage verifies explicit web unassignment and conflicting mutation payload rejection. Payment query/rejection authorization covers tenant isolation, customer scope, denied role/cross-tenant mutation, and single audited rejection; recording tests cover role/tenant boundaries, authoritative payment associations, invalid/reserved amounts, duplicate submission denial, fail-closed per-bill history limits, and aggregate budget denial before bulk approval writes. AI review tests cover exclusive upload claims, stale processing-lease recovery, and terminal failure after repeated abandoned claims. Existing payment-financial handler doubles were updated to implement the bounded `take` query API.
- Settings-focused tests from the prior run passed (2 files, 13 tests), including invalid create/update values, price audit entries, customer redaction, zone staffing role denials, and first-row initialization.
- Settings zone-staff tests also verify case-insensitive input resolves to the exact configured zone label for writes/removals, and reassigning a legacy casing variant updates that row rather than creating a duplicate. The focused Settings suite passed 27 tests. Bulk legacy migration was not run.
- Focused coverage: payment query tenant/customer scope, hidden rejected customer rows, aggregate role boundary, rejection authorization/idempotency/audit, and payment approval (partial/full, over-collection, bad relationship, role/tenant denial, repeated bulk IDs); reading-chain ordering/invalid sequences; AI proposal approval, rejection, authorization, reapproval prevention, deletion rebasing; manual worker tenant scoping; safe-integer expense amount boundaries; archived-tenant action denials; Analyst PII field denials; upload intent owner/purpose/expiry/replay/storage metadata validation.
- Storage cleanup coverage: shared cabinet, upload, task, and expense references prevent blob deletion; unreferenced objects are deleted.
- Tenant deletion chunk regression: a platform-admin workspace-context row at the front of a one-user page no longer starves a tenant staff account. The destructive action itself remains unexecuted and has no Convex-runtime integration coverage.
- Office settlement regression: pending collections on later-period bills no longer block settlement through the selected bill; future bills/payments are verified unchanged while eligible earlier bills settle.
- Expense date validation covers real calendar dates and rejects impossible day/month values on the shared backend validator.
- Expense mutation authorization covers field-role create denial, cross-tenant update/removal, and archived-category reassignment while preserving edits to historical rows in archived categories.
- `expensesAuthorization.test.ts` now directly invokes category create/update/archive/delete and template restore endpoints for field, collector, and customer roles; it also verifies that office operators remain denied from settings-level category management while retaining the distinct initial-template seeding policy. Denied paths assert no category/settings query is reached.
- `paymentsAuthorization.test.ts` directly invokes `approve`, deprecated `approveAll`, and `approveMany` for office, field, collector, customer, and unrecognized roles. Each denial is asserted before payment/bill lookup, indexed payment reads, or state changes.
- User/tenant administration tests cover caller-tenant directory scoping, explicit platform-admin scope, non-admin directory denial, tenant enumeration, archive controls, tenant-admin denial for tenant creation/context switching, and actor-attributed audit creation committed atomically with a new workspace.
- Client-role regression coverage verifies field operators/collectors cannot access staff directories, page-balance batches, or manager detail histories; collectors retain the routed collection lookup with a minimized projection; office operators retain Client Detail access. The tests are handler/`convex-test` level and do not replace hosted auth/session testing.
- Tenant pagination tests verify the platform-admin page size is clamped to 50, tenant roles receive an empty feed, and existing tenant-enumeration role behavior remains covered. These handler tests do not validate Convex runtime cursors or deployed index backfill.
- Web task-assignee clearing is covered by a pure helper test; backend mutation tests verify an explicit clear removes an existing assignment and that a contradictory clear/reassign request is rejected before patching.
- AI reading review regressions verify approval rejects switches that became suspended or fixed-billing after proposal creation; focused AI tests pass (17 tests across review and processing suites).
- The task page now derives task/template rows and mutation IDs from generated Convex types, resolves selected staff IDs from the typed directory instead of asserting user-provided strings, and removes unused declarations. The upload response storage ID remains a validated-at-mutation-boundary cast because the HTTP upload response is not represented by a generated Convex function return type.
- E2E: not run. Relevant Playwright specs operate on a persistent dev dataset and include tenant-wide void/regenerate flows; the target backend environment was not verified as disposable.
- Convex-runtime integration/concurrency tests: not run; this repository has no installed `convex-test` framework. Added handler tests use deterministic local DB doubles; true concurrent transaction guarantees need a sandbox integration stage.
- Financial integrity regressions now reject unsafe meter-chain values, unsafe cents parsing/arithmetic and consumption conversion, and malformed/overflowing bill-payment or collection totals. Existing valid kWh × integer-cent tariff conversion and VAT rounding cases remain covered. These deterministic unit/handler tests do not exercise live Convex OCC or inspect deployed records.
- Paginated collection-review handler tests cover role denial before payment reads, tenant/status index constraints, foreign-tenant exclusion, cursor continuation, the 100-row backend page cap, customer tenant/client scoping, and hiding rejected customer rows. `collections-view.test.ts` verifies bulk approval remains page-scoped while older cursors remain; frontend browser interactions are not yet covered.
- Mobile dashboard collection-summary tests verify indexed date-window scoping, tenant isolation, rejected-payment exclusion, separate collector/currency totals, pending existence, role denial, malformed/overflowing cents rejection, and explicit no-partial-results behavior above the 1,000-row cap.
- Client bill-history handler tests verify approved/pending/due aggregation, tenant-link corruption rejection, a 1,000-bill cap, and fail-closed behavior at the shared 8,000-payment limit; bill detail also fails closed over its 8,000-payment cap. The frontend displays unavailable history and prevents settlement on an incomplete dataset; browser-level behavior remains unverified.
- Collector worklist tests verify `canCollect` role parity (office/field denial), tenant and zone isolation, bill/topology/payment caps, cross-tenant bill/client rejection, and that pagination/scope return unavailable instead of partial records. Mobile TypeScript verifies the new state contract; no device-level UI check was run.
- 2026-10-17 verification: `rtk npx vitest run --maxWorkers=1` passed (94 files/799 tests); `rtk npm run typecheck` passed; `rtk npm run build` passed; `rtk npm run lint` completed with 0 errors and 153 warnings. One parallel test attempt had worker startup timeouts under concurrent build/lint load and was superseded by the successful single-worker run.
- 2026-10-18 verification after settlement/approval and tariff guards: full suite passed (94 files/803 tests); typecheck and production build passed; lint completed with 0 errors/152 warnings. The six-file focused finance suite passed (55 tests), and pricing/bill-draft/billing tests passed (3 files/45 tests). No E2E or disposable Convex-runtime concurrency test was run.
- 2026-10-18 scale-work verification: full suite passed (113 files/906 tests); `rtk pnpm run typecheck` and `rtk pnpm run build` passed; full `rtk pnpm run lint` completed with 0 errors/116 warnings; changed-path lint had 0 errors and 3 existing Fast Refresh warnings in `src/lib/i18n.tsx`; `rtk git diff --check` passed. Network page tests cover bounded 50-row asset pagination, cursor continuation, tenant-safe labels/search, and role denial. Convex tests do not measure production read units, prove concurrent OCC behavior, or validate the additive search index's deployed/backfilled state. No live backend, E2E, deployment, or production operation was run.
- Network cabinet-picker follow-up: full suite passed (113 files/907 tests); typecheck and production build passed; full lint completed with 0 errors/116 warnings; changed-path lint had 0 errors and 3 existing Fast Refresh warnings in `src/lib/i18n.tsx`; `rtk git diff --check` passed. Convex-runtime tests cover a 20-result kind-specific cabinet code search, selected-ID retention, role denial, and cross-tenant isolation. New `(tenantId, kind, code)` index deployment/backfill and live-scale behavior remain unverified.
- Mobile quick-search scale follow-up: full suite passed (113 files/908 tests); web and mobile TypeScript checks passed; production build passed; full lint completed with 0 errors/116 warnings; changed-path lint passed with no warnings/errors; `rtk git diff --check` passed. Runtime tests cover name/family search, code and normalized phone prefixes, cross-tenant exclusion, the eight-result maximum, and balance results for returned rows. The previous quick-search balance unit harness was updated to model indexed query APIs. Additive index rollout and live-scale behavior remain unverified.
- Network Map scale follow-up: full suite passed (113 files/909 tests); typecheck and production build passed; full lint completed with 0 errors/113 warnings (three fewer warnings after removing stale map imports/types and capturing the effect ref); changed-path lint has only the three existing Fast Refresh warnings in `src/lib/i18n.tsx`; `rtk git diff --check` passed. Convex-runtime tests cover cabinet-page caps, cursors, tenant exclusion, and role denial. Browser map rendering and high-volume behavior remain unverified.
- 2026-10-18 collection pagination batch: full suite passed (95 files/809 tests); typecheck and production build passed; full lint completed with 0 errors/153 warnings. Changed-path lint reported 0 errors; the 3 warnings are existing `react-refresh/only-export-components` warnings in `src/lib/i18n.tsx`. The new pagination handler/view tests passed; no browser/E2E or live Convex OCC test was run.
- 2026-10-18 bounded dashboard activity batch: full suite passed (96 files/813 tests); typecheck and production build passed; lint completed with 0 errors/149 warnings. The dashboard query tests verify selected-period tenant aggregation and fail-closed overflow behavior. No E2E, native mobile build, or live Convex OCC test was run.
- Mobile type boundary for the dashboard batch: `rtk npx tsc --noEmit -p mobile/tsconfig.json` passed with no errors; this is type verification, not an Expo/native binary build or visual device test.
- No external payments, production jobs, migrations, or production data were touched.
- Legacy balance preview/apply is available to tenant/platform admins in Settings, but it has not been run against production. Any correction requires explicit per-client review and confirmation; clients exceeding the history cap need another design.
- Deep Security Scan: attempted for the whole repository but terminally stopped after three discovery-worker failures because the connected account hit its usage limit. No discovery manifest or scan findings were returned; coverage is incomplete and no replacement scan was started.
- Git diff whitespace validation: passed (`rtk git diff --check`) after the tenant deletion pagination changes.
- `rtk npx convex codegen` completed after network-enabled retry and generated the overview API binding. Convex CLI documents codegen as not modifying deployed functions; no deployment, migration, or production job was requested. Typecheck/build still do not prove deployed schema compatibility.

The full Vitest suite and build passing do not imply full authorization-matrix completion or production readiness.

- 2026-10-18 Overview/network/task privacy batch: `rtk npx vitest run --maxWorkers=1` passed (102 files/872 tests); `rtk npm run typecheck` passed; `rtk npm run lint` completed with 0 errors/153 warnings; production `rtk npm run build` passed; changed-path ESLint passed with no warnings; `rtk git diff --check` passed. Added pagination/status privacy tests over 1,200+ clients/cabinets; financial analytics tests proving unrelated historical approvals no longer cause unavailability while relevant-payment overflow still fails closed; network mapping candidate role/tenant gate tests; and task user/photo tenant-redaction coverage. No authenticated browser, Convex runtime, deployment, or production data was used.
- Portal-account deletion is covered by `usersDelete.test.ts`, including the archive-customer versus unlink-only choice. Physical customer-record erasure remains unimplemented pending an approved retention and anonymization policy; current client deletion is archival to preserve posted bills, payments, and audit provenance.
- 2026-10-18 web Tasks pagination: `rtk npx vitest run --maxWorkers=1 --reporter=dot` passed (103 files/877 tests); `rtk npm run typecheck`, `rtk npm run build`, and `rtk git diff --check` passed. `rtk npm run lint` completed with 0 errors/151 warnings. Added task pagination role/index/cursor tests. No live Convex runtime or mobile tests were run; mobile remains on the legacy task query and is out of scope for this batch.
- 2026-10-18 Overview financial pagination and server page bounds: full `rtk npx vitest run --maxWorkers=1 --reporter=dot` passed (105 files/886 tests); typecheck and production build passed; full lint completed with 0 errors/151 warnings; changed-path lint and `rtk git diff --check` passed. The `convex-test` suite exercises registered Overview/bill handlers against the schema-aware mock, indexed cursors over 260 bill records, cross-tenant exclusion, customer scope, and 5,000-row page-size clamping. It does not model deployed Convex read/byte limits, service OCC, or rollback. No live backend or mobile workflow was run.

## 2026-10-15 — Customer tenant boundary and temporary-password gate

- `rtk bunx vitest run`: 89 files/752 tests passed after the tenant-boundary and temporary-password changes. New tests reproduce and then deny malformed cross-tenant client links, mismatched related rows, direct operations using temporary credentials, unchanged-password rotation, null current-password verification, and a verified account belonging to a different user; same-tenant reads and legitimate password rotation remain covered.
- `rtk npm run typecheck`, `rtk bunx tsc --noEmit -p mobile/tsconfig.json`, `rtk npm run build`, and `rtk git diff --check` passed. `rtk npm run lint` exited with 0 errors and 159 warnings, unchanged from the preceding full run.
- No Convex-runtime integration, native mobile build, production data operation, or deployment was run. Handler doubles do not prove every public entry point or concurrent session behavior.

- 2026-10-18 staff Readings pagination: the focused `readingsPeriodPagination` convex-test suite verifies a requested 5,000-row page is capped at 50, tenant-owned label joins exclude foreign rows, cursors return all 65 records exactly once, indexed switch-code lookup is bounded, and customer queries return no rows. These tests execute Convex handlers against the repository's test runtime, not a deployed 100k-customer dataset or live read-budget measurement.
- 2026-10-18 reading history summaries: `recent-reading-summary.test.ts` verifies six-period aggregation, exactness when the oldest included period boundary is proven, fail-closed behavior when the 8,000-row cap cuts through history, tenant/corrupt-value rejection, and safe integer totals. `readingsPeriodPagination.test.ts` also covers customer ownership for the recent usage endpoint and paginated switch history.
- Verification after this batch: full `rtk pnpm exec vitest run --maxWorkers=1 --reporter=dot` passed (112 files/903 tests); `rtk pnpm run typecheck`, production `rtk pnpm run build`, and `rtk git diff --check` passed. Changed-path ESLint had 0 errors and 3 pre-existing Fast Refresh warnings in `i18n.tsx`. No live Convex index backfill, production deployment, or 100k-customer load test was performed.
- 2026-10-18 Cabinet Detail scale follow-up: `networkPagination.test.ts` passes suspended-switch alert page clamping/cursor continuation, tenant isolation, and collector denial; cabinet client forms use bounded tenant-search results; connected topology is paginated with explicit partial-state/load-more behavior. Full suite passed (113 files/910 tests), typecheck/build passed, full lint had 0 errors/113 warnings, changed-path lint had 0 errors/3 i18n Fast Refresh warnings, and `git diff --check` passed. No Convex deployment/load test was run; the cabinet-specific `cabinets.detail` query still materializes all attached assets and remains the next scale risk.
- Cabinet detail asset pagination follow-up: `cabinetDetailPagination.test.ts` covers 50-row cable/switch cursor progression, latest-reading projection, tenant-scoped headers, no foreign cabinet exposure, collector denial, legacy detail rejection above 500 assets, and fail-closed corrupt foreign-client links. The complete suite passed (114 files/913 tests); typecheck and build passed; full lint had 0 errors/111 warnings; changed-path lint had 0 errors/3 i18n Fast Refresh warnings; `git diff --check` passed before documentation updates. No deployed index build, production-sized load test, or authenticated browser test was run.
## Client history scale regression

`clientHistoryPages.test.ts` exercises paginated readings and payments over 1,205-row fixtures, including bounded page sizes despite oversized client options, cursor continuation, tenant/client link validation, customer ownership, and staff role denial. `clientReadingPhotos.test.ts` verifies AI source-photo privacy on the paginated response shape. Client Detail's asset overflow cap is implemented but a dedicated >500 asset fixture remains future coverage. This is a bounded-query regression test, not a throughput benchmark for a deployed million-row table.
## High-volume dashboard bounds — 2026-10-18

- `overviewRuntime.test.ts` verifies exact compact dashboard summary counts, privacy-preserving status pagination compatibility, and explicit unavailability when the bounded summary ceiling is exceeded (1,001 clients). `billsAnalytics.test.ts` covers the bounded six-month financial summary's bill/payment ceilings and fail-closed behavior. `clientsDirectoryRuntime.test.ts` verifies one-shot client directory compatibility endpoints fail closed at 1,001 clients. UI dashboards no longer auto-drain every directory/chart page.

## Aggregate dashboard scale coverage — 2026-10-19

- `overviewAggregateScale.test.ts` registers the Aggregate and Migrations components, seeds 1,005 clients and cabinets, verifies the summary remains unavailable before backfill, runs both resumable backfills, and checks exact counts plus subsequent status changes. This tests component wiring and ordinary trigger behavior in `convex-test`; it does not simulate production OCC, migration duration over millions of rows, deployment rollout, or service resource limits. No production backfill was run.

## Cabinet directory and device-count bounds — 2026-10-18

- `cabinetDirectoryPagination.test.ts` verifies server-clamped 25-row pages and cursor coverage over 63 cabinets, exact counts for ordinary cabinets, `200+` lower-bound counts for dense cabinets, suppression of counts when an attached asset has a foreign tenant ID, customer denial, and fail-closed legacy list/tree/device-count limits. This is a Convex handler test, not a deployed large-tenant performance benchmark.
- The same suite now verifies bounded picker result scoping, same-tenant selected-item retention, kind mismatch rejection, and customer denial. It does not benchmark code-prefix search under production-scale index cardinality.
- Integrated scale batch verification (2026-10-18): full Vitest suite 124 files / 952 tests passed; web and mobile TypeScript checks passed; production web build passed; changed-path ESLint had 0 errors and 3 existing `i18n.tsx` Fast Refresh warnings; `git diff --check` passed. No deployed Convex load test, index deployment, native mobile build, or real-data exercise was performed.
- `billsListPagination.test.ts` verifies explicit status filters select the tenant-period-status or client-period-status indexed ranges and exclude neighboring statuses. This is query-handler/index-contract coverage, not a live Convex query-plan or latency benchmark.
- `clientsMyProfileRuntime.test.ts` verifies customer service counts include archived assets and remain exact only within per-status caps; the Overview now uses this profile rather than the legacy array endpoints. Network legacy list handlers enforce the 1,000-row bound with one-row overflow detection; no production-scale query-cost benchmark has run.
- `eventsPagination.test.ts` verifies the settings-history 50-row clamp, tenant isolation, newest-first traversal across 65 audit rows, actor labeling, and customer denial.
- `expensesPagination.test.ts` verifies 50-row cursor progression over a 60-row fixture, tenant-scoped index access, attachment URL resolution limited to the current page, and fail-closed legacy overflow; `expensesAuthorization.test.ts` covers denied page access. This is handler-level bounded-query coverage, not a production-volume index/load benchmark.
- `usersTenantsAuthorization.test.ts` verifies bounded tenant-user cursor traversal, tenant-admin resistance to a supplied foreign tenant ID, platform global listing only in overview mode, role denial before data reads, and fail-closed legacy overflow. These handler tests do not replace a deployed index/load check or UI test for loaded-page search semantics.
- `usersBootstrapBounds.test.ts` verifies first-admin detection through the role index against 20,000 roleless users without a table collect and rejection when a role-bearing account exists. It does not test Convex OCC under simultaneous initial claims or deployed index readiness.
- `tenantStatsBounds.test.ts` verifies tenant-admin denial, tenant-indexed 501-row probes, exact and lower-bound display results, bounded user counts with platform-admin contexts excluded, and no full-history collect. `tenantDeletion.test.ts` now covers tenant-indexed notification and counter-prefix cleanup; it does not validate live index backfill, transaction budgets, or deletion recovery under service failures.
- `billGenerationJobsRuntime.test.ts` now directly runs one internal page mutation and then drains scheduled functions, verifying that the committed cursor has a scheduled continuation. This is handler/runtime-adapter coverage and does not simulate a deployed scheduler's service failure or throughput.
- `paymentsFinancial.test.ts` now rejects recording or approving against bill-linked history with a mismatched tenant, client, or currency, and verifies payment/bill/client/event state remains unchanged. Focused run: 17 tests passed. It does not exercise deployed Convex OCC or production I/O costs.
- `analystSnapshotBounds.test.ts` verifies exact-ceiling acceptance and that a 100k-row table stops at the first overflow record (10,001 total rows read), with no page request above 250. This unit test validates the accumulator guard, not Convex deployed query bytes, action memory, or provider context limits.
- Analyst snapshot coverage now also verifies the 250-row request cap, rejection of a Convex `SplitRequired` page, and allowlist projection that omits client name/phone/address/balance cache. `analystSnapshotRuntime.test.ts` exercises the registered internal query against `convex-test` and proves foreign-tenant rows and unapproved fields are excluded. These tests do not measure deployed byte accounting or high-volume action memory.
- Tenant-cleanup follow-up verification (2026-10-23): `tenantDeletion.test.ts`, `storageReferences.test.ts`, and `platformPurge.test.ts` passed (3 files/11 tests). Full current suite passed (148 files/1,050 tests); root typecheck and production build passed; full lint completed with 0 errors/92 warnings; `git diff --check` passed. This remains local handler/schema coverage and does not prove hosted index rollout, destructive-operation recovery, OCC, or production-scale capacity.
- `demo-access.test.ts` verifies the Overview demo-action role predicate (only platform admin) and directly invokes the backend action to check unauthenticated, tenant-admin, office, field, collector, and customer denial before mutation. Focused run: 1 file/13 tests passed; after this addition, the full suite passed (149 files/1,063 tests), root typecheck, changed-file ESLint, production build, and `git diff --check` passed. Full lint was not rerun after this small change (the preceding full run was 0 errors/92 warnings).
- `tenantDeletionAction.test.ts` verifies the 100-chunk per-invocation limit, continuation until an empty chunk, authorization before mutation, and refusal to restore after deletion begins. `roles.test.ts` verifies both current-context and explicit platform-admin tenant override requests are blocked by `deletionStartedAt`; `tenantsMyTenant.test.ts` checks the member-facing archive/deletion state. `aiReadingScope.test.ts` and `aiReadingReview.test.ts` check that the global AI worker skips deletion-locked tenants; `whatsappBalance.test.ts` and `whatsappDispatchClaims.test.ts` check queued reminder render/claim denial. Current full suite: 155 files / 1,107 tests passed; typecheck/build passed; full lint had 0 errors / 87 warnings. These local handler tests do not cover hosted Convex execution limits or already in-flight external worker requests.
- `tenantDeletionAction.test.ts` verifies the 100-chunk per-invocation limit, continuation until an empty chunk, authorization before mutation, and refusal to restore after deletion begins. `roles.test.ts` verifies both current-context and explicit platform-admin tenant override requests are blocked by `deletionStartedAt`; `tenantsMyTenant.test.ts` checks the member-facing archive/deletion state. `aiReadingScope.test.ts` and `aiReadingReview.test.ts` check that the global AI worker skips deletion-locked tenants; `whatsappBalance.test.ts` and `whatsappDispatchClaims.test.ts` check queued reminder render/claim denial. Current full suite: 155 files / 1,107 tests passed; typecheck/build passed; full lint had 0 errors / 86 warnings. These local handler tests do not cover hosted Convex execution limits or already in-flight external worker requests.
- Bills page print requests now carry a sequence to suppress duplicate prints from reactive query updates and allow a repeated explicit print of the same bill. Typecheck/build and full suite pass; full lint warning count dropped by one. Browser print behavior remains unverified.
# High-volume aggregate regression

- `paymentsFinancial.test.ts` covers the authoritative payment write boundary for collectors: an assigned-zone client can be collected, while an otherwise valid same-tenant bill outside the assigned zone is denied before payment or audit-event insertion.

- `notificationsRuntime.test.ts` executes the notification handlers through `convex-test`, verifying a capped unread count can still find old unread records, mark-all traverses three bounded pages across 235 rows, and a different user's notification cannot be marked read.

- `settingsAuthorization.test.ts` now verifies that `events.settingsChanges` redacts an actor name when a tenant-scoped event contains a stale cross-tenant user reference. This is local handler-mock coverage; it does not audit existing hosted event rows.

`usersDelete.test.ts` verifies account credential and verification-code removal, bounded transactional session/refresh-token cleanup, cross-tenant denial, the explicit archive-versus-unlink choice, audit records, and retention of the related bill. It does not exercise hosted Convex OCC behavior or cleanup behavior for accounts exceeding the documented per-mutation caps (which fail closed before writes).

`settingsAuthorization.test.ts` now invokes `settings.get` for office operators, field operators, collectors, tenant admins, and platform admins and verifies no AI/WhatsApp credential values or secret fields are returned. The focused Settings authorization file passed 25 tests; secret-provider integrations were not contacted.

`billsListPagination.test.ts` verifies the Bills page sends server-enforced 25-item, 500-row, and 2 MiB pagination bounds while preserving tenant/period index scoping and payment enrichment. It does not measure hosted Convex read/byte accounting.

`paymentsAggregateScale.test.ts` separates the 8,001-row pre-rollup fail-closed boundary test from a compact migration integration test. The latter verifies parity between bounded legacy totals and aggregate totals, currency separation, rejected-payment exclusion, foreign-tenant isolation, and live create/approval deltas. It also verifies `recordInternal` rejects mismatched tenant/client associations, zero cents, and a request exceeding outstanding reservations without changing totals, then accepts and approves a valid internal payment while keeping aggregates correct. This is deterministic Convex-test component coverage, not a production dataset benchmark or deployment validation.

`paymentsAggregateScale.test.ts` also invokes two pending approvals concurrently for a bill with insufficient room for both; one succeeds, the other fails, and bill status/client balance reflect only the accepted amount. `billGenerationJobsRuntime.test.ts` concurrently requests direct generation twice and asserts one bill and one cached-balance increment. These schema-aware tests exercise registered handlers through `convex-test`; hosted Convex OCC/read-write limits remain unverified.

Latest full suite after these concurrency cases: 155 files / 1,109 tests passed; root typecheck, production build, changed-test ESLint, and `git diff --check` passed. Full repository lint's last verification was 0 errors / 86 warnings.

`billPeriodAnalyticsScale.test.ts` exercises 251 live-period bills (past the 250-row legacy analytics cap), a void bill, a prior-period bill with an approved transfer, and foreign-tenant data. It verifies old-path unavailability before backfill, exact invoice-period attribution and status totals after bill/payment/validation migrations, `totalsByPeriod` aggregate parity across live approve/void/delete updates, and the Overview aggregate. Combined with `billsAnalytics.test.ts`, this covers the migration gate, currency/financial fail-closed behavior, and compatibility/aggregate paths. It is not a million-row throughput benchmark and does not exercise deployed Convex read/write limits, migration interruption/retry in a hosted deployment, or concurrent OCC behavior.
# AI Analyst scale-query coverage (2026-10-20)

# Full Network auto-fit timing (2026-10-30)

- `network-force.test.ts` verifies fit waits while newly expanded cabinets settle, but not for a collapse that retains visible cabinet positions; settled expansions and reduced-motion layouts fit immediately. This guards the delayed tiny-graph state found in local browser review. It does not substitute for a rendered 575-cabinet layout test.

- `analyst-query.test.ts` verifies supported exact indexed scopes, rejects broad scans and malformed period values, and preserves existing query shaping/aggregation behavior.
- `analystSnapshotRuntime.test.ts` verifies indexed status and code paths against schema-aware Convex test storage, foreign-tenant exclusion, projected-field minimization, unsupported broad-filter rejection, and tenant-checked lookup labels.
- These tests validate application query/index selection and bounds; they do not measure hosted Convex byte/CPU throughput, migration/index rollout, concurrent pagination consistency, or million-row workload capacity.
- `billPeriodRollupMigrationRecovery.test.ts` creates more than the bounded legacy period limit, causes a later backfill batch to fail on a cross-tenant bill/client reference, verifies partially written aggregate contributions remain unavailable, repairs the fixture, and verifies the resumable migration completes with exact totals. This tests migration gating/recovery in `convex-test`; it does not validate deployed component scheduling, live data repair procedures, or service resource limits.
- `financialAggregateTriggerValidation.test.ts` verifies the live bill aggregate trigger rejects a cross-tenant client association before writing rollup contributions. This handler-level case does not measure the extra point-read cost under production mutation volume.
- Verification history: an earlier full suite had multiple scale-test timeouts and a Vitest worker-start failure. The revised scale fixtures and aggregate-backed period summary now pass the full suite (141 files/1,014 tests; 9.29 seconds), root typecheck, production build, focused financial suites, changed-file ESLint, and `git diff --check`. Full-repository lint completed with 0 errors and 94 warnings. These tests do not verify deployed migration/index readiness, service-level OCC, or production-scale throughput.

# Demo seeding actor integrity (2026-10-23)

- `demo-access.test.ts` verifies an existing demo phone linked to another tenant is rejected before infrastructure/assets are seeded. Existing unauthenticated and non-platform role-denial cases remain covered.
- Typecheck verifies the demo actor map and internal user/tenant/settings references use generated Convex IDs and the schema's `Role` union. The demo action was not executed against a deployed workspace.

# Public demo seed authorization (2026-10-23)

- `seedAuthorization.test.ts` runs `seed.demoData` through `convex-test` with the actual schema, triggers, aggregate components, and migration component. It verifies office/field/collector/customer denial before tenant record writes, independent seeding for two tenants, and the cabinet guard's idempotent second call. These local tests do not exercise hosted Convex OCC or service transaction budgets.
Directory-search pagination tests verify exact client code/phone lookups for Bills and Collections, same-tenant isolation when another tenant reuses an identifier, and retrieval of later pages through Convex cursors. A small pure helper test distinguishes complete identifiers from ordinary local text searches. Hosted Convex index rollout and high-volume latency are not established by `convex-test`.

Bill lifecycle actor attribution is covered in `billGenerationIdempotency.test.ts`, `billsIntegrity.test.ts`, and `billsSettlement.test.ts`: direct generation records the authenticated user, bulk void/status override and office settlement events retain the acting admin, and existing transaction behavior remains covered. Scheduled generation uses the starter stored on its durable job; demo/seed internal paths intentionally have no actor. These handler tests do not verify hosted audit retention or deployment runtime behavior.

Reading audit attribution is covered in `readingsAuthorization.test.ts` and `readingsImportScale.test.ts`: manual create, worksheet upsert, correction, removal, and successful import each preserve the acting operator in an atomic event linked to the reading/client. Chain race/bounds coverage remains in `readingsChainBounds.test.ts`. These tests do not verify event retention or hosted Convex write-budget/OCC behavior.

Notification access is covered in `notificationsRuntime.test.ts`: schema-aware Convex tests verify active tenant filtering for list/count/mark-one/mark-all, no cross-tenant row acknowledgement even if the recipient ID is the same, customer-role denial, pagination over 235 same-tenant records, and unread discovery beyond recent read rows. Hosted runtime behavior remains unverified.

Bulk collection approval integrity is covered in `paymentsFinancial.test.ts`: valid selections for void/missing bills retain the established rejection behavior; inconsistent client links and non-finite amounts fail before payment or event writes. The focused suite passed 24 tests; hosted Convex OCC remains unverified.

Bill status reconciliation is covered in `overrideReconcile.test.ts`: existing partial/paid/undo scenarios still hold, unsafe adjustment aggregate sums and non-finite pending amounts fail before returning a plan. The reconciliation and bill-integrity suites passed 30 tests; the newest invalid-data cases exercise the pure planner, while hosted transactional behavior remains unverified.

Scheduled AI meter archive-boundary coverage is in `aiReadingScope.test.ts`, `aiReading.test.ts`, and `aiReadingReview.test.ts`: archived/deleting tenants are skipped by global queue selection and claim, context/lifecycle checks fail closed, and an archive race before provider submission neither calls the model nor terminally fails the upload. A response from an already-started request cannot persist proposals after the archive lock. Focused AI/job-log tests passed (6 files / 54 tests); hosted cron/OCC behavior and cancellation of requests already submitted remain unverified.

Upload-intent attachment checks in `storageUploads.test.ts` now verify a storage ID already referenced by any legacy or current cabinet, upload, task, task-completion photo, or expense cannot be attached again; rejection occurs before intent consumption. Combined storage cleanup, upload, abandonment, and attachment-access suites passed (5 files / 35 tests); this does not prove ownership of a completely unreferenced ID or hosted concurrent-claim behavior.

WhatsApp workspace lifecycle coverage in `whatsappDispatchClaims.test.ts` verifies archived tenants cannot claim or load queued reminder payloads, an existing claim fails the final lifecycle probe before send, and an archive race after payload resolution prevents the provider action. The focused file passed (8 tests); provider HTTP and Convex hosted action races remain outside this test.

Archived-client financial controls are covered by `billsIntegrity.test.ts`, `paymentsFinancial.test.ts`, `paymentsRejectRuntime.test.ts`, `paymentsRemoveMany.test.ts`, and `networkAuthorization.test.ts`: bill settlement/override/void/delete, collection create/approve/reject/delete, missing-bill bulk rejection, and cable waiver changes reject archived clients without writes. `internalNotes.test.ts` verifies client/cabinet note delete ownership, role authorization, retained audit events, and that note text is absent from audit summaries. UI behavior is typechecked/built but not browser-tested, and hosted Convex OCC behavior remains unverified.

Cabinet History now renders within a dedicated Cabinet Detail tab; standalone switch/cable detail routes use `network.getSwitch/getTvCable` and include History tabs. `networkAuthorization.test.ts` verifies both detail queries deny unauthorized roles, hide cross-tenant IDs, join only same-tenant labels, and return null for malformed IDs; combined network/cabinet-history/page suites passed (4 files / 24 tests), and full Vitest passed (197 files / 1,465 tests). Root typecheck and production build passed, targeted ESLint had zero errors and six existing Fast Refresh warnings across `main.tsx` and `i18n.tsx`, and `git diff --check` passed. Browser route rendering and hosted tenant authorization were not exercised.
# 2026-10-24 follow-up

- `aiReadingUploadAuthorization.test.ts`: upload URL and attachment role denials, foreign-tenant cabinet rejection before intent consumption, and valid same-tenant upload-intent attachment.
- `data-table-pagination.test.ts`: prior partial search result height remains stable during a remote query refresh.
- Focused verification passed (7 files / 55 tests); full Vitest passed (182 files / 1,307 tests); root typecheck passed; full ESLint passed with 0 errors / 34 warnings; production build passed. Browser search behavior remains unverified.

## Lint cleanup follow-up

- Removed unused declarations from authentication, analyst, bootstrap, landing, E2E, and mobile font-hook modules. Root and mobile TypeScript checks passed; full ESLint passed with 0 errors / 24 warnings; full Vitest passed (182 files / 1,307 tests); production build passed. Remaining warnings are Fast Refresh export notices and generated-file directives.

## Search callback and tenant-probe follow-up (2026-10-24)

- `tenantsMyTenant.test.ts` now verifies that unauthenticated callers get safe `null`/`false` workspace-probe responses without reading user or tenant records.
- Remote table search now reports the normalized query directly from the input event. Unit checks passed (3 files / 29 tests); full Vitest passed (182 files / 1,308 tests), typecheck and production build passed, full ESLint completed with 0 errors / 24 warnings, and `git diff --check` passed. The focused Playwright run failed before reaching the Cabinets screen because the local app did not load an authenticated session; it did not verify focus or scroll behavior.
## Tasks filter-before-pagination regression (2026-10-25)

- `tasksFilteredPageRuntime.test.ts` invokes `tasks.listPage` and `tasks.directoryCount` through registered Convex handlers, verifying combined admin filters across cursor pages, unassigned-task lookup, exact filtered counts, tenant isolation, and that assignee filters do not widen a staff caller's visibility. `tasksListPagination.test.ts` retains focused role and status index-contract checks. Focused tests passed (2 files / 15 tests); project typecheck passed. Full-suite/build/lint verification and browser UI verification remain pending for the current filter batch; the tests do not verify deployed indexes or hosted read budgets.

## UI route review (2026-10-26)

- Playwright signed into the local dev app as platform admin operating as Dora and clicked all 17 role-visible sidebar routes at 1440×1000. Each route produced a screenshot under `/tmp/volta-left-nav-audit/`; Collections and the grouped navigation drawer have English and Arabic RTL captures at 390×844. Active-link correctness was checked on every desktop route; the mobile drawer was checked for 17 links, route navigation, close behavior, and correct LTR/RTL edge placement. Overview, Clients, Collections, Bills, and Settings had width smoke checks at 320, 375, 768, 1024, 1280, 1440, and 1920px, with no page-level horizontal overflow. Cron log scrolling was measured at 574px viewport height with 9,040px of content. The run recorded zero page errors and zero console errors. This was a visual smoke pass, not automated regression coverage; customer/staff roles and physical mobile devices were not exercised.

## Network Map graph explorer (2026-10-26)

- `network-graph.test.ts` covers directed parent links, Focus incoming/outgoing neighbors, the unknown live-supply state, cycle and isolated-node retention, code/name search, and a 500-cabinet layout. Search selection now opens Cabinet Focus while retaining the selection history. The focused graph and topology pagination run passed (2 files / 14 tests), root typecheck and changed-file ESLint passed, and `git diff --check` passed. Browser and hosted Convex verification remain pending.

## Network graph visual refinement (2026-10-28)

- Added graph-model tests for same-document pagination deduplication, preservation/disambiguation of distinct cabinets that reuse a code, and bounded square-root bubble/link sizing. Focused graph tests and typecheck passed; changed-file ESLint reported only the existing Fast Refresh warnings in `i18n.tsx`. Responsive viewport centering and visual browser rendering remain pending a signed-in browser check.

## Network Map cabinet roll-ups and dual graph views (2026-10-28)

- `networkTopologyStatsRuntime.test.ts` invokes the registered tenant-scoped summary query, verifies switch capacity sum, distinct same-tenant client count across electricity and TV assets, and withholds metrics over the per-cabinet bound. At this point `network-graph.test.ts` tested the then-current deterministic tree layout; the production D3 force simulation is now directly tested by `network-force.test.ts` for spring attraction and finite positions for 575 cabinets. The original focused graph/topology/translation run passed (3 files / 19 tests).
- The complete serialized suite passed 207 files / 1,521 tests using `--testTimeout=15000`. A separate default-timeout run had one load-sensitive timeout in `analystSnapshotRuntime.test.ts`; that file passed when run separately. Convex dev deployment succeeded; a remote tenant-admin invocation returned the first bounded summary page and a remote collector invocation was denied by the network-role guard. This does not verify maximum-bound Convex read budgets, hosted OCC, or authenticated browser rendering.

## Zone staffing endpoint authorization runtime (2026-10-29)

- `settingsZoneStaffAuthorizationRuntime.test.ts` invokes the registered `zoneStaff` query and `assignZoneStaff` mutation. It verifies anonymous, office, field, and collector denial; tenant-admin foreign-tenant override resistance; no cross-tenant assignment writes; platform-admin assignment into the explicitly selected tenant; and that two concurrent identical assignment calls leave one row in `convex-test`. Combined with `settingsAuthorization.test.ts`, the focused run passed 2 files / 26 tests; root typecheck, scoped ESLint, and `git diff --check` passed. Hosted Convex OCC and maximum assignment read budgets remain unverified.

## Full Network force-settling viewport and physics regression (2026-10-29)

- Full Network fit waits for the D3 simulation to reach low energy and reruns after visible branch changes or viewport resizes. `network-force.test.ts` directly exercises the production D3 configuration, verifying link-spring attraction, reduced-motion alpha behavior, and finite positions for 575 fully expanded cabinets; obsolete fixed tree-layout helpers and their tests were removed. Focused graph/force suites passed (2 files / 15 tests), root typecheck, scoped ESLint, full ESLint (0 errors / 24 warnings), production build, and `git diff --check` passed. Full serialized Vitest passed (213 files / 1,539 tests). Playwright visual review was blocked at sign-in because the seeded local demo credentials were rejected; no authenticated screenshot was produced. Hosted Convex behavior is outside this UI-only change.

## Network Explorer overview and AI Analyst privacy/currency regressions (2026-10-29)

- `network-graph.test.ts` verifies Full Network's first expansion includes every recorded root and direct feeder while retaining the selected upstream path. `analyst-query.test.ts` rejects `expenseCategories._id`; `analystSnapshotRuntime.test.ts` confirms `runContext` returns required AI provider context while excluding WhatsApp credentials and unrelated settings; `analyst-insights.test.ts` covers currency-separated payment, overdue, collector, expense month, category concentration, and threshold behavior. Focused suites passed; final full serialized Vitest passed (213 files / 1,547 tests). Typecheck passed, lint had 0 errors / 24 warnings, build passed with existing Zod annotation and empty Convex chunk warnings, and `git diff --check` passed. Authenticated browser review remains unavailable.

## Full Network collapsed overview scale (2026-10-30)

- `network-graph.test.ts` now checks that auto-fit caps sparse views at 135% while allowing larger graphs to use the existing maximum. Browser review on the signed-in local Dora fixture verified collapse all (3 of 51 visible at 106%), expand all (51 of 51 visible at 72%), and fullscreen layout. Focused graph tests passed (1 file / 18 tests); root typecheck passed. The full test suite passed earlier in this continuation (214 files / 1,558 tests), before this small fit-cap change. No 575-cabinet authenticated browser fixture was available.

## Network Map cabinet metrics and outage impact estimate (2026-10-30)

- Added `cabinet-impact.test.ts` for downstream aggregation, cycle deduplication, unknown metric propagation, and missing cabinet behavior. The combined cabinet impact/tree/topology summary run passed (3 files / 25 tests); root typecheck, scoped ESLint, and `git diff --check` passed. Impact is only an estimate from recorded parent links; customer counts are summed per cabinet and may repeat clients linked across multiple cabinets. Browser visual verification remains pending.

## Cabinet search by bare code token (2026-10-31)

- `cabinetDirectoryPagination.test.ts` covers bare-token search with kind filtering through the registered `cabinets.directoryPage` handler. The local `convex-test` implementation splits indexed search terms on whitespace only; the fixture uses `EL 002` to exercise the term path. Hosted Convex tokenizes punctuation, so `002` matches the token in `EL-002`; live verification requires deployment/backfill of the new `search_code` index. Focused test (1 file / 4 tests), typecheck, scoped ESLint, and `git diff --check` passed. No deployment was run.

## Bulk payment approval runtime authorization (2026-10-31)

- `paymentsMutationAuthorizationRuntime.test.ts` now invokes both public bulk approval endpoints as anonymous, office-operator, and collector callers. It verifies denials leave payment state, bill status, cached client balance, and audit events unchanged. Focused payment authorization/financial suites passed (3 files / 42 tests); the canonical full suite passed (215 files / 1,554 tests); root typecheck and production build passed; full ESLint had 0 errors and 24 existing warnings; `git diff --check` passed. The test run emitted existing Node edge-runtime `localStorage` experimental warnings. Hosted Convex OCC and transaction limits remain unverified.

## Expense category and attachment runtime authorization (2026-10-31)

- `expensesAuthorizationRuntime.test.ts` now exercises office-operator denial for category create/update/archive/delete/template restore through registered Convex mutations, verifying category/expense/event rows remain unchanged. It also attempts expense creation with consumed-intent candidates owned by another tenant and another same-tenant user, verifying the claims remain pending and no expense or audit event is created. The focused expense suite passed (6 files / 45 tests), root typecheck passed, and diff validation passed. The initial assertion used `toMatchObject` with an absent optional field and failed; it was corrected to assert `consumedAt` is undefined directly, then the suite passed. Hosted upload action/storage integration and Convex transaction limits remain unverified.

## Legacy aggregate bill kWh validation (2026-10-31)

- `billing.test.ts` rejects negative, fractional, non-finite, and unsafe aggregate kWh before bill-line calculation. Focused billing tests passed (4 files / 71 tests); combined full Vitest passed (215 files / 1,562 tests), root typecheck and production build passed, full lint completed with 0 errors / 24 warnings, and `git diff --check` passed. Tariff policy and rounding were not changed. The local Network Map route redirected to sign-in, so authenticated visual review of the action placement could not be completed.
