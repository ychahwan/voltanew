# Audit findings

## Collections and settlement follow-up (2026-11-15)

- **P1, fixed:** the statement popup sent more than 20 settlement IDs to a backend that silently slices at 20. It now exposes all IDs in explicit 20-statement print batches (`src/components/BillPopup.tsx`). Settlement state and money rules are unchanged.
- **P2, fixed:** multi-batch collection approval hid already committed progress after a later failure. Confirmed approved/rejected totals now accompany the error; failed selections remain available after refresh (`src/pages/app/Collections.tsx`).
- **P2, fixed:** bulk review could use the previous server-search scope during debounce and overlap another review. Refresh/busy controls and a synchronous in-flight guard close those windows. Header controls wrap on narrow screens. New text has Arabic translations.
- **Evidence:** `collections-pages.test.ts` renders real Collections/BillPopup with a local Convex fixture boundary: 501-row two-batch failure, search debounce, collector action restrictions, seven requested viewport widths, and 45 IDs reached in three print batches. Visually inspected 320/1280px. Focused browser/settlement/payment/concurrency/i18n batch: 18 passed. Root TypeScript, lint (27 existing warnings), build, and diff checks passed.
- **Timeout follow-up:** all four aggregate-scale files passed on rerun (14 tests in 91 seconds); the complete existing suite then passed (239 files / 1,664 tests). The added Collections browser test also passed separately. Final inclusive rerun: **240 files / 1,665 tests passed** in 95 seconds. The separate mobile TypeScript project also passed (`rtk pnpm exec tsc --noEmit -p mobile/tsconfig.json`). The old five timeout failures no longer reproduce; no timeout increases or test suppression were introduced.
- **Remaining boundary:** hosted login/session/OCC, all-page full-shell responsive/RTL, and physical printing remain unverified. No production operation, migration, secret change, generated-code edit, or financial rule change was performed.


## Readings audit repairs (2026-11-15)

- **P1, fixed:** worksheet Save all cleared every local edit after partial/total failure. It now clears only confirmed successful values that have not changed during the request; failures and validation errors remain pending.
- **P2, fixed:** the list offered office operators forbidden writes, while the worksheet skipped their authorized read query. Read/write presentation now follows `canViewReadings` versus `canRecordReadings`; navigation exposes their existing route. Backend policy is unchanged.
- **P2, fixed:** field operators were linked to forbidden Client Detail pages; client labels are plain text for that role and worksheet switch codes open Switch Details.
- **P2, fixed:** worksheet help text split into narrow flex fragments at 320px. Grouped text wraps naturally. Entry fields now have associated labels or switch-specific accessible names.
- **Evidence:** `readings-pages.test.ts` renders the real pages against local query fixtures, covers four staff roles, failed-save retention, runtime errors, and page overflow at 320/375/768/1024/1280/1440/1920px. Screenshots inspected at 320/1280px. Focused navigation, reading, payment, user/tenant, and Settings tests: 42 passed. Typecheck/build passed; lint passed with 27 warnings. Initial full suite: 1,657 passed, five timeouts (four aggregate-scale cases and one map browser case); full suite remains unresolved.
- **Boundary:** no production operations, financial rules, schema, or generated code changed. Hosted login, full app shell/RTL, all-page responsive coverage, and aggregate timeout diagnosis remain open. Next area: Collections bulk approval selection and partial-failure recovery, followed by Bills settlement UI.


## P1 — Users page could not manage roles or provision tenant admins (fixed, 2026-11-05)

- Evidence: the Users form only offered office, field, collector, and customer roles; the `users.createUser` action rejected tenant-admin creation; no role-change action existed.
- Fix: added tenant-admin creation for tenant/platform admins, and an audited `users.changeRole` mutation with tenant scoping, self/platform-admin protection, archive/deletion checks, and last-admin protection. The Users grid now exposes an accessible role-edit dialog.
- Verification: registered Convex tests cover same/cross-tenant authorization, platform-admin limits, self and last-admin safeguards, role audit, and tenant-admin provisioning. Focused tests (38), typecheck, build, and diff check passed. Dev branch `codex/users-role-admin-20261105` is live; the served Users bundle contains the role editor and tenant-admin creation UI. Authenticated browser screenshots could not be captured because computer-use permission is unavailable.

## P2 — Expanded desktop navigation and account chip crowded the shell (fixed, 2026-11-05)

- Evidence: the supplied 2,048px screenshot showed a wide expanded sidebar and the account label clipped at the right edge.
- Fix: reduce expanded desktop navigation from 272px to 240px, truncate long navigation labels, and allow the account chip to shrink within its header container.
- Verification: sidebar width regression passed; web build and typecheck passed. The change is included in the live dev branch. A browser screenshot after deployment remains unavailable because computer-use permission was not granted.

## P2 — Mobile home and task/search orientation (fixed, 2026-11-05)

- Evidence: Tenant Admin emulator screenshots showed KPI cards with placeholder baselines despite unavailable trends, an unlabeled horizontal assignee filter, and Search opening with the keyboard covering empty-state guidance and navigation.
- Fix: render KPI sparklines only when trend data exists; label the task assignee filter; defer Search keyboard focus until user action.
- Verification: focused layout tests (5 tests), mobile TypeScript, and `git diff --check` passed. Updated Tenant Admin emulator screenshots confirm the Home, Tasks, and Search states.

## P2 — Cabinet rows rendered behind the floating mobile tab bar (fixed, 2026-11-05)

- Evidence: Android emulator screenshot showed the next cabinet card beginning underneath the absolute-positioned tab bar on both Cabinets routes.
- Root cause: scroll-content padding allowed end-of-list scrolling, but the list viewport itself still extended beneath the overlay.
- Fix: add a small viewport clearance in the Cabinets and cabinet-location screens, while retaining scroll padding for the final rows.
- Verification: layout regression test, mobile TypeScript check, and emulator screenshot after rebuilding/reinstalling the development APK.

## P1 — Mobile cabinet GPS edits lacked a field workflow (fixed, 2026-11-04)

- Evidence: cabinet documents already stored optional GPS coordinates, but the mobile app had no tenant-admin/field-operator workflow to set them from the device.
- Fix: added a role-guarded Cabinets field hub where users select an electricity cabinet and choose either meter-photo capture or location editing. The selected ID follows both flows. The list is paginated and skips unused per-cabinet device-count reads. Location editing requests foreground permission only after a tap, previews device coordinates, and saves through a dedicated Convex mutation enforcing tenant-admin/field-operator roles, tenant ownership, and finite coordinate ranges; actor history is written only when coordinates change. The app config adds only location-while-in-use permission.
- TDD/verification: Convex runtime tests cover light directory projections, both allowed roles, denied roles, unauthenticated/cross-tenant access, invalid coordinates, actor history, and no-op saves. The pure location helper tests permission-before-read, denial, and coordinate validation. Root/mobile typechecks, full suite/build/lint, AAB/APK builds, and emulator UI checks are recorded in the remediation plan. Live location preview and field-operator sign-in remain limited by emulator/device location availability and the supplied credentials.

## P2 — Mobile download package had no Android App Bundle command (fixed, 2026-11-04)

- Added dev/prod AAB packaging scripts using Gradle `bundleRelease`, restoring the previous environment file after builds. Android App Bundles let Google Play generate device-specific downloads. The repository release build currently uses the debug keystore, so these generated bundles are not signed for Play production publishing; signing configuration remains an owner-managed requirement.

## P2 — Task image previews retained blob URLs (fixed, 2026-11-04)

- Evidence: `Tasks.tsx` created a browser object URL for each selected local image, but did not revoke the previous URL when the selection changed or the page/dialog unmounted.
- Fix: the preview lifecycle now revokes only `blob:` URLs on replacement and unmount. Remote Convex storage URLs are left untouched.
- TDD/verification: cleanup helper tests failed before the helper existed and pass for local and remote URLs (2 tests); focused i18n tests, typecheck, and scoped ESLint passed. The combined full suite passed (222 files / 1,593 tests), production build passed, and `git diff --check` passed.

## P2 — Readings Worksheet eagerly loaded the spreadsheet library (fixed, 2026-11-04)

- Evidence: a production build emitted a 509.39 KB `ReadingsWorksheet` chunk because the page statically imported SheetJS for import/export, even when the user only viewed or edited readings.
- Fix: import and export now dynamically load SheetJS on demand through `src/lib/readings-xlsx.ts`; spreadsheet file parsing has a regression test for numeric and formatted readings.
- TDD/verification: the new parser test failed before the helper existed and passed after implementation. The full suite then caught a missing Arabic translation for the export error; the translation was added and the focused i18n/spreadsheet/tenant-state suites passed (31 tests). Typecheck passed. Production build reduced the route chunk from 509.39 KB to 17.66 KB; the 499.55 KB XLSX chunk is now loaded on demand.

## P2 — Page state could persist when accounts changed within the same tenant (fixed, 2026-11-04)

- Evidence: `AppShell` keyed routed page state by active tenant only. Signing into another account in the same workspace did not change that key, so local selections, cursors, and open forms could remain mounted across identities.
- Fix: the page subtree key now includes both authenticated user ID and active tenant ID. Backend authorization remains authoritative; this only resets client-local state.
- TDD/verification: three new identity/tenant/fallback assertions failed before the fix and all four helper tests passed after it. Root typecheck passed. A live same-tenant account-switch UI scenario was not run.

## P2 — Mobile Search offered already-reserved collection amounts (fixed, 2026-11-02)

- Reproduced with the demo Collector: client CL-000016 had a $15.50 bill fully reserved by pending payments. Collect showed $0 available, while Search offered another $15.50 Record payment action. Search had reused canonical outstanding debt, which intentionally excludes only approved payments, as collection capacity.
- Search now derives available capacity from total less approved and pending amounts, hides the action when fully reserved, and prefills only the unreserved amount for partial reservations. Outstanding balance, approvals, and backend financial rules are unchanged. Malformed/unsafe payment state disables collection rather than suggesting an unverified amount.
- Two regression assertions failed before the fix; all seven new tests passed afterward. Native admin and collector sessions both showed no duplicate-collection button for the reserved bill. Focused payment/amount tests passed (33 tests), mobile TypeScript and scoped lint passed, and the complete suite passed (219 files / 1,583 tests).

## Mobile multi-profile scenario check (2026-11-02; three logins blocked)

- Android emulator, current-source Expo development build, 411×914 dp. Tenant Admin and Collector sign-in worked. Admin: role tabs, completed-task filter, cabinet code search, bulk-approval confirmation/cancel, and unsupported customer-Bills deep-link redirect. Collector: assigned-zone worklist, no-match/client-code search, client bill state, approval/scan deep-link denial, and completion-photo prompt cancellation. No payment, approval, reading, task-status, password, or role changes were submitted.
- Demo Customer (+9613111105), Field Operator (+9613111103), and Office Operator (+9613111102) each rejected both supplied password variants. Correctly entered phone values and masked password lengths were checked. Current credentials are required to complete their live UI scenarios; no password reset was attempted. Ninety local role/backend checks passed, but those do not establish that the three blocked accounts can sign in or render their screens against the hosted deployment.

## P1 — Mobile tab switching could enter a navigator update loop (fixed, 2026-11-02)

- The Android development build reproduced `Maximum update depth exceeded` when switching from Collect to Tasks. The segment-subscribing role guard also owned the navigator configuration. Moving the navigator into a memoized `WorkspaceTabs` component isolates it from segment-only updates while retaining session, role, archive, and deep-link checks in the guard.
- After the change, the collector Tasks screen and all five tenant-admin tabs rendered successfully. Native theme switching also passed. This is emulator regression evidence, not a full React Navigation concurrency or iOS test.

## P2 — Remaining mobile fixed colors were inconsistent in white theme (fixed, 2026-11-02)

- Preserved existing in-progress palette integration, then replaced remaining dark-only collection sheet/input surfaces, task refresh text, home/scan status backgrounds, and white KPI baselines with the current theme's roles. Logo and account-gradient foregrounds now use `onPrimary` for readable contrast.
- Native Android checks at 411×914 dp (1080×2400 pixels) covered login, collector Collect/Tasks, tenant-admin Home/Tasks/Approvals/Meter Scan/Search results, account theme controls, dark→light repainting, and retained light preference after force-stop/relaunch. The first supplied password worked once the emulator handwriting input was disabled; an earlier malformed input attempt produced the expected generic login error. No financial, reading, or task mutation was submitted.
- Mobile TypeScript passed; the existing mobile color tests passed (3 tests, using a temporary config because the root suite includes only `src/`). Focused role/settings tests passed (17 tests), and full ESLint reports 0 errors / 27 warnings. iOS, real-device font scaling, customer Bills, and replacement release APK verification remain open. Screenshots contain the development-menu overlay, which is not a production control.

## P2 — Settings changes omitted financial configuration history (fixed, 2026-11-02)

- Rate clears assigned `undefined` to the patch but the audit condition required a defined new value. Billing currency and due-day edits also had no history entries. Settings updates now record actual changes, including rate removal, in the existing tenant-scoped History feed with the acting administrator. Pricing and issued bill snapshots are unchanged.
- Registered-handler regressions cover two tenants, platform-admin overrides, administrator attribution, unauthorized/archived-workspace denial, and no-op saves. Three new assertions failed before the fix; all 37 focused settings tests and the complete suite (218 files / 1,576 tests) passed afterward. Chromium requires execution outside the macOS sandbox.

## P2 — Shared dialogs could extend outside the viewport (fixed, 2026-11-02)

- Tall Dialog and AlertDialog content had no height ceiling or internal scrolling. A local fixture using the real shared components reproduced negative top coordinates and clipped final controls at all seven requested widths.
- Both shared components now cap height to the dynamic viewport minus 2rem and scroll internally. The local Chromium fixture passed all 14 combinations of dialog type and width (320, 375, 768, 1024, 1280, 1440, 1920), with keyboard activation of the final button and restored trigger focus. Screenshots at 375 and 1440 support the clipping fix. This is shared-component fixture verification, not authenticated Users/Clients/Collections end-to-end coverage.

## P2 — WhatsApp recovery endpoints lacked runtime return validation (fixed, 2026-10-31)

- Evidence: the cron-driven `retryPendingSweep` action and its indexed `pendingLogIds` query were registered without `returns` validators, so Convex did not validate their response shapes at the function boundary.
- Risk: a future change could return malformed sweep counts or non-message IDs without a clear backend contract failure.
- Fix: added explicit validators for the pending message ID list and retry outcome counts; added a dispatch-sweep regression that verifies a stale pending row is claimed, sent, and counted.
- Verification: WhatsApp dispatch-claim and cron-registration suites passed (2 files / 12 tests); root TypeScript check and `git diff --check` passed. No external WhatsApp request or deployment was run. Lost provider responses remain at-least-once and require provider-supported idempotency or reconciliation.

## P1 — Concurrent AI Analyst requests could start duplicate runs (fixed, 2026-10-31)

- Evidence: `analyst.ask` performed a separate active-run query before calling `createRun`; the query examined only recent tenant runs and the check/insert were not atomic.
- Risk: two nearly simultaneous requests from one user could both pass the preflight and start duplicate work, increasing model cost and producing confusing run history.
- Fix: added a tenant/user/status index, made the preflight use it, and moved the final active-run check into `createRun`'s mutation transaction before insertion. The existing rule remains per-user; a different authorized admin can still run an independent analysis.
- Tests: the registered runtime test races same-user run creation, verifies one winner, rejects a repeat, permits another admin, and confirms the preflight. Focused Analyst suites passed (3 files / 27 tests); hosted Convex OCC remains unverified.

## P1 — WhatsApp bulk reminders used only the loaded Clients page (fixed, 2026-10-31)

- Evidence: the Clients grid loads 25 rows per cursor page, while `NotifyClientsDialog` counted and submitted `filteredClients` from the current page. An “All active clients” badge also reflected only rows currently loaded into the grid.
- Risk: reminder runs could silently omit matching clients and the UI could present a page count as the audience count.
- Fix: added a tenant/role-scoped server preview. “All active clients” uses exact client status rollups when ready (otherwise a bounded lower-bound count), and filtered search/status audiences resolve across directory indexes rather than submitting loaded page IDs. The sender pages the complete matching audience in durable 10-client batches; there is no per-run recipient cap. The dialog now says this explicitly, separates preview count from send behavior, and wraps the audience count within its responsive layout. If zone/cabinet or short local-only filters are active, the filtered audience is disabled and the limitation is explained.
- Tests: `whatsappReminderAudienceRuntime.test.ts` covers counts beyond the loaded page, a filtered code search, no-phone skips, complete server-side match logging, processing more than 200 recipients without truncation, and role denial. Hosted Convex read-budget and provider dispatch remain unverified.

## P1 — Expense status-only edits left exact directory counts stale (fixed, 2026-10-31)

- Evidence: `expenseAnalyticsTrigger` maintained tenant/category/amount/currency/date contributions and status/date directory keys, but its no-op comparison omitted status. A pending-to-paid edit returned early, leaving status-filtered exact directory counts unchanged after rollup readiness.
- Risk: the Expenses directory could report a paid expense as pending (or vice versa) in its exact status count despite the source row being updated.
- Fix: include normalized status in the trigger's no-op comparison (`undefined` retains the existing pending meaning), so a status-only edit updates both affected status contributions.
- Tests: `expensesAggregateScale.test.ts` reproduces the stale pending/paid counts after backfill and verifies the status-only update moves the count from pending to paid.
- Verification: focused expense aggregate, analytics, and pagination suites passed (3 files / 9 tests), the complete suite passed (215 files / 1,562 tests), root typecheck and build passed, full lint had 0 errors / 24 warnings, and `git diff --check` passed. The build retains existing Zod annotation and empty Convex chunk warnings.

## P2 — New table resize instructions lacked Arabic translations (fixed, 2026-10-31)

- Evidence: `DataTable` added localized accessible labels for column resizing, but the Arabic dictionary did not define the two exact source strings; the dictionary integrity test reported them.
- Fix: added Arabic equivalents for both labels, preserving the `{column}` interpolation.
- Verification: focused i18n suite passed (1 file / 8 tests); the complete suite passed (215 files / 1,562 tests), root typecheck/build passed, full lint had 0 errors / 24 warnings, and `git diff --check` passed.

## P1 — Task completion uploads were not bound to their target task (fixed, 2026-10-31)

- Evidence: `taskImage` upload intents may carry a `taskId`, and the authenticated upload path validates the uploader's access to that task. `tasks.updateStatus` previously checked the intent owner, tenant, purpose, storage ID, and content but did not compare a task-bound intent with the task receiving the completion photo.
- Risk: a user authorized on multiple tasks could attach evidence uploaded for one task to another, weakening operational history and photo provenance.
- Fix: `consumeUploadIntent` now rejects a task-bound image intent when the caller attaches it to a different task. Completion-photo attachment requires a task-bound intent; task detail edits validate any existing binding. Mobile task edits now pass the target task ID when creating the intent. Unbound task-image intents remain supported for task creation and older generic edit clients.
- Tests: `tasksCompletionPhotos.test.ts` verifies a cross-task intent is rejected without consuming the intent, attaching a photo, or changing task status.
- Verification: focused task/storage tests passed (4 files / 54 tests), root typecheck, mobile TypeScript check, scoped ESLint, and `git diff --check` passed. Hosted Convex OCC and live storage behavior remain unverified.

## P2 — Individual WhatsApp reminder silently accepted foreign client IDs (fixed, 2026-10-31)

- Evidence: `whatsapp.sendReminders` validated the `individual` audience length, but an absent or foreign-tenant client ID produced an empty target list and a successful-looking zero-send result. The `filtered` audience already failed closed for those IDs.
- Risk: stale or manipulated client IDs did not cross tenant boundaries or create a message, but callers received misleading success instead of a recoverable validation error.
- Fix: individual sends now reject a missing or cross-tenant client before queueing any message. The public `sendRemindersAction` path has registered Convex-runtime coverage for unauthenticated/limited-role denial and foreign template/client rejection with no message-log writes.
- Verification: the new action-boundary test and existing bounded-audience/dispatch suites passed (3 files / 14 tests); root typecheck, scoped ESLint, production build, and `git diff --check` passed.

## P2 — Phone/password abuse throttling is account-keyed only (open, 2026-11-04)

- Evidence: `src/convex/auth/phonePassword.ts` delegates credential verification to the installed `@convex-dev/auth` provider. Its installed default in `node_modules/@convex-dev/auth/src/server/types.ts` is 10 failed attempts per hour; `implementation/rateLimit.ts` keys the counter by the existing auth-account ID and replenishes one attempt per six minutes. Unknown account IDs do not receive a counter, and no IP/device-wide limiter is configured in this repository.
- Risk: generic errors reduce account enumeration, but an attacker who knows a phone number can consume that account's failed-attempt budget and temporarily deny sign-in. The current control is not sufficient evidence of deployment-wide abuse protection.
- Disposition: no phone-keyed custom limiter was added because the credential action does not establish a trusted client IP/device identity, and another per-account limit would worsen targeted denial of service. Repository configuration confirms web and mobile clients point directly to Convex `*.convex.cloud` and `*.convex.site` endpoints; no Cloudflare Worker/WAF config or edge-auth proxy exists in this repo. A custom-domain edge design must cover both realtime/auth requests and HTTP actions, and the direct default Convex host must not remain an unprotected bypass. The owner must confirm the Cloudflare zone/domain and Convex plan before configuring this infrastructure; no hosted settings were changed.
- Verification: inspected the credential provider, installed Auth implementation, web/mobile endpoint configuration, and deployment manifests. Existing phone normalization and auth-error tests do not exercise hosted throttling; no live sign-in or hosted abuse test was run.

## P1 — User account deletion delegated unbounded session cleanup to Auth (fixed, 2026-10-31)

- Evidence: the installed `@convex-dev/auth` `invalidateSessions` implementation collects every `authSessions` row for a user; deleting each session then collects every associated refresh token. The previous `users.deleteUser` path called that helper before its bounded internal cleanup, so a single account with unusually deep auth history could exceed Convex transaction limits before any recoverable result. Fixed on 2026-10-31 by doing bounded transactional cleanup and failing before writes when caps are exceeded.
- Fix: session and refresh-token cleanup now occurs in `deleteUserInternal` with the credential, user, customer-link, and audit changes in one transaction. It preflights at most 50 sessions and 500 refresh tokens in total; over-limit history fails before writes and gives an explicit support path. This matches the Auth helper's session/token deletion semantics without its unbounded reads.
- Verification: `usersDelete.test.ts` verifies the registered public action removes sessions and refresh tokens, and that 51 sessions or 501 refresh tokens fail before changing user, client, or account records. Focused tests, typecheck, scoped ESLint, and `git diff --check` passed. Hosted Convex OCC and write-budget behavior remain unverified.

## P2 — Readings header actions were visually separated (fixed, 2026-10-31)

- Evidence: the Excel worksheet link was a separate flex child between the page title and the primary Record reading action, leaving the worksheet button centered in the wide header instead of grouped with the primary action.
- Fix: grouped both actions at the right side of the header on desktop, with wrapping retained for narrow screens. No reading state or workflow changed.
- Verification: the authenticated local Readings page accessibility tree confirms both actions render in the header. Root typecheck, scoped ESLint, `git diff --check`, and production build passed. A post-change visual screenshot was not available in this environment.

## P2 — Expenses summary cards wrapped despite equivalent metrics (fixed, 2026-10-31)

- Evidence: the Expenses page rendered a responsive three-column grid at desktop widths, but the page can show four parallel cards (totals and top categories for USD/LBP), leaving the fourth card alone on a second row.
- Fix: the grid now uses four columns from the xl breakpoint and smaller internal icon/padding/type sizing with truncation for long category labels; cards retain two-column behavior on tablets and stack on narrow screens. Values remain tabular and single-line.
- Verification: source and responsive classes reviewed; the local Impeccable layout detector returned no findings. Browser screenshot verification after the edit remains unconfirmed.

## P2 — Arabic translations missing for current Network Map status strings (fixed, 2026-10-31)

- Evidence: full Vitest found the AR dictionary coverage test failing on three active Network Map strings: cabinet metric summary, loaded cabinet count, and loading progress.
- Fix: added Arabic translations preserving each interpolation placeholder; no topology data or behavior changed.
- Verification: `src/lib/__tests__/i18n.test.ts` passed (8 tests); the post-fix full serialized run passed (213 files / 1,538 tests).

## P2 — Full Network expansion briefly clipped the graph (fixed, 2026-10-30)

- Evidence: expanding all 51 cabinets from the three-root collapsed view produced a transient 172% zoom with most of the graph outside the viewport; the delayed force-layout fit later changed it to 65%.
- Risk: users could see a mostly empty/cut-off graph and perceive expansion as broken while waiting for the simulation to settle.
- Fix: zoom out around the current viewport center before expanding branches or all nodes, then retain the existing fit-after-settle behavior. Search-to-path and the initial switch into Full Network use the same preparation.
- Verification: focused force/graph tests passed (2 files / 25 tests), root typecheck and scoped ESLint passed, and the local authenticated 51-cabinet browser showed the expansion remain in frame at 72% before and after settling. A rendered 575-cabinet browser check remains open.

## P2 — Full Network fit reserved extra whitespace (fixed, 2026-10-30)

- Evidence: browser review of the expanded local Full Network showed a centered network with large clear margins. The fit calculation subtracted the margin from the usable viewport and also added it to the bounds, applying the requested spacing twice.
- Fix: calculate zoom from the actual content bounds inside the once-reduced usable viewport; keep the existing centered pan and safe-area insets.
- Verification: `network-graph.test.ts` asserts fit scale and centering; focused graph/force suites passed (2 files / 23 tests), typecheck and scoped ESLint passed. The 51-cabinet browser view showed all recorded links, including fullscreen. Full suite passed 214 files / 1,555 tests during this batch; production build passed after the fit change with existing Zod annotation and empty Convex chunk warnings. A rendered 575-cabinet browser check remains open.

## P2 — Full Network collapse remained tiny during an unnecessary simulation settle (fixed, 2026-10-30)

- Evidence: in the local authenticated browser, collapsing a 51-cabinet graph to three retained source nodes kept the previous 71% zoom for about two seconds before auto-fit enlarged it to 236%. The retained nodes already had stable cached positions; waiting for a reheated force simulation caused the transient empty-looking screen.
- Fix: delay fit only when new nodes entered from an expansion. Collapses, settled layouts, resizes, and reduced-motion layouts fit immediately.
- Verification: browser check reproduced the delay before the patch. After the patch, collapse immediately changed the graph from 74% to 139% before settling, then stabilized at 162% in the windowed view. Focused force/graph tests passed (2 files / 22 tests), typecheck and scoped ESLint passed, and diff check passed. The rendered 575-cabinet case remains unverified.

## P2 — Full Network direction markers and lens description (fixed, 2026-10-30)

- Evidence: in the authenticated Dora demo, SVG's default stroke-width marker units made capacity-weighted links end in oversized arrowheads. The graph's screen-reader description also named switch capacity while the Switches or Customers lens was active.
- Risk: direction cues competed with cabinet values, and assistive-technology users received inaccurate guidance for two metric lenses.
- Fix: arrowheads now use a fixed user-space size; the accessible graph description explains that the circles use the selected metric and that edges are recorded links, not live supply.
- Verification: local browser review covered 51 loaded cabinets, expand/collapse, fullscreen, hide/show details, and search reopening a collapsed path. Graph/force/i18n tests passed (3 files / 29 tests), typecheck and scoped ESLint passed, and diff check passed. Browser rendering of all 575 cabinets remains unverified.

## P2 — Full Network simulation repeatedly reset during metric loading (fixed, 2026-10-30)

- Evidence: the force-layout effect depended on `nodes`, `graph`, and `nodeRadii` object identities. `topologyStatsPage` supplies eight-cabinet pages, and each page rebuilt those objects while preserving the same graph topology.
- Risk: summary loading could repeatedly reset the force simulation, causing the network to keep shifting and delaying a reliable fit; the effect is most visible on larger tenants.
- Fix: the simulation now rebuilds only when visible node IDs, edge IDs, viewport size, or motion preference changes. New metric radii and corresponding collision/spring distances update on the running simulation without reheating it. The cabinet summary panel is placed beside the graph from xl widths.
- Follow-up: browser inspection showed disconnected feeder groups were pushed outside the view and Fit shrank the graph to a tiny cluster. Added gentle per-node axis-centering alongside link springs/collision, shortened spring spacing, fitted into the area left clear of controls, and compacted bubble labels at low zoom. Exact values remain in the node's accessible name and details panel.
- Coverage: `network-force.test.ts` checks in-place lens geometry, scattered-cluster compaction, spring attraction, and finite positions for 575 nodes; `network-graph.test.ts` checks safe-area fitting. Authenticated browser review verified the 51-cabinet network in normal and fullscreen layouts, expanding all loaded branches, and hiding/showing details. A rendered 575-cabinet browser stress check remains unverified.

## P2 — AI Analyst history endpoints lacked direct role/tenant runtime coverage (coverage added, 2026-10-29)

- Evidence: `analyst.listRuns` and `analyst.deleteRun` used admin-role and tenant checks in source, but had no focused registered-handler test proving the history projection and delete path stay inside the caller's tenant.
- Risk: a future scope regression could expose another tenant's questions/answers or delete its analysis record without a focused authorization regression failing.
- Change: added registered Convex-runtime tests for unauthenticated, office, collector, and customer denial; tenant-scoped listing; cross-tenant deletion denial; and allowed same-tenant deletion. Source policy and stored records are unchanged.
- Verification: `analystHistoryAuthorization.test.ts`, existing history-clear and reaper tests, root typecheck, scoped ESLint, and diff check passed. Hosted Convex behavior remains unverified.

## P2 — Public client lookup exposed a currencyless cached balance (fixed, 2026-10-28)

- Evidence: `clients.get` returned the full client document to both linked customers and authorized staff, including the legacy `balanceDue` scalar. The payments workflow documents that this value sums bill minor units without preserving currency and cannot represent mixed-currency accounts faithfully.
- Risk: callers of the public lookup could interpret the cached scalar as an authoritative current balance, despite other client projections and financial views explicitly excluding it.
- Fix: both authorized branches of `clients.get` now return `withoutCachedBalance(client)`, matching the safer client projections. No balance calculation or stored data changed.
- Coverage: `clientsCustomerTenantIsolation.test.ts` asserts the field is absent for linked customer and tenant-admin reads while retaining normal client identity and tenant checks. Focused verification is recorded after this change.

## P2 — Network graph fit and Overview demo-seed duplication (fixed in source, 2026-10-28)

- Evidence: the Network Explorer fit function measured its viewport in CSS pixels, but the SVG viewBox remained fixed at 920×680 user units. On wide screens the transform therefore used the wrong coordinate scale; later metric-page updates and lens changes could also change force extents without refitting.
- Fix: the SVG viewBox now matches the measured viewport, fit uses that same coordinate space, and auto-fit repeats after topology summaries finish and after a lens change. The zoom ceiling for small visible subgraphs increased to 2.4×. Geometry and wide-viewport regressions pass.
- Evidence: the Overview demo action used `tenants.createInternal`, which reuses an existing tenant by name, then proceeded to seed again. This was separate from the already guarded internal CLI/demo seeder.
- Fix: `demo.createDummyData` now checks whether the named tenant already has clients/cabinets and returns a skipped result before any mutation; the Overview shows a translated notice. An action regression verifies no mutation occurs.
- Existing duplicate codes are historical separate records. They were not collapsed, deleted, or reassigned: bills, payments, readings, assets, and audit references must be reviewed before any data repair. The payment aggregate purge assertion was later fixed by decrementing financial rollups within the purge path; the current full suite passes. Duplicate record cleanup still requires a reviewed, non-destructive reconciliation plan.

## P2 — Network Map topology did not provide cabinet-level roll-ups (fixed with explicit query bounds, 2026-10-28)

- Evidence: previous topology rows included cabinet identity/status/parent only; the map had no source for switch amperage or distinct customer counts and used a dense box diagram.
- Change: `cabinets.topologyStatsPage` returns tenant-verified eight-cabinet pages of summaries. Amperage is the sum of capacities parsed from stored canonical switch type labels; switch count includes every currently attached switch row; customer count is the number of distinct same-tenant clients referenced by currently attached switch/cable records. Statuses are not filtered. Each asset type is capped at 100 per cabinet; over-limit or inconsistent tenant relationships return unavailable metrics, never partial values. The Network Map has Cabinet Focus and Full Network modes, distinct-node roll-ups, path/highlight/expansion/search controls, an organic D3 force simulation, and local-only trip simulation. Amperage labels describe configured switch capacity, not live current. `network-force.test.ts` now exercises the production force configuration, including spring attraction and finite positions for a fully expanded 575-cabinet chain.
- Verification: final serialized Vitest passed (207 files / 1,521 tests) with a 15-second per-test timeout. A default five-second full run had one unrelated AI Analyst runtime timeout; that file passed on its focused rerun. Typecheck, production build, scoped ESLint (0 errors; 3 existing i18n Fast Refresh warnings), full ESLint (0 errors; 24 existing warnings), focused graph/topology/translation tests (3 files / 19 tests), and `git diff --check` passed. Convex dev deployment succeeded; a tenant-admin remote query returned a bounded page and a collector was denied by `canViewNetwork`. Authenticated visual/browser verification after the replacement remains pending.
- Limits: the actual schema stores one parent per cabinet and no grid entity, multiple feeds, or live supply/standby state. The page labels its share as a share of the recorded network, not live grid share. Cabinets over the read bound show dashes. A product rule for whether customer totals should exclude archived/suspended service/client rows is not present in source; current display counts all linked client records, consistent with the directory's all-status attached-device count, and this interpretation should be confirmed before using it for operational billing decisions.

## P2 — Network asset mutation authorization matrix lacked direct handler coverage (test coverage added, 2026-10-27)

- Evidence: network query tests and compare-and-set transfer tests existed, but `network.updateTvCable` and `network.updateSwitch` did not have focused registered-handler cases for the full management role boundary, foreign asset/client/cabinet IDs, or destination-kind mismatch.
- Risk: role and tenant ownership policies could regress without a test proving that denied mutations leave infrastructure links and history unchanged.
- Source review: both mutations call `canManageNetwork`, load the target by normalized ID, call `requireStaff` for the target tenant, and validate destination cabinet/client tenant and kind before patching. No source authorization defect was confirmed.
- Coverage added: registered `convex-test` cases verify office access; unauthenticated, field, collector, and cross-tenant administrator denial; foreign asset/client/cabinet rejection; wrong-kind destination rejection; and unchanged asset/history state for denied operations.
- Remaining: the local runtime test does not establish hosted Convex concurrency-control behavior or complete every mutation field/role combination.

## P3 — Phone/password provider used an unchecked auth SDK result type (fixed in source, 2026-10-26)

- Evidence: `src/convex/auth/phonePassword.ts` declared the result of the installed `retrieveAccount` API as `any` and checked for `null`, although the installed `@convex-dev/auth` declaration returns an account/user pair or throws.
- Fix: use `Awaited<ReturnType<typeof retrieveAccount>>` and remove the unreachable null branch. Existing error normalization and archived-tenant sign-in gate are unchanged.
- Verification: root typecheck, scoped ESLint, and phone/auth-error/password-authorization tests passed (3 files / 43 tests).

## P2 — Balance reconciliation stopped at the bounded history cap despite validated rollups (fixed in source, 2026-10-25)

- Evidence: `clientBalance.previewReconciliation` and `applyReconciliation` always loaded up to 8,000 bills/payments from a client's full history, even when the per-client/currency aggregates had completed all backfills and per-bill payment validation.
- Risk: administrators could not reconcile stale cached balances for large clients, despite the application having an exact authoritative rollup ready.
- Fix: preview and apply now use the existing validated per-client/currency rollup after the same readiness gate used by other balance readers. Before readiness, the existing bounded calculation and fail-closed behavior remain. The resulting scalar preserves the existing compatibility calculation; mixed-currency meaning remains an open product/data-model question.
- Tests: added a registered Convex-runtime test that backfills 8,001 bills, previews the exact balance through the rollup, and applies the one-client reviewed correction. Focused rollup/reconciliation tests passed.

## P2 — Storage upload MIME labels could not be verified against object bytes in mutations (fixed in source, 2026-10-25)

- Evidence: `storageUploads.consumeUploadIntent` validates Convex storage metadata (`contentType` and `size`) inside a mutation. The installed Convex `StorageWriter` API exposes metadata and URL methods but not object bytes; byte reads are available in action context.
- Risk: uploaders control the MIME label sent with the upload. A caller could label content as an allowed image/PDF type without the mutation proving the file's actual signature.
- Fix: web and mobile now send bytes to the authenticated `storage-upload` HTTP action. The action resolves the current user and intent, rechecks purpose-specific role/resource access, streams within the purpose size limit, validates JPEG/PNG/WebP/PDF signatures against the declared type, stores the body itself, and binds only the storage ID it created. Direct attachment mutations still require the bound intent.
- Tests: `storageUploads.test.ts` covers upload response validation, bounded request bodies, unauthenticated and malformed uploads, server-side ID binding, denied purpose/task access, attachment rejection, and cleanup after a bind failure. `storageAbandon.test.ts` verifies legacy/unproven IDs are never deleted while a server-bound unreferenced blob is cleaned up. Related upload-authorization and task-photo suites also pass.
- Remaining: Convex HTTP action, native clients, and hosted storage behavior have not been exercised on a deployed test environment. A process interruption after `storage.store` but before the binding mutation may still leave an orphan; cleanup only deletes IDs with a server-recorded ownership proof. Older pending intents without that proof are revoked without deleting blobs.

## P2 — Tenant onboarding could leave an unaudited workspace after partial failure (fixed in source, 2026-10-25)

- Evidence: `users.createTenant` commits the tenant row before Auth account provisioning and settings setup. The action reports an incomplete stage after later failures, but no audit row was written with the tenant creation, so operators could not establish who initiated a partially completed workspace.
- Fix: `tenants.createForAdminInternal` now requires and revalidates the platform-admin actor, creates the tenant and writes `tenant.created` in the same Convex mutation. The event uses a generic summary and contains no admin phone or credentials. Uncertain Auth outcomes still require manual inspection; no compensation or blind retry was introduced.
- Tests: `tenantCreation.test.ts` covers duplicate rejection, actor authorization, and atomic tenant plus audit creation; `usersPasswordAuthorization.test.ts` verifies the onboarding action passes the authenticated actor ID. Hosted Auth/Convex partial-failure behavior remains unverified.

## P2 — Archived-client payment waiver remained enabled in Clients grid (fixed, 2026-10-25)

- Evidence: `src/pages/app/Clients.tsx` rendered the payment-waiver action for archived clients even though `clients.update` correctly rejected waiver writes. Operators could click an action guaranteed to fail, and stale callbacks in Client Detail relied on disabled controls alone.
- Fix: the Clients grid disables the action and reports the archived-client restriction in its accessible label/title. Both Clients and Client Detail callbacks fail closed before calling the mutation; the client detail settlement callback also rejects stale archived state. Existing Convex role/tenant/status guards remain authoritative.
- Regression coverage: existing runtime suites verify archived-client waiver and bill mutation denial. UI behavior was source-checked; no browser automation was run in this batch.

## P2 — Tasks filters only inspected loaded cursor pages (fixed in source, 2026-10-25)

- Evidence: the Tasks screen applied Status, Priority, Assignee, and Due date filters to the accumulated `usePaginatedQuery` results on the client. A matching task beyond loaded pages appeared absent; due-date choices were also derived only from visible loaded rows.
- Fix: `tasks.listPage` now validates and applies all four filters server-side before cursor pagination. Tenant/scope-leading task indexes support date, exact assignee, status, and priority ranges; title search uses the corresponding search-index filter fields. Filtered database pages cap `maximumRowsRead` at 2,000. The due-date selector is now a calendar-date input so dates absent from loaded pages can be entered.
- Counts: `tasks.directoryCount` receives the same filters and returns exact results only when its indexed source ranges fit the 5,000-row bound; staff assigned/created rows are de-duplicated. Oversized ranges return unavailable rather than partial counts.
- Tests: `tasksFilteredPageRuntime.test.ts` invokes registered handlers against real Convex test indexes for combined admin filters, cursor traversal, unassigned tasks, staff visibility, tenant boundaries, and filtered counts. `tasksListPagination.test.ts` retains focused role-scope/status checks. Additive indexes need the normal Convex schema rollout before deployment.
- Remaining: hosted query budgets/index rollout and browser interaction are unverified. Search queries use Convex's search-index pipeline, for which `maximumRowsRead` is not enforced by Convex.

## P2 — Aggregate electricity bill lines were classified as TV (fixed in source, 2026-10-25)

- Evidence: `computeBillLines` emits `elec:fixed` and `elec:consumption`, but `billServiceTypeFromLines` recognized only `sw:` keys as electricity. The Bills page uses that classifier for the service-type column and filter.
- Risk: aggregate electricity bills could appear as TV and be omitted from the Electricity filter, misrepresenting service type without changing the stored amount.
- Fix: classify `elec:` keys as electricity; mixed `tv:` and `elec:` bills classify as mixed. The current `sw:` contract and all pricing/money calculations remain unchanged.
- Tests: `billing.test.ts` covers both aggregate electricity keys and mixed-service bills. Focused tests passed (2 files / 47 tests), changed-file ESLint/typecheck passed, and `git diff --check` passed.

## P2 — Ambiguous Bills collector search scanned tenant topology (fixed in source, 2026-10-25)

- Evidence: ambiguous/partial `bills.listCollect` and `collectScope` searches used `collectorZoneScope`, which loaded up to 2,000 cables, 2,000 switches, and 2,000 cabinets before filtering at most 1,000 bills per status. A large unrelated network could make a valid search unavailable.
- Risk: repeated search subscriptions did unnecessary tenant-wide reads and could hide valid collection candidates due to unrelated assets.
- Fix: preserve the existing bounded bill candidates and text-match behavior, then resolve the current cable-first client zone through `by_client` indexes only for matching candidate clients. One result budget allows at most 4,000 total cable/switch documents and 2,000 cabinet lookups, with the existing 100-per-client/table limit. Exceeding the budget returns unavailable for both rows and count; it never returns a partial zone-filtered result. No schema, index, or zone policy changed.
- Tests: `billsCollectPaginationScale.test.ts` verifies ambiguous search returns the authorized bill despite 2,001 unrelated cabinets; `billsCollectScoping.test.ts` verifies over-limit matching topology fails closed.
- Remaining: search still caps at 1,000 open and 1,000 partial bill candidates. Removing that cap and exact unfiltered zone totals require a maintained client-zone relationship and backfill. Hosted Convex query budgets remain unverified.

## P2 — Mobile collector quick-search loaded tenant topology for zone filtering (fixed in source, 2026-10-25)

- Evidence: `clients.quickSearch` used `collectorZoneScope`, which collected up to 2,000 tenant cabinets, TV cables, and switches for each search query even though indexed search had already produced a bounded candidate set. At larger tenant sizes it returned an empty array when unrelated topology exceeded those bounds, making valid matches appear absent.
- Risk: reactive client search could do unnecessary reads and fail for a matched client because unrelated infrastructure elsewhere in the tenant exceeded the cap.
- Fix: zone-assigned collectors now resolve only ordered search candidates through indexed `by_client` cable/switch ranges and same-tenant cabinet lookups, under combined 2,000-asset and 2,000-cabinet budgets. The cable-first, then switch zone rule is unchanged. The query returns `available: false` and no partial matches if its candidate set cannot be completely checked; archived clients are omitted from the collection search. Mobile distinguishes unavailable from no matches.
- Tests: `clientsDirectoryRuntime.test.ts` verifies search still finds the in-zone candidate with 2,001 unrelated tenant cabinets and fails closed when that candidate exceeds the per-client topology limit. Existing role, tenant, and search-source coverage remains.
- Remaining: broad/ambiguous Bills worklist search and exact zone totals still need a maintained, backfilled client-zone relation. Hosted Convex read budgets and mobile device rendering are unverified.

## P1 — Archived-client collection mutation gaps (fixed in source, 2026-10-25)

- Evidence: `payments.record` and normal approval paths rejected archived clients, and Collections disabled most archived-row actions. Direct calls to `payments.reject` and `payments.removeMany` could still change a pending/rejected collection linked to an archived client; bulk approval could also auto-reject one when its bill was missing. The internal demo collection writer also lacked the archived-client check, allowing it to create a pending row that could never be approved. The Reject button remained enabled in the UI.
- Risk: bypassing the UI could alter collection history after client archival, contrary to the archived-client billing lock.
- Fix: rejection, bulk approval's missing-bill branch, bulk deletion, and internal demo collection creation validate linked client status before writes. The UI disables Reject for archived rows and the action callback fails closed for all review actions. Historical collections remain readable; no records are deleted or rewritten.
- Tests: `paymentsRejectRuntime.test.ts` verifies archived rejection fails without changing the payment or adding an event. `paymentsFinancial.test.ts` verifies the missing-bill bulk path fails before writes for archived clients. `paymentsRemoveMany.test.ts` verifies archived collection deletion fails before any write. `paymentsAggregateScale.test.ts` verifies the internal writer fails before creating a payment or event.
- Remaining: hosted Convex OCC behavior is not verified; the tests use the repository's Convex runtime harness.

## P1 — Tenant archive/restore transitions had no actor-attributed audit (fixed in source, 2026-10-25)

- Evidence: `tenantAdmin.setArchived` changed the workspace access gate and `archivedAt` without inserting an event, unlike other privileged lifecycle mutations. Repeating an archive request also rewrote the timestamp.
- Risk: tenant administrators could not determine who disabled or restored workspace access, and repeated requests altered lifecycle metadata without a real state transition.
- Fix: archive and restore now write `tenant.archived` / `tenant.restored` events in the same transaction with the platform-admin actor. Requests that match the current state are no-ops; deletion-locked restores remain rejected.
- Tests: `tenantArchiveAuthorization.test.ts` invokes the registered mutation for unauthenticated and tenant-admin denials, archive/restore audit attribution, repeat idempotency, and locked-tenant refusal without writes. Full Vitest passed (194 files / 1,435 tests), typecheck and production build passed, targeted ESLint passed, and `git diff --check` passed.
- Remaining: hosted authorization/OCC behavior is unverified. No tenant was archived, restored, deleted, or otherwise modified outside test fixtures.

## P2 — Cabinet and switch history deletion used global event ranges (fixed in source)

- Evidence: `cabinets.clearHistory` and `network.clearSwitchHistory` selected events by entity and ID before checking their tenant. The event IDs are globally unique, and foreign rows were not deleted, but malformed duplicate entity associations could waste the bounded read budget or cause the clear operation to fail.
- Fix: both mutations now use `by_tenant_entity_entityId` with the cabinet/switch tenant before applying the existing safety bounds. The client history path similarly uses the tenant-leading event indexes.
- Tests: `eventsAuthorization.test.ts` verifies local cabinet/switch history can be cleared while foreign rows reusing those resource IDs remain intact. `cabinetHistoryClearBounds.test.ts` verifies a foreign event is outside the tenant range and a corrupt cross-tenant asset link still fails closed.
- Rollout: `events.by_tenant_client_entity` is additive and must be built before the client-linked timeline paths are deployed; no deployment was run.

## P2 — Client history fan-out read audit rows before tenant filtering (fixed in source, index rollout pending)

- Evidence: client timeline reads and `clients.clearHistory` used the global `by_client_entity` / `by_entity` ranges, then filtered event rows by tenant in application code. Corrupt foreign-tenant events carrying a local `clientId` could crowd out local timeline rows at the page bound or consume the 5,000-row clearing budget.
- Risk: a malformed cross-tenant event association could hide legitimate client history or deny an administrator the bounded clear operation. Foreign rows were filtered before response/deletion, but tenant isolation was not applied at the database range.
- Fix: added the tenant-leading `events.by_tenant_client_entity` index; client timeline and clear-history queries now use tenant-leading event indexes before applying bounds. Cross-tenant foreign rows remain untouched.
- Tests: `eventsAuthorization.test.ts` seeds 101 corrupt foreign linked events and verifies the local asset event remains visible, foreign events stay hidden, and clear-history only deletes/detaches local entries. It also verifies unauthenticated, office, field, collector, and customer denial, plus platform-admin active-tenant scope.
- Rollout: the additive index must be built by the normal Convex deployment process before these queries can run. No deployment was performed.

## P2 — Client portal linking exposed cross-tenant account existence (fixed)

- Evidence: `clients.linkUser` queried the globally unique user phone index, then returned different errors for an absent phone and an account owned by another tenant. Its audit summary also copied the full phone into retained event history.
- Risk: a tenant operator could probe whether a phone was registered in another workspace, and client history retained a contact value that was not needed to explain the link operation.
- Fix: missing and foreign-tenant accounts now share one generic eligibility error; same-tenant role and single-client checks remain. Link audit summaries no longer contain the phone number.
- Tests: `clientsSecurity.test.ts` verifies missing/foreign errors are identical, cross-tenant records remain unchanged, and successful link history excludes the phone. Focused tests passed (3 files / 34 tests); integrated Vitest passed (190 files / 1,408 tests), typecheck/build passed, full ESLint completed with 0 errors / 24 warnings, and `git diff --check` passed.

## P1 — Zone-assigned collectors could read out-of-zone bills through lookup paths (fixed, 2026-10-25)

- Evidence: `bills.list` and collection recording enforced collector zones, but several direct reads did not. In particular, mobile `listForClientWithState` returned bill and payment details for any same-tenant client ID to every collector.
- Risk: staff in one collection zone could read another zone's customer identity, invoice lines, payment status, and statement history by submitting a known client or bill ID.
- Fix: `get`, `detail`, `listForClient`, mobile `listForClientWithState`, and `listForPrint` now use the shared bounded collector-zone policy. Out-of-zone records return empty/not-found; the print query checks zone access before reading statement/payment data. Collectors without assignments retain existing tenant-wide behavior.
- Tests: `billsIntegrity.test.ts`, `billsListPagination.test.ts`, and `clientBillHistoryPagination.test.ts` cover in-zone/out-of-zone history, detail, list, and print access. Hosted Convex runtime and real zone topology behavior remain deployment-level verification items.

## P1 — Collector Collections route called administrator-only payment feeds (fixed, 2026-10-25)

- Evidence: `/app/collections` is an authorized collector route, but its `listWithBillPage` and `totalsByCurrency` requests required administrator permission. The page therefore could not load for a collector even though the page has a read-only “your submitted collections” state.
- Risk: a valid collector could not review the status of their own collection submissions; relaxing the endpoint to tenant-wide `canCollect` would expose other collectors' payment/client data.
- Fix: `listWithBillPage` now uses tenant/collector indexed queries for collector callers, forces their own user ID, rejects a caller-supplied different collector ID, and supports the existing status and unique-client search filters within that scope. Collections skips admin-only aggregate totals and labels the collector's loaded-row totals. Client names are no longer links to the forbidden Client Detail route. Bill statement access is governed by the shared collector service-zone policy (see the finding below), not by prior payment history.
- Tests: `paymentsPagination.test.ts` verifies own-row filtering and forged collector-filter denial; `billsIntegrity.test.ts` verifies collector statement scope. Focused and full verification results are recorded in `test-coverage.md` after this batch.
- Remaining: exact all-history totals by collector are not maintained; the UI intentionally reports loaded totals until pagination is exhausted. Authenticated browser behavior remains to be checked.

## P1 — AI reading approval and removal bypassed the period-count trigger (fixed, 2026-10-25)

- Evidence: `aiReading.ts` used raw generated mutation builders while approval inserts a reading and upload removal can delete AI-linked readings. The `readingPeriodCounts` Aggregate trigger is registered only through `overviewAggregates.mutation`; the period directory count therefore remained stale after either operation.
- Risk: once the reading-count backfill was marked ready, the Readings grid could report an incorrect exact total while showing a new AI-approved reading, or retain the count after that reading was deleted.
- Fix: all public AI-reading mutations now use the shared trigger-wrapped mutation builder. No approval policy, reading-chain calculation, or deletion behavior changed.
- Tests: a registered `convex-test` regression reproduces concurrent approval (one reading/event only), verifies the period aggregate increments to one, then removes the upload with its reading and verifies the count returns to zero.
- Remaining: deployed aggregate component behavior, backfill readiness, and hosted OCC remain deployment-level verification items.

## P2 — Bill statement omitted the payment ledger detail (fixed, 2026-10-24)

- Evidence: `bills.listForPrint` calculated authoritative paid/due totals from linked payments but returned only the aggregate; `receiptHtml` therefore printed a paid total without showing prior collections or an office-adjustment payment.
- Risk: a fully settled bill could appear to have one unexplained paid amount, obscuring how a prior partial payment and later office adjustment made up the total.
- Fix: the tenant-authorized print query now returns a minimal projection of approved payment rows (date, amount, currency, method, and collection/office-adjustment classification). The shared statement renderer shows those rows and explicitly marks the rare case where over 100 approved rows are truncated. Pending payment rows and private notes are not exposed.
- Tests: `billsIntegrity.test.ts` verifies only approved collection and office-adjustment rows are returned; `receipt.test.ts` verifies both render as separate lines and truncation is disclosed.
- Remaining: browser print preview has not been manually verified.

## P3 — Header repeated the same role and account label (fixed, 2026-10-25)

- Evidence: the desktop header showed the account display name on the right and a role badge on the left. For accounts named “Platform Admin” or “Tenant Admin,” the two distinct fields rendered the same visible label.
- Fix: the role badge is suppressed when it matches the identity, otherwise it is grouped beside the account controls. The separate Full access chip was removed; the signed-in account name remains once beside Sign out.
- Tests: `nav.test.ts` covers translated/canonical duplicate labels and distinct role labels. Full layout rendering remains unverified without an authenticated browser.
- Remaining: authenticated browser screenshot comparison was unavailable in this session; source and unit behavior are verified.

## P2 — Cabinet parent-cycle validation silently stopped after 50 ancestors (fixed, 2026-10-25)

- Evidence: `cabinets.update` checked for a cycle while walking at most 50 parents, then continued with the write even if the chain had not terminated. A longer existing chain could therefore contain the target cabinet beyond the check boundary.
- Risk: saving that connection could create a cyclic topology, breaking tree traversal and downstream network views.
- Fix: updates now fail closed when the parent chain remains unresolved at the existing 50-link safety boundary. No hierarchy depth or network behavior is changed for chains that can be fully checked.
- Tests: `cabinetHierarchyValidation.test.ts` uses the registered Convex mutation and verifies a 52-link cycle is rejected with the target unchanged.
- Remaining: legacy data with more than 50 ancestors cannot have its parent changed until an explicit hierarchy policy or repair workflow is defined.

## P1 — Cabinet removal could orphan child topology (fixed, 2026-10-25)

- Evidence: `cabinets.remove` rejected cabinets with attached TV cables or switches but did not check the indexed `cabinets.by_parent` relation before deleting a parent cabinet.
- Risk: a surviving child would retain a reference to a missing cabinet, breaking topology display and future ancestry checks.
- Fix: removal now checks for a child cabinet and requires reassigning children before deletion. Existing deletion permissions and history retention are unchanged.
- Tests: `cabinetHierarchyValidation.test.ts` invokes the registered removal mutation and verifies the parent and child link remain unchanged after rejection.

## P1 — Cabinet removal could strand internal notes (fixed, 2026-10-25)

- Evidence: `cabinets.remove` protected attached assets and child cabinets but did not check the tenant-indexed `internalNotes` rows. Hard deletion left notes stored with no cabinet detail route to retrieve them.
- Risk: staff maintenance notes became operationally inaccessible while remaining in storage.
- Fix: removal checks for a same-tenant cabinet note through `internalNotes.by_tenant_cabinet_created` and fails before writes when one exists. Notes remain available on Cabinet Detail; no note is deleted.
- Tests: `cabinetHierarchyValidation.test.ts` invokes the registered mutation and confirms both cabinet and note remain after the refusal.
- Remaining: hard deletion is unavailable while notes exist. A retained cabinet archive/detail workflow or authorized export must be designed before enabling deletion of noted cabinets.

## P2 — Header identity and sign-out could wrap under width pressure (fixed in code, 2026-10-25)

- Evidence: the header's account cluster allowed text wrapping and did not cap the identity width consistently at medium breakpoints, so the username/sign-out controls could break onto separate lines beside the workspace switcher.
- Fix: the header identity truncates within a responsive maximum width and Sign out remains beside it. Follow-up changed the overall header to wrap controls on narrow screens while preserving the compact inline account cluster.
- Verification: header identity tests, project typecheck, targeted ESLint (0 errors/1 existing Fast Refresh warning), production build, and `git diff --check` passed. No authenticated browser session was available, so live visual confirmation remains outstanding.

- Follow-up (superseded 2026-10-25): account identity remains visible from `sm`, Sign out stays beside it, and role context is now shown within that account cluster only at `2xl` when distinct from the account name. The separate Full access badge no longer renders. Authenticated browser verification is still unavailable.
- Type-safety follow-up: AppShell now uses the generated `settings.get` return type for theme selection instead of asserting a narrower hand-written response shape. No runtime settings or authorization behavior changed.

## P1 — Password rotation gate could be written after credential replacement (fixed, 2026-10-24)

- Evidence: password reset paths changed credentials through the auth provider before persisting `mustChangePassword`; a database write failure in that sequence could leave a temporary password without the rotation gate.
- Risk: a user could continue using a temporary credential if the gate write failed after credential replacement.
- Fix: both public reset and internal admin reset set the gate before calling the credential provider. A failed provider call leaves the account gated; the public reset reports that the credential outcome may be uncertain.
- Tests: password authorization tests assert gate-before-provider ordering and the failure state; internal reset tests assert the ordering.
- Remaining: behavior under hosted provider/database failure timing is not exercised by unit tests.

## P1 — WhatsApp retries could dispatch for archived tenants (fixed, 2026-10-24)

- Evidence: `whatsapp.claimForDispatch` and `getLogForDispatch` rejected missing or deletion-locked tenants but did not reject archived workspaces. A reminder queued before archival could therefore still be claimed and sent by the in-flight action or retry worker.
- Risk: a workspace administrator's archive action did not stop queued external customer communications.
- Fix: claims and payload reads now reject archived tenants; the worker rechecks the active claim before resolving credentials and again immediately before invoking the provider. Provider outcomes are still recorded for requests already submitted.
- Tests: `whatsappDispatchClaims.test.ts` verifies archived workspace claim/payload denial and the final lifecycle probe for an existing claim.
- Remaining: archival racing after the final query but before the external HTTP request cannot be made atomic with the provider call. Hosted action/scheduler behavior is unverified.

## P1 — Scheduled AI meter processing continued for archived tenants (fixed, 2026-10-24)

- Evidence: `aiReading.tenantAllowsUploadWork` rejected deletion-locked or missing tenants but did not reject `archived: true`. The global cron queue therefore could claim an old pending upload and send its meter photo to the configured AI provider after the workspace was archived.
- Risk: archived-tenant data could continue to be processed and disclosed to an external provider despite the workspace access lock.
- Fix: queue selection, claims, and upload context now reject archived tenants. A new internal lifecycle query is checked before storage access and immediately before the provider request; proposal persistence and status mutations independently recheck tenant lifecycle. If archival races with an already-claimed job, it pauses without marking the upload failed, allowing processing to resume if the tenant is restored.
- Tests: `aiReadingScope.test.ts` verifies archived/deletion-locked queue exclusion, claim denial, and lifecycle checks; `aiReading.test.ts` verifies a lifecycle race does not call the provider or terminally fail the upload.
- Remaining: an external request already submitted before the lifecycle lock cannot be cancelled; hosted scheduler/OCC timing and deployment behavior remain unverified.

## P2 — Notification endpoints relied only on recipient user ID (fixed, 2026-10-24)

- Evidence: public list, unread-count, mark-read, and mark-all-read handlers scoped by `userId` but did not verify the row's `tenantId` against the caller's active tenant; they also allowed customer-role users to call the task-notification API.
- Risk: a corrupt or stale notification row for the same account could disclose another tenant's task title/status or permit its read state to be changed; customers could query staff task-notification endpoints.
- Fix: all notification read/acknowledgement handlers now require active-tenant staff scope, filter rows by both recipient and tenant, and reject or skip mismatched-tenant rows. Task notification creation and legitimate same-tenant staff behavior are unchanged.
- Tests: `notificationsRuntime.test.ts` verifies mismatched-tenant notifications are not returned, counted, or marked read, and customer-role accounts cannot read or acknowledge task notifications.

## P1 — Upload abandonment could delete a different user's unclaimed blob (fixed, 2026-10-24)

- Evidence: `storageUploads.abandon` accepted a caller-owned pending intent plus any normalized storage ID created inside the intent time window. Convex does not expose a server-verifiable link between a native generated upload URL and the returned storage ID; timestamps and absence of references do not prove ownership.
- Risk: a caller who learned another tenant's recent unclaimed storage ID could delete that blob using their own pending intent.
- Fix: abandonment still refuses caller-selected blob deletion. For new uploads, it deletes only the storage ID bound by the authenticated HTTP action and only after `deleteStorageIfUnreferenced` finds no application references. Legacy intents without server ownership proof only lose the intent row; their blob is never probed or deleted.
- Tests: `storageAbandon.test.ts` verifies owner-only intent revocation, foreign-ID non-deletion, attached-intent refusal, and reference-checked deletion of an authenticated server-bound blob.
- Remaining: platform-level interruption between blob storage and intent binding can leave an unbound orphan. Legacy unbound blobs remain for manual retention review; no bulk cleanup or data deletion was run.

## P2 — Bill status override reconciliation could exceed JavaScript's exact-cent range (fixed, 2026-10-24)

- Evidence: `overrideStatus` validated each payment amount, but the pure reconciliation planner summed office-adjustment amounts with an unchecked `number` reduction. Multiple safe-integer rows can still produce an unsafe aggregate and an inaccurate adjustment plan.
- Risk: corrupted or inconsistent legacy adjustment history could lead an override to trim, reject, or insert the wrong amount.
- Fix: the planner now validates non-negative safe-integer targets, positive safe-integer payment amounts, and safe aggregate sums. Pending-fit checks use subtraction to avoid overflowing an intermediate addition. Existing valid reconciliation semantics are unchanged.
- Tests: `overrideReconcile.test.ts` verifies overflow and non-finite pending amounts fail before a plan is returned, alongside existing reconciliation scenarios.

## P2 — Bulk collection approval could reject inconsistent records (fixed, 2026-10-24)

- Evidence: `payments.approveMany` automatically rejects selected pending rows whose bill is void or missing. The common approval branch validated payment/client/bill ownership and safe amount, but these rejection branches skipped that check.
- Risk: a corrupt pending payment linked to a foreign/missing client or invalid amount could be state-transitioned and audited as a successful rejection instead of being held for review.
- Fix: bulk approval now validates every selected payment's tenant/client/currency and positive safe-cent amount before any writes. If a bill is missing, it preserves the existing rejection behavior only when the payment still points to a valid same-tenant client and amount. Existing void/missing bill behavior is unchanged for consistent rows.
- Tests: `paymentsFinancial.test.ts` verifies valid void/missing bill rejections still occur and inconsistent client links or invalid amounts fail before status/event writes.

## P2 — Explicit user-directory scope bypassed a tenant deletion lock (fixed, 2026-10-24)

- Evidence: `users.list` and `users.listPage` authorized platform admins and checked only the admin's active tenant context. A platform-wide admin, or one operating in tenant A, could pass tenant B explicitly and read B's user directory after tenant deletion had started.
- Risk: user identities remained readable through a direct public query while the workspace deletion lock was intended to disable tenant access.
- Fix: both directory queries now validate the effective target scope through `requireTenantId`, which rejects missing or deletion-locked tenants while preserving platform-admin reads of archived tenants.
- Tests: `usersTenantsAuthorization.test.ts` verifies both endpoints reject explicit locked-tenant scopes for tenantless and other-tenant platform-admin contexts before directory queries, while archived-but-not-deleting platform access remains valid.

## P2 — Manual meter reading changes lacked operator-attributed history (fixed, 2026-10-24)

- Evidence: public manual record, worksheet upsert, correction, spreadsheet import, and removal mutated billable readings without writing an event. `recordedBy` identifies the original recorder, but corrections intentionally preserve that field and therefore do not identify the correcting operator.
- Risk: administrators could not reliably trace who changed or removed a meter value that contributes to later consumption and bills.
- Fix: manual reading create/correct/remove operations now emit same-transaction events with the acting user, client and reading reference, switch code, period, and reading value/kWh. Spreadsheet imports audit each successful row and include those event writes in their bounded write reservation. AI approval retains its existing single review event; internal demo seeding remains unchanged.
- Tests: `readingsAuthorization.test.ts` verifies manual entry, worksheet/correction/removal actor attribution and no unauthorized write path; `readingsImportScale.test.ts` verifies import event attribution. No meter calculation or billing policy changed.

## P2 — Bill lifecycle events omitted the responsible actor (fixed, 2026-10-24)

- Evidence: bill generation and admin settlement/void/delete/status-override mutations wrote financial history events without `actorId`, even where the authenticated admin or generation-job initiator was available.
- Risk: tenant administrators could not reliably attribute high-impact invoice changes from the event feed; scheduled generation also lost the identity of the user who initiated its durable job.
- Fix: bill events now record the authenticated actor for direct generation and admin lifecycle mutations. Durable generation pages use the validated `billGenerationJobs.startedBy`; internal demo/seed paths remain system-attributed because they have no authenticated initiating actor.
- Tests: bill-generation, status-override, bulk-void, and office-settlement handler tests assert actor attribution. No financial values, transitions, or retention rules changed.

## P1 — Overview activity exposed admin audit summaries to limited roles (fixed, 2026-10-24)

- Evidence: `events.recent` excluded only customer accounts, so office operators, field operators, and collectors received the same tenant-wide event summaries as admins. Event producers include client names (`clients.create`), deleted account identities (`users.deleteUser`), and collection/rejection details (`payments.ts`). The full History route is restricted to tenant/platform admins.
- Risk: staff roles without user-administration, tenant-history, or full client-management access could directly query audit details through a public Convex endpoint and see them in the Overview activity feed.
- Fix: `events.recent` now returns data only to tenant/platform admins. Overview skips the query and hides the activity card for other roles; their quick actions occupy the available grid width. Tenant filtering and the admin feed's bounded indexed read remain unchanged.
- Tests: `eventsAuthorization.test.ts` exercises the actual query for tenant/platform admins and verifies office, field, collector, and customer accounts receive no events.
- Remaining: History event retention and administrator deletion remain governed by unresolved product/legal policy; no deletion semantics changed.

## P2 — Public collection events omitted the acting user (fixed, 2026-10-24)

- Evidence: collection rows stored `collectedBy` and public approval/rejection rows stored `reviewedBy`, but public `payment.created`, `payment.approved`, and bulk `payment.rejected` events omitted `actorId`. The Overview activity feed therefore attributed the action to the system.
- Risk: tenant admins could not reliably identify who recorded or reviewed a collection from the activity event, including bulk decisions.
- Fix: public record, single approval, and all bulk approval/rejection event branches now include the authenticated actor. The internal demo-record path attributes its event to the validated `collectedBy` user; internal demo approval remains system-attributed because no reviewer identity exists in that API.
- Tests: `paymentsFinancial.test.ts` asserts actor attribution for recorded, approved, and bulk-approved/rejected events; `paymentsRejectRuntime.test.ts` continues to cover rejection attribution through the actual Convex runtime wrapper.
- Remaining: event retention and administrator deletion policy remain unresolved; event history is not an immutable accounting ledger.

## P2 — Expense financial mutations had no actor-attributed history events (fixed, 2026-10-24)

- Evidence: `expenses.create`, `update`, and `remove` changed tenant-scoped financial records but did not insert `events` rows, unlike reviewed bill, payment, client, and infrastructure operations.
- Risk: an administrator reviewing recent activity could not identify who recorded, changed, or deleted an expense, and deleted rows left no event summary of the amount/date/status.
- Fix: create/update/delete now insert an event in the same Convex mutation transaction. Summaries preserve exact stored minor-unit amounts and changed dates/status while excluding descriptions, reference codes, filenames, and storage IDs. No amount, currency, category, or deletion policy changed.
- Tests: `expensesMutationAuthorization.test.ts` verifies event tenant/actor attribution, exact financial edit details, omission of free-text fields, and no history write on denied cross-tenant mutations.
- Remaining: event deletion is administrator-accessible and tenant retention is unresolved; the general History screen does not expose a paginated expense event history. These events improve recent activity and traceability but are not an immutable accounting ledger.

## P2 — Task and template descriptions relied on browser-only length caps (fixed, 2026-10-24)

- Evidence: the Tasks UI limits multi-paragraph descriptions to `LIMITS.description` (500 characters), but public task/template create and update handlers accepted any string and stored the trimmed result. Direct Convex callers and older clients could therefore bypass the UI cap.
- Risk: oversized task text could inflate documents, notification payloads, directory search work, and task reads at tenant scale.
- Fix: task, follow-up, template, and task-detail update paths now share server-side description normalization enforcing the existing 500-character limit. Template creation/update use the same rule; validation occurs before writes.
- Verification: `tasksAuthorization.test.ts` covers the boundary, trimming, and denied over-limit create/update operations with no writes.

## P2 — Direct collection rejection event omitted reviewer identity (fixed, 2026-10-24)

- Evidence: `payments.reject` stored `reviewedBy` on the payment record but initially emitted `payment.rejected` without `actorId`.
- Fix: the rejection event now records the authenticated reviewer. Existing payment state transitions and reason handling are unchanged.
- Verification: `paymentsRejectRuntime.test.ts` calls the actual public handler and checks authorized audit attribution, collector denial, and foreign-tenant denial with no writes.

## P2 — Manual collection rejection did not validate linked-record ownership (fixed, 2026-10-24)

- Evidence: `payments.reject` authorized against the payment tenant and changed its status without checking the referenced client or, when present, the bill. Approval and bulk deletion already reject mismatched payment/bill/client tenant, client, or currency links.
- Risk: a stale or corrupted payment could be transitioned and audited as a tenant collection despite pointing at a foreign or inconsistent financial record.
- Fix: rejection now requires a same-tenant client and validates the tenant/client/currency links when the bill exists. It still permits rejection when the bill has already been deleted, so staff can resolve that pending row without inventing a new lifecycle rule.
- Verification: `paymentsRejectRuntime.test.ts` covers foreign bill denial without writes and the deleted-bill rejection path.

## P2 — Client profile limits were enforced only by the UI (fixed, 2026-10-24)

- Evidence: `clients.create`, `clients.update`, internal creation, and demo batch insertion accepted values beyond `src/lib/limits.ts`; direct Convex calls could also provide whitespace-only required fields.
- Risk: malformed or oversized profile data could enter tenant directories and downstream customer views.
- Fix: public and internal writers now share server-side normalization for required fields, configured length limits, optional blanks, and phone normalization. Validation happens before reserving client codes; invalid batch mutations roll back atomically.
- Verification: see `clientsProfileValidation.test.ts`; execution status is recorded in `test-coverage.md`.

## P1 — Office operators could bypass admin-only client archival (fixed, 2026-10-24)

- Evidence: `clients.remove` explicitly allows only tenant/platform admins, but the Clients table called `clients.update({status: "archived"})`, whose broad `canManageClients` gate also allowed office operators. The same update path allowed an office operator to change an archived client back to active. Thus UI and direct API calls bypassed the dedicated archive permission.
- Fix: `clients.update` now requires admin role for archival and reactivation of archived clients. The Clients table hides those lifecycle controls from office operators; other client edits and status changes retain existing role behavior.
- Tests: `clientsArchiveRuntime.test.ts` covers both office-operator denials, tenant-admin reactivation, and unchanged source records on denial.
- Remaining: authenticated UI behavior and hosted Convex role/OCC behavior have not been browser/runtime tested.

## P2 — Client-code sequence authorization lacked denial regression coverage (covered, 2026-10-24)

- Evidence: `clients.nextCode` is a public query used by the client-creation flow. Source review confirmed it resolves the authenticated tenant and invokes `canManageClients` before reading the counter/client-code indexes.
- Risk: if that role gate regressed, field staff, collectors, or customer accounts could enumerate tenant sequence metadata and receive a value reserved for the creation workflow.
- Change: added direct handler denial coverage for missing/unrecognized role, field operator, collector, and customer; all denied paths assert that no query reaches the database. No handler policy changed.
- Verification: `clientsAuthorization.test.ts` passed (1 file / 21 tests); full-suite result is recorded in the current history.

## P2 — Public profile update accepted blank and unbounded names (fixed, 2026-10-24)

- Evidence: `users.updateProfile` authenticated the caller and only patched that caller's own row, but accepted any string and stored `trim()` output without the shared name limit.
- Risk: an account could save an empty or very long display name that weakens identity presentation and creates oversized values in user directories and audit labels.
- Fix: the mutation now rejects blank names and values over `LIMITS.name` (60 characters) before patching, and stores the trimmed value. No role, tenant, or account ownership behavior changed.
- Tests: `temporaryPasswordDirectGuards.test.ts` checks unauthenticated requests stop before account reads, empty and over-limit input cause no write, valid whitespace-padded input is stored trimmed, and forced-password-rotation accounts are denied.

## P2 — Task attachment responses used an unchecked upload cast (fixed, 2026-10-24)

- Evidence: `src/pages/app/Tasks.tsx` asserted the upload response had `{ storageId: string }` without runtime validation; malformed or empty JSON could be passed into the completion-photo mutation. Related cabinet, expense, and generic upload flows had their own response checks.
- Risk: an invalid response could leave an uploaded blob or intent without an attached photo and surface an unhelpful downstream Convex validation error.
- Fix: added `src/lib/storage-upload.ts` to validate unknown responses once and use it in Tasks, CabinetDetail, Expenses, and Uploads. Empty and whitespace-only IDs are rejected. Existing tenant-bound upload-intent checks remain authoritative.
- Tests: `src/lib/storage-upload.test.ts` covers valid, malformed, empty, and whitespace-only responses; focused storage intent tests cover ownership and abandonment behavior.
- Remaining: upload IDs are now minted by the authenticated HTTP action rather than accepted from a native upload URL. Hosted action/auth/CORS behavior and platform-interruption cleanup remain deployment-level follow-up.

## P2 — Settings UI hid Convex response contract changes with casts (fixed, 2026-10-24)

- Evidence: `src/pages/app/Settings.tsx` asserted hand-maintained `Settings` and `ZoneStaffQuery` shapes over generated Convex results.
- Risk: changes to redacted settings fields or zone-staff projections could silently diverge from the UI assumptions and conceal newly exposed or missing fields.
- Fix: derive both result shapes from `FunctionReturnType`; explicitly narrow the customer-redacted settings response before treating it as editable administrative settings. No backend policy or persisted value changed.
- Verification: root TypeScript project check passed and targeted ESLint reported no errors.
- Follow-up fix: Settings now renders a form subtree keyed by the settings record ID and initializes controlled fields from that record. A tenant settings identity change remounts the editor with the new tenant's values instead of synchronously clearing/repopulating old state in effects. Removed the effect-driven reset and associated unused state setter.
- Verification: typecheck, full test suite, production build, targeted ESLint, and diff check passed after the form state change. No browser interaction test currently covers switching tenants while Settings is open.
- Confirmed adjacent UI defect: successful OpenAI credential save/clear did not update the saved-key indicator in the mounted form. The success path now clears the entered key and updates the masked/saved state only after the settings mutation succeeds; failed saves preserve the entered value and current indicator.

## P1 — DataTable search and filters were scoped to loaded rows (partially fixed, 2026-10-24)

- Evidence: `DataTable.tsx` filtered its `rows` prop in the browser; directory pages feed rows from cursor queries. A code such as `CL-000101` could show no result until users manually advanced through unrelated pages.
- Fix: added debounced tenant-scoped search parameters to Clients, Cabinets, Network asset tables, Users, Tasks, Bills, Collections, and Expenses. Identifier queries use tenant/key indexes where available; text queries use Convex search indexes. Added tests for beyond-first-page matches and cross-tenant exclusion. Collections status/collector filters are now passed to indexed payment query paths, and collector choices come from same-tenant role indexes.
- Follow-up: first-page loading states previously unmounted searchable DataTables after every debounced query change, clearing the search box and causing a visible bounce. Those pages now retain the DataTable and show an in-grid loading message. Client status and cabinet kind/status selectors also run before pagination through tenant-scoped indexes.
- Follow-up (2026-10-24): Bills and Collections now resolve first/family-name terms through tenant-scoped search indexes, in addition to exact code and normalized phone. Related bills/payments are then paginated by client. Ambiguous or over-limit names fail closed; the empty state instructs users to refine or use a unique identifier. DataTable keeps its page height with inert placeholder rows during first-page refreshes.
- Search threshold follow-up (2026-10-24): remote-search tables previously applied one-character input locally to only the loaded cursor page even though their endpoints require two characters, creating partial and misleading results. They now suppress incomplete terms, keep the loaded page unfiltered, and show the two-character requirement; local-only tables retain local search.
- Search refresh bounce follow-up (2026-10-24): the shared table previously expanded to a full page of skeleton rows whenever a remote search returned a partial result and a new query started, shifting the page while the user typed. It now retains the prior visible row count during refresh; short terms can filter the loaded page, while full remote terms remain unfiltered until the server response arrives. Searchable popovers also use a bounded list height to reduce repositioning as results change. Browser verification remains outstanding.
- Search callback follow-up (2026-10-24): remote search is now forwarded directly from the input event, avoiding a post-render effect before page-level debounce begins. The focused Playwright check could not reach the Cabinets screen because the local authenticated Convex app was unavailable, so input-focus and scroll behavior are not visually confirmed. Client Directory surname search is fixed in code using a second tenant/status-scoped full-text cursor feed over `family`; local regression coverage confirms surname matches and tenant exclusion. Search bounce and combined-feed page behavior still need authenticated browser verification.
- Network search follow-up (2026-10-24): cable/switch directory endpoints accepted only code-prefix terms, but invalid free-text fell through to the unfiltered first page. Invalid nonempty code terms now return an empty terminal page; regression tests cover both asset feeds.
- Users directory follow-up (2026-10-24): the grid now uses direct server cursor queries with a cursor stack for Previous/Next, retaining one bounded page instead of every visited user row. Cursor history resets on tenant/search/role/page-size changes. Phone prefixes of two or more digits now use the tenant-scoped phone index rather than falling through to name search. The password-status filter remains explicitly page-local.
- Client directory search follow-up (2026-10-24): phone prefixes of two or more digits now use the tenant-scoped client phone index. Previously shorter numeric input fell through to name search, so phone searches appeared empty until the user entered at least five digits. Regression coverage excludes a foreign-tenant phone match. Zone/cabinet filters and visited-page accumulation remain open for this grid.
- Exact network-filter search follow-up (2026-10-25): when a user enters an exact client code or phone while a zone/cabinet selector is active, the page now resolves that one tenant-owned client and checks its bounded cable/switch/cabinet metadata before displaying it. This removes the need to page through unrelated client rows for a known identifier. General zone/cabinet filter pagination remains page-local and needs a reverse relationship query or maintained index; this does not close that part of the finding.
- Cabinet list memory follow-up (2026-10-24): the list no longer retains every visited page; direct cursor queries keep only the active page while existing kind/status/code/name filters stay server-side. Connections topology still accumulates pages by design to resolve graph edges and needs a bounded graph-query design before changing its UX.
- Network directory follow-up (2026-10-24): cable and switch tables now fetch only the active bounded page. TV cable status and switch type/billing/status filters are applied with tenant-leading indexes before pagination; free-text code searches combine with those filters. The old lower-level “loaded” summaries were removed because they described accumulated pages. New filter indexes need rollout and high-volume query-budget verification.
- Layout follow-up (2026-10-24): the shared mobile breakpoint hook previously initialized as desktop and flipped after mount on narrow viewports, causing a responsive sidebar/layout shift. It now initializes from `matchMedia` and only updates on media-query change events. Typecheck and build pass; device/browser viewport verification remains outstanding.
- Remaining: client zone/cabinet, task status/priority/assignee/due date, expense payment status and all-years month, user password state, Bills' derived status/type/overdue filters, and Collections' zone filter remain page-local. Other `usePaginatedQuery` grids still accumulate visited pages in memory. Exact filtered result counts are not universally maintained. Direct cursor-stack Prev/Next remains required for the other large grids in a 100k-customer tenant.
- Directory count follow-up (2026-10-25): Clients, Cabinets, and TV Cables & Switches previously showed tenant-wide aggregate totals while text or selector filters were active, even though those values did not describe the visible result set. They now show aggregate totals only when their respective search and filters are all clear. Exact filtered counts remain unavailable until matching backend count paths exist.
- Task, bill, and collection scope follow-up (2026-10-25): Tasks and Bills also displayed unfiltered count aggregates with local search/select filters. Collections had a more serious scope mismatch: a server-side search/status/collector filter left the `narrowed` check false when all returned rows were visible, so the page could show tenant-wide financial totals beside a filtered payment page. Counts are now hidden whenever the corresponding grid has any active search/filter; Collections treats query arguments as narrowed so its existing filtered/loaded-row totals and bulk scope are used. Filtered collection totals remain explicitly limited to loaded matching rows while more pages exist.
- Bills-specific constraint confirmed during follow-up: its visible status selector uses derived states (`overdue`, `payment_pending`, `partially_paid`, etc.) while the indexed backend filter accepts persisted states (`open`, `partial`, `paid`, `void`). These mappings are not one-to-one; passing a UI status directly would hide valid bills. Type/overdue/due filters also depend on enriched bill/payment fields. Preserve current behavior until query semantics and matching counts are designed together; cursor-page refactoring must not page before applying these filters.

## P1 — AI meter worker schedule was defined outside Convex's cron module (fixed in source; deployment pending, 2026-10-24)

- Evidence: the only `cronJobs()` registration was a default export from `src/convex/aiReading.ts`; the repository had no `src/convex/crons.ts`. Convex's documented convention loads recurring schedules from `crons.ts`. The authenticated dev `jobLogs:jobStatus` query showed the AI worker heartbeat as stale, with its newest log dated 2026-10-13 despite a one-minute cadence.
- Risk: queued meter photos may not be processed automatically, delaying human review and downstream readings/billing. Manual processing remains tenant-scoped, and no proposal bypasses human approval.
- Fix: moved the existing one-minute AI worker schedule into the dedicated `src/convex/crons.ts` module without changing its cadence, queue scope, or approval behavior. Added a registration regression test. No deploy or worker invocation was performed; deployment could start pending AI provider work and must be monitored in dev before production rollout.
- Remaining: deploy and inspect the Convex schedules page and Cron Jobs heartbeat on a disposable/dev workspace. Verify provider cost/configuration and queue recovery. WhatsApp stale-message recovery is now registered in source; delivery remains at-least-once if a provider accepts a request but its response is lost. No deployment or real message dispatch was performed.

## P2 — Tenant switching retained page-local state across workspaces (fixed in code, 2026-10-24)

- Evidence: `WorkspaceSwitcher` changes the platform administrator's tenant context while `AppShell` preserves the same routed page subtree. Cursor pages, row selections, dialogs, and form state can therefore remain mounted across a context switch even though Convex re-runs tenant-scoped queries.
- Risk: stale IDs and filters could appear in the new workspace or be submitted accidentally. Backend ownership checks reject foreign mutation targets, so this was a UI-state isolation gap rather than a server authorization bypass.
- Fix: key the routed page subtree by the authenticated active tenant ID; switching workspace remounts tenant-local page state. Tenantless platform overview has a separate key.
- Tests: `tenant-scope-key.test.ts` covers tenant changes and platform-overview separation. Browser interaction verification remains outstanding.

## P2 — AI Analyst stale-run mutation lacked direct permission coverage (covered, 2026-10-24)

- Evidence: `analyst.reapStaleRuns` is a public mutation that changes `analystRuns` status/error fields. It already checks authentication, admin role, active tenant, and tenant-indexed scope, but the authorization matrix recorded no direct permission test.
- Risk: a future change could widen access to run lifecycle state or allow one tenant's admin to alter another tenant's runs without a regression failing.
- Change: added Convex-runtime tests for unauthenticated, office-operator, and collector denial; tenant-admin isolation; fresh/completed run preservation; tenantless platform-admin no-op; and platform-admin operation under its stored tenant context. No handler policy was changed.
- Verification: `analystReaperAuthorization.test.ts` passes; full suite and repository checks are recorded in the change history.
- Remaining: deployed Convex OCC and concurrent reaper/action completion behavior remain unverified.

## P2 — DataTable bulk selection cleared after render (fixed in code, 2026-10-24)

- Evidence: `src/components/DataTable.tsx` previously cleared selected row IDs in an effect after `selectionResetKey` changed. A parent could complete a bulk operation and render with the new key while the old selection remained observable until the effect ran.
- Risk: a fast follow-up action could reuse stale row IDs after the parent had signaled that the prior selection was invalidated.
- Fix: selection state now carries its reset key. A key mismatch resolves to an empty selection during render; updates start from that effective selection. This also removes the effect-driven synchronous state update.
- Tests: `data-table-pagination.test.ts` covers reset-key invalidation and current-key updates. Focused tests (16 tests), typecheck, and touched-file ESLint passed; full-suite verification is recorded in the current change history.
- Remaining: no browser interaction test exists for selection-reset timing; backend bulk mutations continue to independently validate target IDs and tenant scope.

## P1 — Tenant onboarding could hide partial Auth/Convex success (partially mitigated, 2026-10-23)

- Evidence: `users.createTenant` creates the tenant, then creates its Auth administrator, then ensures settings and switches platform context in separate operations. A failure after the first write previously surfaced as a generic action error; the Tenants dialog stayed open and a retry could hit a duplicate-name/phone error without explaining that records might already exist. A blank administrator name was also accepted by direct calls.
- Risk: operators could mistake an incomplete or uncertain result for a full rollback and retry account provisioning blindly. Provider timeouts cannot prove whether Auth created the account.
- Fix: the action now rejects blank tenant/admin names before writes and trims both. It returns an explicit incomplete result with workspace ID and stage after uncertain Auth creation or failed post-account setup. The UI closes the form and tells the operator to inspect before retrying; it does not delete possibly referenced tenant/account records.
- Tests: `usersPasswordAuthorization.test.ts` covers blank-name no-write validation, trimmed names, uncertain Auth outcome, and settings failure after account creation. No real tenant/account was created.
- Remaining: there is no durable provisioning state or in-product resume/repair flow; hosted Auth partial-failure semantics remain unverified. The outcome is operator-visible, not automatically recoverable.

## P2 — User-provisioning action boundaries lacked direct regression tests (covered, 2026-10-23)

- Evidence: `users.createUser` already checks administrator roles, blocks direct tenant/platform-admin assignment, ignores a caller-supplied tenant for tenant-admin callers, and verifies the chosen tenant is active before invoking Convex Auth. Existing tests did not directly exercise this action's authorization branches.
- Risk: future refactors could introduce role escalation or cross-tenant account provisioning without a failing test.
- Change: added action-handler regressions for limited-role denial, privileged-role denial, tenant-admin foreign-tenant argument resistance, platform-admin explicit tenant targeting, and deletion-locked tenant denial before account creation.
- Verification: `usersPasswordAuthorization.test.ts` passed (1 file/19 tests); the new cases use the actual action handler and assert Auth is not called on denial.
- Remaining: Auth-provider partial failure and hosted action/runtime behavior are still unverified.

## P2 — Mobile route policy default exposed a tab to unknown roles (hardened in code, 2026-10-23)

- Evidence: the authenticated app layout rejected platform-admin and unrecognized roles before rendering, but the shared `tabsForRole` fallback still returned the Tasks tab. `isRouteAllowed` therefore treated Tasks as allowed if another caller reached the helper without the layout's earlier role check.
- Risk: no currently identified route bypass, because the layout's `mobileAllowed` guard runs first and backend handlers independently authorize data. The fallback was inconsistent with the documented fail-closed route policy and could become a bypass if reused.
- Fix: unrecognized and platform-admin roles now receive no tabs. Added a role/screen matrix regression covering each registered route and direct-route decision.
- Tests: `mobile-roles.test.ts` passes (1 file/8 tests); mobile TypeScript and targeted ESLint pass. Backend authorization remains independently enforced and covered by the Convex tests listed in `authorization-matrix.md`.
- Remaining: this is route-visibility hardening, not proof of end-to-end mobile security; the full backend handler matrix and device-level authentication/session tests remain incomplete.

## P1 — AI Analyst work could continue after tenant deletion began (fixed in code, 2026-10-23)

- Evidence: `analyst.ask` checked tenant availability before starting, but internal paginated reads and repeated provider calls did not recheck the tenant lifecycle lock. Late heartbeat/status writes could also persist after deletion started.
- Risk: an in-flight analysis could continue reading tenant data or send subsequent data to an AI provider after tenant deletion had locked the workspace.
- Fix: internal read paths and run creation now reject archived/deleting tenants; provider calls recheck the lifecycle lock before each request; heartbeat and status persistence stop after archive/deletion.
- Tests: `analystSnapshotRuntime.test.ts` covers locked internal reads, new-run denial, and skipped late writes. Focused Analyst tests and typecheck passed; full verification is recorded in `test-coverage.md`.
- Remaining: an already-sent provider request cannot be cancelled. Hosted Convex/action concurrency and provider behavior remain unverified.

## P1 — Shared tenant guards accepted orphaned tenant IDs (fixed in code)

- Evidence: `requireTenantId` and `assertTenantActive` checked archive/deletion state only when `db.get(tenantId)` returned a row, but continued when an authenticated user or platform-admin override referenced a missing tenant.
- Risk: stale or corrupt account context could reach tenant-scoped handlers with an orphan ID; mutations could create new records that had no workspace owner.
- Fix: both shared guards now reject a missing referenced workspace. A tenantless platform admin still receives the existing platform-overview scope.
- Tests: `roles.test.ts` verifies missing assigned workspaces, missing explicit platform overrides, active-tenant admin checks, and preserved tenantless platform-admin scope. Focused tests, typecheck and changed-file lint passed; complete verification after this shared guard change is recorded in `test-coverage.md`.
- Remaining: existing orphaned user references require a read-only data audit and an approved repair policy; no records were changed.

## P1 — AI provider responses were trusted as `any` (fixed in code, 2026-10-23)

- Evidence: Gemini and OpenAI provider responses were parsed directly into `any`, and tool-call names/arguments were forwarded with loose property access. These values feed AI Analyst tool dispatch and meter-photo proposal workflows.
- Risk: malformed provider payloads could crash the action or pass non-object arguments into downstream tool validation; type changes in provider output were invisible to TypeScript.
- Fix: provider JSON is now treated as `unknown`; candidate, message, function, and argument shapes are narrowed before use. Only object-shaped arguments are forwarded; malformed names/IDs become empty values for downstream rejection. Error payload parsing is also validated, and provider dispatch avoids unused destructuring.
- Tests: `ai-providers.test.ts` passed (1 file/26 tests), including malformed Gemini candidates, malformed OpenAI tool calls/array arguments, null payloads, and existing request/retry behavior. Typecheck and changed-file ESLint passed.
- Remaining: provider behavior, retention, and adversarial prompt-injection testing against disposable external providers remain unverified; no API call was sent.

## P2 — Temporary-password CLI action used untyped context and ID casts (fixed in code, 2026-10-23)

- Evidence: `adminSetTempPassword.set` is internal-only but typed its action context as `any`, called untyped references, and cast the resolved user ID before invoking the internal password-change flag mutation.
- Risk: credential maintenance behavior was not checked against Convex's generated action/reference/ID types, and invalid changes had no focused regression coverage.
- Fix: typed the action context and internal references, removed the user-ID cast, and retained the action's internal-only boundary and existing password-rotation flow.
- Tests: `adminSetTempPassword.test.ts` covers weak password rejection before side effects, successful credential update/rotation flagging, and missing-user refusal (1 file/3 tests). Typecheck and changed-file ESLint passed.
- Remaining: no actual credential change was performed; operational CLI access and secret handling remain deployment procedures outside this local test.

## P2 — Status-triggered task prompt used unsafe IDs and effect-driven form resets (fixed in code, 2026-10-23)

- Evidence: `StatusTaskPrompt` asserted query results as hand-written arrays, cast tenant/template/user IDs with `any`, and reset form state in effects. Cabinet Detail also supplied an empty string when the caller had no active tenant, which could reach a generated tenant-ID query.
- Risk: backend contract changes were hidden from TypeScript, malformed IDs could be passed from UI state, and reactive open/close changes could cause redundant renders or stale prompt values.
- Fix: query values now use inferred generated return types; template/tenant/user IDs stay branded, selected staff IDs are resolved from the typed directory, and the zone query is skipped when no tenant is present. A keyed form instance initializes fresh state on each prompt context instead of resetting via effects.
- Tests: task authorization, completion-photo, and pure status-task suites passed (3 files/47 tests); root typecheck and changed-file ESLint passed. Browser E2E was not run because its fixture writes to the configured Convex development workspace.
- Remaining: cross-page visual behavior of the prompt and active-tenant flows requires a disposable authenticated browser fixture.

## P1 — Tenant deletion queries bypassed generated Convex types (fixed in code, 2026-10-23)

- Evidence: `tenantAdmin.stats` and `deleteTenantChunkInternal` used a dynamic table/index loop through `ctx.db as any`, with additional `any` callbacks for user and Auth-child indexes. The deletion table registry is security-sensitive: each entry determines which tenant data and stored files can be erased.
- Risk: misspelled table/index names or schema changes could silently escape compiler checks in an irreversible workflow; dynamic storage-field indexing also obscured which uploaded objects may be released.
- Fix: replaced the untyped DB escape hatch with an exhaustive table-specific query switch using generated Convex query/index/document/ID types. Tenant deletion and stats retain the same table list, indexed tenant scopes, page limits, and cross-reference-safe storage deletion.
- Tests: `tenantDeletion.test.ts`, `tenantDeletionAction.test.ts`, `tenantStatsBounds.test.ts`, and `platformPurge.test.ts` passed (4 files/14 tests); root typecheck passed and `tenantAdmin.ts` is lint-clean.
- Remaining: this is compile-time and local-handler verification only; no destructive deletion or hosted Convex transaction was run.

## P2 — Demo seeding collected unbounded zone assignments (fixed in code, 2026-10-23)

- Evidence: `demoData.assignZoneStaffInternal` used an indexed tenant/zone `.collect()` to detect duplicate seed assignments. The Settings staffing workflow already caps the tenant's assignment directory at 1,000.
- Risk: an unusually large or malformed assignment set could make demo seeding exceed the Convex read budget; duplicate detection also lacked the same explicit bound as the user-facing workflow.
- Fix: the internal seeder now reads at most 1,001 indexed rows, fails closed above 1,000, and preserves the existing idempotent duplicate check under the cap.
- Tests: `demoDataZoneAssignmentsBounds.test.ts` verifies the bounded read, overflow refusal before insert, and duplicate idempotence.
- Remaining: `tenants.listInternal` has no in-repository callsites. It now fails closed above 500 rows; any future internal consumer that needs a larger directory must use a paginated workflow.

## P2 — Internal platform counts scanned whole tables (fixed in code, 2026-10-23)

- Evidence: `platform.countTableInternal` and `platform.statsInternal` used `.collect()` for purge leftovers and demo seeder counts. These are internal-only, but can still exceed Convex read limits as the database grows.
- Risk: a large table could cause purge completion reporting or demo seeding diagnostics to fail after otherwise successful work.
- Fix: leftover detection now probes one row; demo statistics read at most 501 rows and report a capped count plus completeness flag. Both handlers validate the requested table against the purge allowlist.
- Tests: `platformCountsBounds.test.ts` checks the one-row probe, capped/incomplete statistics, exact counts under the cap, and rejection of non-allowlisted table names.
- Remaining: these internal diagnostics are not authoritative lifetime counts. The demo seeder consumes a changed internal result shape; hosted read-budget behavior was not exercised.

## P2 — Expense category reads and template mutations were unbounded (fixed in code, 2026-10-23)

- Evidence: `expenses.listCategories`, `ensureTemplate`, and `restoreTemplate` collected every tenant category. These paths are called on page load or by category-management actions, and the application does not impose a category count ceiling.
- Risk: a large or corrupted tenant category directory could exceed Convex query/transaction limits and make the Expenses page or default-category recovery unavailable.
- Fix: these paths share an indexed tenant reader capped at 500 categories plus one overflow probe. They fail closed above the limit; template restore checks the limit before changing its settings flags or category rows. No category is silently omitted or renamed.
- Tests: `expensesCategoryBounds.test.ts` verifies exactly 500 rows remain available, 501 rows fail closed, and seeding/restoration perform no writes on overflow.
- Remaining: category management above 500 rows needs a paginated product workflow. No tenant category data was changed; hosted read-budget behavior remains unverified.

## P1 — WhatsApp template reads bypassed role policy and template scans were unbounded (fixed in code, 2026-10-23)

- Evidence: `whatsapp.listTemplates` excluded only customer role while `createTemplate`, `updateTemplate`, and `removeTemplate` required `canManageClients`; field operators and collectors could call the public query directly. The list and duplicate-name writes also used unbounded tenant-wide `.collect()` reads.
- Risk: field staff/collectors could read internal tenant message wording, and growing template history could exceed Convex limits during ordinary page reads or edits.
- Fix: the list endpoint now enforces the existing client-manager role gate. Its directory is capped at 500 plus an overflow probe; name collision checks use a new `(tenantId, name)` index and read at most two rows. Business permission and duplicate-name behavior are preserved.
- Tests: `whatsappTemplatesBounds.test.ts` verifies field/collector/customer denial, complete 500-row listing, overflow refusal, and indexed duplicate checks before writes.
- Remaining: additive index deployment must complete before deploying the updated mutations. Hosted authorization, index readiness, and service-level query budgets remain unverified.

## P2 — Tenant deletion finalization collected every platform context (fixed, 2026-10-23)

- Evidence: after all tenant-owned rows had been removed, `finalizeTenantDeleteInternal` collected every user with an active platform-admin context for the tenant and patched them in one mutation.
- Risk: the final transaction's reads and writes grew with the platform-admin directory, so an unusually large context set could strand an otherwise completed resumable tenant deletion.
- Fix: finalization now uses the `(tenantId, role)` index, probes at most 101 platform contexts, clears at most 100 per transaction, and retains the tenant row until a later invocation proves the context page is complete. The public deletion action reports incomplete so the existing resume workflow can continue safely.
- Tests: `tenantDeletion.test.ts` verifies 120 contexts drain over two bounded mutations before the tenant is deleted; `tenantDeletionAction.test.ts` verifies an incomplete finalization is reported as resumable.
- Remaining: no deletion was executed; hosted Convex transaction/OCC and recovery behavior remain unverified.

## P1 — Platform password reset could race tenant deletion (fixed, 2026-10-23)

- Evidence: `users.resetPassword` checked the caller's active tenant for tenant admins, but a platform admin could reset a target account without checking that target account's tenant lifecycle. `tenantAdmin.deleteTenant` removes tenant credentials in resumable chunks after setting `deletionStartedAt`.
- Risk: password credentials could be changed while the same tenant's auth records were being purged, leaving the reset action and deletion workflow with conflicting outcomes.
- Fix: platform-admin reset now verifies the target workspace exists and has not entered irreversible deletion before modifying Auth credentials. Archived workspaces remain eligible to preserve existing platform administration behavior.
- Tests: `usersPasswordAuthorization.test.ts` verifies locked-workspace reset fails before Auth mutation and archived-workspace reset remains allowed.
- Remaining: external Auth calls and tenant deletion cannot share one Convex transaction; hosted race/recovery behavior needs disposable-deployment testing.

## P1 — Tenant deletion used unbounded auth-child scans (fixed, 2026-10-23)

- Evidence: `tenantAdmin.deleteTenantChunkInternal` bounded tenant table rows and users per chunk but used `.collect()` for each selected user's auth sessions, refresh tokens, auth accounts, and verification codes.
- Risk: a user with a large session/token or verification-code history could exceed Convex transaction read/write limits and repeatedly prevent a resumable tenant deletion from completing.
- Fix: cleanup now reads at most one session or auth account per user and at most 26 child rows per query, deletes up to 25 children per chunk, and retains the session/account/user until the next chunk confirms its children are drained. This preserves deletion order and progress while bounding work.
- Tests: `tenantDeletion.test.ts` verifies 30 refresh tokens and 30 verification codes drain over repeated chunks, with parent rows retained until completion. The existing tenant-action and purge suites remain relevant.
- Remaining: no tenant was deleted. Convex-hosted transaction limits, action-duration headroom, and interrupted-action recovery remain unverified.

## P1 — Entity history endpoint bypassed client and network role scopes (fixed, 2026-10-23)

- Evidence: `events.forEntity` rejected customer accounts but accepted arbitrary entity strings from every other authenticated role. The UI calls it only for client, cabinet, switch, and TV cable timelines; Client Detail routes are limited to tenant/platform admins and office operators, while network/cabinet histories also serve field operators. The resolver also enriched event actors without checking that a possibly stale/corrupt actor still belonged to the event tenant.
- Risk: field staff or collectors could directly request same-tenant client histories, and any non-customer role could probe bill/payment event summaries by supplying those entity names. Corrupt actor references could disclose a foreign user's name/phone in an otherwise tenant-local timeline.
- Fix: constrained the argument validator to the four timeline entities actually used; client histories use `canManageClients`, physical network histories use `canViewNetwork`, and supported switch/cable IDs now receive the same tenant ownership validation as cabinets/clients. Actor labels are redacted unless the actor remains in the timeline tenant. UI entity props now derive from the generated Convex argument type.
- Tests: `eventsAuthorization.test.ts` checks field/collector denial for client history, field access to routed physical history, collector denial, foreign/nonexistent resources, and cross-tenant actor redaction. Existing history index tests now seed a valid local target and verify tenant-first event filtering.
- Remaining: the broad authorization matrix is still partial; retention/legal policy for administrator event deletion remains unresolved and unchanged.

## P2 — Bulk auto-rejection of collections on missing/void bills lacked an audit event (fixed, 2026-10-23)

- Evidence: `payments.doApproveMany` already changed these pending rows to `rejected`, but continued before writing the `payment.rejected` event used by its other rejection paths.
- Risk: staff could see a rejected collection without the corresponding audit trail explaining that bulk approval rejected it because its bill was missing or void.
- Fix: retain the existing rejection transition and add the same tenant/payment/client-attributed audit event for this branch.
- Tests: `paymentsFinancial.test.ts` verifies both missing and void bill cases change the payment to rejected and create the audit event.
- Remaining: tests validate local handler behavior; deployed Convex transaction/OCC behavior remains outside this check.

## P1 — Reading queries allowed collector access outside routed roles; direct recording accepted fixed switches (fixed, 2026-10-23)

- Evidence: `readings.listByPeriod`, `listByPeriodPage`, switch history, picker, and worksheet reads checked tenant/customer scope but did not match the staff roles on their routes. In particular, `readings.worksheet` returned tenant-wide consumption reading context to collectors through a direct Convex call. `readings.record` checked that a switch was active but did not require consumption billing mode; its UI picker hid fixed switches, but the public mutation did not.
- Risk: a collector could read meter values/client/switch context unavailable through the web Readings/worksheet routes, and a caller could create a meaningless meter reading on an active fixed-billing switch. `record` also accepted malformed periods until lower-level chain validation rejected them.
- Fix: added shared `canViewReadings` policy matching routed reader roles (tenant/platform admin, office operator, field operator), and applied it to period, picker, switch-history, and worksheet reads. Legacy `listByClient` now follows the client-detail policy while preserving linked-customer self-read. `record` requires an active consumption switch and validates integer year/month bounds before querying/writing; worksheet upsert validates year and month consistently.
- Tests: `readingsAuthorization.test.ts` covers permitted/denied roles, direct foreign switch access, customer linkage, fixed/suspended/foreign switches, and invalid periods with no partial writes. Existing period/import/worksheet/chain tests remain relevant.
- Remaining: Convex service OCC/read budgets and hostile malformed legacy chains require disposable-runtime validation; no hosted reading or bill was modified.

## P1 — Reading correction/removal could rebase another tenant through a corrupt link (fixed, 2026-10-23)

- Evidence: `readings.update` and `readings.remove` authorized the reading's tenant but trusted its stored `switchId` and `clientId` before loading/rebasing the full switch chain. Normal switch reassignment preserves historical readings, so validation must check tenant ownership without requiring the switch's current client to match an older reading.
- Risk: a malformed reading owned by Tenant A but pointing to a Tenant B switch could cause correction or removal to patch the prior/kWh values of Tenant B readings in the same indexed chain.
- Fix: both mutations now validate that the linked switch and client still exist in the reading's tenant before any write; the historical client may differ from the switch's current client after an authorized reassignment. The legacy `listByPeriod` endpoint also now probes row 251 and errors above its 250-row compatibility cap instead of silently returning an incomplete list.
- Tests: `readingsAuthorization.test.ts` verifies corrupt cross-tenant associations make update/removal fail before either the malformed row or foreign reading changes, plus overflow refusal for the legacy list.
- Remaining: deployed Convex transaction/OCC and malformed production-data prevalence are unknown; no records were repaired or changed.

## P1 — User deletion could race tenant deletion after the tenant lock (fixed, 2026-10-23)

- Evidence: `users.deleteUser` checked tenant lifecycle for tenant-admin callers, but a platform admin could target a user in a tenant after `deletionStartedAt` was set. The internal deletion mutation also lacked a deletion-lock check.
- Risk: account/auth records and linked customer state could be changed while the resumable tenant purge was processing the same records, creating avoidable races and partial progress.
- Fix: the public action now rejects a missing or deletion-locked target tenant before account cleanup. The internal mutation independently checks tenant existence and the irreversible deletion lock in the write transaction. Archived tenants remain manageable; no platform-admin permission was broadened or removed.
- Tests: `usersDelete.test.ts` exercises the public action through Convex runtime for successful archive/unlink and cross-tenant denial, and verifies both public and internal paths reject a locked tenant without deleting account or client rows.
- Remaining: bounded account cleanup and tenant-purge interleaving still need hosted Convex runtime/concurrency validation; no live tenant or account was changed.

## P1 — Storage URL readers did not consistently verify upload provenance (fixed for new URL issuance, 2026-10-23)

- Evidence: cabinet, client-reading, AI upload, task, and expense query paths called `ctx.storage.getUrl` directly or checked only part of the upload-intent relationship.
- Risk: a corrupt or mismatched association could receive a download URL without proving that exactly one consumed upload claim matches the record's tenant and file purpose.
- Fix: all application download URL readers now call `getVerifiedStorageUrl`, which requires one unique consumed intent with matching tenant and upload kind before asking Convex for a URL. Unverifiable historical files remain stored and are withheld from new URL responses.
- Tests: `storageUrlAccess.test.ts` covers valid claims and missing, foreign-tenant, wrong-purpose, pending, and duplicate claims; existing client, expense, cabinet, task, and AI tests exercise their readers.
- Remaining: Convex `storage.getUrl()` URLs are bearer capabilities after issuance and cannot be revoked through this check; authenticated file delivery is required if revocation is a product requirement. See [Convex File Storage security](https://docs.convex.dev/file-storage/overview). No legacy file provenance repair was performed.

## P2 — Completed uploads could be orphaned when attachment failed (cleanup intentionally disabled pending ownership proof, 2026-10-23)

- Evidence: web/mobile flows upload bytes first and associate the returned storage ID in a later mutation. When association fails, no endpoint attempted to remove the unreferenced blob; expiry cleanup removes only the pending intent row.
- Risk: abandoned attachments consume storage indefinitely and leave no ownership row for safe tenant/purpose cleanup.
- Historical fix: the endpoint originally attempted owner-requested orphan deletion after time-window and app-reference checks. Follow-up review established that these checks cannot bind a native Convex upload URL to its returned storage ID; see the P1 finding above. The endpoint now revokes only the pending intent.
- Tests: `storageAbandon.test.ts` covers owner-only intent revocation, consumed-intent denial, malformed IDs, and that no storage metadata or blob deletion occurs.
- Remaining: client closure or failed attachment may leave an unreferenced blob. A secure upload binding/callback is required before storage cleanup can safely resume. Direct upload and download URLs remain bearer capabilities; URL issuance verifies consumed claims, but a protected file-serving design is needed if URL revocation is a product requirement.

## P1 — Expense rolling summaries included future or malformed dates (fixed, 2026-10-23)

- Evidence: `expenses.summary` treated any date whose age was less than the window length as current, so negative ages from future dates were included. The ready Aggregate path had a lower bound but no upper date bound. The fallback also skipped malformed in-range dates while returning an available total.
- Risk: Dashboard day/week/month amounts could include expenses dated in the future, and malformed history could produce a plausible but incomplete summary.
- Fix: Both aggregate and fallback windows now stop at the current UTC calendar date. The fallback fails closed if an in-range date is not a valid canonical calendar date. Stored expenses and category lifetime totals are unchanged.
- Tests: `expensesSummaryDateBounds.test.ts` covers current versus future dates and malformed-date unavailability; `expensesAggregateScale.test.ts` confirms the aggregate excludes future rows from rolling totals while preserving them in category lifetime totals.
- Remaining: The application uses UTC calendar-day boundaries for these summaries; any tenant-local accounting timezone policy remains undocumented and was not changed.

## P1 — Bulk collection deletion did not verify bill/client associations (fixed in code, 2026-10-23)

- Evidence: `payments.removeMany` checked the selected payment's tenant and rejected approved rows, but did not confirm the linked bill and client belonged to the same tenant or that their IDs/currency agreed. It also formatted the amount into an audit summary without validating finite safe-integer cents.
- Risk: a malformed same-tenant row could be deleted and logged as a valid collection despite pointing at a foreign/missing bill or client, weakening ledger traceability and tenant relationship integrity.
- Fix: the mutation now preflights every selected row's positive safe-integer amount, bill tenant/client/currency relationship, and client tenant before any delete/event writes. The existing 100-row cap and pending/rejected-only policy remain unchanged.
- Tests: `paymentsRemoveMany.test.ts` now covers foreign client, foreign bill, and non-finite amount failures, asserting the full batch remains untouched.
- Remaining: malformed legacy rows now fail closed and require a reviewed repair path; local tests do not inspect deployed records or service-level concurrency.

## P1 — Collector role could read tenant-wide payment feeds and totals (fixed)

- Evidence: `payments.listWithBill`, `listWithBillPage`, `totalsByCurrency`, and `dashboardActivity` used `canCollect`, which includes collectors. Current consumers are admin Collections/Approvals review screens, the admin mobile dashboard, and the admin-only AI Analyst overview. Collector mobile routes use the zone-scoped bill worklist and `clients.quickSearch`; no collector UI consumes these tenant-wide payment endpoints. The legacy `payments.list` exposes raw rows but already has a `mine` filter.
- Risk: a collector could call the public Convex endpoints directly to inspect other collectors' payment records, client associations, or tenant-wide totals, bypassing the intended collection-only role and zone-scoped workflow.
- Fix: admin payment feeds, totals, and dashboard activity now use `canApprovePayments`. Collectors can still read their own rows through legacy `payments.list`, with the server forcing its `collectedBy` filter regardless of the caller's `mine` argument. Customer linked-client history remains unchanged.
- Tests: `paymentsAuthorization.test.ts` verifies a collector receives only their own legacy rows and is denied from enriched feeds, paginated feeds, totals, and dashboard activity before those records are read.
- Remaining: access behavior is verified in local handler tests; deployed authorization and consumers outside this repository remain unverified.

## P1 — Collector quick search exposed clients outside assigned zones (fixed)

- Evidence: `clients.quickSearch` was available to `canCollect` roles and returned client identity plus per-currency balances tenant-wide. The mobile Collect screen calls it directly; `bills.listCollect` already restricted assigned collectors to their service zones, and `payments.record` enforced that scope only at write time.
- Risk: assigned collectors could search and inspect client identity/balance data outside their operational zones, even though they could not record a payment.
- Fix: extracted the existing bounded collector zone resolver into `collectionScope.ts` and reused it in the worklist and quick search. Assigned collectors now see only candidate clients in assigned zones. Search returns no rows when assignments/topology exceed safe limits. No-zone-assignment tenant-wide behavior remains as documented.
- Tests: `clientsDirectoryRuntime.test.ts` now verifies a North-assigned collector finds a North client but not a South client; existing admin cross-tenant search and collection worklist tests remain relevant.
- Remaining: scope uses the current first-zoned-cabinet semantics and capped tenant topology snapshot; deployed data integrity and query-budget behavior remain unverified.

## P1 — Collection write could bypass assigned collector zones (fixed)

- Evidence: `bills.listCollect` and `collectScope` filtered collectors to their assigned zones, but `payments.record` validated only tenant and bill/client ownership. The mobile worklist and `zoneStaffAssignments` schema define collectors as zone-assigned workers, so a known same-tenant bill ID could bypass the filtered worklist.
- Risk: a collector could record pending financial activity for a customer outside their assigned area, bypassing the intended operational access boundary.
- Fix: `payments.record` now resolves the target client's service zone from bounded, indexed cable/switch and cabinet reads before inserting a payment. Only collector-kind assignments in the active tenant count. Oversized or inconsistent topology fails closed. The existing documented behavior for collectors without collector-zone assignments (tenant-wide scope) is preserved. The worklist now also ignores non-collector assignment kinds.
- Tests: `paymentsFinancial.test.ts` verifies an assigned-zone collection succeeds and an out-of-zone collection fails before payment/event writes; existing collector worklist tests verify zone filtering.
- Remaining: direct handler tests do not verify service-level OCC or deployed query budgets; browser/mobile forgery is covered by the authoritative mutation guard, but no E2E was run.

## P2 — Notification unread count and mark-all action silently stopped at 100 (fixed)

- Evidence: `notifications.unreadCount` inspected only the newest 100 notifications, and `markAllRead` patched that same bounded slice. A read-heavy recent history could hide older unread items; a large unread history could not be fully cleared despite the UI label.
- Fix: added the `(userId, readAt)` index for bounded unread detection and cursor-paginated mark-all mutations capped at 100 writes each. The bell now continues through all pages, shows the action when any unread item exists, and disables duplicate clicks while processing. Existing ownership checks and stored notification records are preserved.
- Tests: `notificationsRuntime.test.ts` uses schema-aware Convex tests to verify 235-record traversal, capped unread counts including old unread entries, and foreign-user update denial.
- Remaining: the additive index requires normal deployment rollout; browser behavior during simultaneous incoming notifications is not E2E-tested.

## P1 — Legacy Settings audit feed could disclose a foreign actor identity (fixed)

- Evidence: `events.settingsChanges` scopes event rows to the active tenant, but previously projected the linked `actorId` name/phone without checking that the actor belonged to that tenant. The paginated endpoint already performed this relationship check.
- Risk: a stale or corrupt cross-tenant event reference could expose a different tenant user's identity through the Settings history feed.
- Fix: the bounded legacy projection now returns an actor label only when the referenced user is still in the event tenant; event summary and timestamp remain available.
- Test: `settingsAuthorization.test.ts` exercises a tenant-A price event linked to a tenant-B actor and verifies the label is redacted.
- Remaining: no deployed legacy-event integrity audit was run; other event entity links still require a broader relationship-integrity sweep.

## P2 — Admin account creation and password resets lacked audit events (fixed with explicit partial-failure reporting)

- Evidence: `users.createUser` and `users.resetPassword` changed credentials through Convex Auth actions but did not record a corresponding user-history event.
- Risk: operators could not determine who created an account or reset a password, weakening incident investigation and account-change accountability.
- Fix: successful actions request a separate internal mutation that revalidates the current actor role, password readiness, tenant ownership, target role, and tenant existence before writing a generic `user.created` or `user.password_reset` event. Events contain no name, phone, password, or credential value. Because Auth and event persistence are separate transactions, an audit-write failure returns success with `auditRecorded: false`; the UI warns against retrying an already-completed credential operation.
- Tests: `usersAdminAccountAudit.test.ts` verifies successful secret-free events and tenant/role denial; `usersArchiveAccess.test.ts` and `usersPasswordAuthorization.test.ts` cover action sequencing and audit failure reporting.
- Remaining: a tenantless platform-admin account has no tenant-scoped event target and receives an explicit audit warning if its password is reset. Auth-provider partial outcomes and hosted audit-write failure behavior remain unverified.

## P1 — Client portal onboarding could leave duplicate-prone partial records (fixed with explicit recovery UX)

- Evidence: the Clients page inserted a customer record before validating portal-only phone/password fields, then created an auth account and linked it in later transactions. A validation/provider/link failure was shown as a generic client-create failure, although the client or portal account could already exist.
- Risk: operators could retry and create duplicate client/account rows or mistake an unlinked account for a failed operation.
- Fix: portal-only fields are validated before client insertion. If auth creation/linking fails after the client row commits, the page now closes/resets the form and warns the operator to inspect Users and the client link before retrying. It does not attempt unsafe automatic compensation when the auth action outcome is uncertain.
- Verification: typecheck, targeted lint, and full suite cover the surrounding auth lifecycle; no browser E2E currently exercises the provider partial-failure UI path.

## P1 — WhatsApp retry and live dispatch could send the same queued message concurrently (mitigated; provider outcome ambiguity remains)

- Evidence: the retry sweep and original send action both read `messageLog.status === "pending"` before calling the external provider, with no atomic ownership transition. A sufficiently long bulk run could therefore be picked up by the retry sweep while its original send was still active.
- Risk: a customer could receive duplicate payment reminders, and two workers could race to write conflicting outcomes.
- Fix: dispatch now acquires an atomic two-minute lease with a unique claim token before resolving the message or calling the provider. Stale workers cannot read or finalize a row after ownership changes. Provider fetches abort after 30 seconds; failed/finished writes clear the lease.
- Tests: `whatsappDispatchClaims.test.ts` exercises exclusive claims, stale-lease recovery, rejection of stale completion, and terminal rows; existing audience tests continue to verify bounded tenant-scoped queue creation.
- Remaining: delivery is still at-least-once if the provider accepts a request but the action loses the response before recording success; exact-once delivery requires a provider-supported idempotency or reconciliation contract. Additive schema rollout and hosted concurrent/retry verification remain open.

## P2 — AI and WhatsApp setting changes lacked audit events (fixed)

- Evidence: `settings.update` recorded billing-relevant price changes but had no history event for AI provider/model/instruction/key or WhatsApp credential changes.
- Risk: administrators could not trace who changed external processing or outbound messaging configuration. Logging raw values would expose credentials and private prompts.
- Fix: settings writes now emit generic tenant-scoped integration-change events. Event summaries contain no API keys, access tokens, prompt text, phone IDs, or endpoint values.
- Tests: `settingsFinancial.test.ts` verifies both event categories and asserts serialized history excludes supplied sensitive values.

## P2 — Task due dates accepted impossible calendar days (fixed)

- Evidence: `tasks.insertTaskCore` and `tasks.updateDetails` previously checked only the `YYYY-MM-DD` string shape, so values such as `2026-02-31` could be stored and then sorted/compared as if they were real dates.
- Risk: malformed due dates produce confusing overdue state and task ordering.
- Fix: both write paths now use the same Gregorian calendar validation, including leap-year rules, before any write.
- Tests: task authorization suite covers impossible month/day values, a valid leap day, and both create and edit paths.

## P1 — Internal payment seed writer trusted financial associations (fixed, 2026-10-21)

- Evidence: `payments.recordInternal` accepted tenant, bill, client, currency, collector, and amount from its internal caller and inserted a pending payment without checking those values against the canonical bill/client records or pending reservations. Its current callers are internal demo/seed actions, not public endpoints, but stale or incorrect seed data could corrupt payment rollups and bill state.
- Fix: the internal mutation now validates resource existence and bill/client/tenant/currency consistency, same-tenant collector and permitted collection role, open/partial bill state, positive safe-integer cents, all existing bill-payment associations, and remaining due including pending reservations before any insert.
- Tests: `paymentsAggregateScale.test.ts` verifies foreign-client, zero-amount, and over-reservation inputs are rejected without changing payment totals; the focused internal mutation executes through the registered Convex wrapper.
- Remaining: internal-only trust boundary remains; keep this mutation non-public and re-audit all callers if its use expands. Production OCC and mutation transaction limits remain unverified.

## P1 — Internal client linker could transfer an account across tenants (fixed, 2026-10-24)

- Evidence: `clients.linkUserInternal` previously patched a user’s role to `customer` and changed their `tenantId` to the target client’s tenant without validating the original account or whether it was already linked elsewhere. Its current callsites are internal demo/seed actions, but a stale or mistaken ID could rewrite an existing account’s tenant ownership.
- Fix: the mutation now requires an existing same-tenant customer account, rejects an identity already attached to another client, and changes only the target client’s `userId` field. Public linking retains its existing checks.
- Tests: `clientsInternalLinkIntegrity.test.ts` executes the registered internal mutation and verifies valid linking plus no-write denial for foreign-tenant, staff-role, and duplicate-client identities.
- Remaining: internal caller graph is limited to demo paths in the current repository scan; hosted concurrency behavior and any out-of-band internal invocations remain unverified.

## P1 — Internal reading seed writer bypassed meter integrity checks (fixed, 2026-10-21)

- Evidence: `readings.recordInternal` directly inserted caller-supplied tenant, switch, client, recorder, period, and meter values. It did not check that linked rows shared a tenant, that the recorder could enter readings, that values/period were valid, or that the switch-period reading was unique.
- Fix: the internal helper remains limited to initial readings for active consumption switches, but now validates tenant/client/switch links, same-tenant authorized recorder, valid period, safe chronological integer values, and no existing reading for that switch-period. It preserves the explicit initial `prevValue` baseline used by demo seeds.
- Tests: `readingsInternalIntegrity.test.ts` verifies cross-tenant/wrong-client links, customer attribution, invalid periods and values, duplicate prevention, and a successful baseline insert.
- Remaining: this internal-only helper remains limited to demo seed callsites; any future caller must preserve its initial-reading contract. Hosted concurrency behavior is unverified.

## P1 — Settings zone roster read all tenant users (fixed in code, 2026-10-20)

- Evidence: `settings.zoneStaff` collected every user for the tenant and filtered to staff in memory, so a 100k-customer tenant could exceed Convex limits merely opening staffing settings. It also collected every assignment and performed one user lookup per assignment.
- Fix: staff choices now use the existing `(tenantId, role)` index for the five existing staff roles and a 500-per-role fail-closed limit; assignments use the tenant index with a 1,000-row probe and fail visibly rather than returning an incomplete list. No role policy or assignment data changes.
- Test: `settingsAuthorization.test.ts` now includes 1,200 customer accounts and verifies only the staff account is returned. This mock test does not measure hosted Convex read/byte budgets; paging staffing settings above these operational bounds remains needed.

## P2 — Zone roster could disclose a stale cross-tenant assignee identity (fixed in code, 2026-10-21)

- Evidence: `settings.zoneStaff` loaded each `zoneStaffAssignments.userId` and returned the linked user's name/phone without verifying that the user still belonged to the assignment tenant or still had a recognized staff role.
- Risk: a malformed legacy assignment could disclose a foreign user's identity to a tenant administrator and make a corrupt assignment look valid.
- Fix: the roster now fails closed if any assignment points to a missing, foreign-tenant, or non-staff user. It returns no partial roster in that case; normal valid assignments are unchanged.
- Test: `settingsAuthorization.test.ts` creates a stale assignment to a foreign field operator and verifies the query rejects before returning roster data.
- Remaining: runtime response-size/read budgets and remediation UX for corrupt legacy assignments remain unverified; no stored assignment was changed.

## P2 — Zone assignment casing could split one configured zone (fixed in code, 2026-10-23)

- Evidence: `settings.assignZoneStaff` accepted a case-insensitive match against `settings.zones` but persisted the caller-provided casing. Collector authorization and worksheet assignment joins use indexed exact-match zone values, so assigning `north` for configured `North` could produce duplicate logical assignments and leave the assignee unmatched to cabinet zones.
- Fix: assignment now persists the matching configured label. Both assignment and removal search a bounded tenant-indexed assignment set and compare normalized labels, so a legacy casing variant is reused/removed instead of duplicated or missed. Reassigning a legacy row also canonicalizes its label. More than 1,000 tenant assignments fail closed; overlong assignment names are rejected.
- Tests: `settingsAuthorization.test.ts` verifies canonical storage, case-insensitive removal, and normalization of a legacy row without duplicate insertion.
- Remaining: no bulk case-insensitive migration or data repair was run. Existing duplicates with case variants cause edits/removal to fail closed and require an administrator review path.

## P2 — Task demo seeding scanned customer accounts (fixed in code, 2026-10-20)

- Evidence: `seedTasksCore` collected the full tenant users index and searched it in memory to find tenant admin, field operator, collector, and office operator accounts.
- Fix: it now reads at most one matching account for each supported task actor role through `by_tenant_role`; task seed idempotency and the selected roles remain unchanged. A customer-only tenant no longer incorrectly becomes the creator of seeded operational tasks.
- Test: `tasksStaffSeedScale.test.ts` seeds 1,200 customers plus the four task roles and verifies seeded tasks are created without depending on a tenant-wide user scan. This is schema-aware handler coverage, not a hosted benchmark.

## P1 — Zone task lookup and assignment mutation scanned zone membership (fixed in code; index rollout pending)

- Evidence: `tasks.zoneFieldOperator` collected every assignment in a zone before looking for a field operator. The original settings assignment handlers also collected that entire zone to find one user's assignment.
- Fix: default-assignee lookup now probes at most 501 assignments and fails explicitly above 500. Settings writes were subsequently changed to inspect a tenant-indexed maximum of 1,001 rows because exact zone/user indexing cannot find legacy case variants; the 1,000-row supported limit is enforced, and normalized duplicates fail closed. New assignments store configured canonical labels.
- Tests: `tasksStaffSeedScale.test.ts` verifies the over-limit lookup fails; `settingsAuthorization.test.ts` verifies canonicalization, legacy case-variant reuse/removal, and duplicate rows fail without mutation. No live deployment was run.

## P1 — AI Analyst clear-history mutation was unbounded (fixed in code, 2026-10-20)

- Evidence: `analyst.clearHistory` collected and deleted every `analystRuns` row for the tenant in one mutation. A sufficiently large history could exceed Convex read/write/CPU limits and fail without making progress.
- Fix: the admin-only mutation now deletes one tenant-indexed page of at most 100 records and 4 MiB per call, failing the page before writes when Convex reports `SplitRequired`. The UI runs at most 20 pages (2,000 rows) after its existing explicit confirmation and reports that another confirmation is needed if rows remain. Each page reauthenticates and rechecks the active tenant.
- Tests: `analystHistoryClearBounds.test.ts` verifies cursor traversal across 205 rows, preservation of a foreign tenant's row, and office-operator denial without deletion. Convex-test does not establish concurrent-runtime behavior or service read/write accounting.

## P1 — Expense dashboard summaries stopped at history limits (fixed in code; rollout pending, 2026-10-20)

- Evidence: `expenses.summary` previously collected the full tenant ledger, while `bills.expensesByCategory` returned unavailable above 1,500 expense rows. This made the mobile rolling totals unbounded and the Overview category chart unavailable for larger tenants. The category endpoint also lacked the expense-manager role guard.
- Fix: added tenant-namespaced date/currency/category contributions to the configured `paymentTotals` DirectAggregate, updated transactionally by wrapped expense create/update/delete and seed paths. A resumable `backfillExpenseAnalytics` migration independently gates exact rolling day/week/month totals and USD top-category totals. Until readiness, indexed fallbacks are bounded and fail closed; the chart is restricted to expense-manager roles. No expense amount, currency, date-window, or category-ranking policy changed.
- Tests: `expensesAggregateScale.test.ts` seeds 1,501 tenant expenses and a foreign-tenant expense, validates pre-backfill unavailability, exact USD/LBP totals after backfill, and live update/delete deltas. Authorization tests reject field-operator and collector access to category analytics. This validates handler/component behavior, not hosted migration throughput or production contention.
- Rollout risk: verify the added tagged keys, migration retries, source-write coverage, and reconciliation against canonical expense rows on a disposable deployment before relying on results. Never run the backfill against production without approval.

## P1 — Large individual client balances exceeded safe history limits (fixed in code; rollout pending, 2026-10-20)

- Evidence: canonical balance readers and payment/bill balance recomputation scanned each client's indexed bill/payment history with an 8,000-document cap. A long-lived account could therefore become unavailable and later payment approvals or bill changes could fail, despite valid ledger data.
- Fix: extended the tenant-namespaced `paymentTotals` DirectAggregate with tagged per-client/per-currency bill and approved-payment contributions. Bill/payment triggers maintain those values transactionally. New resumable backfills index historical bills/payments, and `validateClientBalanceTotals` requires the period payment validation plus complete client contributions before the rollup is exposed. Balance readers and cached-balance recomputation use the rollup only after the readiness gate; before that they retain the existing bounded exact-history behavior. Per-bill overpayment and currency separation are preserved.
- Tests: `billPeriodAnalyticsScale.test.ts` now creates 251 same-period bills (just above the analytics fallback threshold), a void bill, a prior partial bill/payment, and a foreign-tenant bill. It verifies bounded fallback refusal, exact post-backfill invoice-period totals, and live approval/void/delete deltas. `clientBalanceQuery.test.ts` separately exercises the 8,001-row client-balance fallback; client-balance aggregate consistency remains covered by its focused tests but is not repeated in this integration fixture. The revised test passes in the focused suite; hosted throughput and million-row load remain unverified.
- Rollout risk: the test validates handler/component behavior, not production component/index deployment, migration throughput, trigger coverage for external imports, or transaction contention. Do not run migrations on production without explicit approval and a staged reconciliation plan. AI Analyst remains separately bounded.

## P1 — Bills/Overview period analytics stopped at small history caps (fixed in code; rollout pending, 2026-10-20)

- Evidence: `bills.analytics` read at most 250 tenant bills per month and 1,500 related approved payments across the six-month window. The Overview calls this one-shot query, so a larger tenant saw “unavailable” even when the data was valid. Paging every row in the live dashboard would create unbounded query work and still would not be an appropriate aggregate strategy.
- Fix: added tenant-namespaced tagged Aggregate contributions for non-void bill totals/status counts by invoice period/currency, approved payments by invoice period/currency/method, and approved totals by bill. Existing Collections keys are preserved. Bill/payment write triggers update contributions in the same mutation transaction; all production bill/payment writers and tenant cleanup/purge paths use the trigger wrappers. Three resumable migrations backfill bills, payments, then validate every bill's approved-payment sum against its total. The dashboard switches only after all three report success; until then it retains the previous bounded exact behavior. Currency mismatch and unsafe/over-bill totals remain unavailable, not silently combined.
- Tests: `billPeriodAnalyticsScale.test.ts` seeds 251 active bills in one invoice month, a void bill, a prior-month approved payment, and a foreign tenant bill. It verifies pre-backfill fail-closed behavior, post-backfill exact trend/outcome totals, invoice-period attribution, live payment approval, bill status transition, void, and delete trigger deltas. `convex-test` does not prove production read/write accounting, trigger coverage for direct dashboard/import writes, deployed migration duration, or millions-row throughput.
- Rollout risk: the added contributions reuse the configured `paymentTotals` component with disjoint tagged keys. Do not rely on the rollup until a disposable deployment verifies component compatibility, migration completion/retry, reconciliation, and dashboard results. No migration/deploy was run here. Direct dashboard edits/imports bypass application triggers and require prevention or reconciliation before production use.

## P1 — Client directory materialized the full tenant graph (partially addressed)

- Evidence: `clients.list` collects all tenant clients and `withNetworkMeta` collects tenant TV cables and cabinets. The Clients page used that query even though the table displays a small page at a time; large workspaces can exceed Convex read/payload limits before React renders.
- Fix: added `clients.directoryPage`, using the existing tenant index and a server-clamped 25-row cursor page, with client-scoped bounded cable/switch joins (50 of each per client) and same-tenant cabinet checks. The web Clients screen now loads 25-row cursor pages on demand and reports that local search/network filters cover loaded rows.
- Remaining: `clients.list` and `clients.withMeta` now fail closed above 1,000 clients; their shared network metadata join is capped at 2,000 cables and cabinets. Active Clients UI uses the cursor API. Bills, Collections, Network Map and other former consumer paths have migrated to paginated/bounded endpoints. WhatsApp audiences are now bounded to 200 recipients, with indexed tenant/status selection for all-active sends and exact tenant-validated IDs for filtered sends; campaigns larger than 200 still need a resumable/auditable workflow. Exact dashboard aggregate paths now exist, but full-workspace counts remain unavailable until the client/cabinet backfills complete on the target deployment. Cabinet Detail's picker is indexed and bounded; topology and cabinet assets use 50-row cursors (uploads 20). Mobile quick-search uses bounded name/family/code/phone indexes. This entry does not claim full tenant-scale readiness.
- Authorization follow-up (2026-10-21): `clients.list`, `withMeta`, `directoryPage`, and `balancesForPage` had allowed all recognized staff despite the Clients route and detail APIs being restricted to `canManageClients`. They now require that manager policy. Mobile `quickSearch` remains available to collection roles only and omits address and the currencyless balance; the mobile bill-summary query and web manager bill-detail page use their matching collection/manager policies. Role and response-projection tests cover the change.
- P2 identity isolation follow-up (2026-10-21): several customer portal handlers selected `.first()` from global `clients.by_user` before tenant-checking. A malformed foreign legacy row could therefore hide the valid local client and its bill/payment history. `linkedClientForCustomer` now uses the additive `(tenantId,userId)` index with a two-row bound, selecting exactly one local link and failing closed on duplicates. Handler tests cover client, bill, and payment paths. Additive index rollout and live legacy-data audit remain unverified.
- P1 scale finding (2026-10-18): `readings.importReadings` previously collected the entire tenant switch table to match a bounded spreadsheet. It now uses `switches.by_tenant_code` only for submitted distinct codes and fails a row closed when duplicate legacy codes exist. Runtime regression coverage exercises 1,200 unrelated switches. Remaining: one mutation may still process 2,000 rows and recalculate full history per switch, so transaction budgets for large imports remain unverified.
- P1 scale finding (2026-10-18): `bills.listForPrint` previously collected all payment rows separately for every requested bill (up to 20). It now enforces one shared 8,000-row limit and errors the whole request if the limit would be exceeded, protecting statement totals from partial history. Add a cursor-based print workflow if high-volume receipt batches must be supported; current UI has no special recovery copy for query overflow.
- P1 scale finding (2026-10-18): Client Detail previously subscribed to full-tenant network lists and returned all per-client readings/payments. Mapping now uses `network.clientMappingCandidates` (at most 30 displayed from a 100-row source bound); readings, payments, and bills use tenant/client-indexed 25-row pages; attached cables/switches cap at 500 and fail closed on overflow. Bill summaries are withheld until all pages and per-row payment histories verify, while office settlement retains its established 1,000-bill transaction ceiling. Remaining risks: first-view exact totals require manual pagination, legacy whole-tenant network/cabinet lists, settlement for unusually deep histories, and deployed-scale/index verification.
- P1 reliability finding (2026-10-18): Manual/AI reading writes and removal previously collected the full per-switch chain and could exceed Convex read/write/CPU limits; bill status override also collected an unbounded per-bill payment ledger; cabinet history clearing collected all attached assets/events and could delete a cross-tenant event reached through a corrupt asset link. Added pre-write caps (1,000 chain rows, 1,000 payment rows for override, 200 assets per kind/5,000 events for cabinet history clear), with fail-closed checks and no truncation. Cabinet clearing validates every asset/event tenant before deleting. Runtime tests cover no-write/no-delete overflow behavior. Resumable operations beyond these bounds remain needed.

## P1 — Customer service profile scanned every tenant cabinet (fixed with linked-resource reads)

- Evidence: `clients.myProfile` collected all tenant cabinets and all cables/switches for the linked client to derive service state. The customer only needs cabinets referenced by their active/suspended service rows; a tenant with many cabinets could make each profile load unnecessarily expensive.
- Fix: added `(clientId,status)` indexes and bounded each active/suspended service bucket to 250, then fetches only distinct referenced cabinets. Cross-tenant/corrupt associations and overflow now return an explicit unavailable profile. Mobile Bills reuses the profile's authenticated client ID instead of issuing a second `clients.list` subscription.
- Related integrity fix: the mobile customer bill card and collector quick search previously derived balance/count summaries from an empty fallback when the existing per-client history endpoint returned `available:false`, which could display a false zero. They now show unavailable and suppress payment-context summaries instead.
- Verification: `clientsMyProfileRuntime.test.ts` covers 1,200 unrelated tenant cabinets, exact maintenance cascade, overflow, and corrupt foreign-cabinet links; customer isolation tests were updated. Index deployment and native browser/device UI validation remain unverified.

## P2 — Customer Overview and compatibility network reads could materialize large asset sets (fixed defensively)

- Evidence: web Customer Overview still subscribed to legacy client cable/switch queries that collected every asset for one customer; `network.listTvCables` and `listSwitches` also retained tenant-wide `.collect()` paths for compatibility callers.
- Fix: Customer Overview now consumes the bounded `clients.myProfile` result. That query returns exact total cable/switch counts—including archived assets—only when each indexed status bucket (max 250) and all references validate; otherwise it marks the service profile unavailable. Legacy network list branches now cap tenant/client/cabinet reads at 1,000 and fail closed above the cap; active directory consumers use cursor feeds.
- Tests: `clientsMyProfileRuntime.test.ts` covers exact counts including archived assets and overflow; network compatibility bounds are enforced with `take(limit + 1)`. Cross-tenant service links still return unavailable. No production tenant data or deployed Convex read-budget behavior was exercised.

## P1 — Network asset screen materialized all clients and assets (fixed for the web table; runtime scale verification pending)

- Evidence: `/app/network` subscribed to `clients.list`, `network.listTvCables`, and `network.listSwitches`; each backend path could collect the tenant range, then React joined labels and searched in memory.
- Fix: added tenant/code cursor pages capped at 50, page-scoped same-tenant client/cabinet labels, and a tenant-filtered client name/code picker capped at 20. The screen exposes Load more and explicitly scopes local search/filtering to loaded rows; removed unsafe row/ID casts.
- Fix follow-up: Network creation pickers use bounded tenant/kind/code search, Network Map uses 50-row cursor pages, and Cabinets now uses 25-row directory pages plus 50-row topology pages. Cabinet page counts read at most 201 attached assets each and show exact-through-200 / `200+` lower-bound states. Legacy cabinet list/tree endpoints fail closed above 1,000 rows, and the legacy device count query fails closed above 2,000 assets/table. Other legacy asset/client list APIs and WhatsApp bulk audience flow remain to audit. New index deployment/backfill, deployed Convex behavior, and large-tenant UI/load performance have not been verified.

## P1 — Bill number counter could restart below legacy numbers (fixed in code)

- Evidence: `allocateBillNumber` inserted counter value `1` when the counter row was absent, without checking existing numbered bills. A tenant with pre-counter numbered bills could issue a duplicate government bill number.
- Fix: allocation reads the tenant's highest number via `by_tenant_number` in descending order, advances from the maximum of it and the counter, and rejects unsafe sequence values. `billGenerationJobsRuntime.test.ts` now concurrently generates bills for different clients, ensuring the client-period idempotency check cannot mask a counter race; it verifies unique numbers and one counter. This is local `convex-test` coverage, not hosted Convex OCC verification. Existing duplicate numbers, if any, require a read-only audit and explicit correction policy.

## P1 — Numbering backfill could reuse reserved numbers (fixed in code)

- Evidence: public and internal `assignMissingNumbers` started at the maximum number still present on bills, ignoring a higher `counters` value. If a numbered bill had been removed, the backfill could reuse a previously allocated number. It also did not reject duplicate or unsafe legacy numbers before assigning more.
- Fix: both paths start at the maximum of current bill numbers and the tenant counter, validate existing uniqueness and safe integer bounds before writes, and retain chronological ordering of missing bills. Tests cover public/internal paths, denied office role, tenant scope and duplicate-history rejection. These handler tests do not prove Convex runtime concurrency; the bounded large-history policy is described below.

## P1 — Large historical numbering could exceed a single mutation's limits (bounded; scalable backfill pending)

- Evidence: the numbering status query and public/internal backfills collected every tenant bill. Backfill also potentially patched every missing number and due date in one transaction.
- Fix: the status query reads at most 501 bills, uses the `by_tenant_number` index for missing-number and maximum-number lookups, and does not present sampled counts as exact totals. It also detects invalid/duplicate legacy numbers or unsafe counters in bounded histories and does not advertise an invalid next number. Both backfill entry points reject histories above 500 bills before writing; the Bills screen explains that review is needed. This is a fail-closed safety bound, not a large-tenant backfill solution. A resumable, chronology-preserving protocol needs explicit policy and Convex-runtime testing before large histories are numbered. No historical bill was changed by this code edit.

## P1 — Bill-number backfill could leave overdue rollups stale (fixed in code, 2026-10-22)

- Evidence: public and internal `billNumbers.assignMissingNumbers` also backfill `dueDate` for legacy bills. They used raw Convex mutation builders, bypassing the bill trigger that maintains overdue contributions. If overdue analytics had already completed its backfill, those bills would remain missing from exact aggregate summaries after receiving a due date.
- Fix: both mutations now use the existing aggregate-trigger-wrapped mutation builders. Number-only updates remain a trigger no-op; due-date changes update overdue contributions transactionally. No schema or accounting rule changed.
- Test: `billNumberBackfillRollup.test.ts` completes rollup backfills, runs the public and internal numbering paths against separate tenants, and verifies each overdue summary includes its newly-dated bill without leaking the other tenant's amount.
- Remaining: this validates handlers/components in `convex-test`; deployed component behavior, transaction budgets at the 500-bill bound, and service-level OCC remain unverified.

## P2 — Collection status queries read unrelated payment statuses (fixed for filtered calls)

- Evidence: `payments.list` and `payments.listWithBill` selected every tenant payment through `by_tenant_status`, then applied an optional status filter in memory. Mobile pending-approval views therefore read approved/rejected history and `listWithBill` prepared unnecessary joins.
- Fix: staff calls with a status use the existing composite index's status equality before collecting rows. Customer `payments.list` now honors its status argument while continuing to hide rejected rows; previously it ignored that filter. The review feed is cursor-paginated. All-time totals are capped at 8,000 rows per status and fail closed above that bound; exact larger-tenant rollups remain open.

## P1 — Collection totals accepted malformed and unsafe financial amounts (fixed in code)

- Evidence: `payments.totalsByCurrency` added persisted payment amounts without checking that each was a positive safe integer in minor currency units or that per-status/combined sums remained safe integers. Legacy malformed rows could therefore produce fractional, `NaN`, or imprecise totals.
- Fix: the query reads only pending and approved rows using the tenant/status index and fails closed on invalid amounts or overflow, without changing stored money or settlement rules. Rejected rows do not affect totals. Handler tests cover malformed rejected and approved values plus combined overflow; deployed Convex data has not been audited.

## P1 — Repeated Paid override could duplicate office settlement (fixed in code)

- Evidence: `src/convex/bills.ts` omitted approved `Office settlement` rows from override reconciliation. Applying Paid twice could add another full settlement, overstating approved money.
- Fix: both reserved office markers are reconciled; `payments.record` rejects caller notes matching them. Handler tests cover replay and marker spoofing. No historical rows were changed.

## P1 — Bill printing and customer collection reads had tenant-edge leaks (fixed in code)

- Evidence: direct bill reads treated platform admin as an unrestricted tenant bypass even when a workspace was selected. Legacy customer/client links and payment joins could cross a tenant boundary if records were inconsistent.
- Fix: current tenant and bill/client relationship are verified in Bills reads; `payments.list/listWithBill` require matching customer, payment and tenant ownership; `clients.list` does not return a foreign linked customer. Handler tests cover platform print denial and legacy cross-tenant collection links. Convex-runtime horizontal-access checks remain pending.

## P1 — Malformed bill-to-client/payment links could leak identity or misstate due (fixed in code)

- Evidence: staff `bills.detail` and `listForPrint` checked the bill tenant but could still return a linked client from a different tenant. Bill detail/print and period views counted by-bill payment rows without checking payment tenant, client or currency against the bill.
- Fix: direct reads omit bills whose client is missing or foreign; bill payment views fail closed on inconsistent links or unsafe amounts rather than presenting foreign money as received. Handler regressions cover both malformed associations. A separately reviewed data audit is needed before deciding how to repair any existing inconsistent records; no production records were changed.

## P1 — Voiding and overdue views could misstate financial position (fixed in code)

- Evidence: single-bill void allowed pending collections and did not recompute the client cache; overdue summary counted full bill totals and undated rows. Mixed currencies were displayed as one settings currency.
- Fix: void refuses recorded collections, validates bill/client ownership, and recalculates client balance. Overdue/ageing use remaining due, exclude undated or zero-due rows, and render separate currencies. Bulk void now recomputes affected clients from authoritative history under a shared bounded budget instead of subtracting from the cache; a failed page rolls back in a Convex transaction. Handler tests cover a stale cached balance. Runtime budget/concurrency verification remains open.

## P2 — Collection row review and Settings editor reliability (fixed in code)

- Evidence: row approval/rejection in `Collections.tsx` cast IDs to `any` and had no per-row in-flight guard. The Settings switch-type editor used a fixed four-column grid on narrow screens.
- Fix: generated query row types and IDs replace the casts; per-record busy state prevents repeated row clicks; the editor stacks two columns on mobile. Visual mobile/RTL browser verification remains open.

## P2 — Admin account forms allowed repeated external actions (partially fixed)

- Evidence: Users create/reset and Tenants create buttons stayed active while their Convex actions were pending. Rapid clicks could start overlapping auth/tenant work, especially problematic because tenant creation spans separate operations.
- Fix: synchronous in-flight guards disable repeats and keep dialogs open until completion; paired fields stack on mobile. Tenant onboarding now atomically claims the normalized admin phone in the audited tenant row before Auth side effects, rejects a second in-flight/incomplete claim, and releases the claim only after settings and platform context setup succeed. Uncertain Auth outcomes retain the claim for operator inspection; no blind retry or compensation is attempted.
- Verification: a tenant creation regression rejects a second claim for the same phone under a different workspace name; `usersPasswordAuthorization.test.ts` verifies the claim arguments and completion-stage behavior. Hosted Convex OCC and Auth outcome semantics remain unverified.
- Remaining: no in-product resume/repair workflow exists for a retained incomplete claim. Operators must inspect the user directory and workspace before deciding on recovery or tenant deletion.

## P1 — AI OCR output became billable without human review (fixed)

- Evidence: prior `aiReading` processing inserted into `readings`; billing consumes readings.
- Risk: OCR error could influence authoritative consumption/billing.
- Fix: persist review proposals; authorized approval creates readings atomically and is audited. Tests cover approval/rejection, tenant mismatch, duplicate period, and single claim.
- Additional guard: proposal generation, persistence, and approval require an active consumption-billed switch, so a switch suspended or changed to fixed billing after OCR cannot receive an AI-origin reading. Upload attachment also rejects fractional months.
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

## P1 — Bulk payment approval could exceed aggregate history read limits (bounded in code; runtime verification pending)

- Evidence: `payments.record` loaded a bill's payment history once for reserved cents and again for duplicate detection; approval helpers used an unbounded `.collect()` to total approved cents.
- Risk: hot bills with long payment histories incurred duplicate database reads and could exceed Convex read limits; unsafe legacy payment amounts could overflow the integer-cent total.
- Fix: recording reuses one indexed per-bill payment-history read and fails closed at 8,000 rows. Approval mutations share one 8,000-document history budget across bill payment histories and authoritative client balance histories; every source amount must remain a valid safe integer. Bulk approval rejects before making approval writes when its per-bill history scans exceed the combined budget.
- Tests: `paymentsFinancial.test.ts` covers valid recording, unauthorized/cross-tenant attempts, unsafe/over-reserved amounts, duplicate submissions, per-bill limits, and multi-bill aggregate-budget denial before writes.
- Remaining: handler tests do not prove Convex transaction read accounting/OCC under live concurrency. Runtime integration verification remains pending.

## P1 — Public bill generation used a full-tenant transaction (fixed; runtime scale verification pending)

- Evidence: the public `bills.generateForPeriod` mutation called the all-tenant core, which collected every tenant client, cable, switch, and period reading before generating bills in one Convex transaction. The same module already had a per-client indexed chunk path for demo seeding, but the production Bills screen did not use it. No scheduled bill-generation handler exists in this repository.
- Risk: sufficiently large tenants could exceed Convex read/write limits and lose the whole manual generation attempt. A partial multi-request implementation without retry semantics could also create duplicate bills or overstate the cached client balance.
- Fix: the authenticated public mutation requires an explicit maximum 10-client batch, deduplicates IDs, and calls the indexed per-client generator, which verifies tenant ownership and active/billable state. The durable Bills job handles large tenant traversal; the demo seeder also uses bounded 10-client chunks. Retries skip existing non-void bills.
- Tests: `billGenerationIdempotency.test.ts` verifies retry does not create another bill or increment the balance again, and an oversized batch fails before writes.
- Remaining: local handler doubles do not prove Convex OCC under concurrent generation or quantify worst-case high-asset clients. The 10-client page bound is conservative given current per-client caps, not a deployed load-test result.

### Scale follow-up — resumable bill generation and bounded client enrichment (implemented; runtime load verification pending)

- Evidence: even sequential 200-ID calls first subscribed to `clients.list`, materializing all tenant client rows in the Bills browser. Per-client generation also collected all of a client's readings across every period, while generation progress existed only in component state and disappeared on reload.
- Fix: the web flow now starts/reuses an authorized tenant/period job. Internal scheduled continuations process ten tenant-indexed client IDs per transaction and atomically commit generated bills, cursor/progress, and the next scheduled continuation. Period readings use the `(clientId, year, month)` index; asset/readings counts are capped per client and corrupt tenant relationships fail the page closed. Each bill page joins only the identity fields needed for its own bounded client rows; the full directory subscription was removed. Generated bill math, tariff selection, due-date rule, and skip-existing-nonvoid behavior are unchanged.
- Tests: schema-aware runtime coverage executes a 23-client job over multiple cursor pages, checks active duplicate starts, retry idempotency, role denial, cross-tenant exclusion, durable progress, and bill-page identity enrichment. A dedicated continuation test runs the page mutation alone before draining scheduled functions, covering recovery from the old action-to-scheduler gap.
- Remaining: `convex-test` does not model deployed scheduler throughput, transaction byte/read/write budgets, OCC, or rollback. The 100,000-client/1,000,000-bill volumes have not been load-tested. Internal demo generation now requires an explicit bounded client subset; it is not a production generation API. Per-client caps (100 cables, 100 switches, 500 period readings) are safety limits, not established product capacity policy; tenants exceeding them will see a failed job and need a reviewed larger bounded-page design.

### Scale follow-up — fresh bill period lookup (fixed; runtime load verification pending)

- Evidence: `bills.firstFreshPeriod` collected all tenant bills in multiple status ranges to find an unused candidate month. It also omitted the `partial` status when constructing its historical set.
- Risk: a tenant with a long ledger could exceed query/read limits even though only at most 25 candidate periods are relevant; partial-only periods could be incorrectly treated as fresh.
- Fix: each candidate now performs indexed existence checks using `(tenantId, year, month, status)` for every supported bill status. Work is bounded by candidate periods and the four-value status union; no historic ledger is materialized.
- Tests: `firstFreshPeriodRuntime.test.ts` seeds 2,000 old bills and all four statuses for the current period, then verifies that the next candidate month is returned. This validates handler behavior against `convex-test`, not production read accounting.

## P1 — Client creation and code preview counted the full tenant directory (fixed with atomic tenant counter)

- Evidence: `clients.nextCode`, `clients.create`, `clients.createInternal`, `demoData.insertClientBatch`, and the legacy seed mutation used tenant-wide client `.collect()` calls and derived codes from row count.
- Risk: adding a customer became progressively more expensive and eventually exceeded Convex transaction limits; concurrent creation could derive duplicate codes from the same snapshot.
- Fix: all application/seed creation paths now reserve a tenant-scoped sequence in the existing `counters` table. The first reservation derives a high-water mark through `clients.by_tenant_code`; later reservations update the counter transactionally. Demo batches reserve a bounded contiguous range once. Unsafe counter values or a malformed highest legacy `CL-` code fail closed; existing codes are unchanged.
- Tests: `clientCodeCounterRuntime.test.ts` verifies next-code preview over 2,000 existing clients, concurrent public creates, contiguous demo batch allocation, and fail-closed behavior for a malformed legacy high-water code. Convex-test validates functional handler behavior, not deployed OCC retry guarantees.
- Remaining: the initial high-water derivation relies on the existing `CL-<digits>` fixed-width convention (up to the requested 100k-client scale). A tenant whose historical CL codes violate that convention requires read-only code audit and a reviewed counter seed before creating additional clients.

## P1 — Excel reading worksheet materialized every switch and reading history (fixed with bounded cursor pages)

- Evidence: `readings.worksheet` collected all tenant switches, clients, cabinets, zone assignments and every reading for each consumption switch, then returned the entire worksheet in one query. The screen relied on local filtering/export over that full response.
- Risk: tenants with many switches or long meter histories could exceed Convex read/response limits; query cost scaled with all periods rather than the selected page and period.
- Fix: the query now cursor-pages 25 consumption switches through `(tenantId, billingMode, code)`, loads only page client/cabinet context, checks current and nearest prior readings through the switch-period index, and bounds zone assignment joins. The UI adds “Load more” and states that filters/exports apply to loaded rows until pagination is exhausted. Reading values and chain rules are unchanged.
- Tests: `readingsWorksheetPagination.test.ts` verifies the server cap against a 5,000-row request, ordered cursor continuation, current/prior reading values, same-tenant joins, and foreign-tenant exclusion.
- Follow-up fixed: `/app/readings` now uses `readings.listByPeriodPage` (50-row cursor) and the indexed 20-result consumption-switch code picker; it no longer subscribes to full switch/client lists. Page-local search is labeled by the loaded-row count. XLSX export/print from the worksheet must still load pages for a complete tenant export; there is no streaming export job. The additive indexes and query-resource behavior still need disposable-runtime verification against production-like data.

## P2 — Crashed AI meter worker could strand an upload in `processing` (fixed in code; deployment not verified)

- Evidence: `claimUpload` changed an upload to `processing`, but `nextPendingUpload` queried only `pending`. An action termination outside the inner provider try/catch left the upload permanently invisible to the cron.
- Risk: an accepted meter photo could remain unprocessed and never reach human review, with no visible failure state or retry path.
- Fix: claims now stamp `processedAt` and increment an optional schema attempt counter. The worker searches a bounded set of oldest `processing` uploads for an expired 15-minute lease, reclaims them atomically, and marks the upload failed after three abandoned attempts. Normal handled provider errors retain the existing failed-state behavior.
- Tests: `aiReadingReview.test.ts` verifies exclusive fresh claims, stale lease recovery, and retry-limit failure.
- Remaining: local handler tests do not prove transaction contention/OCC in Convex. Additive schema application and runtime cron recovery have not been deployed or smoke-tested.

## P2 — Duplicate tenant names could attach a new admin to an existing workspace (fixed in code)

- Evidence: `users.createTenant` called `tenants.createInternal`, whose documented seeding behavior is intentionally idempotent by normalized name. When a platform admin entered an existing name, the internal mutation returned that existing tenant ID and the public action continued creating a new tenant-admin account for it.
- Risk: an onboarding typo could place a newly provisioned administrator into the wrong tenant instead of creating a distinct workspace or reporting the duplicate.
- Fix: added `tenants.createForAdminInternal` for the protected onboarding path. It normalizes and rejects an existing name inside the same Convex mutation that creates a new tenant; the demo/seeding `createInternal` idempotency contract remains unchanged.
- Tests: `tenantCreation.test.ts` covers duplicate rejection without writes and normalized new tenant creation; `usersPasswordAuthorization.test.ts` verifies the public action stops before account creation on duplicate.
- Remaining: tenant creation still spans separate Convex/Auth operations. A failure after the tenant row is created can leave an incomplete workspace; safe compensation needs action-level integration coverage and remains open.

## P2 — Client detail displayed stale and incomplete outstanding balances (fixed)

- Evidence: `clients.detail` returned cached `client.balanceDue`, and `counts.openBalance` summed only bills with status `open`, omitting unpaid amounts on `partial` bills.
- Risk: users could see different amounts on Client Detail than on bill detail, especially for historical partial payments whose cached balance predates the repair.
- Fix: Client Detail now derives the displayed balance from non-void bill totals less approved payments, and includes both open and partial remaining amounts. Pending collections do not reduce outstanding balances, and cross-tenant rows are ignored. Stored balances are not modified.
- Tests: `clientBalance.test.ts` covers partial/open/paid/void states, pending payments, and cross-tenant rows.

## P1 — Legacy cached balances can remain stale across existing clients (mitigated; data review still required)

- Evidence: pre-fix payment approvals could leave `clients.balanceDue` overstated. Client lists and some overview/analytics consumers still read that denormalized field; no production backfill has been authorized or run.
- Risk: an old cached amount can misstate a balance in a list or reminder and can affect later code paths that increment the cache.
- Fix: added a tenant/platform-admin-only, paginated preview and an explicit Settings confirmation flow. It handles one client per page/action, recomputes from non-void bills and approved payments on the server, requires both displayed values to remain unchanged, rejects unsafe source money and histories over 8,000 rows, and records corrections in the audit event stream. It does not alter bills or payments and is not scheduled.
- Tests: `clientBalanceReconciliation.test.ts` covers derived values, read-only preview, explicit apply/audit, stale cache/source denial, cross-tenant denial, role denial, and bounded-history failure.
- WhatsApp queued reminders now render `{{balance}}` at dispatch from non-void bills and approved payments, not the client cache. They fail closed when the client/tenant association is invalid or the bounded history limit is exceeded; the audit row keeps a placeholder and the provider is not called.
- WhatsApp audience selection previously collected every tenant client before applying the 200-send cap. It now queries active clients with the `(tenantId,status)` index and reads only 201 to reject oversized all-active runs before inserting audit rows; filtered IDs are capped, deduplicated, and checked for tenant ownership before writes. UI copy communicates the per-run limit. Larger campaigns remain unsupported until a resumable design can preserve auditable per-recipient delivery state.
- Follow-up (2026-10-31): the capped flow is replaced in source by durable tenant-scoped cursor runs and 10-recipient scheduled batches, with per-client deduplication for name/family search and a reactive status query. The UI no longer imposes a recipient limit and reports exact processed/queued/sent/skipped/failed counts as work advances. Large filtered audience preview stays a lower bound before starting because an exact 100k search count must itself be paginated; the completed run supplies the exact processed total. Runtime tests cover >200 sends in simulation. Hosted Convex scheduling throughput, provider quotas, and provider-accepted/lost-response duplicates remain unresolved; schema/function rollout has not been deployed.
- The dialog's single-recipient template preview now also reads the scoped canonical balance query, showing loading/unavailable rather than the cached list field. The preview is illustrative for one recipient; each dispatched message continues to recalculate independently at send time.
- AI Analyst overview outstanding totals now use the canonical bill/payment calculation over its already-collected tenant dataset; it no longer sums cached client amounts. Its month-payment join now uses a bill-ID map rather than a repeated linear search.
- Customer Overview now reads the canonical balance through a tenant/ownership-scoped query; invalid or over-limit source history is shown unavailable rather than falling back to the cache.
- Remaining work: an authorized operator must review production previews and approve any corrections. After the validated client-balance rollup is ready, bill generation now refreshes the cached scalar from authoritative per-currency aggregates before adding the new bill; before readiness it retains the prior incremental behavior to avoid unbounded history scans. Existing stale balances still require reviewed reconciliation, and production rollup/backfill rollout remains unverified. No production record or message was changed.

## P2 — Mobile client search displayed cached balances (fixed)

- Evidence: `clients.quickSearch` returned `clients.balanceDue`, and the mobile collector search presented it as the client's current due before opening bill details.
- Risk: legacy cache values left stale by prior partial-payment approvals could mislead collection staff during client selection.
- Fix: quick search now calculates visible balances from tenant-owned non-void bills and approved payments. One shared 8,000-document read budget covers all returned matches; invalid or oversized histories display unavailable and never fall back to the cache. Payment recording remains independently bill-scoped and validated.
- Tests: `clientsQuickSearchBalance.test.ts` covers stale cache replacement, per-client overflow, aggregate budget exhaustion across matches, and the total read bound.
- Remaining: the web client list and some other consumers still display cached values; production reconciliation remains operator-reviewed and unrun.

## P2 — Client Detail omitted source evidence for approved AI readings (fixed)

- Evidence: readings displayed the `AI` source label, but the detail query returned no associated upload image.
- Risk: staff could not inspect the source image while reviewing a client’s reading history; naively returning cabinet photos to portal users could expose neighboring meters.
- Fix: staff detail results include an image URL only when tenant, upload period, cabinet ownership, and the approved proposal-to-reading/switch link all match. Customer portal results redact source images. The UI shows a thumbnail with an accessible full-size dialog; malformed client route IDs resolve to not found.
- Tests: `clientReadingPhotos.test.ts` covers verified source display, customer redaction, cross-tenant denial, and malformed route IDs.

## P2 — Client Detail needed scoped history clearing (implemented; retention policy remains unresolved)

- Evidence: Client Detail showed a timeline but had no clear-history action, despite existing admin-only cabinet/switch timeline clearing.
- Fix: tenant/platform admins can clear the client timeline after an accessible confirmation. It deletes direct client events and detaches the client association from assigned-asset events, preserving those records in asset histories and retaining events tied to earlier client assignments. The bounded mutation records its own audit entry and preserves readings, bills, payments, and assets.
- Tests: `clientsHistory.test.ts` verifies role/tenant denial, the clear scope, audit, and preservation of financial/reading records.
- Risk: legal/operational audit retention requirements are still unspecified; the action follows the application’s existing admin history-clearing pattern and should remain limited to authorized administrators.

## P1 — Direct entity history read event rows before tenant filtering (fixed in source; index rollout pending)

- Evidence: `events.forEntity` queried `events.by_entity(entity, entityId)` for switch/cable/bill and other direct timelines, then filtered returned documents by `tenantId`. A caller with a guessed foreign entity ID could make the query read foreign audit rows even though the response was filtered.
- Fix: direct and cabinet-expansion event ranges now use the additive `(tenantId, entity, entityId)` index. The tenant is included in the indexed range; response filtering remains defense in depth.
- Tests: `eventsLimits.test.ts` asserts that direct entity history selects the tenant-first index and excludes a foreign event.
- Remaining: the additive Convex index must finish deployment/build before relying on this query in a hosted environment. No hosted index operation was run.

## P1 — Live bill aggregate writes did not validate client tenant consistency (fixed in source)

- Evidence: period backfills rejected bills whose client was missing or belonged to another tenant, but `billPeriodAnalyticsTrigger` validated the amount/period and then wrote live aggregate contributions without repeating that relationship invariant.
- Risk: a future or internal writer could create/update an invalid bill relation and promote it into tenant financial summaries even though the backfill would fail closed.
- Fix: the transactionally registered bill trigger now resolves the referenced client and rejects missing/cross-tenant relationships before changing any aggregate contribution. Deletes remain possible without a client lookup so tenant cleanup can remove historical rows.
- Tests: `financialAggregateTriggerValidation.test.ts` covers a cross-tenant bill/client association; period aggregate scale/recovery tests cover the live and backfill paths.
- Trade-off: this adds one indexed point read for each inserted/updated bill. It is intentionally retained as a financial integrity invariant; hosted write-budget impact needs measurement.

## P2 — Public history queries accepted unbounded caller limits and asset fan-out (fixed in code; Convex runtime verification pending)

- Evidence: `events.recent`, `settingsChanges`, and `forEntity` passed client-provided numeric limits directly to `.take()`. Entity history also performed unbounded asset collection and per-asset event lookups for cabinet/client timelines.
- Risk: large limits or high asset counts could exhaust query runtime/read budgets or make reactive detail views unreliable.
- Fix: all three query limits are clamped to 1–500. Client asset events use an additive `(clientId, entity)` index; direct and cabinet-expanded event reads use `(tenantId, entity, entityId)`; cabinet expansion is capped at 200 related assets and 5,000 event rows and fails explicitly rather than returning a misleading partial timeline. Client history clearing reuses the compound index and retains source asset events. `removeMany` and `removeAll` now reject oversized batches before writes (500 IDs and 5,000 matched events, respectively).
- Tests: `eventsLimits.test.ts` covers query upper limits, foreign resource rejection before event scans, cabinet asset-count overflow, oversized deletion denial, and non-admin deletion denial; `clientsHistory.test.ts` checks timeline results before and after clear. A Convex deployment has not verified index rollout, runtime bounds, or large-cabinet behavior.
- Follow-up: the `/app/history` settings-change feed now cursor-pages 50 rows on `(tenantId,type)`; it no longer stops at the legacy 500-row cap. The legacy array endpoint remains bounded for compatibility. Filtering and selection remain scoped to loaded pages, and bulk deletion still uses its existing per-mutation limit.

## P2 — Cron log status, pruning, and cleanup could scan unbounded history (fixed in code; Convex runtime verification pending)

- Evidence: `jobLogs.jobStatus`, `pruneOld`, and `clearJobLogs` used `.collect()` on growable telemetry indexes. A sufficiently large backlog could make the retention worker fail before it removed any rows, preventing recovery; admin purge/clear could also exceed transaction read limits despite a 4,000-row delete budget.
- Fix: status reads only the retained recent window; pruning processes at most 2,001 oldest rows per tick; cleanup uses a new `(tenantId, job)` index and reads at most `budget + 1` to return explicit `hasMore`. Clear/purge mutations expose their progress and the UI drains at most 20 requests per interaction with partial-progress feedback. `clearJob` now validates registered IDs.
- Additional finding/fix: tenant admins previously received unscoped global log payloads, including possible upload IDs, and were shown a delete control for rows the mutation rejects. Global payload fields are now redacted for tenant admins, per-row deletability is explicit, and the UI hides unavailable delete actions. `jobLogsBounds.test.ts` covers redaction and own-tenant permission projection.
- Tests: `jobLogsBounds.test.ts` covers 4,000-row cleanup chunks, preservation of foreign tenant/other job rows, prune progress, bounded status reads, and global payload redaction; `job-status.test.ts` covers the UI batch ceiling. `security-access.test.ts` covers tenant/platform role scopes.
- Remaining: the additive index and oldest-first prune behavior have not been deployed/smoke-tested in Convex. No production cron or logs were changed.

## P1 — Client portal linking could downgrade staff and duplicate account ownership (fixed)

- Evidence: `clients.linkUser` allowed any non-admin same-tenant account to be changed to `customer`, and did not reject a portal user already linked to another client.
- Risk: a tenant admin could silently remove a staff user's role, while one customer identity linked to multiple client rows could read multiple client details through customer ownership checks.
- Fix: only users already holding the `customer` role can be linked; a customer already associated with a different client must be unlinked there first. Existing tenant ownership checks remain in place, and linking does not change the user's role.
- Tests: `clientsSecurity.test.ts` covers staff-role downgrade denial, duplicate ownership, cross-tenant transfer denial, caller-role denial, and valid linking.

## P2 — Role-less tenant accounts could fall through staff read branches (fixed in shared scope gate)

- Evidence: tenant-scoped handlers commonly branch specially for `customer` and otherwise return staff datasets; `users.role` is optional for legacy/bootstrap compatibility.
- Risk: an authenticated account without an assigned role could reach tenant-scoped client/infrastructure/billing reads that only excluded customers.
- Fix: `requireTenantId` now rejects accounts with no role before resolving tenant scope. Client read handlers also require recognized staff roles for staff-only reads; the customer profile endpoint is customer-only. Zone staffing no longer exposes or assigns role-less accounts.
- Tests: role-less read denial across client list/detail/search and zone assignment/directory; existing valid-role tests remain active. The global authorization matrix is still incomplete for functions that do not use `requireTenantId`.

## P1 — Billing settings accepted unsafe values on create and omitted price audit details (fixed)

- Evidence: `settings.update` wrote default cable price, kWh rate, fixed cost, due days, VAT, and switch catalogs without consistently validating both first-row creation and updates. Switch-type normalization also accepted unsafe-integer fixed costs. Default cable prices were not audited, and switch catalog audit comparison ignored fixed-cost-only edits.
- Risk: invalid or imprecise tariff values could affect generated bills; important price changes could be absent from tenant history.
- Fix: shared validation now runs before insert/patch, requiring non-negative safe integer cents for prices, non-negative safe-integer due days, bounded VAT, and a fully valid switch catalog. Price audit entries now include default cable prices and switch fixed-cost changes.
- Tests: settings validation tests cover invalid/non-finite/unsafe values and catalog duplicates; settings mutation tests verify create/update denial and price-change audit output.

## P2 — Customer settings query exposed AI and internal operating configuration (fixed)

- Evidence: `settings.get` stripped credentials for all roles but returned tenant AI prompts/model/provider, switch catalog, zones, and OpenAI endpoint to customers.
- Risk: customer accounts could inspect tenant-private AI instructions and internal configuration not needed by the portal.
- Fix: customer callers receive only the same settings shape with AI/internal catalogs redacted; public currency, station status, and appearance remain available for customer UI needs.
- Tests: `settingsAuthorization.test.ts` asserts customer redaction and proves AI/WhatsApp secret values and fields are omitted for office operators, field operators, collectors, tenant admins, and platform admins.

## P2 — First settings update silently dropped most values when a settings row was missing (fixed)

- Evidence: `settings.update` inserted a minimal row and returned early if no row existed, so valid submitted settings such as AI configuration, zones, and theme were ignored. Normal tenant creation usually calls `settings.ensure`, but legacy or interrupted setup could reach this path.
- Risk: a user received a successful mutation with no applied configuration, and a billing settings update could initialize the row with defaults inconsistent with the established tenant defaults.
- Fix: the fallback now initializes using the canonical defaults from `settings.ensure`, then runs the same validated patch and price-audit flow used for existing rows.
- Tests: `settingsFinancial.test.ts` verifies supplied general and billing settings, normalized zones, custom switch catalogs, and audit events on first initialization.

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
- Additional finding/fix: the public action's upload-manager role check also allowed field and office operators to invoke manual processing despite the only UI control being in the admin-only Cron Jobs route. Manual triggering now requires a tenant or platform admin; upload permissions remain unchanged.
- Tests: `aiReadingScope.test.ts` covers tenant-admin scoping, field/office/collector/customer denial, platform-admin global scope, archived/temporary-password rejection, and indexed worker selection.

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

- Follow-up (2026-10-29): review found `expenseCategories._id` remained selectable despite the general internal-ID restriction. Removed it from the provider field allowlist and added a regression case. The insight result mapper already omitted opaque `Insight.id` values before passing tool results to the model; no fix was needed there. Provider retention, tenant key policy, and prompt-injection risks remain separate unresolved reviews.
- Follow-up: the internal `analyst.runContext` query returned the entire settings document to the action, including unrelated messaging credentials. It now returns only AI provider configuration/credentials and the currency, zone, and VAT context consumed by the analyst. A registered-query regression verifies WhatsApp credentials and unrelated exchange-rate settings are omitted while required AI configuration remains available.

## P2 — AI Analyst insights mixed amounts from different currencies (fixed)

- Evidence: `src/lib/analyst-insights.ts` summed pending collections, overdue balances, collector payment amounts, month-over-month expenses, expense category concentration, and unpaid expenses without grouping by each row's stored currency. The module's formatter interpreted every sum as one minor-unit currency amount.
- Risk: AI health insights could report an invalid combined amount, a false expense spike/category concentration, or trigger a magnitude threshold based on unlike currencies. Dashboard and ledger totals were not changed; this affected advisory AI insights only.
- Fix: each amount and comparison is now grouped by row/bill currency, rendered with currency labels, and existing amount thresholds are evaluated separately per currency (using the largest currency bucket, preserving the existing threshold value). Missing currency is explicitly labeled unavailable. Category concentration and month comparisons are computed only within one currency.
- Tests: `analyst-insights.test.ts` covers cross-currency pending and overdue amounts, month comparison, category concentration, and unpaid-expense threshold behavior. Product policy for the historical thresholds' intended currency remains undocumented; thresholds are unchanged and applied independently per currency.

## P2 — Uploaded storage IDs were attachable without an ownership workflow (partially fixed)

- Evidence: AI readings, cabinet photos, expense attachments, and task images accepted a storage ID after only metadata validation; upload URLs were not associated with an authenticated purpose.
- Risk: a caller who obtained another recent storage ID could try to associate it with a resource in their tenant, and the same storage object could be attached repeatedly.
- Fix: added expiring, single-use upload intents scoped to the authenticated user, tenant, and intended file purpose. Attachment verifies the intent, creation window, actual storage MIME/size, optional client MIME, and duplicate claims. The task edit path also no longer uploads a replacement image twice.
- Tests: intent tests cover valid claim, wrong tenant/user/purpose, expiry, replay, creation-time window, MIME and prior claim.
- Follow-up: consumed intents now retain tenant/purpose provenance while their blob is referenced. Expense reads return a signed URL only when that durable claim matches the expense tenant and `expenseAttachment` purpose; unverified legacy attachments remain in the expense record but display as unavailable. Ownership rows are removed only after no application record references the storage object and blob deletion succeeds. The additive state/expiry index requires normal deployment rollout.
- Follow-up (2026-10-24): `consumeUploadIntent` now rejects storage IDs already referenced by any cabinet, upload, task, task-completion photo, or expense—even if a legacy row predates upload-intent metadata. These globally indexed checks happen before the intent is consumed. `storageUploads.test.ts` covers each legacy-reference table; the shared reference helper is reused by cleanup.
- Follow-up (2026-10-31): `consumeUploadIntent` now also requires the server-written `ownershipVerifiedAt` field. A legacy pending intent could otherwise retain a caller-selected `storageId` from the old native-upload flow and satisfy the ID/metadata checks before its 15-minute expiry. Intents without server ownership proof remain unattachable and are revoked by expiry cleanup. `storageUploads.test.ts` covers this denial.
- Limitation: Convex native upload URLs are bearer capabilities, and the storage API does not provide cryptographic evidence linking a storage ID to the specific generated URL. This reduces unauthorized association paths but is not equivalent to a custom authenticated upload proxy. Failed unassociated uploads lack a discoverable storage ID for cleanup; legacy attachment ownership cannot be safely reconstructed.

## P1 — Mobile upload callers omitted required intent authorization (fixed)

- Evidence: after backend upload-intent enforcement was added, mobile meter scan still called `aiReading.generateUploadUrl` without its required file kind, and both meter/task callers treated the new `{ uploadUrl, intentId }` result as a string. Task attachment also omitted `imageUploadIntentId`.
- Risk: mobile builds failed TypeScript checks and image attachment could not satisfy the same owner/purpose authorization enforced for web uploads.
- Fix: mobile callers pass the generated intent through attachment; storage response JSON is validated from `unknown`; task storage-ID strings are normalized server-side before consumption. No schema migration was needed.
- Tests: `tasksAuthorization.test.ts` verifies malformed task image references fail before task creation/update; `storageUploads.test.ts` continues to verify upload-intent owner, purpose, expiry, replay, content, and prior-claim constraints. Dedicated mobile and web typechecks now pass.

## P1 — Tenant/task/upload cleanup could delete shared storage blobs (fixed in code; runtime deployment not verified)

- Evidence: tenant deletion and task/AI upload deletion called `ctx.storage.delete` from one record without checking whether another tenant or asset row still referenced the same global storage ID. Tenant deletion also omitted the new `uploadIntents` table.
- Risk: removing one tenant's asset could break another tenant's photo/receipt, and tenant deletion could leave short-lived ownership rows behind.
- Fix: added storage-reference indexes and a shared deletion helper that only deletes after the source row is removed and no cabinet/upload/task/expense references remain. Tenant cleanup now includes intent rows. The same helper protects task replacement/removal and AI upload deletion.
- Tests: storage-reference tests verify each reference type prevents deletion and an unreferenced object is deleted. No destructive tenant deletion was executed.
- Verification limit: local type/tests/build only; Convex deployment/schema index application was not attempted.

## P1 — Tenant deletion pagination could leave staff accounts behind (fixed; destructive flow not executed)

- Evidence: `tenantAdmin.deleteTenantChunkInternal` paginated users by tenant, then skipped platform-admin rows inside the returned page. A platform admin operating in the tenant at the start of the index order could be selected repeatedly and starve actual tenant accounts; the delete action could then finalize the tenant while those accounts still referenced its deleted ID.
- Risk: orphaned sign-in accounts and inconsistent tenant ownership after an irreversible tenant deletion.
- Fix: exclude platform-admin context rows in the indexed query before applying `take`, allowing tenant accounts to progress through bounded chunks while preserving platform-admin rows for final context clearing.
- Tests: `tenantDeletion.test.ts` places a platform-admin row first and uses a one-user chunk to prove the tenant member is deleted while the platform account remains. The destructive action was not invoked.
- Verification limit: handler tests use a deterministic local database double; deletion behavior has not been run against a Convex deployment.

## P2 — Future pending collections could block earlier office settlement (fixed)

- Evidence: `bills.settlePrevious` checked every non-void bill's payments before applying the selected period cutoff. A pending collection on a future-period bill therefore aborted settlement of earlier bills, even though that future bill was not a target.
- Risk: unrelated future collection work blocked a valid office workflow and could cause operators to repeat settlement attempts.
- Fix: period cutoff now excludes future bills before their payment rows are queried; all target bills still reject unresolved pending collections and preserve the existing settlement policy.
- Tests: `billsSettlement.test.ts` verifies older and selected bills settle while a future bill and its pending payment remain unchanged.

## P2 — Expense date validation accepted impossible calendar dates (fixed)

- Evidence: expense create/update validated dates only with a `YYYY-MM-DD` regular expression, accepting values such as `2026-02-30` and `2026-13-01`.
- Risk: invalid accounting dates could be stored and then normalized or omitted inconsistently by sorting and date-range summaries.
- Fix: create and update now validate both expense and due dates as real UTC calendar dates while preserving the existing canonical string format and empty optional due-date behavior.
- Tests: `expensesFinancial.test.ts` covers valid leap dates, impossible days/months, malformed formats, and canonical date shape.

## P2 — Expense updates could reassign records to archived categories (fixed)

- Evidence: expense creation rejected archived categories, but `expenses.update` checked only category tenant ownership and accepted an archived category ID.
- Risk: an expense could be newly classified under a category deliberately removed from active use, contrary to the create workflow.
- Fix: reassignment to an archived category is rejected. Existing expenses already using an archived category remain editable without changing their historical category association.
- Tests: `expensesMutationAuthorization.test.ts` covers archived-category reassignment denial and preserves edits to existing archived-category expenses; it also checks cross-tenant update/removal denial and field-role create denial.

## P2 — Tenant archive documentation contradicted access behavior (fixed)

- Evidence: schema and mutation comments called archiving cosmetic, while shared tenant guards and user-action checks block non-platform members of archived workspaces.
- Risk: maintainers could treat archive as a display-only flag and accidentally bypass the intended workspace lock.
- Fix: comments now state that data remains intact, tenant members are blocked, and platform admins retain access for inspection/restoration.

## P2 — Audit retention policy unclear (open)

- Admin history deletion exists; retention requirements are unknown. No behavior changed.

## P1 — Direct client and network queries exceeded route role boundaries (fixed in targeted handlers)

- Evidence: `/app/clients/:id` is limited to tenant admins and office operators, but `clients.get` and `clients.detail` accepted any recognized staff role. The latter returns linked identity, readings, bills, payments, and balance. Network/cabinet lists similarly relied on tenant scope without excluding collectors, even though their routes exclude that role.
- Risk: a caller with a valid tenant account but no route access could invoke public Convex endpoints directly; client financial/profile details and infrastructure metadata were exposed beyond the app's established role matrix.
- Fix: client full-record/detail reads now require client-management roles (customer callers remain limited to their linked record). Cabinet/network reads use the routed network-view role set; asset-mapping candidates remain limited to network managers. Overview now subscribes to an aggregate-only endpoint instead of receiving full client/cabinet documents for its count cards.
- Tests: `clientsAuthorization.test.ts` verifies field-operator/collector detail denial before client lookup; `networkAuthorization.test.ts` checks collector denial and routed network access; `overviewAuthorization.test.ts` confirms aggregate-only output and customer zeroing.
- Remaining: matrix coverage is partial. Client lists are intentionally still available to workflow roles that need them; endpoint-specific projections and route consumers need continued review. Overview aggregation still scans tenant rows and may need maintained counters for larger tenants.

## P1 — Task assignees were tenant-checked but not role-checked (fixed)

- Evidence: task create/template/update paths accepted any same-tenant user as an assignee, while `staffDirectory` offers only tenant admins, office operators, field operators, and collectors. `getVisibleTask` treated assignment as permission to read and change task status. Assignment notifications include task titles.
- Risk: a staff caller could assign internal work to a customer account; that customer could receive task content and, through direct public Convex calls, use assignee-based visibility/status permissions.
- Fix: a shared backend guard now limits assignees to the same staff roles and tenant used by the directory, including template defaults and reassignment. Task reads/mutations now reject non-staff before loading the task. Tenant-indexed list results for non-admins are also filtered to the caller tenant.
- Tests: `tasksAuthorization.test.ts` verifies customer and cross-tenant assignee denial, valid same-tenant staff assignment, template default denial, update denial, and customer task access denial.

## P1 — Expense read queries exceeded the Expenses route role boundary (fixed)

- Evidence: `/app/expenses` allows only tenant admins and office operators, but `expenses.list`, `listCategories`, and `summary` only excluded customer callers. Field operators and collectors could invoke the public endpoints directly and read tenant expense data/totals.
- Risk: internal operating costs and receipt metadata were available to tenant roles that have no Expenses workflow access.
- Fix: all three public read endpoints now use the existing `canManageExpenses` role policy. Tenant-scoped results and the tenant-admin mobile dashboard behavior are unchanged.
- Tests: `expensesAuthorization.test.ts` verifies field operator, collector, and customer denial before data queries, and verifies tenant admin/office operator reads remain available.
- Authorization coverage follow-up (2026-10-31): registered Convex-runtime tests now verify office operators cannot create, rename, archive, delete, or restore expense categories, with no category/expense/event changes. The existing office-allowed initial template seeding remains a separate documented policy. Expense create now also has public-handler coverage proving a foreign-tenant or other-user upload intent cannot be consumed or create an expense/event. No runtime authorization policy changed.

## P1 — Expense dashboards scanned large tenant history or disclosed protected totals (fixed in code; backfill rollout pending)

- Evidence: `expenses.summary` used an unbounded tenant-wide `.collect()` on every mobile dashboard read. `bills.expensesByCategory` read up to 1,501 tenant expenses, then failed closed above 1,500; it also only excluded customers and did not apply the Expenses route role gate.
- Risk: dashboard summaries would time out/exceed read limits as expenses accumulated, while field operators and collectors could read expense-derived category totals through direct Convex calls.
- Fix: introduced tenant-namespaced Aggregate keys by expense date/currency and category/currency, a source trigger wired to create/update/delete and seed mutation builders, and a resumable `backfillExpenseAnalytics` migration/readiness gate. Rolling windows and category chart use exact aggregate sums after readiness; before readiness bounded fallbacks return unavailable on overflow. Overview skips the query and hides the chart outside expense-manager roles; the server independently enforces `canManageExpenses`. Existing inclusion of both pending/paid rows, 1/7/31-day date windows, USD-only chart, and minor-unit sums are preserved.
- Tests: `expensesAggregateScale.test.ts` covers 1,501 records, migration gating, cross-tenant exclusion, currency/date/category changes, and deletion; `expensesAnalytics.test.ts` covers unauthorized roles. Hosted migration throughput, direct/legacy write coverage, and production reconciliation remain to be verified in a disposable deployment.

## P2 — Expense receipt blobs were orphaned by deletion or replacement (fixed)

- Evidence: `expenses.remove` deleted the expense row without releasing its attachment; `expenses.update` replaced `attachmentId` without checking the prior blob. The shared reference-aware cleanup helper already exists for cabinets, uploads, and tasks.
- Risk: storage accumulated unreferenced financial receipts, while naïvely deleting a blob could break a different tenant's record if storage IDs were shared.
- Fix: after a successful row delete/replacement, expense mutations call the shared cross-table/cross-tenant reference check and delete only when no record still points to the object.
- Tests: `expensesStorage.test.ts` covers deletion, replacement, and preservation when another tenant still references the blob.

## P2 — Web task editor could not clear an existing assignee (fixed)

- Evidence: `Tasks.tsx` represented a cleared picker as `assigneeId: undefined`, which Convex omits from optional mutation arguments; unlike the mobile editor, it did not send the explicit `clearAssignee` flag.
- Risk: operators could not unassign a task from the web UI, despite the backend supporting this operation.
- Fix: the editor now uses `shouldClearTaskAssignee` to send the explicit flag only when clearing an existing assignment. `tasks.updateDetails` rejects contradictory clear-and-reassign arguments before writing.
- Tests: task helper tests cover the clear predicate; `tasksAuthorization.test.ts` covers explicit clearing and conflicting payload rejection.

## Coverage note

This is a partial evidence-based audit, not a declaration that all routes, Convex functions, or business workflows are secure or complete. The targeted finance/AI matrix is in `authorization-matrix.md`; other handlers remain to be reviewed.

## P1 — Billing primitives accepted unsafe integer magnitudes (fixed in code)

- Evidence: meter write paths accepted integer values above `Number.MAX_SAFE_INTEGER`; `calculateReadingChain` accepted those values, and money conversion, multiplication, addition, and payment aggregations did not consistently reject results outside the exact integer-cent range.
- Risk: a large meter delta or legacy/extreme amount could be rounded by JavaScript, causing bills, balances, or collection summaries to be inaccurate while still appearing valid.
- Fix: reading-chain and public reading-write validation now require safe integer meter values. Money helpers and bill/payment aggregators fail closed on unsafe inputs/results. Existing units, tariffs, VAT rounding, and statuses are unchanged.
- Tests: regressions cover unsafe meter values, cents parsing/arithmetic/consumption multiplication, and malformed/overflowing bill and collection aggregates.
- Remaining: no production dataset was scanned for pre-existing unsafe values; these paths now fail rather than repair such rows. Fractional meter policy, rollover/replacement, VAT policy, mixed-currency account credits, and mutation concurrency still require the documented business/runtime decisions.

## P1 — Bulk collection and office-settlement totals needed fail-closed validation (fixed in code)

- Evidence: bulk approval returned one scalar sum over approved collections across bills without checking safe-integer overflow; office settlement separately summed approved payment rows without the shared bill/payment currency, tenant, client, and amount invariant.
- Risk: very large but individually valid collections could produce an inexact response total, while malformed stored rows could influence settlement/reconciliation.
- Fix: bulk approval now preflights the aggregate result before writes; office settlement validates every bill/payment relationship and uses the same checked aggregator as bill views.
- Tests: handler regressions verify overflow denial before any payment write and malformed historical collection denial before settlement writes.
- Remaining: in-memory handler doubles do not establish Convex OCC or transaction rollback under concurrent execution; verify in a disposable Convex runtime before production reliance.

## P1 — Percentage tariff conversion used an inexact floating intermediate (fixed in code)

- Evidence: `resolveServicePrice` calculated percentage overrides as `(official * percent) / 100` using `number`; reproduction with `official=9,007,199,254,740,950` cents and `percent=3` returned `270,215,977,642,228` cents, while exact half-up arithmetic returns `270,215,977,642,229`.
- Risk: a tariff-derived line could be off by one or more cents for sufficiently large values despite integer-cent storage.
- Fix: positive integer percentage pricing now uses exact `BigInt` multiplication/division and the existing half-up rounding rule; unsafe official inputs and outputs fail closed. Fixed overrides also require safe integer cents. Existing percentages and rounding semantics are preserved.
- Tests: cover the reproduced one-cent mismatch, half-cent rounding, unsafe official values, and computed prices outside safe-integer range.
- Follow-up: fractional VAT precision was subsequently resolved by treating the accepted JavaScript numeric rate's decimal string as the configured decimal rate and applying exact positive half-up rounding. See “VAT and generated consumption metadata” below. This preserves the existing rounding behavior rather than defining a new rate policy.

## P1 — VAT and generated consumption metadata were not exact/complete (fixed in code)

- Evidence: `computeBillLines` rounded VAT with a floating-point multiplication despite accepting decimal VAT percentages, and bills generated from per-switch `sw:*:kwh` draft lines did not populate the bill-level `kwh` field (that field was set only by the legacy aggregate-consumption path).
- Risk: large financial values could produce a one-cent VAT discrepancy, invalid VAT data could silently suppress tax, and generated consumption bills were missing their billed-consumption summary metadata even though the line amount was correct.
- Fix: VAT now uses exact decimal-rational `BigInt` arithmetic with positive half-up rounding and enforces the existing 0–100% setting bounds at the calculation boundary. Bill calculation derives its aggregate kWh metadata from the actual per-switch consumption lines without duplicating charges; malformed negative/non-finite quantities are rejected.
- Tests: exact percentage cases (including decimal, scientific notation, and large safe integer cents), invalid rates/quantities, and an end-to-end period bill generation test covering kWh rate conversion, VAT, cached balance update, and idempotent retry.
- Remaining: no production data was read or corrected. Meter rollover/replacement and mixed-currency scalar cache semantics remain explicit policy/data-model limitations documented in the payment workflow.

## P1 — AI Analyst exposed stale and cross-currency financial totals (fixed in code)

- Evidence: `analyst-query.ts` allowed provider-facing selection/filtering/aggregation of cached `clients.balanceDue`; `buildOverview` summed all bill/payment/expense minor units into single numbers regardless of currency; overdue amount summed full bill totals and did not subtract approved payments.
- Risk: AI-generated rankings and summaries could use stale cache values, treat unlike currencies as additive, and overstate overdue receivables for partially paid bills.
- Fix: removed the cache field from the AI query allowlist and updated the semantic dictionary; overview billed/collected/pending/expense/outstanding/overdue totals are now grouped by currency. Outstanding and overdue derive from non-void bills less approved payments (pending collections remain reservations, not received amounts). Invalid/inconsistent financial sources fail closed.
- Tests: AI query validation rejects `clients.balanceDue`; overview handler tests cover currency separation, stale cache exclusion, partial overdue due, pending reservation exclusion, and cross-currency collection/expense totals.
- Snapshot reads now cap each request at 250 rows and 2 MiB and project only the Analyst resource allowlist, omitting client contact/address and unrelated fields. The full in-memory snapshot also stops above 10,000 total documents and fails visibly rather than silently truncating. `analystSnapshotRuntime.test.ts` verifies the registered query's tenant scope and PII omission; `analystSnapshotBounds.test.ts` covers the total-row and split-required bounds.
- Scale follow-up (2026-10-20): general overview questions now call existing bounded/aggregate-aware summary endpoints and do not load the full snapshot; source-level unavailable states remain explicit. Detailed `queryData` and `insights` still depend on a full in-memory tenant snapshot and fail closed above 10,000 documents. Replace those detailed tools with question-scoped indexed queries and maintained insight aggregates before enabling complete AI analysis for 100k-client/million-bill tenants. The action was verified with mocked providers and handler tests; no live AI provider or production data was accessed.

## P1 — Overview billed-period summary combined currencies (fixed in code)

- Evidence: `bills.totalsByPeriod` reduced all non-void bill totals to one scalar, and `Overview.tsx` formatted that scalar using the tenant's current default currency. Bill rows preserve their historical currency, so USD and LBP values could be represented as one false amount.
- Risk: the billed and paid KPI cards could misstate financial totals for tenants with historical mixed-currency records.
- Fix: period totals are grouped by bill currency and the Overview renders each currency separately. `bills.totalsByPeriod` now uses the same validated period aggregate as Overview after backfill readiness; pre-rollout it reads at most 8,001 period bills and returns an explicit unavailable state above 8,000 rather than a partial sum or an unbounded query. Aggregate results preserve alphabetical currency order and fail closed on unsafe totals/counts. Invalid/overflowing amounts fail closed.
- Tests: `billsTotalsByPeriod.test.ts` verifies currency separation, exclusion of void/foreign bills, amount validation, and the no-partial-results cap.
- Remaining: Overview's other historical analytics datasets and `bills.listPeriods` need continued bounded-query review; no production records were inspected.

## P1 — Bills worklist scanned the tenant's full payment history (fixed with bounded pages)

- Evidence: `bills.list` collected every bill in a selected period and then collected all approved and pending payments across the tenant to enrich those rows. A busy tenant could exceed Convex's per-function read/return limits, preventing Bills from loading; returned datasets and frontend filtering grew with tenant history.
- Fix: the Bills query now cursor-paginates at 25 bill rows and enriches only that page with a shared 3,500-payment read budget. When a page exceeds the payment budget, affected rows omit payment totals and display an explicit unavailable state; collection, override, void and payment-dependent status actions are disabled for those rows. Bills filters/search explicitly describe that they currently cover loaded rows.
- Tests: `billsListPagination.test.ts` covers tenant/customer scope, cursor progression and page cap, approved/pending/rejected arithmetic, and shared-budget fail-closed behavior.
- Remaining: order is deterministic within each fetched page but follows the existing period/status index across pages, not a globally bill-number-sorted cursor. `listPeriods`, client bill histories, and print/detail enrichment still need separate scale review. No production runtime/OCC behavior or data was exercised.

## P1 — Overdue ageing scanned unbounded ledgers and Overview assumed the wrong response shape (fixed in code)

- Evidence: `bills.overdueAgeingSummary` collected every open and partial bill plus every tenant approved and pending payment. Separately, Overview asserted this currency-grouped query returned `{amount,buckets}` at the top level, while the backend actually returns `{count,currencies:[{currency,amount,buckets}]}`; any non-empty result could render undefined fields and invalid chart widths.
- Risk: large tenants could lose the overdue report to Convex read limits, and ordinary overdue data could crash or misstate the Overview card. Combining currencies would also make the ratio meaningless.
- Fix: overdue bill candidates use the tenant/status/due-date index, and fallback payment history is fetched only through each candidate's bill/status index. Once period payment validation and the resumable `backfillOverdueBills` are complete, both summary endpoints use tenant-namespaced currency/due-date range aggregates instead of a history scan. Bill/payment triggers update outstanding contributions transactionally; fallback behavior remains capped at 500 open plus 500 partial bills and 3,000 linked payments until readiness. The aggregate cutoffs match the existing 7/30/60-day bucket helper, and Overview renders each currency separately.
- Tests: handler tests cover currency-separated remaining due, bounded concurrent enrichment, fail-closed fallback caps, and unrelated tenant payments. `overdueAggregateScale.test.ts` seeds 501 overdue bills, verifies migration gating and exact results after backfill, then checks live approval/void/delete deltas. `bill-status.test.ts` covers threshold boundaries.
- Follow-up: the legacy `bills.overdueSummary` endpoint shares the same currency-aware implementation. No in-repository frontend consumer was found; external consumers should migrate from the old cross-currency scalar `amount` to `currencies`. Runtime test coverage does not establish hosted backfill throughput, transaction/OCC limits, imported-write trigger coverage, or million-bill reconciliation. No browser/E2E, hosted migration, or production operation was run.

## P2 — Bill-period directory enumerated the full tenant ledger (fixed in code; rollout pending)

- Evidence: `bills.listPeriods` collected all tenant bills to build month counts for web Bills and mobile Collections period selectors.
- Risk: lifetime bill history could exceed query read/return limits and break both period pickers.
- Fix: added a tenant-scoped `billDirectory` Aggregate keyed by year/month and bill ID, including void bills to preserve existing counts. The new resumable `backfillBillPeriodDirectory` gates its use; source triggers maintain insert/period-change/delete contributions. Ready reads find the min/max stored period and batch exact counts for month keys, capped at a 2,400-month range. Before readiness the 8,000-row fallback remains fail-closed; an implausibly wide period span also returns unavailable rather than partial results.
- Tests: `billPeriods.test.ts` covers fallback tenant counts/order, customer behavior, and no-partial-results overflow above 8,000. `billPeriodDirectoryScale.test.ts` covers aggregate-backed counts, void-bill inclusion, foreign-tenant exclusion, migration readiness, and live void/delete deltas with a bounded fixture. Large hosted backfill throughput is not established by local fixture size.
- Rollout risk: migration throughput, component contention, trigger coverage for external/direct dashboard writes, and exact reconciliation need disposable-deployment verification. No production migration or deployment was run.

## P1 — Overview analytics exceeded a single-query bill/payment cap (bounded dashboard behavior)

- Evidence: `bills.analytics` read up to 1,501 approved payments across the tenant lifetime, but used only rows linked to the six-month bill window. Unrelated old payments could mark billed/collected trend, current-month method totals, and collection health unavailable.
- Risk: active dashboard analytics disappeared as tenant history grew beyond one handler's read budget.
- Fix: `bills.analyticsPage` provides bounded cursor access for explicit consumers. The Overview uses `bills.analytics`, capped at 250 bills per month and 1,500 related approved payments total, and returns unavailable above the cap rather than auto-draining an unbounded six-month cursor. Both analytics paths now enrich four bill payment histories concurrently, eliminating up to 1,500 sequential indexed-query waits without raising their existing payment-read ceilings. This bounds dashboard subscriptions but does not provide exact charts for high-volume periods; a maintained aggregate is required for that.
- Tests: `billsAnalytics.test.ts` covers exact totals under bounded concurrency, >250 bill cursor traversal, per-request payment overflow, currency refusal, and invalid associations. Handler tests do not simulate OCC or production runtime costs; one bill with more than 1,500 approved payments remains unavailable.

> Follow-up (2026-10-20): the bounded endpoint remains the pre-migration fallback, but the Overview now uses gated invoice-period aggregates after `backfillPeriodBills`, `backfillPeriodPayments`, and `validatePeriodPaymentTotals` complete. See the P1 high-volume finding at the top of this document. This does not fix bounded overdue ageing or per-client balance reads.

## P2 — Overview expense chart collected the complete tenant ledger (fixed with explicit bounds)

- Evidence: `bills.expensesByCategory` collected every tenant expense, then looked up each distinct USD category individually. Overview also asserted a bare array response instead of consuming an inferred result contract.
- Risk: lifetime expense history could exceed Convex read/byte limits; unsafe cents or a legacy cross-tenant category association could produce misleading chart totals.
- Fix: the query reads at most 1,500 tenant expenses, validates USD amounts and the tenant ownership of every referenced chart category, checks aggregate safe-integer bounds, and returns unavailable rather than partial output. Overview now uses inferred types and distinguishes unavailable from no expenses.
- Tests: `expensesAnalytics.test.ts` covers tenant/currency filtering, exact aggregation, history overflow, invalid amounts, foreign category references, and customer behavior.

## P2 — Overview client/cabinet cards stop at 1,000 records (bounded; aggregate follow-up required)

- Evidence: `overview.summary` read at most 1,001 full client or cabinet records, then returned unavailable above 1,000.
- Risk: dashboard cards stopped working for larger tenants despite needing only counts and status categories.
- Fix: `overview.summary` remains tenant-indexed and bounded to 1,000 rows per table, returning unavailable beyond the ceiling rather than scanning all 100k clients. Status-only cursor endpoints are available and cap pages at 250, but the current Overview does not consume them; draining hundreds of pages for exact counts would create excessive reactive work. Exact high-volume counts require maintained aggregates with complete write-path coverage, backfill, and reconciliation.
- Tests: `overviewRuntime.test.ts` verifies the 1,000-row refusal boundary, bounded status-page cursors, no PII in results, and customer denial. The current tests do not verify an aggregate/backfill design.

> Follow-up (2026-10-20): tenant status aggregates and resumable client/cabinet backfills are present from the prior batch. Once both migrations complete, `overview.summary` returns exact counts without reading all clients/cabinets. Before that gate is ready, the bounded fallback can still return unavailable. `overviewAggregateScale.test.ts` exercises 1,005 rows, but hosted migration/runtime verification remains outstanding.

## P1 — Payment totals trusted contradictory bill-linked history (fixed in code)

- Evidence: payment recording and approval aggregate rows through the `by_bill` index. Before this fix, they validated amount/status and the target payment's relationship, but did not validate tenant, client, and currency metadata on every other payment returned for that bill. A malformed legacy row could therefore distort remaining-due or already-approved calculations.
- Risk: an inconsistent historical row could cause a valid collection to be rejected, allow an incorrect payment amount to be approved, or yield a misleading bill/balance transition.
- Fix: all bill-linked payment history used by `payments.record`, `approve`, `approveMany`/`approveAll`, and the internal approval path is now checked against the bill's ID, tenant, client, and currency before aggregation. Existing 8,000-row bounds remain unchanged; this does not rewrite or repair legacy records.
- Tests: `paymentsFinancial.test.ts` covers mismatched tenant, client, and currency history for recording and approval, asserting no payment status, bill, balance, or event writes occur.
- Remaining: Convex transaction/OCC behavior and production read-byte costs require a disposable deployment; inconsistent legacy records need a separately authorized repair process.

## P0 — Physical customer-data erasure is blocked pending retention policy

- Evidence: `clients.remove` intentionally archives a customer and preserves bills/payment history. The Users screen now supports deleting a customer's portal login independently, with an explicit option to archive or leave the linked customer active but unlinked; neither choice deletes the customer record or financial/audit history.
- Risk: physically erasing a customer and cascading through bills, payments, collections, readings, and audit events could invalidate receivables and provenance. The repository still has no approved retention/anonymization policy defining what may be erased or retained.
- Safe current behavior: use `users.deleteUser` for portal-account removal and optional customer archival, and retain all ledger/audit rows. Physical customer-record erasure remains blocked until retention, anonymization, reference cleanup, and storage/history policies are approved.

## P1 — Office settlement read unbounded client/payment history (fixed with atomic refusal caps)

- Evidence: `bills.settlePrevious` collected every bill for the client and then collected payment history for each prior bill before generating settlement payments and refreshing the cached balance.
- Risk: a long-lived client could exceed Convex's read limits or create an oversized single transaction; there was no explicit preflight cap for the settlement scan.
- Fix: the handler now caps client history at 1,000 bills and shares the existing 8,000-document client-balance budget across bill discovery, per-bill payment validation, and canonical balance refresh. It refuses oversized history before settlement writes; no partial batch semantics or financial policy changed.
- Tests: `billsSettlement.test.ts` covers bill-history and payment-history overflow with no settlement entries or events created, plus existing future-pending and malformed-history cases. The local handler double does not prove transaction rollback/OCC.

## P1 — Collection review loaded and enriched an unbounded tenant history (partially fixed)

- Evidence: `payments.listWithBill` collected every tenant payment and joined bills, collectors, and per-client network assets before returning the complete result to the web Collections and mobile Approvals screens.
- Risk: read cost and response size grew with the tenant's lifetime payment history; a tenant beyond Convex's per-function limits could lose the entire review screen, and the frontends needed all rows in memory to offer bulk actions.
- Fix: added `payments.listWithBillPage`, tenant/status/time and client/tenant/time indexes, and page-only enrichment. The current backend page cap is 50 rows to keep client/asset/bill/collector joins under a bounded read budget. Web and mobile review screens cursor-paginate and label bulk actions as loaded-page actions while more rows remain. The web Collections screen now uses client identity joined to each bounded payment page rather than subscribing to `clients.list`. The mobile dashboard uses indexed selected-period aggregation with a 1,000-row cap and returns explicit overflow instead of partial totals. Tests cover tenant scoping, cursor progression, page-size cap, corrupt cross-tenant client links, customer denied rows, and role denial.
- Follow-up: before the payment-total backfill completes, `totalsByCurrency` scans at most 8,001 tenant payment rows and returns unavailable above 8,000; it never emits a partial sum. Once `overviewRollups:backfillPayments` is complete, the tenant-namespaced Aggregate provides exact per-currency/status sums and counts without reading payment history. `paymentsAggregateScale.test.ts` verifies the 8,001-row readiness transition, rejection/deletion changes, and contribution cleanup through tenant deletion and wrapped platform purge while preserving another tenant's totals. Other overview/analytics queries may have independent unbounded scans; no truncation or cached-balance approximation was introduced. Deployed migration completion, any out-of-band direct database writes, and reconciliation remain rollout checks.

## P1 — Collector bill worklist exposed to non-collecting staff and performed unbounded scans (fixed with permission parity and fail-closed limits)

- Evidence: `bills.listCollect` and `bills.collectScope` rejected customer accounts but otherwise allowed all recognized staff roles. In contrast, collection recording and review APIs use `canCollect`, which is restricted to collectors and tenant/platform admins. The worklist also collected all period open/partial bills, user zone assignments, tenant cables/switches/cabinets needed for zone matching, and every payment linked to each visible bill.
- Risk: office/field roles could read client contact and receivable metadata outside their intended collection role; large tenant tables could exhaust read budgets or return excessive payment data.
- Fix: both endpoints now enforce `canCollect`; the assignment scan is capped at 100, each topology table at 2,000, each status bill scan at 1,000, and each page's payment enrichment at 3,500 shared rows. Visible bill-client links are verified against tenant scope. Overflow or corrupt links return an explicit unavailable result and no partial page/totals. Mobile Collections shows the unavailable state instead of an empty worklist.
- Tests: `billsCollectScoping.test.ts` covers office/field denial, tenant/zone behavior, each safe cap, partial-page suppression, scope-query overflow, and cross-tenant client-link rejection. After this batch, the full local suite passed (102 files/859 tests), both web and mobile TypeScript checks passed, production build passed, lint had 0 errors/151 warnings, and diff whitespace validation passed.
- Remaining: the bounded worklist still recomputes and sorts its selected period up to 2,000 bills for each page; replace this with indexed streaming/continuation design if real tenant volume approaches the cap. Live Convex read-limit/concurrency behavior and device UX remain unverified.

## P1 — Task enrichment trusted legacy cross-tenant user/photo references (fixed defensively)

- Evidence: `tasks.list` correctly scoped task rows by tenant, but `enrichTask` loaded `creatorId` and `assigneeId` and returned their names without verifying those user rows shared the task tenant. Completion-photo enrichment also trusted every `taskId`-indexed row and used an unbounded collect.
- Risk: a malformed/legacy task association could expose another tenant's user name/phone or a storage URL; excessive/corrupt completion-photo rows could inflate task-list reads.
- Fix: joined creator/assignee identities are redacted unless their tenant matches the task; list enrichment reads at most six completion-photo rows and resolves at most five. Retry and deletion paths now use the same six-row overflow probe, reject foreign-tenant photo links, and refuse corrupt over-limit records before task deletion. Existing task/photo authorization is unchanged.
- Tests: `tasksAuthorization.test.ts` verifies foreign creator/assignee redaction; `tasksCompletionPhotos.test.ts` covers over-limit and cross-tenant retry denial; `tasksBulkDelete.test.ts` verifies a foreign photo link leaves tenant tasks untouched. No production records were inspected; handler tests do not prove deployed Convex runtime behavior.

## P1 — Web task board loaded and enriched the full tenant task history (partially fixed)

- Evidence: web `/app/tasks` called `tasks.list`, which collected all tenant tasks for admins or all caller-created/assigned tasks for staff, enriched each task and image, and sorted the complete set in one Convex query.
- Risk: a large task history could exceed Convex read/response budgets and make the board/list page unavailable; actor-side filters and board statistics also forced the full payload to the browser.
- Fix: added indexed descending `tasks.listPage` feeds (tenant feed for admins; tenant+assignee and tenant+creator feeds for staff), capped each request at 50 rows, and added an explicit web Load more interaction. Role-specific server checks prevent non-admins requesting the tenant feed. Web filters/statistics identify loaded-page scope while older pages remain.
- Tests: `tasksListPagination.test.ts` verifies tenant/identity indexes, role/feed mismatch denial, customer empty page, newest-first cursor continuation, and page-size cap.
- Fix follow-up: mobile Tasks now uses the same bounded tenant/assignee/creator cursor feeds; mobile home consumes a compact indexed summary capped at 1,000 open tasks and renders unavailable above that limit. The legacy one-shot `tasks.list` now fails above 100 rows per source rather than scanning/enriching all history. The new indexes and cursor behavior still need disposable runtime/deployment verification; exact larger summaries require a materialized aggregate. Older mobile bundles may require an update when their task history exceeds the cap.

## P2 — Cabinet selectors and labels depended on a full tenant directory (fixed)

- Evidence: Clients, Uploads, and mobile Scan called one-shot `cabinets.list`; `CableDetailsDialog` loaded the same full table only to resolve one cabinet code. These consumers would fail at the new 1,000-row compatibility ceiling and previously created unnecessary reactive subscriptions.
- Fix: added indexed, tenant-scoped `cabinets.searchOptions` (20-result cap, selected same-tenant result retention, optional kind filter); migrated those selectors to server-side code-prefix search. `aiReading.listUploads` joins cabinet labels for its existing 50-row recent feed, and `network.getTvCable` joins only its referenced cabinet code. The user-visible search is code-prefix based; name/location search over very large directories remains a product/index decision.
- Tests: `cabinetDirectoryPagination.test.ts` verifies selected-row retention, type/tenant filtering, and customer denial. Focused cabinet and topology tests passed. Live read-budget measurements and large deployed indexes remain unverified.

## P1 — Expenses screen loaded and enriched the complete ledger (fixed with page-scoped UX)

- Evidence: the web Expenses screen subscribed to `expenses.list`, which collected the full tenant ledger and generated attachment URLs for every row before local filtering.
- Risk: tenants with large expense histories could exceed function/response limits; opening the screen also caused needless storage URL work. A first-page-only total would be financially misleading.
- Fix: added a tenant/date-indexed 50-row `expenses.listPage`; only visible rows are enriched and only their attachment URLs are resolved. The screen labels totals as loaded-row totals until all pages are exhausted, and identifies filters, selection, and CSV export as loaded-row scoped. Legacy `expenses.list` now fails closed above 1,000 rows.
- Tests: `expensesPagination.test.ts` covers tenant isolation, cursor progression, page-only attachment URL resolution, and legacy overflow rejection; `expensesAuthorization.test.ts` includes authorization denial for the page endpoint.
- Remaining: exact all-time multi-currency totals without loading every page need a maintained/reconciled aggregate with complete mutation-path coverage. No schema migration or aggregate shortcut was introduced.

## P1 — User administration loaded the complete user table (fixed with cursor feed)

- Evidence: `/app/users` subscribed to `users.list`; tenant and platform-overview branches collected complete user sets before rendering a local DataTable.
- Follow-up: the platform tenant directory also had unbounded consumers in tenant management, workspace switching, and the Users page. `tenants.listPage` now pages by `by_name` at 50 rows; the legacy endpoint is capped at 500 and fails closed. User pages resolve labels only for rows on the current page. Remaining risk: picker search only covers loaded tenant pages; a dedicated indexed server-side tenant-name search may be needed if platform tenant counts become large.
- Risk: a large tenant with many customer portal accounts or a platform with many users could exceed query/response limits and block administration. Local search/filtering also forced all account PII into the browser at once.
- Fix: `users.listPage` returns at most 50 records per cursor page with caller-derived tenant scope; global paging is available only to platform admins. The UI adds an explicit load-more state and states that local search/filters cover loaded rows. Legacy `users.list` now fails closed above 1,000 rows.
- Tests: `usersTenantsAuthorization.test.ts` covers tenant cursor pages, ignored foreign scope arguments, platform overview behavior, office denial, and compatibility overflow.
- Remaining: deployed index/query performance and authenticated browser behavior remain unverified. Platform overview remains intentionally global for platform administrators, but payloads are bounded per page.

## P1 — Tenant admin without a tenant could enumerate the global user directory (fixed in code, 2026-10-21)

- Evidence: `users.listPage` used a null `scope` to choose an unindexed global query. A `tenant_admin` record missing `tenantId` therefore followed the same branch as a tenant-less platform administrator.
- Risk: a malformed/orphaned tenant-admin account could read user names, contact details, roles, tenant IDs, and forced-password state across tenants.
- Fix: tenant administrators now fail closed when no tenant is assigned; only a platform administrator may use the global overview query. Tenant-admin legacy `users.list` already returned an empty list in this case.
- Tests: `usersTenantsAuthorization.test.ts` asserts a tenant-less tenant admin receives an error before any directory query. `usersTenantlessScopeRuntime.test.ts` exercises the registered Convex handler and schema-aware query path, while verifying the platform-admin global page remains available.
- Remaining: deployment/runtime authorization and pagination behavior have not been tested against a hosted Convex deployment.

## P1 — Bills pagination could scan an excessive void-heavy period (bounded in code, 2026-10-21)

- Evidence: `bills.list` cursor-paged rows by tenant/client and period, but the default worklist filters void bills after the index range. A period with a large void-to-active ratio could scan many index rows to fill a small page.
- Fix: each Bills request remains capped at 25 results and now sets Convex `maximumRowsRead` to 500 and `maximumBytesRead` to 2 MiB. Explicit filters remain index-constrained; the default non-void behavior is preserved.
- Tests: `billsListPagination.test.ts` verifies server page size, index scope, and read-budget options. Convex's paginated query API supports row/byte read ceilings; see [pagination](https://docs.convex.dev/database/pagination) and [index/query performance](https://docs.convex.dev/database/reading-data/indexes/indexes-and-query-perf).
- Remaining: local tests do not measure deployed read/byte accounting or million-bill latency.

## P1 — User accounts had no safe removal workflow (implemented, 2026-10-21)

- Evidence: the Users screen supported creation and password reset only. Removing a customer portal login independently from the customer/ledger would otherwise risk orphaning customer access or deleting financial history.
- Fix: tenant admins may remove same-tenant non-admin accounts; platform admins may also remove tenant-admin accounts when at least one other tenant admin remains. Platform-admin and self-deletion are denied. Auth sessions are invalidated, bounded auth credentials/verification codes, user notifications and zone assignments are removed, the linked client is unlinked, and an optional choice archives that client. Bills, payments, readings, tasks, and audit history remain untouched.
- Tests: `usersDelete.test.ts` uses the registered Convex mutation/runtime to verify archive vs unlink behavior, retained bill/history data, account credential cleanup, bounded auth-session cleanup, and cross-tenant denial; action tests verify authorization precedes account cleanup.
- Remaining: task/payment/audit rows intentionally retain historical references to the removed user ID; presentation should continue to tolerate missing actors/assignees. No production accounts were modified.

## P2 — First-admin bootstrap scanned every user (fixed with role index)

- Evidence: `users.bootstrapAdmin` collected the complete `users` table to detect any already-assigned role.
- Risk: the first-admin claim could exceed read/time limits when a deployment accumulated many roleless accounts. The full scan was security-significant because it included phone-only users, so replacing it with the old email-index check would reintroduce privilege escalation.
- Fix: added `users.by_role` and queries its bounded role range for one existing role-bearing account. Roleless accounts do not appear in that range; all current role enum values do.
- Tests: `usersBootstrapBounds.test.ts` validates a 20,000-row roleless population without calling `collect`, and blocks bootstrap when an existing tenant-admin role is indexed.
- Remaining: the additive index must be deployed/backfilled before this code is used in a live deployment, and concurrent initial claims still require disposable Convex runtime verification.

## P1 — Tenant stats and tenant deletion scanned unrelated/full tables (fixed in code; index rollout pending)

- Evidence: `tenantAdmin.stats` collected complete tenant histories across every registered data table, and tenant deletion collected all counters then filtered by a tenant key prefix. Notifications already had a tenant field but no tenant index, so deletion used an unindexed global filter.
- Risk: the platform tenant data dialog could exceed Convex read/byte limits for tenants with large ledgers; deletion cost for one tenant grew with unrelated tenants' counters and notifications.
- Fix: tenant stats now read only the categories displayed by the UI, through indexed tenant ranges capped at 501 rows; it reports exact counts through 500 and `500+`, with users explicitly unavailable when overflow prevents excluding platform-admin context rows. Added `notifications.by_tenant`; cleanup uses tenant indexes and `counters.by_key` range. A follow-up found two tenant-owned tables missing from the cleanup registry: `billGenerationJobs` and `taskCompletionPhotos`. The former is now deleted through its existing tenant-prefixed period index; the latter now has an additive `by_tenant` index and its storage IDs go through the shared global-reference check.
- Tests: `tenantStatsBounds.test.ts` covers per-category cap/exact/lower-bound behavior and exclusion of platform contexts; `tenantDeletion.test.ts` verifies target-tenant notification, counter, generation-job, and completion-photo cleanup, preservation of foreign rows and shared photo storage, plus platform-admin exclusion.
- Remaining: additive notification/photo-index deployment and destructive cleanup behavior require disposable Convex runtime verification. No tenant deletion or production operation was run.

## P1 — Tenant deletion could finalize after exhausting its action chunk cap (fixed in code)

- Evidence: `tenantAdmin.deleteTenant` previously broke after its 10,000-iteration cap and finalized the tenant row even if every returned chunk still contained rows. A very large tenant could therefore retain orphaned records.
- Risk: incomplete irreversible deletion could leave financial and identity records without a workspace owner.
- Fix: each invocation now handles at most 100 chunks and returns `complete: false` without finalizing when work remains. The UI continues bounded invocations and allows a platform admin to resume after interruption. Before cleanup, a mutation marks the tenant archived and records `deletionStartedAt`; shared tenant resolution blocks normal tenant requests and platform-admin overrides for that workspace. Restore is rejected once deletion starts.
- Verification: action resume/cap, role scope, and tenant availability regression tests; full suite and typecheck/build results are recorded in `test-coverage.md` after the current batch.
- Remaining: no tenant was deleted; deployed Convex runtime, concurrent scheduled-worker behavior, and recovery from an interrupted deployment remain unverified.

## P1 — Scheduled AI and reminder workers could claim queued work during tenant deletion (fixed in code)

- Evidence: the scheduled AI worker chose the globally oldest pending/stale upload without checking whether its tenant was being deleted; WhatsApp retry dispatch claimed pending message rows without checking tenant lifecycle state.
- Risk: after deletion was confirmed, background work could still send tenant data to an AI provider or start a reminder request while cleanup was removing records.
- Fix: AI queue selection scans a bounded window and skips deleting tenants; claim and upload-context reads recheck tenant lifecycle. WhatsApp claim and render reads reject deleting tenants.
- Tests: AI queue selection and skip behavior; WhatsApp claim denial and render denial after deletion starts.
- Remaining: an external provider request already in flight cannot be cancelled. Hosted scheduler/OCC races remain unverified.

## P1 — Internal demo reset omitted application tables and retained storage blobs (fixed in code; destructive runtime unverified)

- Evidence: `platform.PURGE_TABLES` did not include newer bill-generation, upload-intent, task-photo/template, message-template/log, or job-log tables. The purge deleted attachment-owning rows without checking whether their global storage IDs remained referenced or deleting unreferenced blobs.
- Risk: a reset could leave tenant/business rows behind, producing inconsistent demo state, and could retain private files or delete files still referenced by another row if cleanup were added naively.
- Fix: added every current application schema table to the internal reset registry and route storage-bearing rows through `deleteStorageIfUnreferenced` after deleting their owner row. Shared files remain until their last application reference is removed.
- Tests: `platformPurge.test.ts` verifies newer-table coverage and shared-vs-orphan blob behavior. No reset action was run.
- Aggregate cleanup follow-up: `paymentsAggregateScale.test.ts` invokes the registered tenant deletion chunk and platform purge chunk after backfilling payment totals; both remove only the targeted tenant's payment contributions. No live destructive operation was run.
- Remaining: the purge is destructive and unbounded as a whole (it loops over bounded chunks); it remains internal/demo-only. Verify the full reset in a disposable Convex deployment before relying on it, and never invoke it on production data.

## P2 — Overview exposed demo seeding to roles rejected by its backend (fixed)

- Evidence: the Overview rendered “Load demo data” for tenant admins and office operators, while `demo.createDummyData` rejects every role except platform admin because the action creates a workspace and accounts with deterministic demo credentials.
- Risk: authorized non-platform staff were offered an action that always failed; broadening backend access would expose a known-password account-creation flow and was not appropriate.
- Fix: the Overview now uses a narrowly scoped role predicate that exposes the action only to platform admins. The backend authorization remains unchanged and authoritative.
- Tests: the role-predicate matrix covers platform admin, all other known roles, and missing role; direct action-handler tests verify unauthenticated and non-platform roles fail before mutation side effects.

## P2 — Demo seeding discarded valid existing actor IDs (fixed)

- Evidence: `demo.createDummyData` skipped any account whose phone already existed, without retaining its ID. Later seed steps used that map as the reading recorder and collection actor, and the recorder field ended with an unsafe `any` cast.
- Risk: rerunning demo setup could fail partway through or submit an absent/incorrect actor; an existing phone with a different tenant or role was silently treated as reusable.
- Fix: use generated `Id<"users">`/`Id<"tenants">` and role types for the actor map, retain IDs for same-tenant same-role accounts, and reject conflicting account ownership before creating demo assets. Missing required actor IDs now fail explicitly.
- Tests: the demo access suite verifies that a conflicting cross-tenant phone is rejected before asset seeding. Demo seeding itself was not run against a deployed workspace.

## P2 — AI Analyst could repeat bounded indexed reads and overrun its action window (fixed in code)

- Evidence: `analyst.queryPage` and `ask.loadQuery` bounded each individual query to 5,000 records/8 MiB, while the model loop could execute up to six tools per round across twelve rounds. Provider requests had a 120-second per-request timeout but no total action deadline. Repeated queries multiplied database reads and serialized data, while slow sequential rounds could exceed the action window.
- Risk: repetitive or slow model responses could consume excessive Convex read/action time, memory, and provider context despite each individual request being bounded.
- Fix: `queryData` now has a 20-call, 5,000-record, and 8-MiB aggregate budget per analysis. Page size is reduced to the remaining row budget plus one detection row; budget overflow invalidates the whole query result and prevents subsequent reads. Analyst runs also stop at seven minutes, reserving 15 seconds for terminal status persistence; provider calls use no more than 120 seconds or the remaining run budget, whichever is smaller. Existing exact-scope tenant indexes and per-query limits remain.
- Tests: `analyst-query.test.ts` covers cumulative row/byte boundaries and terminal exhaustion; `ai-providers.test.ts` checks explicit provider timeout behavior and `analystOverviewScale.test.ts` checks timeout propagation. Full Vitest, typecheck, build, lint, and diff check passed. Hosted action timing, provider billing, and cancellation remain unverified.

## P2 — Collapsed Full Network over-magnified aggregate feeders (fixed)

- Evidence: browser review of the signed-in 51-cabinet workspace showed `Collapse all` left three top-level feeder bubbles and auto-fit raised zoom to 195%; the large roll-up bubbles dominated the graph viewport.
- Impact: operators could lose the sense that the visible feeders summarize a larger network and the sparse overview looked awkwardly enlarged.
- Fix: auto-fit now limits sparse views (eight or fewer visible cabinets) to 135%; larger graphs retain the existing fit range and users can still zoom manually.
- Verification: local browser displayed three roots at 106%, then all 51 cabinets at 72%; focused regression tests and root typecheck passed. No 575-cabinet authenticated browser run was available.

## P1 — Legacy aggregate bill calculation accepted invalid kWh (fixed in code)

- Evidence: `computeBillLines` accepted fractional or negative values through its legacy aggregate `kwh` input. A negative value could produce a negative consumption line; fractional consumption could be rounded by money multiplication instead of rejected.
- Risk: malformed legacy callers could create incorrect consumption charges even though meter readings are restricted to non-negative safe-integer kWh.
- Fix: the calculator rejects any non-null aggregate kWh that is negative, fractional, non-finite, or outside the safe-integer range before calculating lines. Existing tariff and rounding behavior is unchanged.
- Tests: `billing.test.ts` covers negative, fractional, NaN, Infinity, and unsafe aggregate kWh values.
- Remaining: public bill generation uses per-switch reading lines; hosted Convex transaction behavior and production records were not exercised.

## P2 — Expenses table/filter wrappers were unbalanced (fixed)

- Evidence: the filter row remained open through the table and its card wrapper was not closed before the following dialogs; full ESLint reported a JSX parsing error in `src/pages/app/Expenses.tsx`.
- Risk: lint could not validate the repository, and the filter/table panel structure was fragile during the recent responsive toolbar adjustment.
- Fix: closed the filter row before the table and preserved the existing card boundary and bulk-selection controls.
- Verification: full ESLint now completes with 0 errors; production build and typecheck also pass.
- **P1 — Task notifications trusted stored recipient links (fixed in code, 2026-10-23):** `notifyTaskEvent` previously converted helper-produced strings to user IDs and inserted notifications without checking whether the recipient still existed or belonged to the task tenant. A stale/corrupt cross-tenant creator reference could disclose a task title/status to a foreign account; a same-tenant customer link could disclose staff task content. The shared writer now normalizes recipient IDs and requires an existing same-tenant staff user. Runtime regression verifies foreign and customer recipients are skipped. Existing task assignment authorization remains the primary write policy; hosted legacy-data prevalence and runtime verification remain outstanding.
