# Engineering changes

## 2026-12-08 — Split page modules, slow motion, and audit Settings/Bills

- Moved page-local presentational pieces and shared types out of the page-level monoliths into per-page modules under `src/pages/app/`: `bills/` (detail dialog, kind), `cabinet-detail/` (asset actions, confirm dialogs, types), `cabinets/` (connections table, cabinet types), `client-detail/` (types), `clients/` (types), `collections/` (types), `expenses/` (UI helpers), `history/` (utils), `job-status/` (utils), `network-map/` (summary, types), `network/` (types), `readings/` and `readings-worksheet/` (types), `settings/` (settings form, types), `tenants/` (stats, types), `uploads/` and `users/` (types). Page behavior, queries, mutations, route registration, and authorization checks are unchanged; the extraction is a file-boundary change only.
- Removed imports orphaned by that extraction across `Bills`, `Cabinets`, `CabinetDetail`, `ClientDetail`, `Expenses`, `Network`, `Tasks`, and `settings/settings-form`, and restored `DropdownMenuItem` in `CabinetDetail`, which the cleanup had dropped while dropdown menu items remained in use.
- Reordered the administration group so Cron Jobs follows Tenants (directly above Settings), matching its operational grouping; visibility roles are unchanged and the nav test now asserts the `Users → Tenants → Cron Jobs → Settings` tail.
- Slowed the global interaction transitions and entrance motion in `src/index.css` (0.45–0.7s with an eased curve, light sweep at 14s) so the existing futuristic polish reads as intentional rather than jumpy. Reduced-motion behavior and layout are unchanged.
- Audited the Settings and Bills surfaces end to end: tenant scoping, role gates, input validation, bill/payment state transitions, bulk approval limits, and print/void/override boundaries. No P0/P1 security or financial-integrity defect was found. Applied two semantics-preserving authorization cleanups in `src/convex/settings.ts` and `src/convex/billNumbers.ts` that reuse the existing tenant/admin helpers.
- Residual risk recorded rather than changed: zero-zone collectors retain tenant-wide bill visibility under the existing UI contract. The Settings page's P2 layout/responsive polish remains open.
- Verification: `tsc -b` passed, full ESLint passed with 0 errors / 43 warnings (remaining warnings are the accepted `react-refresh/only-export-components` component/helper co-location), the canonical full suite passed (241 files / 1,674 tests), the production build passed, and `git diff --check` was clean. No schema, tariff, financial-rule, migration, or deployment change was made.

## 2026-11-15 — Place Dora demo cabinets on land and connect the demo trees

- Moved the seeded GPS clusters from the old west-of-Dora coordinates to three deterministic Dora-area zone centers, based on the Dora populated-place reference coordinate. Cabinet positions retain bounded seeded jitter so each run produces the same map.
- The electricity demo hierarchy now has one main root with zone mains below it. TV cabinets form a separate tree. Every parent link remains same-tenant and same-kind, matching the cabinet edit validation; the topology is explicitly illustrative.
- Added coordinate and topology regression tests, expanded the post-seed snapshot to report roots by kind and parent-type mismatches, and pinned all demo purge/seed/snapshot scripts to `.env.local` so they target the configured dev deployment.
- TDD: the coordinate and topology test files failed before their helpers were added. Focused tests passed (2 files / 6 tests) and root TypeScript passed. Reset/recreated only the configured Convex dev deployment; the live snapshot confirms 51/51 GPS points, 2 roots (one per kind), 49 parent links, and zero broken or cross-kind links. Reviewed the dev Network map: all 51 cabinets render in the Dora area. Production was not changed.

## 2026-11-08 — Expand spider nodes by click and correct cabinet detail connections

- Spider nodes now select and expand/collapse on click; the child-count badge remains an explicit keyboard-accessible control. Node scale uses configured switch amperage, and radial spacing was raised to keep the expanded branches readable.
- Cabinet Detail joins bounded cabinet summaries into the connection tree and advances topology pages until its focused cabinet is loaded. Missing focus data no longer falls back to an unrelated first page; cursor paging remains available for the rest of the network and suspended switches.
- Verification: focused topology, cabinet-tree, and Convex topology-summary tests passed (3 files / 32 tests); local browser verified spider expansion and Cabinet Detail focus on cabinet TV-006 from the last directory page. The map-tooltip regression now explicitly selects the Leaflet Map tab. Full Vitest passed (230 files / 1,636 tests). Root typecheck still fails on the pre-existing `cabinet-location.test.ts` permission fixture typing.

## 2026-11-08 — Keep photo review in place and improve network pickers

- AI Meter Photos now opens an authorized image URL in a modal dialog instead of a separate tab. The switch dialog is wider, scrollable on short screens, and stacks fields on narrow screens; dropdown labels are constrained to the picker width.
- Bounded tenant-scoped client options now search family names and normalized phone prefixes. Cabinet pickers accept name and bare code-token searches; mobile meter scan uses the same backend options and mobile client search already supports phone.
- Added runtime regressions for name/code-fragment cabinet lookup and phone-based client lookup. Focused test and browser verification are recorded in `docs/quality/test-coverage.md`.

## 2026-11-08 — Space spider branches and add canvas hand-pan

- Spider rings now compute radius from the tightest node spacing at each depth, so dense branches have room for cabinet labels; removed the repeated switch/client line in spider mode. Added a Pan canvas toggle: drag the diagram background to navigate without scrollbars, while the off state keeps cabinet nodes draggable.
- A dense 48-node regression now checks minimum same-ring spacing. Browser interaction and focused test results are recorded in the verification entry below.

## 2026-11-08 — Compact Network Map and add fullscreen navigation

- Replaced the four large count cards with a compact inline summary, reduced cabinet node scaling, constrained the diagram to its page width, and added a fullscreen diagram control. Fullscreen resize now refits after the browser updates the viewport; regular ResizeObserver changes no longer reset manual zoom, fixing spider zoom controls.
- Browser checked spider zoom-in, fullscreen entry/exit, 51-cabinet expansion, and responsive controls. Focused topology/i18n suites passed (2 files / 17 tests); scoped ESLint had 0 errors / 3 existing warnings. Root typecheck remains blocked by the pre-existing cabinet-location test fixture typing error.

## 2026-11-07 — Improve cabinet topology visibility and navigation

- Network Map now opens on the vertical cabinet topology, with the existing GPS map available as a separate view. Corrected invalid HSL wrapping around the app's OKLCH theme tokens, which made SVG cabinet cards render near-black and unreadable. Horizontal and vertical layouts now fit along their primary flow axis; sparse layouts are centered in the canvas, and the compact inspector remains overlaid on the graph.
- Added a regression for layout-specific zoom and verified filters, expand-all, and all 51 cabinet nodes in the authenticated local browser. Focused topology/i18n tests passed (2 files / 15 tests); scoped ESLint had 0 errors / 3 existing warnings. Root typecheck remains blocked by an existing `cabinet-location.test.ts` fixture typing error. No deployment was performed.

## 2026-11-06 — Move balance review to a mismatch-only Clients queue

- Removed the legacy balance review card from Settings and placed the admin-only action queue on the Clients page, where client balance exceptions are managed.
- The preview query omits matching balances. Empty 25-client candidate batches advance automatically; admins see only mismatches that need review and continue with “Find more mismatches”. Corrections remain individually confirmed, recomputed against current bills/payments, tenant-scoped, and audited.
- Added a cursor regression test proving matching clients are excluded and later mismatches can be reached. No production data or deployments were modified.

## 2026-10-31 — Prevent duplicate tenant onboarding by administrator phone

- Tenant creation now writes a temporary normalized-phone claim in the same transaction as the tenant and `tenant.created` audit event. Concurrent requests using different workspace names but the same administrator phone cannot both start provisioning. The claim clears after all setup stages succeed and remains when Auth or setup outcomes are uncertain; no blind retry is attempted. Tenant deletion removes retained claims with the tenant row. Tenant APIs do not expose claim metadata. Regression tests and local validation are recorded with the current change; hosted OCC and Auth behavior remain unverified.

## 2026-10-31 — Verify paginated collection-feed role boundaries at the public endpoint

- Added registered Convex runtime coverage for `payments.listWithBillPage`: anonymous, office, and field callers are denied; collectors can see only their own tenant rows and cannot supply another collector ID; tenant admins see only same-tenant records and cannot filter using a foreign user. Existing handler guards were already correct, so no access policy changed. Focused review-query suite passed (1 file / 2 tests); full-suite, typecheck, build, and lint verification are recorded for the current worktree separately.

## 2026-10-31 — Prevent duplicate AI Analyst runs per user

- Added a tenant/user/status index for active-run checks and revalidated same-user active work atomically inside `analyst.createRun` before inserting. This closes the race between the prior preflight query and the run mutation while preserving independent runs for other authorized admins. Focused Analyst suites passed (3 files / 27 tests); typecheck and scoped lint passed. Hosted Convex OCC/index rollout remain unverified.

## 2026-10-31 — Make WhatsApp reminder audiences pagination-aware

- The Clients reminder dialog no longer treats its 25 loaded rows as the full audience. Convex previews tenant-scoped active counts and filtered indexed matches; sending filtered clients re-resolves the same search/status on the server and processes the complete match set in durable batches without a per-run recipient cap. Large filtered previews show a lower bound. Zone/cabinet and short local-only filters are disabled for filtered sending to avoid misleading partial audiences. Focused runtime tests cover counts, filtering, skip handling, server-side targeting, more than 200 recipients, and role denial. Hosted Convex budget checks remain open.

## 2026-10-31 — Keep expense status directory rollups current

- Fixed `expenseAnalyticsTrigger` returning early on status-only edits, which left exact pending/paid directory counts stale after the analytics backfill. Added a regression that asserts the status count moves from pending to paid. Focused expense suites passed (3 files / 9 tests), the full suite passed (215 files / 1,562 tests), typecheck/build passed, full lint had 0 errors / 24 warnings, and diff check passed. Hosted Convex OCC remains unverified.

## 2026-10-31 — Translate table resizing accessibility instructions

- Added Arabic translations for the column resize separator label and tooltip after the full dictionary-coverage test found them missing. The focused i18n suite passed (8 tests), and the complete rerun passed (215 files / 1,562 tests). Typecheck/build passed, full lint had 0 errors / 24 warnings, and diff check passed.

## 2026-10-31 — Make the full test command use a stable isolated thread pool

- Added the missing `pnpm test` script and configured Vitest to use isolated worker threads with a two-worker cap. The previous default fork pool took over 13 minutes and intermittently timed out starting one file worker; the thread-pool run completed all 215 files / 1,553 tests in 93.22 seconds, and the exact `pnpm test` script passed in 93.15 seconds while preserving per-file isolation. Node emitted existing edge-runtime `localStorage` experimental warnings; no test failures occurred.

## 2026-10-31 — Keep map impact totals visible and repair legacy Settings projection

- Kept simulation controls in the selected-cabinet action panel beside Open details; the upper impact card remains dedicated to amperage, linked customers, cabinet count, and switch count. Its description now distinguishes a potential impact estimate from combined simulated trips. Missing per-cabinet metrics contribute zero when another affected cabinet has a value; a metric stays unavailable when every source value is missing.
- Fixed Settings classification for legacy rows without optional `aiProvider`, normalized the existing Gemini default at the query boundary, and separated loading, no-selected-workspace, and missing-settings states. Authenticated local Settings rendering was confirmed.
- Focused impact/Settings/bill authorization suites passed (3 files / 35 tests); the isolated tenantless-user suite passed (1 file / 5 tests). Typecheck, production build, diff check passed. Full Vitest reported 1,547 passing tests / 214 files but a worker startup timeout for the tenantless-user file; the file passed in isolation. Full ESLint had 0 errors / 24 Fast Refresh/generated-file warnings. See `docs/quality/test-coverage.md` for exact scope.

## 2026-10-31 — Load all cabinet-map pages and show simulation totals

- The GPS map now advances through tenant cabinet cursor pages automatically, reports progress, removes manual Next pagination, and waits to plot until the complete cabinet set is loaded. The impact panel focuses on total rated amperage, linked customers, cabinets, and switches for the selected scope or combined simulation. Existing status-colored markers and client-only multi-cabinet simulation remain unchanged.
- Added registered Convex tests for `bills.voidBill` and `bills.deleteBill` authorization and payment-preservation boundaries. Focused tests, typecheck, lint, and diff checks are recorded after the implementation batch.

## 2026-10-31 — Restore Settings rendering for legacy tenant rows

- `settings.get` now supplies the existing Gemini provider default when older tenant settings rows omit the optional `aiProvider` field. The Settings page had treated that valid legacy response as a missing workspace; it now also distinguishes query loading, platform overview without a selected workspace, and an actually unavailable tenant settings row. Focused verification follows this entry.

## 2026-10-31 — Reject invalid individual WhatsApp reminder targets

- The individual-audience path previously treated a missing or foreign-tenant client ID as an empty audience and returned a successful zero-send result. It now raises a workspace-scoped validation error before queuing any log or provider work.
- Added registered Convex action tests for anonymous/limited-role denial and foreign tenant template/client rejection, asserting no message-log writes. Focused action, audience-bounds, and dispatch suites passed (3 files / 14 tests); root typecheck, scoped ESLint, production build, and `git diff --check` passed. Hosted provider behavior remains unverified.

## 2026-10-31 — Verify cabinet-map impact simulation and record credential-throttle boundary

- Confirmed GPS cabinet markers use recorded status colors; the map can simulate multiple cabinets off, loads complete topology and summary cursors before calculating impact, deduplicates shared downstream cabinets, and displays combined amperage, switches, customer links, and affected-cabinet totals. Focused impact and topology-stat suites passed (2 files / 7 tests). No source changes were needed for this map request; authenticated browser rendering remains unverified.
- Reviewed the installed Convex Auth credentials implementation and documented its default account-keyed failed-login throttle and the remaining need to verify trusted deployment edge abuse controls. No authentication policy was changed.

## 2026-10-31 — Final verification follow-up

- After the initial timeout/fixture report below, the full suite completed successfully (213 files / 1,546 tests). The latest root typecheck and production build passed, full ESLint had 0 errors / 24 warnings, and `git diff --check` passed. The Network Map update has no authenticated browser screenshot verification yet.

## 2026-10-31 — Add cabinet map status colors and multi-outage simulation

- GPS map pins now use recorded operational status colors, with cabinet type retained in the marker glyph. The impact card supports multiple hypothetical off simulations, complete-data loading on demand, unique downstream cabinet aggregation, restore and clear actions, and red no-supply marker/link highlights. No backend status, history, or equipment state is mutated. Customer counts are labeled as links because the per-cabinet summaries can overlap; ampacity is configured switch rating. `cabinet-impact.test.ts` covers overlapping trips and invalid IDs. Full Vitest passed (213 files / 1,546 tests), root typecheck/build passed, full ESLint had 0 errors / 24 warnings, and diff check passed; authenticated browser rendering remains unverified.

## 2026-10-31 — Reconcile full-suite upload fixture and timeout results

- The initial full run had 208 files pass and three failures (1,523/1,526 tests): one expense upload fixture lacked server ownership proof, while two tests timed out under suite load. Fixed the fixture and confirmed the affected suites individually. The subsequent full run passed (213 files / 1,546 tests) after increasing only the cabinet photo and overdue aggregate test budgets; both timeout-sensitive tests passed quickly alone. Root typecheck passed. The build and full lint are being rerun after the Network Map UI work.

## 2026-10-31 — Compact task metrics and complete asset status follow-up flows

- Reduced the Tasks summary cards' vertical padding while retaining their three-column desktop layout. Cabinet editing now includes the existing operational/maintenance/offline status values and offers the standard follow-up task prompt after a successful status change. Client Detail now offers that same prompt after enabling/disabling a linked cable or switch; waiver and status controls are hidden for roles without network-management permissions and unavailable for archived records. Aligned the Readings heading actions so Excel worksheet and Record reading remain together on desktop and wrap cleanly on narrow screens. No status policy or financial behavior changed.
- Root typecheck, scoped ESLint, 7 focused Convex authorization/upload suites (71 tests), and `git diff --check` passed. The local Tasks route and accessible page content were inspected; a new authenticated screenshot was not captured. Browser mutation flows remain unverified.

## 2026-10-31 — Require server ownership proof before attaching uploaded files

- `consumeUploadIntent` now requires the `ownershipVerifiedAt` marker written only by the authenticated upload HTTP action. This closes an attachment path for still-live legacy intents whose storage ID came from the old native upload flow. Existing historical attachments remain untouched. Upload/attachment/URL suites passed (6 files / 62 tests), with typecheck and scoped lint passed. Hosted Convex storage behavior remains unverified.

## 2026-10-31 — Close task authorization regression coverage gaps

- Added registered-handler tests for assigned office operators attempting to edit/delete tasks they did not create, and for admin-only bulk deletion with tenant-bounded effects. Focused task authorization tests passed (1 file / 9 tests), as did typecheck, scoped ESLint, and `git diff --check`. The UI authorization policy and backend task behavior are unchanged; hosted Convex concurrency/read-write budgets remain unverified.

## 2026-10-31 — Exercise expense mutation role denial through Convex runtime

- Added registered-handler coverage proving field operators cannot create, edit, or delete expenses; the test verifies expense rows remain unchanged after all denied calls. Expense authorization/integrity suites passed (3 files / 27 tests), as did typecheck, scoped ESLint, and `git diff --check`. Hosted Convex OCC remains unverified.

## 2026-10-31 — Verify expense category and attachment ownership boundaries

- Added public-handler denial coverage for office-operator category configuration changes and for expenses attempting to claim another tenant's or another user's pending upload intent. Rejected claims leave the intents unconsumed and create no expense or audit event. Focused expense tests passed (6 files / 45 tests); the latest full `pnpm test` passed (215 files / 1,556 tests), root typecheck, scoped ESLint, and `git diff --check`. Hosted HTTP storage integration and Convex OCC/resource limits remain unverified.

## 2026-10-31 — Bind task completion photos to the task they document

- `consumeUploadIntent` now rejects a task-image intent bound to a different task. Completion-photo attachments require a bound intent; task edit uploads include their target task ID, while unbound creation and legacy generic-edit uploads remain compatible. Added a regression that proves a cross-task attempt leaves the intent, photo rows, and task status unchanged. Focused task/storage tests passed (4 files / 54 tests), root typecheck, mobile `tsc --noEmit`, scoped ESLint, and `git diff --check`. Hosted Convex OCC and live storage behavior remain unverified.

## 2026-10-31 — Bound user deletion session cleanup

- The installed Auth helper used unbounded reads for all sessions and refresh tokens. User deletion now preflights and deletes those rows transactionally with the account/credential changes, with caps of 50 sessions and 500 total refresh tokens. Over-limit history fails before any write. `usersDelete.test.ts` passed (13 tests), related tenant/user authorization suites passed (66 tests), and the complete serialized suite passed (213 files / 1,540 tests); typecheck, production build, full ESLint (0 errors / 24 Fast Refresh/generated-suppression warnings), and `git diff --check` passed. Hosted Convex OCC/read-write budget validation remains open.

## 2026-10-31 — Group the Readings page header actions

- The Excel worksheet link and Record reading action now share a right-aligned header group on desktop instead of separating the title from its primary action. The controls wrap naturally at smaller widths; route and reading behavior are unchanged. The authenticated local page accessibility tree confirmed both controls render; root typecheck, scoped ESLint, `git diff --check`, and production build passed. A post-change visual screenshot was not available in this environment.

## 2026-10-31 — Compact Expenses summary cards and complete Network Map Arabic strings

- Expenses now fits its equivalent currency totals and top-category summaries in one desktop row from xl widths, with compact card padding/icons, tabular one-line amounts, and truncation for long category labels. Tablet and phone grids continue to reflow. Added the three missing Arabic Network Map status strings found by the full-suite dictionary check. Full serialized Vitest passed (213 files / 1,538 tests), typecheck and production build passed, and scoped ESLint had 0 errors and 3 existing i18n Fast Refresh warnings. The Impeccable layout scan returned no findings. Authenticated screenshot capture after the visual change remains unverified because headless Chromium exited with SIGTRAP in this environment.

## 2026-10-30 — Keep Full Network in frame while expanding

- Browser review found Expand all briefly zoomed to 172%, clipping much of the graph while the force simulation spread new nodes; the later settled fit then jumped to 65%. Before any branch or full-network expansion, the camera now zooms out around its current center when needed. The regular settle-and-fit pass still determines the final scale. Added unit coverage for center-preserving zoom and for leaving an already zoomed-out view unchanged. The authenticated 51-cabinet browser showed all 51 nodes after expansion at 72%, with the settled graph still in frame. Focused graph/force tests passed (2 files / 25 tests), root typecheck, scoped ESLint, and `git diff --check` passed. A rendered 575-cabinet browser pass remains unverified.

## 2026-10-30 — Use the Full Network canvas more efficiently

- Full Network fitting added the requested safety margin twice: once by shrinking the usable viewport and again by expanding the measured bounds. The fit now applies the margin once around the actual cabinet bounds, keeping the graph centered while making better use of the available canvas. A regression checks the expected fit scale and centering. In the authenticated 51-cabinet browser, Expand all showed all recorded nodes and links; fullscreen fit used the larger canvas. Focused graph/force tests passed (2 files / 23 tests), typecheck and scoped ESLint passed, the full suite passed 214 files / 1,555 tests during this batch, and production build passed after the change with the existing Zod annotation and empty Convex chunk warnings. A rendered 575-cabinet browser view remains unverified.

## 2026-10-30 — Immediate fit after Full Network collapse

- Browser review found that collapsing a large graph kept the old zoom while the reduced force simulation needlessly settled, leaving only a few source cabinets tiny for about two seconds. Auto-fit now waits for physics only when cabinets enter during an expansion; retained nodes fit immediately after collapse and resize. Added direct coverage for expand, collapse, settled, and reduced-motion fit timing. After the fix, the windowed graph reached 139% immediately and 162% after settling; fullscreen reached 236%. The expanded 51-cabinet graph fit at 74%. Focused graph/force tests passed (2 files / 22 tests), typecheck, scoped ESLint, and diff check passed. A rendered 575-cabinet browser dataset remains unavailable; the force suite covers finite 575-node coordinates.

## 2026-10-30 — Refine Full Network direction markers

- Browser review showed the default SVG marker units scaled arrowheads with capacity-weighted link width. Changed arrows to a fixed 7-unit user-space marker so direction stays visible without competing with cabinet bubbles. Corrected the accessible graph description for all three selectable metrics and recorded-link semantics. Verified fullscreen, detail-panel hide/show, expand/collapse, and search-to-path on the local Dora demo. Graph/force/i18n tests (3 files / 29 tests), root typecheck, scoped ESLint, and diff check passed; a 575-node browser view and dark/reduced-motion visuals remain open.

## 2026-10-30 — Improve Full Network fit and readability

- Browser inspection found Full Network clusters were spread beyond the graph viewport; Fit scaled cabinet nodes too small and allowed overlap with controls. Added gentle per-node X/Y centering while preserving spring/collision physics, tightened link spacing, and reduced overlay-safe margins to use more of the canvas. Fit-zoom bubble values use compact notation; cabinet-name labels are limited to selected, hovered, or larger nodes, while exact values remain in the details panel and accessible labels.
- Verified the 51-cabinet local tenant graph in standard/fullscreen layouts, expanded all branches (51/51 connected cabinets), and confirmed the details-panel hide/show control. Focused graph/force suites passed (2 files / 21 tests); full Vitest passed (214 files / 1,554 tests); root typecheck passed; full ESLint reported 0 errors / 24 warnings; build passed with existing third-party Zod annotation and empty Convex chunk warnings. No topology records were mutated. A 575-node rendered browser stress test and dark/reduced-motion visual checks remain open.

## 2026-10-30 — Keep Full Network responsive while summaries load

- Cabinet summary pages previously changed the graph's node objects and retriggered the force-simulation effect, repeatedly resetting cabinet positions and alpha while the 8-row summary cursor loaded. The graph now keys simulation lifetime to topology/visible-node changes and updates lens-dependent bubble, collision, and link geometry in place. The selected-cabinet panel also moves beside the graph at desktop widths (xl), improving the browsing layout before fullscreen.
- Added a regression proving lens geometry updates do not reheat the simulation. Focused graph/force tests passed (2 files / 18 tests), root typecheck, scoped ESLint, and `git diff --check`. Full Network screenshot review remains unverified because sandboxed Chromium could not launch and the app had no authenticated local session. No topology or financial behavior changed.

## 2026-10-29 — Verify AI meter proposal reviewer boundaries at public endpoints

- Added registered Convex runtime coverage for `aiReading.approveAiProposal` and `rejectAiProposal`. Anonymous, collector, customer, and cross-tenant review attempts are rejected before reading, proposal, or event writes; an authorized field operator can reject and the history event is attributed to that reviewer. Existing source guards and approval rules were unchanged; successful/concurrent approval remains covered by the aggregate runtime test.
- The focused AI review, approval, and upload suites passed (4 files / 24 tests); root typecheck, scoped ESLint, and `git diff --check` passed. Hosted Convex authorization/OCC behavior remains unverified.

## 2026-10-29 — Improve Full Network graph spacing and fitting

- Removed the graph's depth-alignment force so connected cabinets settle into an organic force layout rather than visually forming columns. Fit now measures live D3 node coordinates, includes label space, and allows compact collapsed branches to scale up to 3×. Full Network search/expand/collapse fitting waits for the branch simulation to spread before centering it.
- Full Network refits after cabinet summaries finish loading, so final lens-scaled node sizes are included. Added regression coverage for bounded zoom on compact graph extents. Graph/topology suites passed (3 files / 27 tests), typecheck/build/scoped ESLint and `git diff --check` passed. Authenticated browser screenshots could not be captured because the local app redirected to sign-in and no test session was available.

## 2026-10-29 — Verify payment review read boundaries in Convex runtime

- Added a registered-handler runtime test for `payments.pendingForBill` and `payments.collectorOptions`. It confirms anonymous, office-operator, and collector denial; same-tenant pending rows; empty results for a foreign bill; and a filter option set limited to same-tenant collector and tenant-admin records, excluding platform-admin records. The source authorization policy already enforced these rules, so no financial or role behavior changed.
- The combined payment review/runtime authorization/pagination suite passed (4 files / 43 tests); root typecheck, scoped ESLint, and `git diff --check` passed. Hosted Convex authorization/OCC behavior and the repository-wide public-handler matrix remain unverified/partial.

## 2026-10-28 — Omit currencyless balance from direct client lookup

- `clients.get` now removes the legacy scalar `balanceDue` from both customer and authorized staff results. The underlying stored cache and financial calculations are unchanged; clients still read bill-derived balances through existing currency-aware flows. Added regression assertions for both access paths. The serialized full test run remains non-green due to two load-sensitive timeouts; focused results follow.

## 2026-10-28 — Put the desktop sidebar toggle on the navigation edge

- Moved the collapse/expand control from the logo row to the sidebar/content seam so it remains visible in both expanded and icon-only modes. The control keeps dynamic accessible labels, exposes `aria-expanded`/`aria-controls`, and preserves the remembered preference. The mobile drawer is unchanged.
- Browser verification on the authenticated local app confirmed both states and restoration to expanded mode. `nav.test.ts` (10 tests), root typecheck, mobile TypeScript, targeted ESLint, and `git diff --check` passed; production build is being verified after this layout change. Targeted ESLint reports one existing Fast Refresh warning in AppShell.
- Full serialized Vitest after the Arabic Network Map translation fix passed 1,533 tests and failed two timeouts (`billNumberBackfillRollup.test.ts`, `expensesPagination.test.ts`). Each timed-out file passed alone (1 and 2 tests respectively); this indicates suite-load flakiness remains uncharacterized, so the full suite is not currently green.

## 2026-10-28 — Reverify production-readiness baseline

- The current worktree passes root typecheck, production build, and the full serialized Vitest suite (209 files / 1,533 tests). Full ESLint passes with 0 errors / 24 warnings. Added public cabinet-code integrity runtime coverage for normalization, tenant scoping, and concurrent creates; audit notes now reflect the fixed purge assertion rather than the stale failing status. No production operation was performed; hosted OCC, production-size throughput, and authenticated browser rendering remain unverified.

## 2026-10-28 — Clear financial aggregates during full data purge

- The trigger-free platform reset now removes payment status totals, payment-period/payment-to-bill/payment-to-client entries, bill period/directory/client/overdue entries, and expense analytics entries before each source row is deleted. This retains the raw chunked delete needed to avoid financial relationship validators observing a partially deleted bill/payment set, while ensuring the final purge does not leave financial amounts in the aggregate component.
- The failure reproduced in `paymentsAggregateScale.test.ts` is fixed. Focused purge/tenant deletion/payment aggregate/graph suites passed (4 files / 28 tests); full Vitest passed (208 files / 1,526 tests). Root typecheck, production build, scoped ESLint, and `git diff --check` passed. Non-financial count aggregates remain namespaced to deleted tenant IDs and are not cleared by the global demo reset.

## 2026-10-28 — Fit the network graph to the real viewport and stop repeated demo seeding

- Network Explorer now uses the measured graph viewport as its SVG coordinate space, so wide layouts no longer fit pixel-sized pans into a fixed 920×680 viewBox. It refits after the graph summaries complete and after changing the metric lens; focused graphs can scale up to 2.4× while remaining inside the viewport. Fullscreen, details-panel resize, and browser resize continue to trigger a fit.
- The Overview demo action now checks the target tenant before writes and returns a clear skipped result if clients or cabinets already exist. This closes a second additive-seeding route in addition to `demoData:createAll`; existing records are unchanged. Regression coverage verifies the action returns before any mutation.
- Focused graph/demo-seeding tests passed (3 files / 28 tests). Typecheck and production build passed; scoped ESLint had 0 errors and 3 existing Fast Refresh warnings in `src/lib/i18n.tsx`. The complete suite reported 207 files passed and one unrelated payment aggregate purge assertion failed (1,525 passed / 1 failed / 1,526 tests). `git diff --check` passed. Authenticated browser rendering remains pending.

## 2026-10-27 — Current full-suite verification exposes scale-test timeouts

- Focused network mapping/authorization/pagination tests passed (3 files / 30 tests) and root typecheck passed. The full single-worker suite reported 1,511 passing tests and four timeouts in aggregate scale/recovery suites; the expense scale test also timed out alone despite reaching all final assertions. A parallel run was more unstable. This remains unresolved; do not use the earlier passing run as the current full-suite result.

## 2026-10-27 — Network asset mutation authorization tests

- Added registered endpoint tests for `network.updateTvCable` and `network.updateSwitch`: office operators retain intended access; anonymous, field, collector, and opposite-tenant admins are denied; foreign asset/client/cabinet IDs and incompatible cabinet kinds are rejected. Denial cases preserve asset links and event history. No backend policy changed.
- Network authorization, mapping, and pagination suites passed (3 files / 30 tests); scoped ESLint and `git diff --check` passed. Hosted Convex OCC remains unverified.

## 2026-10-26 — Bind uploads to authenticated server-created storage IDs

- Replaced client-generated native upload URLs in web and mobile flows with the authenticated `/storage-upload` Convex HTTP action. The action rechecks active intent, purpose-specific role/task ownership, byte limit, and MIME signature, stores the body, then binds only its own storage ID. The deprecated `storageUploads.verifyContent` action refuses caller-selected IDs. Abandonment and bounded expiry cleanup delete only server-bound unreferenced blobs; legacy/unproven IDs remain untouched.
- Added HTTP-handler/body-bound tests, purpose-role/task-access runtime tests, and server-bound cleanup coverage. Focused verification passed (5 files / 56 tests); full Vitest passed (206 files / 1,513 tests), root and mobile typechecks passed, full lint completed with 0 errors / 24 warnings, production build passed with existing Zod annotation and empty Convex chunk warnings, and `git diff --check` passed. The Convex dev deployment completed successfully; hosted `OPTIONS` returned 204 and unauthenticated `POST` returned 401. Accepted Convex Auth tokens, successful storage writes, and action interruption remain unverified. Web/mobile clients must be released with the backend change because legacy native-upload clients are no longer accepted. No production deployment or cleanup ran.

## 2026-10-26 — Verify task creation boundaries and remove redundant ID cast

- Added registered mutation tests for the intended field-operator follow-up path, customer/field denial from restricted creation, and cross-tenant assignee rejection. Removed an unnecessary cast where the Convex validator already guarantees `Id<"users">`.
- Focused task runtime tests passed (1 file / 7 tests); root typecheck and scoped ESLint passed. Task behavior and permissions did not change.

## 2026-10-26 — Re-run complete local quality gates

- Resolved the full-suite i18n integrity failure by keeping the Arabic cabinet deletion confirmation entry on one line, consistent with the dictionary test's parser convention; translated content did not change. The rerun passed all 205 test files / 1,503 tests. Root typecheck, production build, full lint, and `git diff --check` passed; lint reported 24 warnings and build emitted existing Zod annotation/empty vendor chunk warnings.

## 2026-10-26 — Preserve generated payment ID types in bill overrides

- The reconciliation planner now carries each payment ID's input type into its output plan, removing six casts at the bill override's payment writes and audit events. The optional partial amount is explicitly guarded. Monetary planning and lifecycle behavior are unchanged.
- Four focused financial suites passed (45 tests), along with typecheck and scoped lint. The complete suite result above predates this narrow refactor.

## 2026-10-26 — Bound and verify demo remaining-balance calculation

- Added internal-query tests for the existing uncommitted demo seeder enhancement: pending/approved reservations are deducted, rejected rows are ignored, over-limit history returns no partial due, and inconsistent currency is rejected. Replaced a `string[]` assertion with a typed `firstOpenBills` reference returning `Id<"bills">[]`.
- Focused helper tests passed (1 file / 3 tests), with typecheck and scoped ESLint. No live/demo workspace action was executed.

## 2026-10-26 — Test concurrent legacy numbering and bill generation

- Added a schema-aware runtime regression that concurrently runs tenant-admin legacy bill-number backfill and bill generation, then verifies positive unique numbers and the counter high-water mark. No numbering policy or production handler changed.
- Focused runtime tests passed (1 file / 9 tests) and root typecheck passed. Hosted Convex OCC behavior remains unverified.

## 2026-10-26 — Registered bill settlement and bulk-void regression tests

- Added runtime coverage for `bills.settlePrevious` and `bills.voidAllForPeriod`, including retry behavior, prior payments, pending-payment conflict handling, cursor traversal, archive/payment exclusions, balance recalculation, and audit events. No production billing logic changed.
- Focused verification passed (6 files / 41 tests); root typecheck, targeted ESLint, and diff check passed. Full suite and hosted OCC remain unverified for this incremental batch.

## 2026-10-26 — Registered payment mutation authorization tests

- Added schema-aware Convex runtime coverage for denied payment recording and approval across anonymous callers, office operators, collectors, and foreign-tenant records. Denials are verified to preserve payment, bill, client balance, and event state; no payment policy changed.
- Focused run passed (1 file / 3 tests); the combined payment financial/authorization/scale/rejection/removal run passed (6 files / 83 tests). Root typecheck, scoped ESLint, and `git diff --check` passed. The complete suite was run before this additional test file.

## 2026-10-26 — Regression coverage for stale asset transfers

- Added schema-aware tests around the existing `expectedCabinetId` compare-and-set guard for TV cables and switches. Stale mapping requests fail before asset/history writes; valid current-source transfers succeed. No transfer policy or schema changed.
- Focused tests passed (1 file / 2 tests). Hosted Convex OCC remains unverified.

## 2026-10-26 — Tenant statistics runtime authorization coverage

- Added schema-aware `convex-test` coverage for the registered tenant statistics query: unauthenticated and tenant-admin cross-tenant reads are denied, while platform-admin queries return counts from the selected tenant only. No authorization policy or data behavior changed.
- Focused runtime tests passed (1 file / 2 tests), root typecheck and scoped ESLint passed, and `git diff --check` passed.

## 2026-10-26 — Type-safe phone/password sign-in result handling

- Removed an unnecessary `any` and unreachable null branch from the phone/password provider. The installed `@convex-dev/auth` API declares `retrieveAccount` as returning the account/user pair or throwing; the sign-in handler now uses that generated SDK return type while retaining the existing generic invalid-credential response and archived-workspace gate.
- Root typecheck, focused ESLint, and phone normalization/auth-error/password-authorization tests passed (3 files / 43 tests). No auth policy or credential behavior changed.

## 2026-10-26 — Network Map dual-view graph and authorization regression coverage

- Cabinet Focus and Full Network now share a tenant-scoped, projected topology dataset loaded through all cursor pages; the UI reports loading progress and supports pause/resume while preserving the selected cabinet. The shared graph model keeps isolated nodes and cycles, and does not invent grid, standby, or active-flow data absent from the schema. Registered Convex pagination tests and graph-model tests cover the supported relationships.
- Added registered-handler client-link concurrency and unlink-authorization tests, including tenant/role denials and audit-event behavior. Focused authorization tests passed (4 files / 22 tests); the complete serialized Vitest run passed (200 files / 1,491 tests, 197.76s). Typecheck, production build, changed-file lint, and `git diff --check` passed earlier in this batch. No hosted deployment, production migration, or live operation was performed.
- Follow-up: selecting a cabinet from network search now switches to Cabinet Focus and keeps back navigation context. Focused topology/graph checks passed (2 files / 14 tests), typecheck and component lint passed; browser interaction remains unverified.


## 2026-10-25 — Compact shared app header and account controls

- The shared app header is now a fixed 64px row. Language switching and sign-out are grouped in an accessible profile dropdown with identity and role context. The existing workspace selector is 36px high; active platform tenant context is shown as a compact amber badge beside it, with a narrow-screen label fallback. The notification control is 36px with an inset count badge; its existing recent-notification popover and read actions remain intact.
- This uses the existing selected tenant name (for example, “Dora, Lebanon”) as the workspace selector; the settings schema has station status but no separate station selector/name contract. No tenant-switch, role, notification, or auth policy changed. Typecheck, scoped lint, 17 navigation/i18n tests, production build, and `git diff --check` passed. Authenticated viewport verification remains unavailable in the local preview.


## 2026-10-25 — Refine Overview density and chart readability

- Widened the staff Overview content area, tightened the heading and KPI layout, and moved the four-card KPI breakpoint to extra-large screens so 1024px layouts retain readable two-column metrics. Active-client, cabinet, and bill counts now use locale grouping.
- The billed/collected chart keeps its existing six-month source and amounts; collected is a line on a separately labeled right axis so it remains visible when billed values are much larger. Replaced the payment donut with compact amount/share bars, corrected zero-value overdue segments, and aligned the lower dashboard row to a 12-column layout. The existing nav links and dashboard actions were preserved.
- App sidebar width is 272px expanded, links are 44px high with visible keyboard focus, active navigation is calmer, and its independent scrollbar follows the dark theme. Typecheck, focused lint, 31 related tests, and production build passed; full lint passed with 24 warnings and no errors. An authenticated browser screenshot could not be obtained because the local route remained at the auth/loading screen; viewport-specific rendering remains to be visually confirmed.


## 2026-10-25 — Document Convex rollup backfills for operators

- Added `docs/architecture/convex-backfills.md` to explain why aggregate backfills exist, which metrics each one serves, their dependency order, how to run/resume them with the installed Convex Migrations runner, how to inspect status, and when readiness gates allow exact totals. It distinguishes the separate bounded bill-numbering action and prohibits unapproved production runs.
- Linked the guide from `AGENTS.md`, the Convex backend architecture note, and the financial data-flow workflow. Documentation only; no migration or deployment was run.


## 2026-10-25 — Reconcile large client balances through validated rollups

- Settings balance preview and apply now use the per-client/currency aggregate only after all bill/payment backfills and per-bill validations are ready. Before readiness, the bounded exact-history path remains unchanged. This removes the 8,000-record reconciliation ceiling for validated histories while preserving the existing scalar compatibility calculation and one-client, preview-rechecked, audited write.
- Added a registered Convex-runtime regression over 8,001 bills that completes the rollups, previews the exact balance, and applies a reviewed correction. Focused verification passed (2 files / 10 tests); full Vitest passed (197 files / 1,475 tests), root typecheck and production build passed, changed-file ESLint passed, and `git diff --check` passed. No production rows were reconciled.


## 2026-10-25 — Require a photo before mobile task completion

- The mobile task completion prompt no longer offers a photo-free completion path. Cancelling the prompt or the system camera/library picker leaves the task unchanged; the completion action is available after a photo is selected. Removing a photo that has already been uploaded also revokes its pending upload intent. Web task-status behavior is unchanged.
- Mobile TypeScript and focused ESLint passed. Device/emulator interaction and upload-failure behavior remain to be verified; no backend completion policy was changed.


## 2026-10-25 — Verify uploaded content before attaching tenant files

- Added an authenticated `storageUploads.verifyContent` action that reads the stored Blob, validates JPEG/PNG/WebP/PDF signatures against the declared MIME type, applies the existing upload type/size policy, and binds the resulting storage ID to the caller's active-tenant upload intent. Attachment mutations now require this verified binding. Web cabinet photos, AI meter photos, expense attachments, task images, and mobile meter/task uploads all verify before attachment; failures continue through the existing intent-abandon path.
- Added tests for supported signatures, unknown/mismatched content, owner binding, wrong-user rejection, and bypass prevention. Focused suites passed (7 files / 56 tests); full Vitest passed (197 files / 1,474 tests), root typecheck and mobile `tsc --noEmit` passed, build passed, root lint reported 0 errors / 24 warnings, mobile lint reported 0 errors / 5 warnings, and `git diff --check` passed. Native upload URL provenance and orphan cleanup remain documented limitations; no blobs are deleted.


## 2026-10-25 — Move all Tasks directory filters before pagination

- Status, priority, due-date, and assignee/unassigned filters now flow from the shared toolbar to `tasks.listPage`; indexed tenant/scope ranges apply them before cursor pagination, and title search uses search-index filter fields. The due-date control accepts an arbitrary calendar date instead of offering dates only from loaded pages. The `directoryCount` query uses the same filter set and a bounded indexed candidate read; it returns unavailable when candidate ranges exceed 5,000. Non-search filtered pages cap source rows at 2,000. Convex search queries do not enforce `maximumRowsRead`.
- Registered Convex tests verify combined admin filters across cursors, exact filtered counts, unassigned tasks, tenant boundaries, and staff visibility. Focused tests passed (2 files / 15 tests) and typecheck passed; final integration verification is pending. Additive indexes must be deployed before this source change.

## 2026-10-25 — Apply Tasks status filters before pagination

- The web Tasks Status filter now flows into `tasks.listPage`, which filters through tenant/scope/status/createdAt indexes before cursor pagination; title search also applies the status constraint server-side. `directoryCount` returns the status-filtered exact count within its 5,000-row bound. Priority, assignee, and due-date filters remain loaded-page filters, and the additive indexes must be deployed before this code.
- `tasksListPagination.test.ts` verifies filtered admin, assigned, and created feeds and exact filtered counts. Focused tests passed (1 file / 13 tests); full Vitest passed (196 files / 1,460 tests), project typecheck, affected-file ESLint, production build, and `git diff --check` passed. Build emitted existing Zod annotation and empty Convex chunk warnings. Hosted schema rollout and browser verification remain outstanding.

## 2026-10-25 — Refresh client balance cache from validated rollup during bill generation

- Once the client-balance rollup has completed all bill/payment backfills and per-bill validation, bill generation refreshes its cached balance from authoritative outstanding amounts grouped by historical currency, then adds the new bill total. This repairs a stale cache encountered during later generation while preserving the existing currencyless scalar convention. Before readiness, generation retains the bounded existing increment path rather than scanning full history.
- A registered Convex-runtime regression covers a stale cache, a partial payment, mixed currencies, and new bill generation. The generation job and idempotency suites passed (2 files / 14 tests); full Vitest passed (196 files / 1,457 tests), and root typecheck, targeted ESLint, production build, and diff check passed. No migration or deployment was run.

## 2026-10-25 — Classify aggregate electricity bill lines correctly

- `billServiceTypeFromLines` now recognizes the legacy `elec:fixed` and `elec:consumption` keys emitted by `computeBillLines`. Those bills were previously labeled TV in Bills and could be missed by the Electricity type filter. Amounts, generated snapshots, and tariff calculations are unchanged.
- Added regression coverage for fixed/consumption aggregate electricity lines and mixed TV/electricity bills. Focused tests passed (2 files / 47 tests); full Vitest passed (196 files / 1,455 tests), root typecheck and production build passed, and `git diff --check` passed. The build emitted existing dependency-annotation and empty-chunk warnings. Full lint had 0 errors / 24 warnings; mobile typecheck passed and mobile lint had 0 errors / 5 warnings. No deployment or data operation was run.

## 2026-10-25 — Enforce archived-client collection guard in internal writer

- `payments.recordInternal` now rejects archived clients before inserting a pending collection. The internal writer is used by demo/seed workflows; its approval path already rejected archived clients, but allowing an initial write could leave an unusable collection and mislead aggregate counts.
- Added a registered Convex-runtime regression asserting neither internal creation nor approval changes payment, bill, balance, or event state for an archived client. Payment aggregate, approval, and rejection suites passed (3 files / 41 tests); full Vitest passed (196 files / 1,456 tests) before the final assertion, and the updated aggregate test passed (1 file / 9 tests) with root typecheck, targeted ESLint, production build, and `git diff --check`. No financial policy, production data, or public API changed; hosted runtime behavior remains unverified.

## 2026-10-25 — Close archived-client waiver transition and verify client notes/history

- `clients.update` now rejects changing the waiver in the same request that archives a client. Client Detail also guards the waiver and settle-previous handlers if an archived state arrives while the page remains open. Existing backend checks continue to block waiver changes on client assets and bill/collection mutations for archived clients; historical records remain readable.
- Verified that Client Detail already renders Notes and History as separate tabs and `InternalNotesPanel` supports audited note deletion for clients and cabinets. Existing registered-handler tests cover parent/tenant checks and audit events.
- Added a regression for archive-plus-waiver mutation. Focused archive, bill, network, payment, note, and history suites passed (8 files / 95 tests); full Vitest passed (196 files / 1,452 tests); typecheck and production build passed; full lint reported 0 errors / 24 warnings; `git diff --check` passed. No deployment or data operation was run.

## 2026-10-25 — Scope ambiguous Bills searches to matching clients

- Removed tenant-wide `collectorZoneScope` reads from ambiguous/partial Bills worklist search. The existing 1,000-open/1,000-partial bill candidate bound and substring matching remain; only text-matching clients have their current cable-first zone resolved via indexed per-client asset reads. A shared 4,000-asset/2,000-cabinet budget makes the full page/count unavailable on overflow, preventing partial or widened results. Archived clients are omitted from the collection worklist.
- Added scale coverage for 2,001 unrelated cabinets and fail-closed over-limit candidate topology. Focused tests passed (2 files / 15 tests); subsequent full Vitest passed (196 files / 1,455 tests), root typecheck/build passed, full lint had 0 errors / 24 warnings, and `git diff --check` passed. No schema, migration, deployment, or data operation was run.

## 2026-10-25 — Scope mobile collector search to indexed candidates

- `clients.quickSearch` no longer constructs a tenant-wide cable/switch/cabinet map for each collector search. It evaluates the already bounded, tenant-scoped search candidates using the established indexed client topology resolver, preserving cable-first zone assignment and imposing a combined 2,000-asset/2,000-cabinet budget. If the complete candidate set cannot be checked, the query returns explicit `available: false` with no partial list; archived clients are excluded from this collection workflow. The mobile screen now distinguishes unavailable search from no match.
- Added runtime regressions for matching with 2,001 unrelated cabinets and failing closed on over-limit client topology; updated mobile query typing and collector-search docs. Focused tests passed (3 files / 33 tests); full Vitest passed (196 files / 1,450 tests); root/mobile typecheck, targeted ESLint, production build, and `git diff --check` passed. Build emitted dependency annotation and empty-chunk warnings. No deployment or data operation was run.

## 2026-10-25 — Close archived-client collection mutation gaps

- Direct `payments.reject`, the missing-bill branch in bulk approval, and `payments.removeMany` now reject collections linked to archived clients. The Collections row-level Reject action is disabled for those rows, and its callback fails closed for all review actions; bulk selection was already excluded. This completes the UI and backend archived-client lock for collection mutations while preserving historical collection records.
- Added regressions for single rejection, bulk approval's missing-bill branch, and bulk deletion denial, and updated the authorization matrix, test inventory, payment workflow, and audit findings. Verification: focused tests passed (3 files / 42 tests); full Vitest passed (196 files / 1,450 tests); root typecheck, targeted ESLint, production build, and `git diff --check` passed. The build emitted existing dependency annotation and empty-chunk warnings. No deployment or data operation was run.

## 2026-10-25 — Remove tenant topology scans from paged collector access

- Unfiltered mobile collection worklist and Web Bills pages now resolve a zone-assigned user's current first cabinet zone using indexed assets for clients in the current bill page, rather than materializing up to 2,000 tenant cables, switches, and cabinets. Unique code, phone, and name searches use the existing tenant client resolver and paginate that client's period bills. Per-client asset (100/table), assignment (100), payment-enrichment, and row/page bounds remain. Ambiguous/partial search and the mobile client quick-search still use the legacy bounded tenant topology map.
- Zone-scoped mobile counts are explicitly unknown until a maintained zone aggregate exists; the UI reports loaded count and explains when an empty page still has more source rows to scan. billsCollectPaginationScale.test.ts verifies both the mobile worklist and Web Bills path with 2,001 unrelated tenant cabinets, and worklist tests verify per-client topology overflow fails closed. Focused suite passed (4 files / 27 tests); full Vitest passed (196 files / 1,443 tests); root/mobile TypeScript, production build, targeted ESLint, and diff validation passed. Full ESLint reports 0 errors / 24 warnings. Hosted read-budget/OCC and mobile visual behavior remain unverified.

## 2026-10-25 — Cursor the unfiltered mobile collection worklist

- `bills.listCollect` now uses a bounded cursor over the tenant/period bill index for unfiltered tenant-wide collection pages, removing the former 1,000-open/partial-per-status ceiling from row retrieval. When the period analytics rollup is ready, `collectScope` obtains an exact open/partial count from tenant-scoped aggregate keys rather than scanning bill history. Search and assigned-zone candidate resolution remain bounded and fail closed until they have indexed candidate feeds.
- The single index cursor filters settled and void bills after pagination, so source pages can be sparse and ordering follows index status order rather than global bill-number order. `billsCollectPaginationScale.test.ts` pages 1,007 rows through 41 cursor requests; focused collection/notes/cabinet tests passed (4 files / 27 tests), typecheck and targeted ESLint passed, and `git diff --check` passed. Hosted Convex read-budget/OCC and mobile UI behavior remain unverified.

## 2026-10-25 — Verify internal notes on client and cabinet details

- Confirmed the existing Client Detail and Cabinet Detail Notes tabs support paginated add/edit for authorized staff. The Convex endpoints verify role, active tenant, parent ownership, and note-to-parent binding; audit events record the actor without including note text. At the time of this entry, note deletion was not yet available; it was subsequently added with parent/tenant checks and audit events (see “Add internal notes to client and cabinet details” below and the 2026-10-25 archived-client follow-up). The registered `internalNotes.test.ts` and cabinet retention regression passed as part of the focused 4-file / 27-test run above; authenticated visual/browser behavior remains unverified.

## 2026-10-25 — Verify mixed-tenant bulk collection selection

- Added a registered Convex mutation regression for `payments.approveMany` with local and foreign pending payment IDs in one request. It confirms existing behavior approves only eligible local rows and leaves the foreign payment, bill, client balance, and event history unchanged. No payment policy changed. Focused `paymentsAggregateScale.test.ts` passed (1 file / 8 tests); hosted OCC remains unverified.

## 2026-10-25 — Verify AI meter upload lease recovery in Convex runtime

- Added a registered-handler runtime suite for stale upload recovery, exclusive retry, the bounded crash-retry limit, active lease protection, and archived-tenant exclusion. Confirmed the existing one-minute cron registration. No production or provider operations were run. Focused verification passed (2 files / 4 tests); typecheck and `git diff --check` passed. Hosted scheduler/OCC behavior and deployed schema rollout remain unverified.

## 2026-10-25 — Verify oldest-first bulk collection approval

- Added a registered-Convex regression that sends two 75-cent pending payments for the same 100-cent bill to `payments.approveMany` in newest-first request order. The mutation approves the older payment, rejects and audits the newer over-due payment, leaves the bill partial, and recomputes the client's due balance to 25 cents. Existing approval behavior was preserved.
- Focused `paymentsAggregateScale.test.ts` passed (1 file / 7 tests); full Vitest passed (194 files / 1,437 tests); typecheck, targeted ESLint, and `git diff --check` passed. Hosted Convex OCC remains unverified.

## 2026-10-25 — Preserve cabinet notes when deleting infrastructure

- `cabinets.remove` now checks `internalNotes.by_tenant_cabinet_created` alongside asset and child-cabinet references. A cabinet with notes cannot be hard-deleted, so its Notes tab remains reachable and note history is preserved. The check is tenant-scoped, indexed, and bounded to one matching note; no schema or data migration was added.
- `cabinetHierarchyValidation.test.ts` verifies deletion is rejected with the cabinet and its note unchanged. Combined cabinet and notes tests passed (2 files / 14 tests); full Vitest passed (194 files / 1,436 tests); typecheck, production build, targeted ESLint, and `git diff --check` passed. Hosted Convex behavior remains unverified. A retained archive/details or authorized export path is needed before deletion of noted cabinets can be supported.

## 2026-10-25 — Audit tenant archive and restore transitions

- `tenantAdmin.setArchived` now writes an actor-attributed tenant event in the same transaction as each archive/restore transition. Repeating the current state is an idempotent no-op, so `archivedAt` remains stable. Platform-admin authorization and the deletion-lock restore denial are unchanged.
- `tenantArchiveAuthorization.test.ts` passed (1 file / 3 tests), covering role denial, audit attribution, idempotency, and deletion-lock behavior. Full Vitest passed (194 files / 1,435 tests), typecheck and production build passed, targeted ESLint and `git diff --check` passed. No tenant lifecycle action was run outside test fixtures.

## 2026-10-25 — Resolve exact clients with selected network filters

- The Clients grid filtered zone/cabinet membership over its current cursor rows, so a known client code or phone could appear absent until unrelated pages were traversed. Added the authenticated `clients.findDirectoryMatch` endpoint for exact code/phone searches when a zone/cabinet filter is active. It checks client status, tenant ownership, bounded cable/switch references, and same-tenant cabinets before returning one row. No index or schema migration was added. Focused runtime suite passed (1 file / 7 tests); full Vitest passed (191 files / 1,421 tests), typecheck and production build passed, full ESLint completed with 0 errors / 24 warnings, and `git diff --check` passed. General zone/cabinet filtering remains page-local and needs a scalable relationship lookup design; hosted performance and browser behavior remain unverified.

## 2026-10-25 — Group header role context with account controls

- The header showed a standalone “Full access” badge far from the signed-in account and forced all controls onto one row. Platform role context now appears beside account controls only when it adds information beyond the account name; “Operating as tenant” remains next to the workspace selector, and the header can wrap its controls on narrow screens. This avoids duplicate “Platform Admin” labels and keeps sign-out next to the account. Focused tests passed (4 files / 24 tests), full Vitest passed (191 files / 1,420 tests), typecheck and production build passed, full ESLint completed with 0 errors / 24 warnings, and `git diff --check` passed. Authenticated visual rendering remains unverified.

## 2026-10-25 — Scope entity audit history by tenant before reading

- Client timeline fan-out and history clearing previously queried `by_client_entity` / `by_entity` globally, then filtered tenant rows after reading. Cabinet and switch history clears also used global event ranges. A corrupt foreign event with a local entity association could crowd out local timeline events or consume bounded clearing reads. Added `events.by_tenant_client_entity`; client, cabinet, and switch timeline/history clear paths now constrain event ranges by tenant first.
- Registered-handler coverage seeds 101 corrupt foreign client-event links, verifies local history stays visible, foreign rows are not exposed or changed, and cabinet/switch clearing preserves foreign rows. Focused tests passed (4 files / 24 tests); full Vitest passed (191 files / 1,420 tests), typecheck and production build passed, full ESLint completed with 0 errors / 24 warnings, and `git diff --check` passed. The additive Convex index must be deployed before client-linked history use; no deployment was run.

## 2026-10-25 — Verify collection totals beyond the legacy read cap

- Traced bill/payment writes in `bills.ts` and `payments.ts`, plus generic tenant deletion and demo-purge chunks in `tenantAdmin.ts` and `platform.ts`. Financial mutations and cleanup chunks use the aggregate-aware mutation wrapper; bill-generation job-state-only mutations do not write source bill/payment rows. Extended `paymentsAggregateScale.test.ts` to seed 8,001 payment rows, confirm the bounded pre-backfill query reports unavailable rather than partial totals, run the registered payment rollup backfill in `convex-test`, and assert exact totals afterward. The same regression rejects one row and deletes it, checking that status sums and record counts stay consistent at scale. A registered-handler scenario also verifies tenant deletion and the wrapped platform purge remove their tenant-namespaced payment contributions without affecting another tenant. This verifies the existing aggregate recovery and cleanup paths without running any deployment migration or destructive external action.
- Focused payment aggregate suite passed (1 file / 6 tests); full Vitest passed (191 files / 1,417 tests); TypeScript, targeted ESLint, and `git diff --check` passed. Hosted migration throughput, out-of-band direct-write parity, and production reconciliation remain unverified.

## 2026-10-25 — Cover cabinet photo tenant and role boundaries

- Added registered Convex mutation tests for cabinet photo attach/clear authorization: field operators and customers are denied, a platform admin operating in another tenant cannot touch the cabinet or consume the upload intent, and user/purpose-mismatched intents are rejected. Clearing a photo leaves the stored blob intact, matching the current retention behavior.
- Focused suite passed (1 file / 6 tests); combined navigation/cabinet verification passed (3 files / 22 tests); full Vitest passed (191 files / 1,416 tests); typecheck passed; changed-file ESLint had 0 errors / 1 existing Fast Refresh warning; and `git diff --check` passed. The test runtime does not expose realistic generated-upload content-type metadata for a successful attach; helper-level file validation remains covered separately. The native upload URL/storage-ID binding limitation remains open.

## 2026-10-25 — Consolidate role identity and reject unchecked cabinet ancestry

- The earlier Full access badge was removed from the separate left side of the top bar; role context is now grouped with account controls and hidden when it would duplicate the user identity.
- Cabinet parent updates now reject an ancestry chain that remains unresolved at 50 links instead of silently writing after an incomplete cycle check. Cabinet deletion now also rejects a parent with child cabinets. Registered-handler regressions cover both no-write cases.
- Focused navigation/cabinet suites passed (2 files / 16 tests); full Vitest passed (191 files / 1,416 tests), typecheck and production build passed, full ESLint completed with 0 errors / 24 warnings, and `git diff --check` passed. Authenticated header rendering is still outstanding.

## 2026-10-25 — Prevent cross-tenant phone probing during client linking

- `clients.linkUser` no longer distinguishes an unregistered phone from a customer account owned by a different tenant. Both return the same eligibility message; the target still must be a same-tenant customer and cannot already belong to another client. Link audit events no longer retain the phone number.
- Added regressions for indistinguishable lookup results and phone-free audit history. Focused client suites passed (3 files / 34 tests); integrated Vitest passed (190 files / 1,408 tests), typecheck and production build passed, full ESLint completed with 0 errors / 24 warnings, and `git diff --check` passed. No account, client, or historical record was changed.

## 2026-10-25 — Suppress duplicate role identity and bound Analyst work

- Header duplicate detection now compares the signed-in name against both the translated role label and its canonical label, so locale changes cannot show the same identity twice. Distinct user names, “Full access”, workspace context, language controls, and adjacent sign-out behavior are preserved.
- AI Analyst `queryData` now limits one run to 20 indexed queries, 5,000 cumulative rows, and 8 MiB of cumulative serialized data. Analyst runs also have a seven-minute deadline; provider calls use the smaller of 120 seconds or the remaining run budget, reserving 15 seconds for final status persistence. Over-limit queries return no partial records. No billing, AI approval, or tenant authorization policy changed.
- The expense aggregate scale test now bounds its scheduled migration drain to 100 functions, allowing both 1,500-row backfills to complete deterministically under the existing test timeout. Focused checks passed (6 files / 58 tests); full Vitest passed (189 files / 1,398 tests); typecheck and production build passed; full ESLint completed with 0 errors / 24 warnings; diff check passed. Authenticated browser verification and hosted action timing remain unverified.

## 2026-10-25 — Enforce collector zones on mobile bill history

- Continued the collector read-scope audit beyond the web Bill detail/list paths. The mobile `bills.listForClientWithState` query allowed any same-tenant collector to fetch another zone's bills and payment details by client ID, despite zone restrictions on search and payment recording.
- The query now checks the shared bounded service-zone policy before reading bill or payment history. Inaccessible clients return the existing empty result shape; unassigned collectors keep the established tenant-wide flow. Added a registered Convex runtime regression for in-zone and out-of-zone access.
- Focused verification passed (3 files / 35 tests); full Vitest passed (189 files / 1,396 tests), typecheck and production build passed, full ESLint completed with 0 errors / 24 warnings, and `git diff --check` passed. No records or billing rules changed.

## 2026-10-25 — Fit account controls at desktop widths and scope collector bill reads

- The Full access context badge now appears only at extra-wide desktop breakpoints, where it no longer competes with tenant switching, notifications, language selection, the account identity, and Sign out. The matching account/role label continues to render once, with Sign out beside the identity.
- A zone-assigned collector could previously bypass the zone-filtered Bills list through direct bill/client detail and print queries. These now apply the shared bounded first-zoned-cabinet policy and return empty/not-found for out-of-zone resources. Unassigned collectors retain the documented tenant-wide Bills scope.
- Regression coverage exercises collector list, direct reads, and statement generation in and outside the assigned zone. Focused tests passed (4 files / 65 tests); full Vitest passed (189 files / 1,395 tests), root typecheck and production build passed, full ESLint completed with 0 errors / 24 warnings, and `git diff --check` passed. Authenticated browser rendering and hosted Convex behavior remain unverified.

## 2026-10-25 — Keep the account controls on one header row

- Tightened the top bar and right-side control group to a single-line layout. The username now truncates within responsive widths, and Sign out remains on one line immediately beside it. The account name still appears once because the duplicate matching role badge stays suppressed. Removed the hand-written assertion from the tenant badge query so its generated Convex result type is preserved. Header identity tests passed (1 file / 6 tests), project typecheck and production build passed, and targeted ESLint reported 0 errors / 1 existing Fast Refresh warning. Typecheck and diff validation passed after removing the assertion. An authenticated browser screenshot was unavailable.

- The adjacent notification control also now derives notification and unread-count data directly from generated Convex return types instead of hand-written response assertions. Project typecheck and targeted lint pass; behavior is unchanged.
- Header width follow-up: reduced workspace-switcher and identity widths at desktop sizes with an expanded sidebar. Full access and the Sign out label remain visible; tenant and account names truncate within responsive limits. Browser rendering remains unverified.
- The account cluster separator and spacing now use direction-aware border/padding utilities so the same controls align correctly in Arabic RTL layouts.
- Removed AppShell's hand-written assertion around `settings.get`; theme selection now follows the generated Convex return type, so future backend contract changes surface during typecheck. Final verification for this batch: full Vitest passed (189 files / 1,390 tests), typecheck and production build passed, targeted ESLint had 0 errors / 1 existing Fast Refresh warning, and `git diff --check` passed. Browser rendering remains unverified.

## 2026-10-25 — Keep filtered grid counts and collection totals in scope

- Tasks and Bills no longer show all-directory/period counts alongside filtered rows. Collections now considers server-side search/status/collector arguments when deciding whether its financial summary is filtered; this corrects a bug where the tenant-wide payment Aggregate could appear beside a narrowed server result. The filtered summary is based on loaded matching rows and retains its existing loaded-record notice while more pages remain. Added regressions for server-filtered collection scope and shared exact-count suppression. Full Vitest passed (189 files / 1,390 tests), typecheck passed, full ESLint completed with 0 errors / 24 warnings, production build passed, and `git diff --check` passed. No ledger values, permissions, or query results changed.

## 2026-10-25 — Hide unfiltered directory totals when filters are active

- Clients, Cabinets, TV Cables, and Switches showed tenant-wide aggregate counts alongside filtered rows, which could misstate the visible result count. These grids now expose those aggregates only when their search and selectors are clear; filtered result counts remain omitted until an exact query-specific count is available. Added shared helper regression coverage. No filtering or data behavior changed.

## 2026-10-25 — Preserve generated IDs in the mobile task editor

- The mobile Tasks screen already derives task rows from the generated `tasks.listPage` response, but cast task IDs back to Convex IDs at photo upload/status/edit boundaries and cast arbitrary form strings as assignee IDs. The editor state now stores `Id<"users"> | ""`, and task IDs flow directly into the generated mutation/upload contracts. No task workflow or authorization behavior changed. Mobile TypeScript check (`pnpm exec tsc --noEmit -p mobile/tsconfig.json`), targeted ESLint, and `git diff --check` passed. The separate `mobile` package has no `typecheck` script.

## 2026-10-25 — Keep AI reading period rollups current

- Confirmed the public AI-reading mutations used raw Convex mutation builders, bypassing the Aggregate triggers used by the Readings directory. Approval and optional upload-linked reading deletion now run through the shared trigger-wrapped mutation builder. No reading approval, chain, or deletion policy changed.
- `aiReadingApprovalAggregateRuntime.test.ts` exercises concurrent approval through `convex-test`: exactly one reading/event, period count increments to one, and deleting the upload with linked readings decrements it to zero. Full Vitest passed (189 files / 1,386 tests), typecheck/build passed, full lint completed with 0 errors / 24 warnings, and `git diff --check` passed. Hosted component/OCC behavior remains unverified.

## 2026-10-25 — Avoid duplicate identity text in the header

- When an account's display name matched its translated role label, AppShell showed the same text in both the top-left role badge and top-right account identity. The role badge now hides only for that duplicate case; the username stays once at the top right beside Sign out, and the platform Full access badge remains. `nav.test.ts` covers duplicate-label normalization; full Vitest passed (188 files / 1,385 tests), typecheck and build passed, targeted ESLint had 0 errors/1 existing Fast Refresh warning, and diff check passed. Browser screenshot verification remains outstanding.

## 2026-10-24 — Show approved payment history on bill statements

- Bill print queries now return a minimal approved-payment projection. The shared bill statement renderer displays prior collections and office adjustments as separate dated rows; pending collections remain excluded. Statements disclose when more than 100 approved rows are truncated. The ledger, paid amount, and settlement rules are unchanged.
- Hardened password-reset ordering: public and internal admin reset paths persist `mustChangePassword` before changing credentials, so provider failure cannot leave a temporary password ungated. Public failure communicates the uncertain provider outcome.
- Focused bill statement and password reset suites passed (4 files / 55 tests); full Vitest passed (188 files / 1,384 tests), root typecheck and production build passed, and full lint completed with 0 errors / 24 warnings. Browser print preview and hosted auth failure timing remain unverified.

## 2026-10-24 — Enforce tenant deletion locks in user-directory scopes

- `users.list` and `users.listPage` now validate the effective target tenant through the shared resolver, so a platform admin cannot use an explicit tenant argument to read a workspace after irreversible deletion begins. Archived tenants remain visible to platform admins. Added regression tests for global and other-tenant platform contexts. No role privilege or deletion behavior changed. Full Vitest passed (188 files / 1,350 tests), typecheck passed, ESLint completed with 0 errors / 24 warnings, production build passed, and `git diff --check` passed.

## 2026-10-24 — Test expense authorization and attachment URLs through Convex

- Added registered-handler tests for expense role and tenant boundaries, foreign category assignment, and upload-intent binding. Test-runtime PDF storage verifies that the authorized expense page receives a URL only for a consumed same-tenant claim; foreign-tenant/wrong-purpose files remain unavailable. No expense permissions or storage policy changed. Full Vitest passed (188 files / 1,348 tests), typecheck and changed-file lint passed, and `git diff --check` passed.

## 2026-10-24 — Exercise task security through registered Convex endpoints

- Added schema-aware runtime tests for task image reads, status updates, upload URL requests, and deletion. They assert unauthenticated denial, same-tenant unrelated-operator denial, foreign-tenant denial, and permitted assigned-operator/admin status changes. No task permissions or workflow rules changed. Full Vitest passed (187 files / 1,343 tests), typecheck and changed-file lint passed, and `git diff --check` passed.

## 2026-10-24 — Verify unauthenticated audit-feed denial

- Added `convex-test` assertions that unauthenticated callers cannot query recent activity or any settings-history feed. The existing authenticated role and tenant tests remain in place. No event data or permission policy changed; focused suite passed (1 file / 8 tests).

## 2026-10-24 — Restrict Overview activity to administrators

- `events.recent` now returns tenant-wide event summaries only to tenant/platform admins, matching the full History route. The Overview skips the event subscription and hides that feed for office operators, field operators, collectors, and customers. Regression tests verify role denial and tenant scope. Full Vitest passed (185 files / 1,334 tests), typecheck/build, targeted ESLint, and diff check passed. No history was deleted.

- Follow-up coverage now exercises all public settings-history query variants directly: only tenant/platform admins receive settings change rows/counts; office, field, collector, and customer identities receive empty/redacted responses.

## 2026-10-24 — Verify client balance rollup recovery

- Added a schema-aware migration test that fails the client-balance backfill after a partial batch, verifies readiness remains closed and canonical balance reads remain exact, then repairs and resumes to the exact 101-bill total. No live migration or source data operation was performed.
- The suite after both failure cases passed (186 files / 1,338 tests), typecheck passed, full ESLint completed with 0 errors / 24 warnings, and `git diff --check` passed. Production build was not rerun because this batch changed only tests and documentation.
- The approved-payment case verifies malformed source data produces an unavailable balance, and repair/retry yields the exact net amount.

## 2026-10-24 — Attribute bill lifecycle events

- Bill creation and admin settlement, void, delete, and status-override events now include the authenticated actor. Durable generation pages attribute each created bill to the administrator recorded in `billGenerationJobs.startedBy`; internal demo/seed generation remains system-attributed. Added assertions to bill generation, integrity, and settlement tests. No accounting transition or amount rule changed.

## 2026-10-24 — Attribute manual meter reading changes

- Manual reading creation, worksheet updates, corrections, imports, and removals now write actor-attributed events in the same mutation. Import budgeting reserves an additional write per successful row. AI approval retains its existing review event without duplication. Added handler-level actor tests; meter values and consumption logic are unchanged.

## 2026-10-24 — Attribute collection activity events

- Public collection record, approval, and bulk approval/rejection events now carry the authenticated actor; internal demo-record history uses the validated collector. Added regression assertions to existing financial tests. Full Vitest passed (185 files / 1,333 tests), typecheck/build and targeted ESLint passed, and `git diff --check` passed. Payment state transitions are unchanged.

## 2026-10-24 — Enforce task description limits in Convex

- Task and template description validation now matches the existing 500-character UI limit in all public write paths. The shared normalizer trims blank values and rejects oversized text before writes. Added tests for create/update boundaries and no-write failures. Full Vitest passed (185 files / 1,330 tests), typecheck/build passed, ESLint had 0 errors / 24 warnings, and `git diff --check` passed.

## 2026-10-24 — Record expense financial mutations in tenant history

- Expense create/update/delete now emit actor-attributed tenant events atomically with the row mutation. Summaries include exact stored minor-unit amount/currency and changed dates/status while excluding descriptions, references, and file IDs. Focused suites passed (3 files / 23 tests); full Vitest passed (185 files / 1,333 tests), typecheck/build passed, targeted ESLint passed, and diff check passed. Prettier check flags the four checked TypeScript files; broad formatting was deferred to avoid unrelated changes. General expense-history pagination and immutable retention remain unresolved.

## 2026-10-24 — Move signed-in identity to the application header

- Removed the user name/avatar and sign-out actions from the navigation menu. The header shows the signed-in user's avatar/name at the right with sign-out adjacent; the mobile logo menu only links to the landing page.

## 2026-10-24 — Enforce client profile validation on server writes

- Shared normalization now enforces existing UI limits and required-field rules in public and internal client writers. Added Convex regression tests for invalid input, normalized optional fields, phone validation, and avoiding code reservation on invalid input. Full Vitest passed (184 files / 1,321 tests), typecheck/build passed, ESLint had 0 errors / 24 warnings, and `git diff --check` passed.

## 2026-10-24 — Move account controls to the application header

- Removed the user name, avatar, and sign-out control from the desktop navigation footer. The header now shows the signed-in user's avatar and name at the right, with sign-out immediately beside it; on narrow screens, the sign-out label remains visible while the name is compacted. The Arabic fallback is translated. Final full Vitest passed (185 files / 1,324 tests), typecheck/build passed, lint had 0 errors / 24 warnings, and `git diff --check` passed. Browser layout verification remains pending.

## 2026-10-24 — Attribute direct collection rejection history

- `payments.reject` now writes the reviewer ID to its `payment.rejected` event and checks that its client and any existing bill remain linked within the payment tenant. A missing bill remains rejectable so pending rows can be resolved. `paymentsRejectRuntime.test.ts` verifies authorization, tenant/link denial, no-write behavior, event attribution, and the missing-bill case through the registered public Convex mutation. Full Vitest passed (185 files / 1,326 tests), typecheck/build passed, ESLint had 0 errors / 24 warnings, and `git diff --check` passed.

## 2026-10-24 — Enforce admin-only client archive transitions

- `clients.update` previously let office operators set a client to `archived` or reactivate an archived client, bypassing `clients.remove`'s explicit admin-only gate. The mutation now enforces admin role for both transitions, and the Clients grid hides those lifecycle actions from office operators. Other existing office-operator client editing/status behavior is preserved.
- `clientsArchiveRuntime.test.ts` covers office-operator denial for both transitions, unchanged records after denial, and tenant-admin reactivation. Focused tests passed (1 file / 6 tests); full Vitest passed (183 files / 1,317 tests), typecheck and production build passed, full ESLint completed with 0 errors / 24 warnings, and `git diff --check` passed. Hosted/browser verification remains open.

## 2026-10-24 — Validate internal client portal linking

- The internal demo linker previously changed a user’s tenant and role from caller-supplied IDs. It now accepts only an existing same-tenant customer not linked to another client and modifies only the client’s portal link. Added registered-handler tests for the allowed case and no-write denial of cross-tenant, staff, and duplicate links.
- Focused tests passed (2 files / 12 tests), typecheck passed, and targeted ESLint reported no errors. Both public and internal linkers now inspect up to two indexed links so a duplicate legacy link cannot be missed when the target client is first. Hosted mutation concurrency remains unverified; no accounts were changed outside test fixtures.

## 2026-10-24 — Search the client directory by family name

- `clients.directoryPage` now supports the existing tenant-scoped family full-text index, with status applied before pagination. The Clients grid combines and de-duplicates family results with first-name results for free-text searches; exact code and phone searches keep their single indexed path. The family index adds status as an indexed filter field. Added runtime coverage for surname matching, status, and cross-tenant exclusion.
- Focused tests passed (1 file / 6 tests); full Vitest passed (182 files / 1,310 tests), TypeScript passed, production build passed, full ESLint completed with 0 errors / 24 warnings, and `git diff --check` passed. The modified search index rollout and combined-feed UI pagination still need disposable-deployment and authenticated-browser verification.

## 2026-10-24 — Normalize quoted translation keys in coverage test

- The Arabic coverage test missed existing keys written with single-quoted object syntax and compared escaped quote sequences in UI call sites literally. It now parses both quote styles and normalizes string-literal escapes before checking dictionary coverage. This fixes test evidence only; no user-visible translation behavior changed.
- Focused `i18n.test.ts` passed (1 file / 8 tests).

## 2026-10-24 — Group and collapse desktop navigation

- Added role-filtered desktop menu categories with keyboard-operable expand/collapse controls and a persistent icon-only sidebar toggle. Mobile keeps its existing horizontal route menu. Added Arabic labels and navigation-model regression coverage.
- Focused navigation tests passed (1 file / 5 tests), TypeScript passed, targeted ESLint completed with 0 errors / 4 existing React Fast Refresh warnings, and `git diff --check` passed. No browser viewport check was run.

## 2026-10-24 — Remove the post-render search handoff

- Remote `DataTable` search now reports the normalized term in the input event, so the page debounce begins in the same interaction instead of waiting for a follow-up React effect. The shared table uses a stable remote-search boolean in its filtering memo and the minimum-length hint reflects its configured threshold. Added a Cabinets browser assertion that the search input stays focused after the remote result arrives.
- `server-search.test.ts` and `data-table-pagination.test.ts` passed (2 files / 17 tests); `pnpm run typecheck` passed; targeted ESLint passed after reverting a ref-based loading-layout experiment rejected by React Hooks lint. Full Vitest passed (182 files / 1,308 tests), production build passed, full ESLint completed with 0 errors / 24 warnings, and `git diff --check` passed. The focused Playwright run could not reach the Cabinets heading in this checkout and failed before exercising search; no authenticated local Convex session was available. Browser confirmation remains required.

## 2026-10-24 — Preserve existing storage ownership claims during abandonment

- `storageUploads.abandon` now checks the indexed upload-intent claim before deleting an unreferenced file. Previously, when a target had a stale claim but no application-row reference, the generic cleanup helper could delete the blob and that claim using a separate caller-owned pending intent. The request now fails before file metadata lookup or cleanup when any claim exists.
- `storageAbandon.test.ts` passed (1 file / 5 tests); full Vitest passed (181 files / 1,302 tests), typecheck passed, full ESLint completed with 0 errors / 34 warnings, production build passed, and `git diff --check` passed. The native Convex upload-ID-to-generated-URL binding limitation and orphan recovery after a lost client response remain open.

## 2026-10-24 — Stop unbound storage deletion on abandonment

- Review confirmed the pending intent and upload timestamp do not prove which native Convex upload URL created a supplied storage ID. `storageUploads.abandon` now revokes only the caller's pending intent and never reads or deletes the blob. This closes the potential cross-tenant deletion path; orphan cleanup remains unavailable until the upload flow can provide verifiable ownership.
- `storageAbandon.test.ts` verifies the foreign-looking ID case and no storage metadata/deletion calls. Focused storage suites passed (3 files / 21 tests), full Vitest passed (188 files / 1,355 tests), typecheck and production build passed, full ESLint completed with 0 errors / 24 warnings, and `git diff --check` passed. Relevant workflow, security, known-issues, audit, and authorization docs now reflect the limitation. No hosted storage test or deployment was run.

## 2026-10-24 — Cover payment approval endpoint role denials

- Added direct authorization regressions for `payments.approve`, legacy `approveAll`, and `approveMany` for office, field, collector, customer, and unknown-role callers. Tests verify denied callers cannot reach payment/bill lookups or indexed payment reads and that pending-payment and bill records stay unchanged. Existing admin-only policy was preserved.
- `paymentsAuthorization.test.ts` passed (1 file / 29 tests); full Vitest passed (181 files / 1,301 tests), typecheck passed, full ESLint completed with 0 errors / 34 warnings, and `git diff --check` passed. This strengthens local handler-level evidence only; hosted Convex access/OCC remains unverified.

## 2026-10-24 — Cover expense category authorization boundaries

- Expanded direct public-handler denial tests for category create/update/archive/delete and template restore. Field operators, collectors, and customer users are denied before category-table access; office operators are denied from settings-level category changes while the established initial template-seed permission remains distinct. Production guards were already present, so this adds regression protection without changing roles or tenant behavior.
- `expensesAuthorization.test.ts` passed (1 file / 9 tests); full Vitest passed (181 files / 1,296 tests), typecheck passed, full ESLint completed with 0 errors / 34 warnings, and `git diff --check` passed. No role policy changed; hosted Convex authorization remains unverified.

## 2026-10-24 — Stabilize table height during remote search refreshes

- The shared DataTable previously kept stale rows visible while a remote query refreshed, then replaced them with the newly matched row count. That made the page height jump at the response boundary while typing. It now renders inert, page-sized skeleton rows throughout the refresh, preserving the active table footprint and search input mount.
- Added regression coverage for stale-result refreshes and larger-than-page stale results. Focused table and Network tests passed (2 files / 23 tests); full Vitest passed (181 files / 1,292 tests), typecheck and production build passed, full ESLint completed with 0 errors / 34 warnings, and `git diff --check` passed. Authenticated browser scroll/focus verification remains unavailable.

## 2026-10-24 — Apply Network filters before bounded cursor pages

- TV cable status and switch type/billing/status now reach tenant-scoped composite index queries before pagination; code search composes with the filter indexes. Both Network tables fetch a single 10–50 row page and use direct Previous/Next, rather than retaining every visited asset row. Footer copy no longer describes one page as all loaded records.
- Added TV cable status and four switch filter-combination indexes. These are additive schema indexes; no data migration was run. `networkPagination.test.ts` covers filtered results, cursor continuation, and foreign-tenant exclusion. Full Vitest passed (181 files / 1,292 tests), typecheck/build passed, full ESLint completed with 0 errors / 34 warnings, and `git diff --check` passed. High-volume hosted index rollout remains unverified.

## 2026-10-24 — Bound Cabinets list page memory

- The Cabinets table now queries one cursor page at a time and exposes direct Previous/Next navigation. Existing server-side search, kind, and status filtering remains before pagination; exact total reporting remains limited to the existing unfiltered aggregate. The Connections graph retains its current load-more feed because it joins edges across loaded nodes.
- Removed a hand-written settings response assertion so generated Convex types check the zone configuration read. Focused suites passed (2 files / 17 tests); final full Vitest passed (181 files / 1,290 tests), typecheck/build passed, ESLint completed with 0 errors / 34 warnings, and `git diff --check` passed. No browser-based interaction check was available.

## 2026-10-24 — Bound Users directory pages and support short directory phone prefixes

- Users now fetch one cursor page at a time and use direct Prev/Next navigation. A small cursor stack supports backtracking without retaining previously fetched user records; tenant/search/role/page-size changes reset it. Page-size choices remain bounded to 50.
- User and Client phone searches from two digits now use tenant-scoped indexed prefix lookup. Password-status filtering is identified as current-page-only, and Users search has a translated minimum-length hint.
- Added cursor state and handler pagination/phone-prefix regression coverage. Final focused tests passed (3 files / 23 tests); full Vitest passed (181 files / 1,290 tests); typecheck/build passed; full ESLint completed with 0 errors / 34 warnings; `git diff --check` passed. No authenticated browser session was available for visual scroll/focus verification.

## 2026-10-24 — Fail closed on invalid Network code searches

- TV cable and switch directory searches accept code-prefix input. Invalid nonempty text previously fell through to the unfiltered first page, so results did not match the query. Both endpoints now return an empty terminal page for invalid terms, and `networkPagination.test.ts` covers both feeds. No data or index change was made.
- `networkPagination.test.ts` passed with both new malformed-search assertions; full Vitest passed (181 files / 1,287 tests), root typecheck/build passed, targeted Network ESLint passed with no warnings, and `git diff --check` passed. The full-repository lint result from the preceding shared-search batch remains 0 errors / 34 warnings.

## 2026-10-24 — Prevent misleading short-term remote searches

- Server-backed `DataTable` search now waits until the configured minimum length (two characters by default), and short text no longer locally filters just the currently loaded cursor rows. A translated hint explains the threshold. Tables without a remote search callback retain local behavior.
- Added `server-search.test.ts` for whitespace normalization, Unicode character counting, minimum lengths and invalid thresholds. Full Vitest passed (181 files / 1,287 tests), typecheck and build passed, lint passed with 0 errors / 34 warnings, and `git diff --check` passed. Build retains the existing dependency annotation and empty `convex-vendor` notices; no browser DOM harness is configured.

## 2026-10-24 — Verify concurrent reading correction and removal

- Added a `convex-test` race between removing a middle-period meter reading and correcting a later reading. The test asserts both public mutations succeed and that the remaining chain uses the corrected value and recalculated consumption. This complements the adjacent-period concurrent insert test; production code and meter/billing policy are unchanged.
- Focused `readingsChainBounds.test.ts` passed (1 file / 3 tests). This verifies transaction behavior in the in-memory Convex test runtime only; hosted OCC/resource behavior remains unverified.

## 2026-10-24 — Keep Tasks search mounted during result refresh

- Task title searches changed Convex pagination arguments, which temporarily set the whole Tasks page to a loading branch and unmounted the search field. The page now retains the board/list shell and uses the DataTable loading state so typing does not lose focus or make the screen jump. The board exposes an accessible refresh announcement while retaining its structure.
- Updated the task workflow and remediation notes. Focused task suites passed (3 files / 37 tests); full Vitest passed (180 files / 1,283 tests), root typecheck, production build, full ESLint (0 errors / 34 warnings), targeted `Tasks.tsx` ESLint, and `git diff --check` passed. Build retains the existing Zod annotation and empty `convex-vendor` notices. Interactive browser verification remains unavailable in the local unauthenticated session.

## 2026-10-24 — Apply common expense filters before pagination

- expenses.listPage now applies selected year, month-within-year, and currency filters before pagination. Date bounds use the tenant/date or new tenant/currency/date index; description search combines tenant, currency, and date constraints before returning the page.
- The Expenses page sends these supported filters to Convex, hides the unfiltered/partial count for search, status, and all-years month combinations, and explains that status and all-years month filters still apply to loaded rows. Legacy missing expense status remains treated as pending, so it is intentionally not filtered server-side in this change.
- Added runtime coverage for filtered records beyond page one, combined description/date/currency search, tenant isolation, and malformed month-without-year rejection. Targeted tests passed (2 files / 4 tests); full Vitest passed (180 files / 1,283 tests), typecheck and build passed, full lint passed with 0 errors / 34 warnings, and git diff check passed. Additive index rollout remains unverified.

## 2026-10-24 — Apply Users role filters before pagination

- `users.listPage` now applies role selection at the indexed query for tenant and platform directories and combines it with name, phone, and email search. Added the required role-search and role/phone/email indexes. The Users page now sends role changes to the query and does not show an unfiltered exact count while search or filters are active.
- Added runtime coverage proving matching role results beyond the first page are found and foreign-tenant duplicates are excluded. Password-state filtering remains page-local because old rows may omit `mustChangePassword`; exact handling of that optional legacy field needs an index-compatible strategy. Added Arabic translation for the revised pagination guidance.
- Targeted runtime test passed (1 file / 4 tests); full Vitest passed (180 files / 1,282 tests), typecheck and production build passed, lint passed with 0 errors / 34 warnings, and `git diff --check` passed. The additive indexes require reviewed hosted rollout before use.

## 2026-10-24 — Bound collection rejection text

- `payments.reject` now enforces the existing 120-character short-text limit before changing a pending collection or writing its audit event. This prevents unbounded user text from being copied into both records without changing payment state rules.
- Added no-write regressions for overlong reasons and denial of collector, office, field, customer, and unknown roles before payment lookup. Focused `paymentsAuthorization.test.ts` passed (1 file / 24 tests); full Vitest passed (180 files / 1,281 tests), typecheck and production build passed, full lint passed with 0 errors / 34 warnings, and `git diff --check` passed. The one expense aggregate timeout observed during a concurrent run passed both in isolation and in the later uncontended full run.

## 2026-10-24 — Validate bill ownership before deletion

- `bills.deleteBill` now checks the referenced client belongs to the bill's tenant before deletion. This matches `voidBill` and catches inconsistent historical links before beginning a write.
- Added a regression proving a cross-tenant bill/client relationship is rejected and the bill remains. Focused `billsIntegrity.test.ts` passed (1 file / 19 tests). Full suite (180 files / 1,274 tests), typecheck, build, and lint (0 errors / 34 warnings) passed immediately before this focused change; rerun full verification before treating the combined state as final.

## 2026-10-24 — Remove render instability from shared loading UI

- Replaced the sidebar skeleton's random render-time width with a stable width, preventing impure render output and hydration/layout variation.
- Deferred carousel's initial state synchronization until the next animation frame and now unregister both `select` and `reInit` listeners on cleanup.
- Full Vitest passed (180 files / 1,274 tests), typecheck and production build passed, lint passed with 0 errors / 34 warnings (down from 36), and `git diff --check` passed. Browser-level carousel interaction remains unverified.

## 2026-10-24 — Verify Cron Jobs mutation authorization

- Extended direct authorization coverage to the job status query and cleanup mutations. Tests deny unauthenticated users, office, field, collector, customer, unassigned roles, tenantless admins, and admins of archived tenants; denied mutations leave telemetry unchanged.
- Retained scope regressions: tenant admins clear only their tenant's rows, while platform admins retain the existing global cleanup behavior. No runtime policy changed.
- Focused `jobLogsBounds.test.ts` passed (1 file / 12 tests); root typecheck and changed-file ESLint passed. Deployed Convex role/OCC behavior remains unverified.

## 2026-10-24 — Reject reattachment of referenced storage IDs

- Added a shared indexed application-reference check to `consumeUploadIntent` before consuming the caller's upload intent. It rejects storage IDs already linked to a cabinet photo, meter upload, task image, task completion photo, or expense attachment, including legacy records without upload-intent metadata.
- Reused the same five-table check in `deleteStorageIfUnreferenced`; attachment and cleanup now share one list of globally scoped reference types. No records or storage objects were deleted.
- Focused storage/upload/task/expense suites passed (5 files / 35 tests), root typecheck passed, and `git diff --check` passed. Full-suite verification remains to be run for this latest batch.

## 2026-10-24 — Pause AI meter processing for archived tenants

- The scheduled worker now excludes archived as well as deletion-locked workspaces while selecting and claiming uploads. Internal upload context and a new lifecycle query recheck tenant state before storage/provider work and at the external-call boundary; proposal persistence and status writes also check tenant lifecycle.
- If archival races with an already-claimed job, the worker returns without calling the AI provider or marking the upload failed. A provider response already in flight cannot persist proposals after the archive lock, and the upload remains resumable if the workspace is restored. No billing rule changed.
- Focused AI/job-log tests passed (6 files / 54 tests); full Vitest passed (188 files / 1,365 tests); root typecheck and production build passed; full lint passed (0 errors / 24 warnings); and `git diff --check` passed. Deployed scheduler/OCC timing remains unverified.

## 2026-10-24 — Make financial directory search stable and useful

- Bills and Collections now search client name and family through bounded tenant-filtered search indexes. The backend resolves only a unique client and paginates that client's related bills/payments; identifier lookup by code/phone remains indexed. Ambiguous or over-limit name matches fail closed, and searched empty states explain how to refine.
- DataTable loading now fills the active page with inert skeleton rows while a cursor query resets, preventing the visible table from collapsing during the debounced search refresh. Search/filter input state stays mounted.
- The shared mobile breakpoint hook now reads `matchMedia` during initialization and responds to actual breakpoint changes, avoiding a post-mount desktop-to-mobile layout flip.
- Focused tests passed (4 files / 23 tests); full Vitest passed before the final ambiguity case (180 files / 1,267 tests). The final focused search/table suite passed (3 files / 19 tests); typecheck, changed-file ESLint, production build, full ESLint (0 errors / 36 warnings, down from 37), and `git diff --check` passed. Browser/device interaction remains unverified.

## 2026-10-24 — Validate self-service profile names

- `users.updateProfile` now rejects blank and over-limit names before patching the authenticated user's own row, using the shared 60-character name cap, and stores trimmed values.
- Added tests for empty/long no-write cases and valid trimming while retaining the existing password-rotation lock coverage. No account ownership or role policy changed.
- Focused suite passed (1 file / 6 tests); full Vitest passed (179 files / 1,258 tests), typecheck passed, targeted ESLint reported no warnings, production build passed, and `git diff --check` passed.

## 2026-10-24 — Cover client-code sequence role denial

- Added direct authorization regression coverage for public `clients.nextCode`; all non-client-manager role paths deny before querying sequence/client records. Source behavior already applied `canManageClients`, so this adds regression protection without changing access policy.
- Focused `clientsAuthorization.test.ts` passed (1 file / 21 tests); full Vitest passed (179 files / 1,256 tests), typecheck passed, targeted ESLint reported no warnings, and `git diff --check` passed.

## 2026-10-24 — Cover concurrent duplicate collection submissions

- Added a `convex-test` concurrency regression for two simultaneous identical `payments.record` calls by the same collector when sufficient bill headroom exists. Exactly one pending payment is persisted. This complements the existing over-reservation and approval-race cases.
- Focused suite passed (1 file / 5 tests); full Vitest passed (179 files / 1,252 tests), typecheck passed, targeted ESLint had 0 warnings, and `git diff --check` passed. The handler did not need a policy/code change: the local Convex runtime serializes the existing bill-history read and duplicate guard. Hosted Convex OCC behavior remains unverified.

## 2026-10-24 — Derive Settings view types from Convex contracts

- Removed hand-written query-response casts from the Settings page. Its settings and zone-staff results now derive from generated Convex return types; customer-redacted settings are narrowed before the editable form consumes them.
- This is compile-time contract protection only; no settings policy, backend authorization, or persisted data behavior changed. The existing effect-driven form hydration warnings remain open for a separate state-model refactor.
- Follow-up: the Settings form now initializes from the query result in a subtree keyed by the settings record ID. Tenant changes replace the whole form state atomically; the effect-driven reset and hydration were removed. Targeted ESLint is now clean for this file.
- Fixed an adjacent form feedback bug: successful OpenAI credential replacement/clear updates its masked saved-key indicator and clears the secret input only after the mutation resolves. Failed mutation paths preserve the entered key and UI state.
- Existing missing-rate defaults were preserved (`0` for optional kWh and switch fixed-cost settings). Verification after the final form edits: `pnpm run typecheck`, `pnpm run build`, `git diff --check`, and targeted Settings ESLint passed; full Vitest passed before the final fallback-only adjustment (179 files / 1,251 tests). No browser tenant-switch or credential-indicator interaction test is configured.

## 2026-10-24 — Shared storage upload response validation

- Replaced unchecked/duplicated upload-response handling in Tasks, CabinetDetail, Expenses, and Uploads with a shared runtime guard over `unknown`. This prevents empty or malformed storage IDs from reaching attachment mutations.
- Added focused unit coverage for malformed JSON shapes and blank IDs. The storage upload-intent authorization/abandonment tests were rerun alongside it.
- No schema, storage policy, or business behavior changed. Hosted upload URL capability limits remain documented in audit findings.
- Verification: `pnpm exec vitest run` passed (179 files / 1,251 tests), `pnpm run typecheck` passed, `pnpm run build` passed, full ESLint completed with 0 errors / 41 warnings, and `git diff --check` passed. The package has no `test` script; invoking `pnpm test -- --run` failed because `pnpm` interpreted the extra separator as an unexpected operator, so Vitest was run directly.

## 2026-10-24 — Verify concurrent meter-reading chain inserts

- Added a schema-aware `convex-test` case that records adjacent monthly periods concurrently through `readings.record`. It verifies both writes commit and the persisted chain is rebased to January 100, February 150 (+50 kWh), March 175 (+25 kWh).
- No reading or billing policy changed. Concurrent correction/removal, very deep-chain throughput, and hosted Convex OCC remain unverified.
- Verification: focused `readingsChainBounds.test.ts` passed (1 file / 2 tests); full Vitest passed (178 files / 1,243 tests), typecheck passed, focused ESLint passed, and `git diff --check` passed for the combined payment/auth/concurrency changes. No hosted runtime was used.

## 2026-10-24 — Verify concurrent collection reservations

- Added a schema-aware `convex-test` regression invoking two real `payments.record` mutations concurrently for 75 cents against a 100-cent bill. Exactly one reservation commits; the other is denied after transaction conflict/retry, with one pending payment and unchanged bill/client balances.
- Existing `paymentsAggregateScale.test.ts` already exercises concurrent approvals against one bill. Updated the authorization matrix and payment workflow to distinguish these local runtime tests from hosted Convex OCC/throughput verification. No handler policy or financial rule changed.
- Verification: focused payment aggregate suite passed (1 file / 4 tests); full Vitest passed (178 files / 1,242 tests), typecheck passed, focused ESLint passed, and `git diff --check` passed. No hosted runtime or real payment action was used.

## 2026-10-24 — Cover platform tenant-label lookup authorization

- Reviewed the tenant lifecycle surface: tenant enumeration, platform label lookup, archive/restore, statistics, tenant deletion action and its internal chunk/finalize path. Existing platform-admin boundaries and deletion locks are covered by handler-level tests; no permission change was warranted.
- Added direct denial coverage for `tenants.getForPlatform`: a tenant administrator cannot use an arbitrary tenant ID to read another workspace's label, and the target tenant read is not reached. Recorded its role/scope/projection in the authorization matrix. The complete public Convex authorization matrix remains partial.
- Verification: `vitest run` passed (178 files / 1,241 tests), typecheck passed, focused ESLint passed, and `git diff --check` passed. No destructive tenant action or hosted runtime was exercised.

## 2026-10-24 — Keep searchable grids mounted during query refresh

- Root cause of the search bounce: Clients, Cabinets, Network, Users, Collections, Expenses, and Bills replaced their DataTable with a page-level loading paragraph whenever a debounced query entered `LoadingFirstPage`. DataTable owned the search input and filter state, so each refresh unmounted and reset it.
- Added an in-grid loading state and kept those tables mounted across first-page refreshes. Tasks already kept its table mounted; it now displays the same in-grid loading state instead of a temporary empty result. This preserves typed queries, active table filters, and selection state while Convex resolves the new cursor query.
- Verification: full Vitest passed (178 files / 1,240 tests), typecheck and production build passed, full ESLint completed with 0 errors / 41 warnings, and `git diff --check` passed. Focused query tests passed (4 files / 14 tests). Browser interaction and automated component-level rendering are unavailable in the configured test stack; no browser verification was run.

## 2026-10-24 — Apply client status before directory pagination

- The Clients table now passes active/suspended/archived selection into its paginated Convex query. Tenant/status and status-aware code/phone indexes plus a full-text status filter keep search and status combined in the backend before page boundaries.
- Added regression coverage that finds an archived client after 40 earlier active records, both with and without client-code search. This uses `convex-test`; hosted index rollout and high-volume query latency are not verified.
- Zone and cabinet filters still match only loaded directory pages because they require a relationship-based server query. `usePaginatedQuery` accumulation, exact counts under arbitrary filters, and direct cursor-stack navigation remain open.

## 2026-10-24 — Search tenant-wide from paginated data grids

- Replaced loaded-row-only search with debounced server search for client codes/phones/names, cabinet codes/names, TV cable/switch codes, user names/phones/emails, task titles, and expense descriptions. Bills/Collections use exact client code/phone lookup followed by related-record pagination; multi-match client-name search on these tables remains local to loaded rows.
- Collections now queries payment rows by selected status/collector and gets filter choices from tenant-indexed collector/tenant-admin user records rather than the loaded payment page. Added schema-aware regression tests for records after the initial page and cross-tenant lookalikes.
- Convex guidance: [full-text search](https://docs.convex.dev/search/text-search) supports reactive indexed pagination but has a 1,024-result scan limit; [paginated queries](https://docs.convex.dev/database/pagination) use cursors and do not provide exact totals. Remaining: several select filters still operate on loaded rows, broad client-name matching is local on Bills/Collections, and `usePaginatedQuery` retains accumulated pages. Direct cursor-stack pages and query-specific filtered counts remain follow-up work. No hosted deployment/index rollout was performed.
- Verification: `pnpm run typecheck` passed; full Vitest passed (177 files / 1,234 tests); full ESLint passed with 0 errors / 41 warnings (changed files: 0 errors / 3 existing Fast Refresh warnings); production build passed with existing Zod Rollup annotation and empty `convex-vendor` chunk warnings. No hosted runtime/index rollout or browser interaction was run.

## 2026-10-24 — Verify live dev dashboard rollup readiness

- The configured dev rollups were already complete, so rerunning them made no changes. Read-only authenticated queries against the same Convex deployment used by `volta-dev.onrender.com` returned exact Overview counts (1,041 clients, 70 cabinets) and financial analytics (1,017 bills; $187,014 billed and $2,426.80 collected). Overview gate tests passed (4 files/6 tests). Clarified the notice to suggest checking frontend/backend deployment alignment if it remains after a reload. Focused tests passed (5 files/32 tests), typecheck passed, changed-file ESLint had zero errors (3 existing Fast Refresh warnings), and `git diff --check` passed. No production action or deployment occurred.

## 2026-10-24 — Register the AI meter worker in Convex's cron entry module

- Moved the existing one-minute `processOneUpload` schedule from `aiReading.ts` to `src/convex/crons.ts`, which Convex discovers for recurring schedules. A cron registration test checks the target and cadence. The authenticated dev Cron Jobs status query showed the last heartbeat was stale since 2026-10-13; no worker was manually run, no AI provider request was sent, and no deployment was performed. The WhatsApp retry sweep remains unregistered because enabling it can send external messages. Full Vitest passed (173 files/1,227 tests), typecheck and production build passed, full ESLint completed with 0 errors/41 warnings, and `git diff --check` passed; the three warnings in touched files are existing Fast Refresh notices.

## 2026-10-24 — Complete development dashboard rollups and show grid totals

- Resumed the configured development workspace's dashboard backfills. Client (1,041), cabinet (70), bill period (2,034), bill-period directory (2,034), payment period (23), payment total (23), payment validation (2,034), overdue bill (2,034), and expense analytics/directory (1) rollups completed; network assets completed (1,025 TV cables and 1,003 switches); reading-period count backfill completed (185). An overdue backfill attempt ran before validation completed and failed safely without processing rows, then was resumed and completed. No production migration was run.
- Added exact first-load grid totals where the query scope supports them: network counts use tenant/status aggregates; reading counts use tenant/period aggregates; tasks count only the caller-visible tenant or created/assigned scope under a 5,000-row probe; History counts the admin-visible price-change feed under a 5,000-row probe. Earlier work already added exact counts to users, clients, cabinets, selected bill periods, collections, and expenses. DataTable's exact total remains suppressed while local search/filters are active.
- Added rollup migrations, generated Convex bindings, Arabic labels, and regression coverage. Focused tests passed (6 files / 35 tests) and full Vitest passed (171 files / 1,223 tests); typecheck, full ESLint (0 errors / 41 warnings), production build, and `git diff --check` passed. Build still reports existing dependency annotation/empty-chunk warnings. Hosted UI refresh and production rollout were not performed.

## 2026-10-24 — Explain Overview rollup readiness and guard reminder sends

- Overview now shows one clear notice when exact tenant counts or financial charts are waiting on their historical aggregate backfills. The bounded and aggregate readiness gates remain intact; no partial values are displayed as exact, and no hosted backfill was run. Cursor-backed grids display exact totals/pages after exhaustion and a truthful loaded/lower-bound count before then; a full-dataset count without exhausting a cursor requires a maintained, reconciled aggregate for that entity and filter scope.
- WhatsApp reminder submission remains locked across dialog close/reopen while an action is pending, and send preview uses the selected saved template body. Removed redundant assertions from generated template/settings query results. Focused messages, WhatsApp authorization/bounds, Overview rollup, and pagination tests passed (6 files / 49 tests); full Vitest passed (171 files / 1,221 tests), typecheck, production build, full lint (0 errors / 41 warnings), and `git diff --check` passed. No hosted backfill was run.

## 2026-10-24 — Clarify dashboard rollup readiness and cursor-grid totals

- Overview/Bills now identify the overdue and status-summary rollups required when the exact bounded fallback cannot cover the workspace. Backend responses identify this as `rollup_required`; they do not report incomplete financial totals as zero. Cursor-backed grids and boards use one shared, translated Next control and show labeled loaded counts/page lower bounds, switching to exact totals after the cursor is exhausted. DataTable now reports loaded records and a lower-bound page count until the cursor is exhausted, exact total records/pages afterward, and a separate count for loaded rows matching local filters. Arabic dictionary keys with embedded quotes were normalized so the existing key-coverage test includes them.
- Verification: full Vitest passed (170 files / 1,215 tests), root typecheck passed, targeted ESLint 0 errors / 4 warnings, and diff check passed. Production build passed before the DataTable footer follow-up; build was not rerun for the footer-only change. A concurrent test run timed out in `expensesAggregateScale.test.ts`; isolated and subsequent full-suite reruns passed. No hosted migrations, deployments, or data changes were performed. Backfill completion is still required for exact large-workspace dashboard figures.

## 2026-10-24 — Invalidate DataTable selection synchronously

- DataTable selection is now keyed to the parent's reset token, so row IDs from a previous bulk-action context are ignored during render rather than cleared by a later effect. This removes a stale-selection window and the associated effect-driven state update. Added reset-key/current-key regressions.
- Focused pagination/i18n tests passed (2 files / 16 tests), root typecheck passed, touched-file ESLint passed with zero warnings, full Vitest passed (170 files / 1,217 tests), production build passed, full repository ESLint completed with 0 errors / 44 warnings (down from 45), and `git diff --check` passed. No records or remote services were modified.

## 2026-10-24 — Cover AI Analyst reaper authorization

- Added Convex-runtime authorization/scope tests for the public stale-run reaper. The handler policy was not changed: tests verify unauthenticated and limited-role denial, tenant-admin isolation, fresh/completed-run preservation, tenantless platform-admin no-op, and reaping only in a platform admin's stored tenant context.
- Full Vitest passed (171 files / 1,219 tests), root typecheck, changed-file ESLint, and `git diff --check` passed. No AI provider, hosted workspace, or customer data was used; deployed OCC remains unverified.

## 2026-10-23 — Report incomplete tenant onboarding explicitly

- Tenant/admin names are validated and trimmed before writes. `users.createTenant` now reports whether uncertain Auth account creation or later settings/context setup left an incomplete result; the Tenants dialog closes and tells the operator to inspect the workspace before retrying. It does not delete records because Auth timeout outcomes can be uncertain. Added failure-injection tests for both stages. Full Vitest passed (170 files/1,213 tests), root typecheck and production build passed, targeted ESLint had 0 errors/3 existing Fast Refresh warnings, and `git diff --check` passed. Durable resume and hosted Auth behavior remain open.

## 2026-10-23 — Cover user provisioning authorization boundaries

- Added action-level regression tests for user creation role checks, cross-tenant argument resistance, platform-admin tenant selection, and deletion-lock denial before Auth side effects. The implementation already enforced these policies; this closes a test gap without changing account behavior. Full Vitest passed (170 files/1,208 tests) with a 10-second per-test timeout; root typecheck, targeted ESLint, and diff check passed. No real account was created.

## 2026-10-23 — Fail closed for unassigned mobile route roles

- `tabsForRole` now returns no tabs for platform-admin, unknown, and missing roles rather than defaulting to Tasks. The app layout already blocked these roles before rendering, so the change hardens the helper's independent contract without changing allowed-role navigation. Added role/screen matrix and direct-route regressions. Full Vitest passed (170 files/1,202 tests), web/mobile TypeScript, targeted ESLint, and diff check passed. This is UI route protection only; backend authorization remains authoritative.

## 2026-10-23 — Stop Analyst work after tenant deletion lock

- Analyst internal readers and run creation now require an available tenant; every provider request checks the tenant deletion lock, and heartbeat/answer status writes stop after archive or deletion. Regression tests cover locked reads/new runs and suppressed late writes. Focused tests (2 files/5 tests), full Vitest (169 files/1,194 tests), typecheck, production build, and diff check passed; full lint completed with 0 errors/45 warnings. Already in-flight provider requests cannot be cancelled, and hosted action concurrency was not exercised.

## 2026-10-23 — Load paginated grid rows from Next and clarify Overview expenses

- `DataTable` now requests the next server page when the user presses Next at the end of loaded rows. Wired paginated client, cabinet, bills, collections, expenses, history, network, reading, task-list, user, cabinet-detail, and client-detail grids; removed adjacent Load more buttons. Tree/map views and the task board retain their non-table controls.
- The Overview category chart explicitly identifies itself as USD-only and uses USD formatting in its tooltip; its empty state now says when there are no USD expenses. Large-history metric/chart states now identify the specific aggregate backfill needed instead of implying that the data is unavailable permanently. Exact totals still depend on the existing resumable backfills; the app does not present partial totals as complete. No hosted backfill or deployment was run.
- Added `data-table-pagination.test.ts` for full/partial/pending/exhausted page boundaries. Verification: full Vitest passed (169 files / 1,192 tests); `pnpm run typecheck`, `pnpm run lint` (0 errors / 45 warnings), `pnpm run build`, and `git diff --check` passed. One earlier parallel full-suite run timed out in the existing 1,005-row aggregate fixture under CPU contention; the serial rerun passed. Build retains existing Zod annotation and empty `convex-vendor` warnings.

## 2026-10-23 — Exercise public demo seeding authorization and tenant scope

- Added `seedAuthorization.test.ts` using schema-aware `convex-test` with aggregate and migration components registered. It covers denial for office, field, collector, and customer roles before writes; independent tenant seed runs; and idempotent repeats. No deployed or customer data was touched. Hosted Convex transaction limits and OCC remain outside local fixture coverage.

## 2026-10-23 — Reject orphaned workspace references in shared tenant guards

- `requireTenantId` and `assertTenantActive` now fail closed when a user or explicit platform-admin context references a tenant row that no longer exists. Tenantless platform-admin overview behavior is unchanged.
- Added regressions for stale tenant membership, invalid platform override, admin active-tenant checks, and tenantless platform-admin scope. Corrected bill-number and expense-category unit fixtures to include valid tenant records. Full Vitest passed (167 files/1,183 tests), typecheck, full ESLint (0 errors/45 warnings), production build, and `git diff --check` passed. No account/workspace data was modified.

## 2026-10-23 — Validate AI provider response shapes

- Gemini/OpenAI response and error bodies are now treated as `unknown`; tool calls and argument objects are forwarded only after shape checks. Added malformed-payload regressions and replaced provider dispatch's unused destructuring. `ai-providers.test.ts` passed (26 tests), typecheck and changed-file ESLint passed; no provider request was sent.

## 2026-10-23 — Type temporary-password maintenance action

- The internal CLI action now uses the generated `ActionCtx`, a narrow typed internal-query/mutation reference, and the generated user ID with no `any` or ID cast. Added tests for weak-password no-side-effects, missing user, and successful forced rotation. Focused suite passed (1 file/3 tests), typecheck and changed-file ESLint passed; no credential operation was run.

## 2026-10-23 — Type and reset the status-triggered task prompt safely

- `StatusTaskPrompt` now consumes generated query return types, keeps tenant/template/user IDs typed, and skips zone lookup if no active tenant ID exists. Prompt context keys remount the form for clean defaults; reactive effects no longer reset local state. Task authorization/completion/status utility suites passed (3 files/47 tests), root typecheck and changed-file ESLint passed. Browser E2E was not run because its configured fixture writes to Convex development data.

## 2026-10-23 — Bound demo zone-staff duplicate lookup

- `demoData.assignZoneStaffInternal` now uses the existing tenant/zone index with a 1,001-row overflow probe and fails closed above the 1,000 assignment ceiling already used by Settings. Duplicate seeding remains idempotent. Added `demoDataZoneAssignmentsBounds.test.ts`.

## 2026-10-23 — Bound internal tenant directory reads

- `tenants.listInternal` now reads at most 501 rows and rejects directories above 500, matching the public one-shot directory ceiling. Added `tenantInternalListBounds.test.ts`. The helper has no in-repository callers; any future high-volume internal consumer must use a paginated workflow.

## 2026-10-23 — Type tenant deletion table/index access

- Removed `ctx.db as any` from tenant statistics and destructive deletion. An exhaustive switch now binds each tenant table to its generated index/query types and derives storage IDs from generated document unions; auth-child and counter index callbacks are typed as well. Existing bounds, scopes, and storage-reference semantics are unchanged. Focused deletion/stats/purge tests passed (4 files/14 tests), typecheck passed, and `tenantAdmin.ts` linted without warnings. Hosted runtime deletion remains unverified.

## 2026-10-23 — Bound internal platform table diagnostics

- Purge completion now checks each table with a one-row probe. Demo seeder statistics read at most 501 rows and return a count capped at 500 with an explicit completeness flag; requests are restricted to the internal purge allowlist. Added `platformCountsBounds.test.ts`. No purge or production operation was run.

## 2026-10-23 — Scope and bound WhatsApp template access

- `whatsapp.listTemplates` now enforces the existing `canManageClients` permission used for create/edit/delete, closing direct query access for field operators and collectors. Template listing uses a 500-row indexed cap with overflow refusal. Create/rename duplicate checks now use an additive `(tenantId, name)` index and read at most two candidates.
- Added `whatsappTemplatesBounds.test.ts` for role denials, the list cap, and indexed duplicate checks. Focused WhatsApp tests passed (4 files/21 tests); combined full suite passed (163 files/1,163 tests), root typecheck/build and diff check passed, and full lint completed with 0 errors/84 warnings. No provider message was sent. The new index must be deployed before updated writes are enabled.

## 2026-10-23 — Bound tenant expense category reads

- `expenses.listCategories`, `ensureTemplate`, and `restoreTemplate` now use an indexed tenant-scoped category reader capped at 500 plus one overflow probe. The page returns no partial category directory; seeding/restoration fail before writes above the bound. Template restore loads and validates categories before resetting its seed flags.
- Added `expensesCategoryBounds.test.ts` for exact-cap results, overflow denial, and no-write seed/restore failures. Focused expense tests passed (3 files/12 tests); full Vitest passed (162 files/1,156 tests), root typecheck/build and diff check passed, and full lint completed with 0 errors/84 warnings. No category data changed.

## 2026-10-23 — Block password resets during tenant purge

- Platform-admin `users.resetPassword` now verifies that a target tenant exists and has not entered irreversible deletion before changing Auth credentials. Archived workspaces remain manageable as before.
- Regression tests verify the deletion lock denies before Auth/mutation side effects and archived-tenant resets continue to work. Focused password/deletion tests passed (3 files / 26 tests); full Vitest passed (161 files / 1,148 tests); root typecheck, production build, full lint (0 errors / 85 warnings), and diff check passed. No hosted Auth/Convex race test was run.

## 2026-10-23 — Bound auth-record cleanup during tenant deletion

- `deleteTenantChunkInternal` no longer collects unbounded auth sessions, refresh tokens, accounts, or verification codes. It drains one session/account and up to 25 children per tenant chunk, keeping parent records and the user row until a later pass verifies cleanup. This makes child cleanup resumable without schema changes.
- Added 30-token and 30-verification-code regressions across repeated chunks. Focused tenant-deletion/action/purge suites passed (3 files / 10 tests); full Vitest passed (161 files / 1,146 tests), root typecheck and production build passed, full lint completed with 0 errors / 85 warnings, and `git diff --check` passed. No tenant or production data was deleted; hosted Convex limits and interruption recovery remain unverified.

## 2026-10-23 — Enforce entity-history role and resource scopes

- `events.forEntity` now accepts only the four timeline entities used by the UI. Client timelines require client-manager roles; cabinet/switch/cable timelines require network-reader roles and all resource IDs are verified against the active tenant before querying history. Actor names from corrupt cross-tenant references are withheld. The HistoryTimeline and Network state now use the generated entity argument union.
- Regression tests cover routed role access, denied client/collector history, foreign/nonexistent resource IDs, and foreign actor redaction. Focused History suites passed (3 files / 14 tests); full Vitest passed (161 files / 1,144 tests); root TypeScript, changed-path ESLint, full ESLint (0 errors / 85 warnings), production build, and `git diff --check` passed. No hosted Convex query-budget test was run; no history was deleted and the unresolved retention policy was not changed.

## 2026-10-23 — Verify audit-history deletion tenant boundaries

- Added Convex-runtime tests that ensure selected and bulk history deletions stay within the active tenant and deny office-operator calls. Permanent audit-event deletion remains the existing behavior; retention/legal policy is unresolved and was not changed. Focused History tests passed (3 files / 12 tests); full Vitest passed (161 files / 1,142 tests), root TypeScript and targeted ESLint passed, and `git diff --check` passed.

## 2026-10-23 — Audit bulk collection rejection for missing or void bills

- `payments.approveMany` now writes a `payment.rejected` history event when its existing fail-closed behavior rejects a payment whose bill is missing or void. The payment transition and financial rules are unchanged.
- Added cases to `paymentsFinancial.test.ts` for both invalid bill states. Focused tests passed (3 files / 44 tests); full Vitest passed (160 files / 1,139 tests); root typecheck, build and diff check passed; full lint completed with 0 errors / 85 warnings. Hosted Convex transaction behavior was not exercised.

## 2026-10-23 — Enforce reading roles and tenant-safe chain writes

- Readings queries now enforce the staff roles routed to the relevant screens; collector callers cannot invoke worksheet, picker, period, or switch-history endpoints directly. `readings.listByClient` follows the linked-customer/client-manager policy. New readings require active consumption billing and valid integer periods. Corrections/removals check switch and client tenant ownership before recalculating chains, while preserving history after a same-tenant client reassignment. The legacy period list now rejects results above 250 instead of silently truncating.
- Added runtime regressions for reader role scopes, fixed/suspended/foreign switch writes, invalid periods, corrupt cross-tenant reading links, and list overflow. Focused tests passed (6 files / 16 tests); full Vitest passed (160 files / 1,137 tests), root typecheck, full lint (0 errors / 85 warnings), production build, and `git diff --check` passed. Convex service concurrency/read-budget behavior remains unverified.

## 2026-10-23 — Block user-account deletion during tenant purge

- `users.deleteUser` now checks that the target tenant exists and is not in irreversible deletion before revoking sessions. `deleteUserInternal` repeats the lock check in the write transaction, including for platform-admin callers. Archived tenants remain eligible for account administration. The delete/archive choice still preserves bill, payment, reading, and audit history.
- Added Convex-runtime action tests for successful archive/unlink, cross-tenant denial before session invalidation, and deletion-lock enforcement in both public and internal paths. Focused tests passed (1 file / 10 tests); full Vitest passed (159 files / 1,131 tests), root typecheck, full lint (0 errors / 85 warnings), production build, and `git diff --check` passed. Hosted auth-provider recovery and purge concurrency were not tested.

## 2026-10-23 — Verify tenant and purpose before issuing storage URLs

- Cabinet, task, client-reading, AI upload, and expense readers now share `getVerifiedStorageUrl`. It returns a URL only when exactly one consumed upload claim matches the owning tenant and file purpose; unverified historical file records remain stored but do not receive a new URL. Existing authorization and row-ownership checks remain in each query.
- Added `storageUrlAccess.test.ts` for valid and invalid claim provenance and updated the storage security, authorization, audit, task, expense, and test-coverage documentation. Convex download URLs remain bearer capabilities after issuance; copied-URL revocation requires a separate authenticated delivery design.
- Verification passed: focused readers/access tests (7 files / 52 tests), full Vitest (159 files / 1,127 tests), `pnpm run typecheck`, mobile TypeScript (`tsc --noEmit -p mobile/tsconfig.json`), changed-file ESLint, full `pnpm run lint` (0 errors / 85 warnings), `pnpm run build`, and `git diff --check`. Build output retains existing Zod annotation and empty `convex-vendor` warnings. `rg` confirms the sole runtime `storage.getUrl` call is inside the shared verifier. No hosted deployment or storage URL revocation test was run.

## 2026-10-23 — Clean up unreferenced uploads after failed attachment

- Added `storageUploads.abandon`, an authenticated owner-only mutation that checks the pending intent, storage ID, upload-time window, and every supported application reference before deleting an unattached blob. Web expense, cabinet photo, AI meter photo and task flows now attempt cleanup after association failure. Mobile meter registration and task image cancellation/edit failures do the same. If a file is already attached, intent/reference checks prevent deletion.
- `storageAbandon.test.ts` covers owner denial, consumed intent, unreferenced deletion and referenced preservation. Full Vitest passed (158 files / 1,121 tests), root and mobile TypeScript passed, changed-file ESLint passed, production build and `git diff --check` passed. Full repository lint was not rerun; last measured baseline is 0 errors / 86 warnings. Direct Convex download URLs remain bearer capabilities; orphan cleanup after a lost upload response still needs a server-side inventory strategy.

## 2026-10-23 — Bound expense summaries to today

- Rolling expense summaries now exclude future calendar dates in both the Aggregate and bounded fallback paths. The fallback also returns unavailable for malformed dates instead of silently calculating a partial total. Expense rows and lifetime category sums remain unchanged; UTC day boundaries are retained because tenant-local policy is not defined.
- Added focused fallback and Aggregate regressions; both expense test files passed (3 tests). Full Vitest passed (157 files / 1,117 tests), typecheck and production build passed, full ESLint completed with 0 errors / 86 warnings, and `git diff --check` passed. Build output contains existing Zod annotation and empty `convex-vendor` chunk warnings.

## 2026-10-23 — Block workspace switching after deletion starts

- The internal platform workspace-context mutation now rejects a tenant after irreversible deletion begins, matching the existing shared tenant resolver and deletion lock. Archived workspaces remain selectable for platform administration. Regression coverage confirms the failure occurs before changing the active tenant. Focused authorization tests (13), typecheck, targeted ESLint, and diff check passed; no deployment or tenant operation was performed.

## 2026-10-23 — Validate collection links before bulk deletion

- `payments.removeMany` now validates each pending/rejected payment's amount and bill/client/tenant/currency relationships before deleting any row. This prevents malformed records from being removed and logged as ordinary collections. Approved-payment deletion policy and existing batch limits are unchanged.
- Added regression cases for foreign client/bill references and non-finite amounts; focused tests passed (1 file / 9 tests). Full Vitest passed (156 files / 1,114 tests), typecheck passed, full lint completed with 0 errors / 86 warnings, production build passed with existing Zod/Rollup annotation and empty `convex-vendor` chunk notices, and `git diff --check` passed.

## 2026-10-23 — Revalidate task notification recipients

- The shared task notification writer previously trusted stored creator/assignee IDs after the original assignment checks. It now resolves every recipient and requires a current staff account in the task tenant before storing task details, also removing the unsafe string-to-Convex-ID assertion.
- Added runtime coverage for stale cross-tenant creator references and customer recipients. Focused notification/helper tests passed (2 files / 10 tests), root typecheck, targeted ESLint, and `git diff --check` passed. This does not establish the prevalence of corrupt legacy links in hosted data; no data was modified.

## 2026-10-23 — Verify client archive boundaries

- Added schema-aware runtime coverage for `clients.remove`: office operators are denied, tenant admins cannot target foreign-tenant client IDs, and authorized archival preserves existing bill/payment rows while recording the event. No behavior or schema changed.
- Focused runtime tests passed (1 file / 3 tests); full Vitest passed (156 files / 1,113 tests), root typecheck passed, full lint completed with 0 errors / 86 warnings, production build passed with existing Rollup/Zod annotation and empty `convex-vendor` chunk warnings, and `git diff --check` passed. Hosted authorization/OCC was not tested.

## 2026-10-23 — Bound the task template directory

- `tasks.templateDirectory` previously collected every tenant template into one reactive query. It now reads at most 501 rows and fails visibly above 500 rather than returning partial options or exceeding query limits. Added `tasksTemplateDirectory.test.ts` for exact-cap and overflow behavior; existing role tests continue to verify customers and unrecognized roles do not read the directory.
- Verification passed: focused tests (2 files/28 tests), full suite (154 files/1,097 tests), root typecheck, production build, targeted ESLint, and `git diff --check`. Full repository ESLint completed with 0 errors/87 warnings, unchanged from the preceding batch. No schema or permission policy changed.

## 2026-10-23 — Preserve expense attachment ownership provenance

- Upload intents were deleted after their 15-minute expiry even when the file remained attached, and expense reads returned storage URLs without checking the source tenant/purpose. Consumed intents now retain their claim while referenced; only pending intents use expiry cleanup. Expense queries gate URLs on a matching consumed claim and expose an unavailable state for unverified legacy files. Shared blob cleanup removes the claim only after no app record references the file and storage deletion succeeds.
- Added attachment-access and lifecycle regression tests. Final verification passed: focused tests (4 files / 19 tests), full Vitest suite after the shared-table typing cleanup (153 files / 1,095 tests), TypeScript typecheck, full ESLint (0 errors / 87 warnings), production build, and `git diff --check`. The build emitted existing Zod annotation and empty `convex-vendor` chunk warnings. The additive index needs rollout; no legacy files were deleted or migration run.

## 2026-10-23 — Restrict tenant-wide payment reads to administrators

- Collector role could call public enriched payment feeds, the admin collection review page query, tenant-wide currency totals, and mobile dashboard activity. Current application consumers of these endpoints are admin-only; collectors use their scoped collection workflow. Admin feed/aggregate queries now require `canApprovePayments`, and legacy collector `payments.list` always restricts to the caller's own recorded rows. Customer linked-client history is unchanged.
- Added authorization regression coverage. Focused tests passed (5 files / 52 tests), the full suite passed (152 files / 1,092 tests), root typecheck passed, changed-file ESLint passed, and `git diff --check` passed. No hosted data or payment operation was accessed.

## 2026-10-23 — Scope mobile collector search to assigned zones

- `clients.quickSearch` previously returned collection identities and balances tenant-wide even when the collector's worklist and payment write were restricted to assigned zones. Extracted the bounded zone resolver into `collectionScope.ts` and reused it for the worklist and search. Assigned-zone search fails closed when the resolver cannot safely build its map; existing tenant-wide access for collectors without collector-zone assignments is preserved.
- Added a runtime regression that excludes an out-of-zone client from a collector's search. Focused tests passed (3 files / 34 tests); the full suite passed (152 files / 1,091 tests), root typecheck and production build passed, ESLint completed with 0 errors / 90 warnings, and `git diff --check` passed. No hosted data or service was accessed.

## 2026-10-23 — Enforce collector zones on payment writes

- `payments.record` previously trusted the filtered Bills collector worklist; a caller with a known same-tenant bill ID could submit a payment outside assigned zones. The mutation now resolves the client's existing service zone from bounded indexed asset/cabinet references before inserting. Admin scope and the established tenant-wide behavior for unassigned collectors are preserved; inconsistent or over-limit topology fails closed.
- `paymentsFinancial.test.ts` covers assigned-zone success and out-of-zone denial before any payment/event write. Focused financial and collection-scope tests passed; full verification for this batch is recorded after completion. No billing amounts or payment state rules changed.
- Final local verification: focused payment/worklist tests passed (2 files / 31 tests); full Vitest passed (152 files / 1,091 tests); root typecheck and production build passed; full lint reported 0 errors / 90 warnings; `git diff --check` passed. No deployment, hosted concurrency test, or financial operation was run.

## 2026-10-23 — Make notification unread state complete at scale

- Unread detection now uses the tenant-user-specific recipient read-state index and remains capped at 100 for the existing `9+` badge. “Mark all read” advances through stable per-user cursor pages of at most 100 records instead of silently stopping after the newest 100. The UI processes pages sequentially and prevents repeat clicks while active.
- `notificationsRuntime.test.ts` covers a 235-row history, older unread rows, completion across three pages, and foreign-user denial. Full local Vitest passed (152 files / 1,089 tests), root typecheck and production build passed, full lint completed with 0 errors/90 warnings (down from 92), and `git diff --check` passed. The new index is additive; deployment rollout and browser interaction remain unverified.

## 2026-10-23 — Redact foreign identities in Settings history

- The legacy `events.settingsChanges` query now validates the linked actor's tenant before returning a name or phone label, matching the paginated endpoint's projection. A regression covers a tenant-A settings event linked to a tenant-B actor; no event or account records are modified.
- Focused verification and the full local suite are recorded in the current task report. Hosted legacy-data integrity remains unverified.

## 2026-10-22 — Bound task completion-photo retry and cleanup reads

- Task completion-photo retry and task deletion previously collected every photo row by task ID. Both paths now read at most six rows (five supported plus an overflow probe), reject foreign-tenant associations, and stop before task deletion when photo history is corrupt or oversized. Single and bulk deletion validate photo ownership before removing the task; supported upload/completion behavior is unchanged.
- `tasksCompletionPhotos.test.ts`, `tasksBulkDelete.test.ts`, and `tasksAuthorization.test.ts` passed (30 tests); targeted ESLint and root typecheck passed. Final local rerun passed 147 files / 1,041 tests, full ESLint completed with 0 errors/92 warnings, production build and web/mobile TypeScript checks passed, and `git diff --check` passed. No Convex deployment, storage cleanup, or production data was performed.

## 2026-10-22 — Reverify current full quality gates and user deletion policy

- Confirmed the Users page supports deleting an eligible sign-in account with an explicit linked-customer choice: archive it, or preserve it active but unlink the portal account. Ledger, operational, and audit history remain retained. Updated the remediation plan to distinguish this supported account removal from still-blocked physical customer/ledger erasure.
- Fixed the Cron Jobs page's loading-time `Date.now()` render fallback. The query already returns the authoritative time; using a deterministic placeholder while data is absent avoids impure render output without changing displayed job ages. The full lint baseline fell from 93 to 92 warnings (0 errors).
- Verification on the current worktree: the initial full Vitest run passed (147 files/1,038 tests); after subsequent Cron Jobs and task-photo changes, the final full run passed (147 files/1,041 tests). Root and mobile TypeScript checks, production build, and `git diff --check` passed. Full ESLint completed with 0 errors/92 warnings. Build emitted existing third-party Rollup annotation and empty `convex-vendor` chunk warnings. One Vitest recovery fixture intentionally logs an inconsistent bill relationship while asserting migration fail-closed/recovery behavior.
- No browser E2E, hosted Convex deployment/index rollout, aggregate backfill, production operation, or large-tenant load test was performed. The full app remains not production-verified until those deployment/runtime checks and the remaining authorization/visual audits are completed.

## 2026-10-22 — Keep overdue aggregates current during legacy bill numbering

- Routed both public and internal bill-number backfills through the existing trigger-wrapped mutation builders. Legacy `dueDate` backfills now update the overdue aggregate after its readiness migration has completed.
- Added `billNumberBackfillRollup.test.ts`, covering post-backfill due-date updates through both paths and tenant-separated overdue totals.
- Verification: focused numbering and rollup suites passed (14 tests); the new rollup test also passed independently. Root/mobile typechecks, production build, changed-file ESLint, and `git diff --check` passed. Full-suite attempts were affected by Vitest worker-start timeouts; the thread-pool run passed 1,037 tests but timed out the existing migration-recovery test, which passed independently (and the Bills list test passed independently). Do not treat this as a clean full-suite pass. No hosted deployment, migration, or production data operation was performed.

## 2026-10-21 — Validate zone roster assignee ownership

- `settings.zoneStaff` now verifies each stored assignment resolves to a recognized staff account in the same tenant before exposing its name/phone. A stale, missing, foreign, or role-less link makes the roster fail closed; no assignment records are repaired or deleted.
- Added a regression for a foreign-tenant legacy assignee in `settingsAuthorization.test.ts`.
- Verification: focused Settings tests passed (1 file/10 tests); full suite passed (145 files/1,031 tests), typecheck and production build passed, changed-file ESLint and `git diff --check` passed. The full-repository lint baseline remains 0 errors/93 warnings from the immediately prior full run.

## 2026-10-23 — Canonicalize zone staff assignment labels

- `assignZoneStaff` now stores the canonical configured zone label when the submitted label differs only by case. `unassignZoneStaff` resolves configured labels case-insensitively while retaining exact-name cleanup for removed zones. This keeps zone assignment rows aligned with exact-match indexed collector authorization and reading worksheet joins.
- Added regressions for canonical assignment storage and case-insensitive removal. Focused Settings tests passed (2 files/26 tests). Typecheck, changed-file lint, and `git diff --check` remain to be rerun for this batch; existing noncanonical stored rows were not changed.

## 2026-10-23 — Bound tenant deletion finalization

- `finalizeTenantDeleteInternal` no longer collects and patches every platform-admin workspace context in a single transaction. It reads at most 101 rows through the tenant/role index, clears at most 100, and keeps deletion resumable until no contexts remain. The public action reports an incomplete finalization to the existing resume flow.
- `tenantDeletion.test.ts` covers 120 contexts across two finalization pages; `tenantDeletionAction.test.ts` covers the incomplete return path. Focused tests passed (2 files/10 tests); full Vitest passed (161 files/1,152 tests), root typecheck and production build passed, full ESLint completed with 0 errors/84 warnings, and `git diff --check` passed. No tenant data was deleted.

## 2026-10-23 — Reconcile legacy zone assignment casing

- Follow-up inspection found exact-label resolution alone did not repair or remove legacy rows persisted with alternate casing. Zone assignment writes/removals now compare normalized labels within the tenant's bounded assignment index; reassigning a legacy row updates its canonical label and kind in place. Duplicate logical rows and more than 1,000 assignments fail closed.
- Added a regression that proves a case-variant legacy assignment is normalized rather than duplicated. Focused Settings tests passed (2 files/27 tests); full Vitest passed (161 files/1,153 tests), root typecheck/build and diff check passed, and full lint completed with 0 errors/84 warnings. No existing tenant rows were bulk-modified.

## 2026-10-21 — Fail closed on tenant-less tenant-admin user listing

- `users.listPage` no longer treats a tenant-admin account with no tenant assignment as global platform scope. It rejects the request before querying the directory; tenant-less global overview remains platform-admin-only.
- Added mock and `convex-test` regression coverage in `usersTenantsAuthorization.test.ts` and `usersTenantlessScopeRuntime.test.ts`. No user records or tenant data were changed.
- Verification: focused authorization tests passed (2 files/13 tests); complete suite passed (145 files/1,030 tests), typecheck and production build passed, full ESLint reported 0 errors/93 warnings, and `git diff --check` passed. No hosted/runtime integration was run.

## 2026-10-21 — Resolve customer portal links within tenant scope

- Replaced customer-facing global `clients.by_user.first()` resolution in client list/profile, bill history, and payment history with a shared bounded lookup using the new `(tenantId,userId)` index. It returns exactly one same-tenant client and fails closed on duplicate local links.
- Regression tests cover a foreign legacy link preceding the local link, duplicate local links, and linked bill/payment projections. The additive index needs deployment rollout; no hosted or production data audit was run.
- Verification: full suite passed (144 files/1,028 tests), typecheck and production build passed, full ESLint reported 0 errors/93 warnings, changed-file ESLint and `git diff --check` passed.

## 2026-10-21 — Align client and bill-detail authorization with routed roles

- Replaced broad recognized-staff access on client directory and bulk balance queries with the existing `canManageClients` policy, matching `/app/clients` and Client Detail route roles. Field operators and collectors are denied at the backend.
- Kept mobile client lookup for the existing collection workflow under `canCollect`; removed address and the currencyless combined balance from its response, preserving separate per-currency balances. Restricted its legacy client bill summary to collection roles; the paginated web detail feed now requires client-manager roles.
- Added role/projection regressions across `clientsAuthorization`, `clientsDirectoryRuntime`, `clientsQuickSearchBalance`, and `clientBillHistoryPagination`.
- Focused verification passed (4 files/29 tests) and typecheck passed. Full suite/build/lint are run separately for this batch; hosted runtime authorization remains unverified.

## 2026-10-21 — Bound platform tenant-directory subscriptions

- Added the platform-only `tenants.listPage` cursor feed using the existing `by_name` index, clamped to 50 rows. Capped the compatibility `tenants.list` at 500 rows with fail-closed overflow.
- Migrated tenant management and workspace switching to explicit load-more paging. The switcher resolves an active workspace label by ID when it is outside the loaded page.
- Removed the Users page's global tenant-list subscription; `users.listPage` returns labels for only its bounded current page. The user creation picker pages tenant options.
- Added handler coverage for page-size clamping and non-platform denial. Runtime cursor/load tests and large-volume latency checks remain outstanding; no index/schema change was needed.
- Verification: full suite passed (144 files, 1,020 tests), typecheck passed, production build passed, and full lint completed with 0 errors/93 warnings. Lint warnings are pre-existing across the repository; changed files had no lint errors. No hosted 100k-client/million-bill load test was run.

## 2026-10-21 — Make Convex scale regressions runnable in focused CI

- A full-suite attempt under worker contention timed out the 8,001-row bill and payment migration tests. The bill analytics rollup fixture now stays just above its 250-row legacy fallback bound and no longer runs unrelated client-balance migrations; the independent 8,001-row client-balance refusal test remains intact. Payment coverage now separates the 8,001-row fail-closed probe from aggregate migration, tenant/currency checks, and live update coverage on a compact fixture.
- `bills.totalsByPeriod` still used an 8,000-row fallback even after the exact period/status aggregate was ready. It now switches to that tenant-scoped aggregate after readiness validation, while retaining the old bounded fallback during rollout. The scale integration asserts parity after approval, void, and delete updates.
- Source-callsite review confirmed current bill/payment mutations, seed helpers, tenant deletion, and platform purge route writes through the aggregate-wrapped mutation builders. `payments.recordInternal` was the exception in validation quality: it trusted demo caller associations and amount. It now checks tenant/resource/currency/actor links, bill state, positive safe cents, history consistency, and outstanding reservation before insert; regression cases verify both denied inputs and valid record/approval aggregate updates.
- Verified root typecheck, focused payment/security suite (3 files/36 tests), all 141 test files (1,014 tests; latest run 9.29 seconds), production build, changed-file ESLint, full-repository lint (0 errors/94 warnings), and `git diff --check`. This does not claim million-record hosted throughput. No deployment, hosted migration, or production data access occurred.

## 2026-10-20 — Scope AI Analyst detail reads to tenant indexes

- `queryData` previously loaded all tenant tables (up to the 10,000 snapshot cap) before filtering, making a focused question unnecessarily dependent on total workspace size. It now requires an exact supported indexed scope, reads only that tenant/index range in 200-row/2-MiB pages, caps each query at 5,000 matching records, and refuses partial results. Linked labels are fetched only for returned identifiers and are tenant-checked. Existing `overview` aggregates remain the route for supported large-history metrics; `insights` still has its separate 10,000-document snapshot cap.
- Added planner coverage and registered Convex-query tests for tenant index scoping, projection privacy, cross-tenant exclusion, malformed/broad scope rejection, and label isolation. Full verification status is recorded in the current task report; no schema migration, deployment, or external AI call was performed.

## 2026-10-20 — Bound the Settings zone-staff directory

- `settings.zoneStaff` previously collected all tenant users before retaining staff and collected the complete assignment range. It now reads staff from the existing tenant/role index, caps each role at 500, and probes assignments to 1,001 rows before failing closed above 1,000. This prevents a large customer directory from breaking the Settings page without changing the existing staff-role policy.
- Added a 1,200-customer regression fixture to `settingsAuthorization.test.ts`; the directory returns only staff. Tenants above the explicit bounds need a paginated staffing UI. No database migration or assignment mutation was made.

## 2026-10-20 — Remove tenant-wide user scan from task seeding

- `seedTasksCore` now obtains at most one user per operational role from `by_tenant_role`; it no longer collects customer accounts to choose sample-task actors.
- Added `tasksStaffSeedScale.test.ts` with 1,200 customers and all task actor roles. The helper remains idempotent and task creation semantics are unchanged for staff-equipped tenants.

## 2026-10-20 — Bound zone assignment lookup paths

- `tasks.zoneFieldOperator` now probes a maximum of 501 zone assignments and fails at the 500-row operational bound. Settings assignment create/remove use a new `(tenantId, zone, userId)` index and reject duplicate legacy rows.
- Added runtime coverage for oversized zone assignment lookups and mutation coverage for duplicate assignment refusal. This adds an index requiring deployment/backfill; no production action was taken.

## 2026-10-20 — Keep the deep-balance regression within its test budget

- Removed a duplicate pre-rollup 8,001-document client-balance read from `billPeriodAnalyticsScale.test.ts`; the same bounded fallback refusal remains covered separately by `clientBalanceQuery.test.ts`. The rollup integration still checks post-backfill exact balances and live payment/void/delete deltas. Its isolated runtime is now 89.55 seconds (previously exceeded 180 seconds); the full suite is being rechecked with reduced worker concurrency.

## 2026-10-20 — Make AI Analyst dashboard summaries usable without tenant snapshots

- `analyst.ask` no longer collects every tenant table before calling the model. The general `overview` tool now uses existing bounded/aggregate-aware dashboard queries for client/cabinet counts, currency-separated collection totals, six recent bill periods, overdue ageing, and recent expenses. `queryData` and `insights` load the legacy snapshot only when requested, retaining its 10,000-document fail-closed limit. The tool contract now states which metrics are recent versus lifetime and that unavailable is not zero.
- Added `analystOverviewScale.test.ts`: a mocked action run proves the summary endpoints are called, unavailable source data remains visibly unavailable while other sources survive, and `analyst.collectPage` is not called for a general overview question. Focused Analyst suite passed (4 files/7 tests), root typecheck, changed-file ESLint, production build, and `git diff --check` passed. This does not make granular queries or full health insights available beyond the snapshot ceiling; no full repository suite or live AI provider was run.

## 2026-10-20 — Bound task staff-picker reads for large customer directories

- `tasks.staffDirectory` no longer collects all users in a tenant before removing customer accounts. It reads the office-operator, field-operator, and collector role ranges from the existing tenant/role index, with a 500-row bound per role and an explicit error on overflow (no silent truncation). Tenant/admin checks and returned staff fields are unchanged.
- Added `tasksAuthorization.test.ts` regressions proving the query is tenant/role-indexed, bounded, and rejects overflow. Verification passed: focused tests (19), root TypeScript, changed-file ESLint, and `git diff --check`. This does not yet provide a paginated roster for workspaces with more than 500 people in one assignable role.

## 2026-10-20 — Bound AI meter switch context and OCR lookup

- The AI meter worker's per-cabinet switch list and case-insensitive code lookup used unbounded index `.collect()` calls. Prompt context now reads at most 1,001 switch rows and fails with a visible upload error above the 1,000-switch operational cap. OCR code resolution first uses the existing cabinet+code composite index, with a 1,001-row bounded case-insensitive legacy fallback. No schema/index migration or reading policy changed.
- Added `aiReadingScale.test.ts` to verify exact composite-index lookup, both overflow bounds, and that an over-limit upload is marked failed rather than left processing. Focused tests passed (23 across the AI-reading scale and task-authorization suites), root TypeScript passed, changed-file ESLint passed with no issues, production build passed, and `git diff --check` passed. This bounds one cabinet's AI prompt and code lookup, not aggregate reading histories or tenant-wide AI queue throughput. A separate combined run with the image-processing/review suites hit a Vitest worker-start timeout; it is not counted as a passing suite.

## 2026-10-20 — Bound AI Analyst history cleanup

- The admin-only `analyst.clearHistory` mutation previously collected and deleted every tenant run in one transaction. It now removes at most 100 indexed rows and 4 MiB per call, returning a continuation cursor; the UI drains at most 20 pages per confirmation and clearly tells the operator when another confirmed pass is needed. Page failures occur before any rows in that page are deleted. Tenant scope and admin checks remain server-enforced.
- Added `analystHistoryClearBounds.test.ts` with 205 same-tenant runs, a foreign-tenant run, cursor continuation, and office-operator denial. Focused tests passed (2); the final full suite passed (137 files/989 tests); TypeScript and production build passed; changed-path ESLint reported 0 errors and 5 warnings (3 existing i18n Fast Refresh and 2 existing Analyst React warnings); `git diff --check` passed. The suite does not render-test the partial-progress UI. No live history was cleared.

## 2026-10-20 — Scale expense dashboard rollups and enforce Overview access

- `expenses.summary` previously scanned the complete tenant expense history and the Overview category chart became unavailable beyond 1,500 expenses. Added tenant-namespaced date/currency and category/currency Aggregate contributions, trigger-wrapped expense create/update/delete and seed writes, and a resumable `backfillExpenseAnalytics` readiness gate. Before readiness both endpoints use bounded exact fallbacks; after readiness they use aggregate sums. The Overview category query now enforces the existing expense-manager role policy, and the UI skips/hides that card for other roles. Mobile dashboard renders an explicit unavailable state rather than formatting placeholder zeros. Existing 1/7/31-day windows, all-status expense inclusion, USD-only Overview chart, currency separation, and safe-cent validation are preserved.
- Added `expensesAggregateScale.test.ts` with 1,501 tenant expenses and a foreign-tenant row; it verifies pre/post migration behavior and aggregate deltas on date/currency/category edits and deletion. `expensesAnalytics.test.ts` covers field-operator/collector denial. The final focused suite passed (9 files/39 tests), the complete suite passed (136 files/987 tests), web/mobile TypeScript checks and production build passed, changed-path ESLint passed, full ESLint completed with 0 errors/94 warnings, and `git diff --check` passed. The 8,001-bill scale test's timeout was raised from 90 to 180 seconds after it measured about 94 seconds; the rerun passed. No production migration/deployment or financial record operation was performed. Hosted backfill throughput, import/direct-write trigger coverage, and reconciliation remain unverified.

## 2026-10-20 — Scale bill-period directory beyond bounded history

- Replaced the permanent 8,000-bill failure mode for the Bills/Collections period directory with a tenant-namespaced `billDirectory` Aggregate, maintained by the bill trigger and populated through a separate resumable `backfillBillPeriodDirectory` migration. Existing count semantics include void bills. Reads are enabled only after migration readiness, derive an exact bounded month span, and batch exact per-period counts; before readiness the existing bounded fail-closed behavior remains. No schema/data migration, financial formula, production deployment, or production record operation was performed.
- Added `billPeriodDirectoryScale.test.ts` for exact aggregate-backed counts, foreign-tenant exclusion, void inclusion, pre/post-backfill behavior, and post-backfill void/delete changes. Its bounded fixture avoids turning a unit/integration suite into a synthetic multi-minute million-row benchmark; `billPeriods.test.ts` continues to cover the legacy 8,000-row overflow behavior. Focused tests pass (2 files/4 tests); typecheck, changed-file ESLint, production build, full lint (0 errors/94 warnings), and diff whitespace checks pass. The full suite was attempted before shrinking the fixture and reported 131 files passed, three aggregate-scale test timeouts, and a worker-startup error; the new directory test now passes focused verification, while `billPeriodAnalyticsScale.test.ts` remains an unresolved timeout under the full runner. Hosted migration throughput, OCC contention, imported/direct-write trigger coverage, and million-bill reconciliation remain unverified.

## 2026-10-20 — Scale overdue ageing beyond bounded history

- Added tenant-namespaced due-date-range Aggregate contributions for open/partial bills, maintained transactionally by the existing bill/payment triggers. The overdue query uses these exact aggregates only after period payment validation and the resumable `backfillOverdueBills` succeed; until then it preserves the bounded fail-closed fallback. The backfill replaces current contributions to remain safe under trigger activity and retries. Existing approved-payment-only due amounts, bill currencies, and ageing cutoffs are preserved.
- Added `overdueAggregateScale.test.ts` with 501 overdue bills, pre/post readiness checks, a zero-timestamp due-date edge case, and live payment approval/void/delete deltas. No financial policy, source records, production migration, or deployment was changed. Verification: full Vitest passed (134 files/983 tests), `pnpm run typecheck` passed, full lint completed with 0 errors/94 warnings, production build passed, and `git diff --check` passed. Hosted migration throughput, OCC/contention, and million-bill reconciliation remain unverified.

## 2026-10-18 — Bound mobile task history reads

- Migrated mobile Tasks from the legacy whole-history `tasks.list` subscription to the existing role/tenant-scoped cursor feeds, with page deduplication, loaded-scope filters, and Load more. Replaced mobile Home's full enriched task feed with compact `tasks.dashboardSummary`, which reads status-indexed task pages only up to 1,000 and returns an explicit unavailable state over the ceiling. Added assignee/status indexes and summary tests for tenant scoping, duplicate created+assigned visibility, overdue computation, and overflow fail-closed behavior. The legacy one-shot task endpoint now refuses more than 100 per source instead of scanning/enriching an unbounded history. No task state or permission rules changed.
- Focused tests pass (11 task-feed/summary cases across handler and runtime coverage); the complete suite passes (122 files/943 tests). Root and mobile TypeScript checks, production build, changed-path lint, and diff whitespace checks pass. Full lint remains at 0 errors/102 warnings. Production index rollout and exact dashboard summaries beyond 1,000 tasks remain unverified / require aggregate design.

## 2026-10-18 — Index AI reading-source cleanup and bound switch history clearing

- Added `readings.by_upload` so AI-photo cleanup no longer filters across the complete readings table. It preflights at most 1,001 indexed rows, rejects excess or cross-tenant links before any delete, then recalculates affected switch chains under the existing 1,000-row chain guard. Switch timeline clearing now preflights at most 5,001 indexed events and validates event tenant ownership before deleting. Added regressions proving over-limit and corrupt associations preserve all records.
- Verification: focused tests passed (7 files/62 tests); full suite passed (121 files/937 tests); TypeScript typecheck and production build passed; changed-path ESLint had zero warnings/errors; full lint completed with 0 errors/102 warnings; `git diff --check` passed. The build emitted existing third-party Rollup annotation warnings. This additive index and handler behavior still need deployment/index-build verification in a disposable Convex deployment; no customer data, billing logic, financial state, or production system was changed.

## 2026-10-18 — Bound large financial, reading-chain, and audit-history operations

- Replaced unbounded chronological reading-chain reads with a 1,000-row cap that fails before mutation (never truncates meter history). Bill status override now refuses more than 1,000 linked payments before changing state. Legacy one-shot payment lists fail above 50 rows; live consumers use the existing cursor endpoint, whose customer-side rejected/status filtering now occurs only within each bounded source page. Cabinet history clearing now preflights 200 assets per kind and 5,000 events, and rejects foreign-tenant assets/events before deleting anything.
- Added overflow/no-write/no-delete, tenant-corruption, and bounded-customer-cursor regressions. Focused verification passed (46 tests across five files); full verification is being rerun for this batch. No accounting/status rules, history retention policy, schema, stored data, or external systems were changed. Readings deeper than 1,000, settlement overrides above 1,000 payment records, and history clears above their caps need explicitly designed resumable workflows.

## 2026-10-18 — Paginate Client Detail bill history

- Added `bills.listForClientWithStatePage` using the existing client/period index, a 25-row cursor, and per-page 3,500-payment budget. Cross-tenant bill/payment links fail safely; over-budget rows expose no partial payment sums. Client Detail now offers Load more, withholds aggregate open charges until all pages are loaded and verified, and enables atomic office settlement only when the complete history fits the existing 1,000-bill operation limit. No ledger, balance formula, or settlement rule changed. The legacy bounded query remains for compatibility.
- Added `clientBillHistoryPagination.test.ts` over 1,205 bills and 3,501 payments, including cursor coverage, payment arithmetic, overflow withholding, and customer cross-tenant denial. Focused suite passed (22 tests across four files); full Vitest passed (927 tests across 118 files); `pnpm run typecheck` and production build passed; full lint completed with 0 errors/102 warnings; changed-path lint had only 3 existing React Refresh warnings in `i18n.tsx`; `git diff --check` passed. No deployed Convex index/load test or production operation was performed.

## 2026-10-18 — Paginate Client Detail history for larger tenants

- Client Detail no longer embeds complete reading/payment ledgers in its shell response. Added indexed 25-row reactive pages with ownership/tenant validation, linked bill and switch checks, and preserved staff-only AI source-photo access. Attached cable/switch joins now use a 500-row cap and fail closed above it; client bill history was subsequently moved to its own bounded cursor endpoint (see the next entry). No financial calculations or stored values changed.
- Added `clientHistoryPages.test.ts` for 1,205-reading/payment fixtures, oversized page requests, cursor continuation, customer ownership, role denial, and corrupt tenant links; updated AI-photo tests to exercise the paginated response. The focused authorization/photo suite passed (27 tests across 4 files), the 1,205-row scale fixture passed (2 tests), full suite passed (117 files/924 tests before fixture expansion), typecheck/build passed, lint completed with 0 errors/103 warnings, and `git diff --check` passed. No deployed Convex index/load test was performed; whole-tenant legacy APIs remain a scale follow-up.

## 2026-10-18 — Paginate the Excel meter-reading worksheet

- `readings.worksheet` now returns at most 25 consumption-switch rows using a tenant/billing-mode/code index. It joins only clients/cabinets on the page and reads the requested/current-prior meter periods through `by_switch_period` instead of materializing all tenant entities and each switch's complete reading history. The worksheet screen offers Load more and identifies that local filters/exports cover loaded rows until fully loaded. Added one additive switch index; no readings or billing calculations were changed.
- Verification: `readingsWorksheetPagination.test.ts` verifies page cap, cursor order, same-tenant context, current/prior readings, and foreign-tenant exclusion. Full suite passed (110 files/897 tests), typecheck and production build passed, changed-path ESLint had 0 errors and 3 existing Fast Refresh warnings in `i18n.tsx`, and `git diff --check` passed. Streaming XLSX export and pagination for the standard Readings and Network screens remain follow-up work. Convex-test does not verify production index rollout or read/byte budgets.

## 2026-10-18 — Bounded client-code allocation

- Replaced tenant-wide client counts in web create/preview, internal create, demo batch seeding, and the seed mutation with a tenant-keyed sequence in the existing `counters` table. Existing client codes are retained; first allocation derives the high-water mark from `by_tenant_code`, while subsequent one/batch reservations update the sequence transactionally. Malformed legacy CL codes fail closed for review.
- Verification: `clientCodeCounterRuntime.test.ts` passes over 2,000 existing clients and checks concurrent creates plus contiguous batch codes and malformed-code denial. Full Vitest suite passed (109 files/896 tests), typecheck and production build passed, and `git diff --check` passed. After removing stale seed imports/locals and typing its client-ID array, changed-path ESLint had 0 errors and 3 remaining `any` warnings in `demoData.ts`. No deployed concurrency/load test was run.

## 2026-10-18 — Bound bill generation batches and fresh-period discovery

- Removed the obsolete all-tenant bill-generation fallback; all generation callers now pass explicit client IDs. Public and internal/demo batch mutations enforce the same 10-client bound used by the durable cursor job, and demo billing chunks to that limit. Added a regression for generation scoped to a selected subset and updated the oversized-batch expectation.
- Replaced `firstFreshPeriod` lifetime bill `.collect()` calls with indexed existence checks over at most 25 candidate months and all supported bill statuses. This also fixes the prior omission of `partial` when determining whether a month was already used.
- Verification: four focused Convex test files passed (11 tests); full Vitest suite passed (108 files/894 tests); TypeScript typecheck, production build, and `git diff --check` passed. Changed-path ESLint completed with 0 errors and 3 existing `no-explicit-any` warnings in `demoData.ts`. Runtime fixtures do not establish 100k-client/1m-bill deployment throughput, OCC, or actual Convex transaction budget behavior.

## 2026-10-18 — Scale bill generation and bounded bill identity/history reads

- Replaced the web Bills screen's full `clients.list` subscription and client-ID batching with a durable tenant/period generation job. It schedules indexed 10-client cursor pages, stores restartable progress, reuses an active job, and commits each page's bills with its cursor checkpoint. Existing bill math, tariff snapshots, due-date behavior, and retry skip for non-void bills were preserved. Current-period readings now use a client/period index; each generation page fails safely when one client exceeds 100 cables, 100 switches, or 500 readings for the period, or when tenant links are inconsistent.
- `bills.list` joins identity/contact fields only for its bounded 25 bill rows, and the TV cable detail preview now reads only the six recent bills it renders. No full client directory is subscribed to by Bills.
- Added additive schema indexes/table (`readings.by_client_period`, `bills.by_client_period_status`, `billGenerationJobs`) and schema-aware runtime tests for scheduled multi-page progress, active start deduplication, retry idempotency, tenant exclusion, role denial, bill-page client enrichment, and the six-row preview limit. No production deployment or billing job was run.
- Verification: focused billing tests passed (28 tests across 4 files); complete Vitest suite passed (892 tests across 107 files); web typecheck and mobile TypeScript check passed; production build passed; full lint passed with 0 errors and 151 warnings (same recorded baseline); `git diff --check` passed. The build emitted existing Zod annotation and empty `convex-vendor` chunk notices. No real Convex load/OCC test or browser workflow was run, so 100k-client throughput is not yet verified.

## 2026-10-18 — Bound payment-feed enrichment and remove Collections directory fetch

- The paginated payment feed is capped at 50 rows per call; client identity, bill/collector details, and zone metadata are joined only for those rows. Client names/codes are included only for a same-tenant client, and per-client cable/switch joins use bounded reads. Web Collections now uses these fields instead of subscribing to the entire client directory. Financial values, payment statuses, and approval rules are unchanged.
- Regression coverage checks the new page cap, same-tenant display fields, foreign-client-link redaction, and overflow handling for per-client asset metadata. Final verification: full Vitest suite passed (106 files/889 tests), typecheck and production build passed, lint completed with 0 errors/151 warnings, changed-path ESLint reported only 3 pre-existing i18n Fast Refresh warnings, and `git diff --check` passed. No live Convex deployment/load test or browser workflow was run.

## 2026-10-18 — Paginate the web client directory

- Added an indexed, server-clamped 25-client directory cursor query and moved the web Clients screen from full-tenant materialization to on-demand 25-row pages. Network metadata is joined only for the page and cross-tenant asset/cabinet links are excluded. Local search and filters are explicitly scoped to loaded clients; bulk notification behavior continues through its existing backend workflow and is separately listed as a large-tenant risk.
- Added schema-aware Convex handler coverage for maximum page size, cursor completeness across 120 clients, omitted cached balances, network metadata, foreign-tenant asset exclusion, and customer denial. Final verification: full Vitest suite passed (106 files/887 tests), typecheck and production build passed, lint completed with 0 errors/151 warnings (the changed paths had only 3 existing i18n Fast Refresh warnings), and `git diff --check` passed. This mock runtime does not model deployed Convex transaction limits or large-production load.

## 2026-10-18 — Scope overdue summaries to indexed bills and payments

- Overdue bill scans now use the tenant/status/due-date index, and payment reads use the bill/status index only for overdue candidates. This avoids unrelated tenant history consuming the summary's read budget while retaining fail-closed caps for large actual overdue/payment sets and validating each bill/payment relationship. No amount, due-date, status, or currency rule changed.
- Added a regression proving 1,501 unrelated approved payments no longer hide a small overdue summary; updated the true linked-payment overflow case to exercise the shared 3,000-row bound. Focused billing/analytics tests passed (20); web typecheck and changed-path lint passed. Live Convex runtime/load verification remains outstanding.

## 2026-10-18 — Bound Overview tenant summary reads

- `overview.summary` no longer collects unbounded client and cabinet tables. It reads at most 1,000 of each and returns an explicit unavailable state if either table exceeds its cap; the Overview cards no longer confuse a partial count with an exact count.
- Updated the summary return validator and extended `overviewAuthorization.test.ts` with independent client/cabinet overflow cases. Focused tests passed (1 file/4 tests); full suite passed (**848 tests across 101 files**) with `--maxWorkers=1` after a parallel run encountered a Vitest worker-start timeout. Web/mobile TypeScript, lint (0 errors/148 warnings), production build, and `git diff --check` passed. Tenant authorization and zeroed customer response remain unchanged.

## 2026-10-18 — Bound office settlement history reads

- `bills.settlePrevious` previously collected a client's complete bill history and unbounded payment history per bill. It now limits bill discovery to 1,000 and shares the canonical 8,000-row budget with its payment scans and balance refresh. Oversized history fails before settlement writes; established pending-payment scope, settlement ordering, money arithmetic, and event behavior are unchanged.
- Added overflow cases to `billsSettlement.test.ts`; focused tests passed (2 files/18 tests). Full suite passed (**846 tests across 101 files**); web/mobile TypeScript, production build, and `git diff --check` passed. Full lint completed with 0 errors/148 warnings. No production data or billing rules changed; Convex runtime rollback/OCC remains unverified.

## 2026-10-18 — Bound Overview expense-category analytics

- `bills.expensesByCategory` no longer collects the full tenant expense ledger. It caps the source at 1,500 rows, validates chart amounts and category tenant ownership, and emits an unavailable state instead of partial totals. Overview now consumes its inferred result type and shows an error-style empty state distinct from “no expenses”. The chart remains USD-only, preserving its existing comparability rule.
- Added `expensesAnalytics.test.ts` for tenant/currency filtering, aggregate values, overflow, invalid data, foreign category references, and customer behavior. Focused tests passed (2 files/9 tests); full suite passed (**844 tests across 101 files**); web/mobile TypeScript, production build, and `git diff --check` passed. Full lint completed with 0 errors/148 warnings; changed-path lint had only 3 React Refresh warnings in `src/lib/i18n.tsx`. No browser/E2E or Convex-runtime/OCC test was run. No data, accounting rules, or schema changed.

## 2026-10-18 — Bound and currency-guard Overview bill analytics

- `bills.analytics` previously collected unbounded six-month bill history and all approved tenant payments, then combined potentially mixed-currency minor units. It now bounds each monthly bill scan to 250 and approved payments to 1,500, verifies relevant links and safe totals, and returns unavailable rather than partial or cross-currency results. Overview shows the reason instead of rendering misleading chart values.
- Added `billsAnalytics.test.ts` for single-currency arithmetic, mixed currency, both caps, and invalid source associations. Focused suite passed (3 files/22 tests); full suite passed (**840 tests across 100 files**); web/mobile TypeScript, production build, and `git diff --check` passed. Full lint completed with 0 errors/148 warnings; changed-path lint had only 3 React Refresh warnings in `src/lib/i18n.tsx`. No browser/E2E or Convex-runtime/OCC check was run. No billing policy or stored financial records changed.

## 2026-10-18 — Bound bill-period enumeration

- `bills.listPeriods` no longer collects a tenant's complete bill history. It returns exact grouped periods only when all source rows are within 8,000; larger histories return `available:false` with no partial counts. Web offers direct month/year selection, and mobile Collections provides month-by-month browsing when the period list is too large.
- Added `billPeriods.test.ts` for tenant scoping, count/order, customer response, and overflow. Focused period/overdue/list tests passed (3 files/22 tests). Full suite passed (**835 tests across 99 files**); web and mobile TypeScript checks, production build, and `git diff --check` passed. Full lint completed with 0 errors and 148 warnings. No schema, billing, or financial-state policy changed; browser/E2E and live Convex-runtime/OCC checks were not run.

## 2026-10-18 — Bound overdue ageing and repair Overview response handling

- Both `bills.overdueAgeingSummary` and the legacy `bills.overdueSummary` now share one bounded, currency-aware implementation. It caps candidates at 500 open plus 500 partial bills, and tenant payment history at 1,500 approved plus 1,500 pending rows, validates relationships, and returns an explicit unavailable result on overflow. This stays below the Convex query read budget with indexed reads and auth reads.
- Found and repaired a separate frontend contract bug: Overview asserted the currency-grouped ageing result was a flat `{amount,buckets}` object. It now uses inferred Convex types and renders each currency independently; Bills and Overview show the unavailable state.
- Handler tests cover currency-separated remaining due and both caps. The final combined focused suite passed 22 tests; full suite passed (**835 tests across 99 files**); web/mobile TypeScript, full lint (0 errors/148 warnings), production build, and `git diff --check` passed. No E2E or live Convex runtime/OCC test was run. The legacy scalar amount was removed because currencies cannot be summed; no in-repository consumer of `bills.overdueSummary` exists.

## 2026-10-18 — Paginate Bills and bound payment enrichment

- The web Bills query now returns at most 25 rows per cursor page instead of collecting the selected period and all tenant approved/pending payments. Payment links are validated per bill under one 3,500-document page budget. If the budget is exceeded, affected rows expose no paid/pending/due values; the UI states that limitation and disables collection, override, void, and payment-derived status actions for those rows. Search/filters state that they cover loaded pages.
- Added handler regressions for tenant/customer isolation, bounded cursor pages, approved/pending/rejected totals, and shared-budget fail-closed behavior. Existing billing arithmetic and mutation validation remain authoritative.
- Verification: focused suite passed (4 files/25 tests); full suite passed (**830 tests across 98 files**); web and mobile typechecks, full lint (0 errors/149 warnings), production build, and `git diff --check` passed. Changed-path lint reported only pre-existing React Refresh and set-state-in-effect warnings. No browser/E2E or live Convex-runtime/OCC test was run.
- Remaining risks: cross-page ordering is the compound period/status index order (bill-number order is only within a page); `listPeriods`, client bill histories, and print/detail paths remain separate scale-review targets. No live Convex OCC/runtime, browser E2E, production data, or deployment check was performed.

## 2026-10-18 — Keep Overview billed-period totals currency-safe

- `bills.totalsByPeriod` now groups historical bill totals by their stored currency rather than summing unlike minor units and formatting them as the tenant's current default currency. The query is capped at 8,000 bills and explicitly returns unavailable above the cap; unsafe amounts/aggregate overflow fail closed. Overview shows the per-currency billed and paid totals and rate.
- Added `billsTotalsByPeriod.test.ts` for USD/LBP separation, void exclusion, bounded behavior, and invalid amounts. Final local verification passed: 825 tests/97 files, web and mobile TypeScript, production build, and diff check; lint completed with 0 errors/149 warnings. No authenticated browser, E2E, or disposable Convex concurrency run was available.
- Remaining financial verification is not a claim of zero bugs: the Bills page and several tenant-wide summaries still need bounded/paginated query work, and financial mutation concurrency/OCC needs a disposable Convex runtime. See `docs/quality/remediation-plan.md`.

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
- Final verification: `rtk npx vitest run` passed (94 files/801 tests), `rtk npm run typecheck` passed, `rtk npm run lint` completed with 0 errors/152 warnings, and `rtk npm run build` passed. No E2E or live Convex-runtime test was run.

## 2026-10-18 — Exact percentage tariff conversion

- Percentage price overrides now use exact integer multiplication/division and preserve the existing half-up cent rule; unsafe official or resolved prices fail closed. Fractional VAT behavior was deliberately left unchanged pending a documented precision contract.
- A regression test records a reproduced one-cent error from the old floating-point path at 3% of 9,007,199,254,740,950 cents. Focused pricing/bill-draft/billing tests passed (3 files/45 tests), full suite passed (94 files/803 tests), TypeScript passed, lint had 0 errors/152 warnings, and production build passed. No E2E or disposable Convex-runtime concurrency test was run.

## 2026-10-18 — Convex local-runtime readiness probe

- A one-time `convex dev --dev-deployment local --once` probe loaded schema, indexes, and functions into a fresh local backend on `127.0.0.1:3210`; no production data, deployment, or job was touched, and no financial integration/concurrency test was run against it.
- The installed CLI unexpectedly created a new development-project metadata record in the Convex dashboard despite the local deployment flag, and wrote local deployment configuration to the ignored `.env.local`. No further cloud action was taken; the existing environment file was preserved because its prior state could not be established safely.
- Do not automate this bootstrap until the external project/config side effects are reviewed and an isolated project lifecycle is agreed.

## 2026-10-18 — Paginated collection review feeds

- Added an indexed, cursor-paginated `payments.listWithBillPage` query with a 100-row maximum page size and page-only relationship enrichment. Web Collections and mobile Approvals now progressively load records; bulk actions are explicitly limited to loaded/filtered rows while more pages remain.
- Added backend handler coverage for tenant/customer scoping, role denial, index selection, status filtering, cursor progression, and page-size caps, plus view-model tests for safe loaded-page bulk scopes.
- The mobile dashboard still uses the legacy full-history enriched feed and `totalsByCurrency` remains exact but scans full pending/approved history. Preserve those semantics pending a bounded recent-summary and durable rollup design; large-tenant readiness is not established.
- Verification after this batch: full suite 95 files/809 tests passed, TypeScript passed, build passed, lint had 0 errors/153 warnings, and `git diff --check` passed. Targeted lint had 0 errors and 3 existing React Refresh warnings in the shared i18n module. Browser and Convex transaction-concurrency checks remain unrun.

## 2026-10-18 — Bounded mobile dashboard collections summary

- Replaced the mobile admin dashboard's full-history enriched payment subscription with an indexed selected-period summary grouped by collector and currency. The query reads at most 1,001 records; above 1,000 it explicitly marks the range unavailable and returns no partial totals. Pending alerts use a tenant/status existence query; all-time financial cards still use the exact existing currency aggregate.
- Added handler tests for period and tenant filtering, currency separation, rejected rows, pending existence, role denial, unsafe amounts, aggregate overflow, and cap behavior. The exact all-time aggregate remains an unbounded history scan and is not represented as large-tenant-ready.
- Verification: full suite 96 files/813 tests passed, web and mobile TypeScript checks and production web build passed, lint completed with 0 errors/149 warnings, and `git diff --check` passed. No E2E/native mobile binary build or live Convex concurrency test was run.

## 2026-10-18 — Bounded client bill-history enrichment

- Client Detail's bill history no longer loads every bill and all payment rows without a limit. It caps at 1,000 linked bills and a shared 8,000-payment history budget, and returns unavailable (not partial amounts) when either limit is exceeded or a linked bill has a mismatched tenant. The public bill detail query also caps payment enrichment at 8,000 and fails closed above that limit.
- The page displays a translated unavailable state and disables accumulated-balance settlement when source history cannot be verified. Added handler regressions for exact paid/pending/due amounts, bill and payment limits, and corrupt tenant links.
- Verification: focused suite passed (5 tests); full Vitest suite passed (102 files/853 tests); typecheck passed; production build passed; full lint completed with 0 errors/148 warnings before the final detail-query cap, and changed-path lint afterward reported only 3 existing `react-refresh/only-export-components` warnings in i18n; `git diff --check` passed. No E2E or live Convex transaction test was run.

## 2026-10-18 — Collector worklist permission and read bounds

- `bills.listCollect` and `collectScope` now require `canCollect`, denying office and field operators who previously passed the generic non-customer role gate. Assignment, zone-topology, period-bill, and page-payment scans now have explicit ceilings; above a ceiling or on a corrupt tenant link, list and count fail closed without partial financial rows. The mobile list surfaces an explanatory safe-limit state.
- Regression tests cover role denial, preserved zone/tenant access, bill/topology/payment overflow, scope-query overflow, and cross-tenant client-link rejection. Verification: focused suite passed (12 tests); full suite passed (102 files/859 tests); web and mobile typechecks passed; production build passed; full lint completed with 0 errors/151 warnings (up from 148 at the preceding run; changed-path ESLint reported no issues); `git diff --check` passed. No Convex runtime or device UI run.

## 2026-10-18 — Exact billing conversion and consumption metadata

- Replaced floating-point VAT multiplication with exact decimal-rational integer-cent rounding, preserving half-up rounding and enforcing the existing 0–100% configuration range at the billing boundary. Invalid bill quantities now fail closed.
- Bills generated from per-switch consumption lines now retain their aggregate billed kWh in the bill-level field without duplicating line charges. An integration-style handler test covers reading → kWh charge → VAT → bill/client balance and retry idempotency.
- Verification: 821 tests across 96 files passed; web and mobile TypeScript checks passed; lint completed with 0 errors/149 warnings; production web build and `git diff --check` passed. No live Convex OCC, E2E, or production-data check was run.

## 2026-10-18 — AI Analyst currency-safe financial summaries

- Removed cached `clients.balanceDue` from AI-selectable query fields and corrected the semantic contract. Overview billed, collected, pending, expenses, outstanding, and overdue amounts are grouped by the historical record currency; outstanding/overdue derive from non-void bills less approved payments, with pending collections remaining reservations.
- Added regression coverage for mixed-currency amounts, partial-payment overdue computation, pending exclusion, stale-cache rejection, and currency-mismatched collection history fail-closed behavior.
- Verification: full suite passed (821 tests/96 files); web and mobile TypeScript checks passed; lint completed with 0 errors/149 warnings; production web build and `git diff --check` passed. Changed-path ESLint reported no issues. No production data/provider calls were used.

## 2026-10-18 — Bounded all-time collection totals

- Replaced unbounded `collect()` calls in `payments.totalsByCurrency` with indexed reads capped at 8,001 pending and 8,001 approved rows. The query returns an explicit unavailable state if either set exceeds 8,000; it never emits partial totals. Web Collections and mobile Overview render the unavailable state, while filtered Web totals remain explicitly scoped to loaded rows.
- Added authorization/query regressions for indexed totals, invalid amounts, and the high-history fail-closed state. Verification: full suite passed (822 tests/96 files); web and mobile TypeScript passed; lint completed with 0 errors/149 warnings; build and `git diff --check` passed. The changed i18n module retains 3 existing React Refresh warnings. Exact large-tenant lifetime totals still require a durable rollup/backfill design.

## 2026-10-18 — Overview large-tenant summaries and financial chart scoping

- Overview client/cabinet summaries now page through tenant indexes in 250-row chunks and return only status fields. The UI auto-loads pages and displays exact totals when exhausted, eliminating the hard 1,000-row unavailable state without exposing PII.
- `bills.analytics` now retrieves approved payments only for non-void bills in the six-month chart window, instead of scanning tenant lifetime approvals and discarding unrelated rows. It retains the 250-bill/month and 1,500-relevant-payment fail-closed bounds, currency checks, and financial-link validation.
- Tests cover >1,000 client/cabinet rows, status counts, customer scoping, privacy, unrelated-payment history and relevant-payment overflow. Account/customer cascade deletion was not implemented: current client delete is archival and the repository does not define a lawful ledger-retention policy or safe Auth cascade contract. Existing client archive/unlink workflows preserve financial history.
- Verification: `rtk npx vitest run --maxWorkers=1` passed (102 files/872 tests); typecheck passed; lint had 0 errors/153 warnings; production build and `git diff --check` passed. No production data, deployment, payment operation, or mobile workflow was touched.

## 2026-10-18 — Network mapping-candidate authorization coverage

- Extended the backend role matrix tests for `network.mappingCandidates`: field operators are rejected before candidate scans, customer requests return no candidates, office/tenant/platform admin paths are accepted only with an active same-tenant destination, and foreign-tenant destinations do not trigger source scans.
- No authorization policy was broadened. The feature remains bounded to 100 indexed source rows and can return fewer than 30 candidates if early rows are not movable; a resumable search remains a scale/UX follow-up.
- Verification: included in the full 102-file/872-test suite, typecheck, full lint (0 errors/153 warnings), production build, and diff check; see `docs/quality/test-coverage.md`.

## 2026-10-18 — Task join tenant privacy and bounded photo enrichment

- `tasks.list` now redacts creator/assignee identity fields when a referenced user does not share the task's tenant. Completion-photo joins are bounded and tenant-checked before storage URLs are generated.
- Added a regression for a tenant-owned legacy task with foreign creator and assignee references. Existing completion tests continue to cover upload authorization, idempotent retry, and the five-photo business cap.
- This is defensive against inconsistent legacy links; normal task create/assignment validations are unchanged. Verification: focused task suites passed (23 tests); the full 102-file/872-test suite, typecheck, lint (0 errors/153 warnings), production build, and diff check passed; see `docs/quality/test-coverage.md`.

## 2026-10-18 — Web task history pagination

- The web Tasks screen now reads indexed, tenant-scoped 50-row pages rather than enriching the entire task history. Admins get a tenant feed; other staff get caller-assigned and caller-created feeds, deduplicated in the UI. Non-admin tenant-feed requests fail before scanning tasks. The legacy full-history query remains for the mobile client, which is explicitly out of scope for this batch.
- Added index/query tests for ordering, cursor progression, role/scope enforcement, and customer empty results. Client/account hard deletion remains intentionally blocked: customer removal archives, and physically deleting bills/payments would break financial/audit history absent an approved retention/anonymization policy.
- Verification: 103 test files/877 tests passed, typecheck and production build passed, full lint completed with 0 errors/151 warnings, and `git diff --check` passed. No live Convex runtime or mobile workflow was run.

## 2026-10-18 — Staff Readings pagination and bounded switch picker

- The staff Readings page now consumes tenant/period-indexed 50-row cursor pages and joins client/switch labels only for visible rows. Manual reading entry uses a 20-result indexed switch-code lookup (50 candidate cap) instead of downloading all switches and clients; the legacy array endpoint remains response-compatible but is capped at 250 rows.
- Added schema-aware runtime tests for page clamping, cursor completeness, tenant isolation, labels, switch search, and customer denial. Long per-switch reading-chain recalculation and historical switch/client detail endpoints remain separate scale risks; chain updates must not be truncated because they maintain chronological kWh consistency.
- Follow-up scale batch paginates switch detail history, replaces the customer Overview's all-reading subscription with an exact six-period summary bounded to 8,000 rows, and makes legacy one-shot history endpoints fail closed above their caps. Tests cover the summary boundary and overflow policy. Full-chain read/write recalculation remains a separate correctness-sensitive limit.
- The switch picker uses a new `(tenantId, billingMode, status, code)` index, preventing suspended/archived devices from consuming its bounded result window. This is an additive index; it has not been deployed or backfilled in any live environment.
- Verification: full suite 112 files/903 tests passed; typecheck, production build, and diff whitespace checks passed. Changed-path lint had zero errors and three existing Fast Refresh warnings in `i18n.tsx`. No live data/runtime test or deployment was performed.

## 2026-10-18 — Network table pagination and bounded client picker

- `/app/network` now uses 50-row tenant/code pages for TV cables and switches, resolving display labels only for each page. Creation/remapping client pickers search by tenant-scoped full-text name or indexed code prefix and retain only validated selected IDs; the Network page no longer subscribes to the full client directory or asset tables. ID form boundaries use generated Convex IDs.
- Added runtime tests for page caps/cursors, same-tenant labels, foreign-row exclusion, client name/code search, cross-tenant selected IDs, and role denial. A follow-up removes the full `cabinets.list` subscription from the Network page's creation forms; cabinet choices use a bounded, kind-specific indexed code search. Network Map now uses 50-row cabinet/cable/switch cursor pages and visible load-more controls, and marks the topology partial until page exhaustion. No production operations were run.

## 2026-10-18 — Overview financial chart pagination

- Overview now consumes cursor-paginated compact bill/payment summaries over the six-month chart window rather than a single request capped at 250 bills/month and 1,500 related approved payments total. The page auto-loads source pages and displays no financial totals until the cursor is exhausted. Each request retains a 50-bill/1,500-payment bound; malformed links, per-page payment overflow, mixed currencies, and unsafe totals remain fail-closed.
- Kept the prior `bills.analytics` query for already-open/older web bundles during staged deployment. New code uses `bills.analyticsPage`; remove the compatibility endpoint only after confirming deployed frontend/backend version alignment.
- Also added the official `convex-test` harness and an intentionally scoped function registry. The Overview client/cabinet status queries now cap browser-supplied `numItems` to 250 on the server. Schema-aware runtime tests verify real indexed pagination/cursors across 260 clients, cabinets, and bills, as well as customer/tenant boundaries and page caps.
- Retained the prior `overview.summary` response with its original 1,000-row fail-closed behavior for old web bundles during staged rollout; the current Overview uses the paginated endpoints.
- Verification: `rtk npx vitest run --maxWorkers=1 --reporter=dot` passed (105 files/886 tests); typecheck and production build passed; lint completed with 0 errors/151 warnings; changed-path lint and `rtk git diff --check` passed. These convex-test cases execute handlers against a mock and do not establish deployed Convex read limits, OCC, or rollback. No live backend or mobile workflow was run.

## 2026-10-18 — Indexed mobile client quick-search

- Replaced `clients.quickSearch`'s tenant-wide collect-and-filter on every mobile keystroke with bounded tenant-scoped name/family full-text, code-prefix, and normalized-phone-prefix candidate queries. Candidate sources are capped at 20 each and final results at eight; canonical balance reads remain limited to returned matches and preserve the shared history budget.
- Added family and phone indexes; search now communicates prefix semantics for phone/code rather than arbitrary substring behavior. Runtime tests cover name/family/code/phone results, tenant isolation, eight-result cap, and balance enrichment. These new indexes still require additive schema deployment/backfill verification; no production operation was run.

## 2026-10-18 — Cabinet Detail bounded client search and topology

- Replaced Cabinet Detail's tenant-wide client list query with the existing bounded tenant-scoped client-option search. Connected-tree cabinets and suspended-switch alert inputs now use 50-row cursors, with explicit load-more controls and partial-topology messaging.
- Added schema-aware tests for suspended-switch cursor progression, foreign-tenant exclusion, and collector denial. The endpoint returns only IDs needed for alert counts. Per-cabinet detail asset lists remain unpaginated and are a follow-up risk for unusually dense cabinets.
- Verification: full Vitest passed (113 files/910 tests), typecheck passed, production build passed, changed-path lint had 0 errors (3 existing i18n Fast Refresh warnings), full lint had 0 errors/113 warnings, and `git diff --check` passed. No deployed Convex runtime, load test, production data operation, or deployment was run.

## 2026-10-18 — Cabinet detail asset pagination

- Split cabinet header/photo data from asset lists. Cabinet detail and network side-sheet now cursor-page cables/switches (50) and upload summaries (20), resolving client labels, latest readings, and storage URLs only for visible rows. Added cabinet/code and cabinet/created-time indexes. The legacy combined detail query is bounded to 500 cable/switch rows and 20 latest uploads, and rejects oversized or corrupt cross-tenant links.
- Added runtime coverage for page continuation, latest readings, tenant-scoped headers, unsupported/foreign cabinet behavior, role denial, the legacy ceiling, and corrupt foreign-client references.
- Verification: full Vitest passed (114 files/913 tests), typecheck and production build passed, full lint completed with 0 errors/111 warnings, changed-path lint completed with 0 errors/3 existing i18n Fast Refresh warnings, and focused diff checks passed. No deployed index build/runtime, large dataset load test, browser E2E, deployment, or production data operation was run.

## 2026-10-18 — Reading import directory-scale lookup

- `readings.importReadings` now resolves only unique codes present in the bounded import through the tenant/code index, rather than collecting the entire tenant switch directory. Duplicate legacy codes are surfaced as per-row validation failures instead of silently choosing one record.
- Added `convex-test` coverage for a successful import in a tenant with 1,200 unrelated switches and for duplicate legacy codes. This does not benchmark Convex read/write limits for 2,000-row imports or long switch reading histories.
- Final batch checks: 116 Vitest files/918 tests passed; web and mobile TypeScript checks passed; production build passed; full lint had 0 errors and 111 existing warnings; changed-path lint and `git diff --check` passed. No live index rollout, production access, or 100k-customer/million-bill load test was run.

## 2026-10-18 — Bound bill receipt payment history

- `bills.listForPrint` previously collected every payment for each selected bill (up to 20). It now shares the 8,000-payment history budget across the request and rejects overflow rather than producing a partial or resource-exhausting statement. Added regression coverage for an 8,001-row bill history.
- Stabilized the mobile Bills derived list, removing three dependency warnings. Final full verification: 116 test files/919 tests passed; web and mobile TypeScript checks, production build, and diff checks passed; full lint had 0 errors/108 warnings. No live Convex runtime, deployment, payment operation, or production data access was performed.

## 2026-10-18 — Client Detail mapping candidates are indexed

- Removed Client Detail's full-tenant TV cable/switch subscriptions. `network.clientMappingCandidates` validates target client ownership and manager role, uses tenant/code prefix or a 100-row tenant-index page, and returns at most 30 items with current owner/cabinet context. The dialog now uses generated ID types, server-side search, and no unsafe ID casts.
- Added runtime coverage for 125-asset source bounds, same-tenant labels, foreign-client denial, and collector denial. Full typecheck and changed-path lint passed after implementation; final full-suite/build/lint results will be recorded after this batch's integrated verification.
- Integrated verification passed: 116 test files/920 tests, web typecheck, production build, full lint (0 errors/103 warnings), and `git diff --check`. No browser mapping flow or deployed index build was tested.
## 2026-10-18 — Bound dashboard work for very large tenants

- Replaced the web Overview's automatic all-page client/cabinet status scan and six-month bill cursor drain with existing bounded summary endpoints. Mobile home now uses the compact bounded cabinet summary instead of subscribing to the entire cabinet directory.
- The summary returns exact counts below the 1,000-row per-table ceiling and unavailable above it; financial charts use the existing 250-bill/month and 1,500-payment bounds. This prevents unbounded client-side aggregation/reactive subscriptions without inventing partial financial totals.
- Added a runtime test proving a tenant above the customer summary ceiling fails closed. Exact high-volume rollups remain deferred pending complete mutation-path coverage and a safe backfill/reconciliation design.
- Legacy `clients.list` and `clients.withMeta` now cap at 1,000 clients and fail closed; their shared tenant network metadata join caps cable/cabinet reads at 2,000 each. Added runtime regression coverage for both legacy endpoints above the limit.

## 2026-10-18 — Paginate Cabinets directory and connections

- The Cabinets screen uses a tenant/code-indexed 25-row cursor directory. Device counts query only the attached TV cables or switches for each visible cabinet, read at most 201 assets per cabinet, and render exact values through 200 or a visible `200+` lower bound. Corrupt cross-tenant asset links suppress that count.
- The Connections tree pages 50 cabinet rows and explains that edges can be incomplete until loaded pages are exhausted. Legacy one-shot cabinet list/tree calls now fail closed above 1,000; global device counts fail closed above 2,000 cable/switch rows per table.
- Added `cabinetDirectoryPagination.test.ts` for cursor/clamp behavior, tenant isolation, device-count exactness/overflow, and compatibility endpoint bounds. No schema/index change, data migration, deploy, or production read was performed.
- Replaced remaining full-directory cabinet selectors in Clients, Uploads, and mobile Scan with bounded tenant-indexed code-prefix search. Recent upload rows now carry tenant-verified cabinet labels; cable details resolves one cabinet label in its backend query. Extended runtime coverage to search tenant/kind scope and selected-item retention.
- Replaced Customer Overview's full cable/switch reads with the bounded customer profile/count query, added caps to legacy network list/count endpoints, and paginated the History page's indexed settings-event feed. Explicit bill status filters now use their compound tenant/client-period-status indexes. Added regression coverage for overflow, archived service counts, audit cursor traversal, tenant isolation, and index contract. Integrated verification: 124 files/952 tests, web/mobile typechecks and production build passed; targeted lint had zero errors and three existing i18n Fast Refresh warnings. Deployed Convex runtime/load verification remains outstanding.

## 2026-10-18 — Bound WhatsApp reminder audience reads

- Replaced full-tenant client collection in reminder sends with the `(tenantId,status)` client index. All-active sends read at most 201 rows and fail before audit writes when more than 200 active clients exist. Filtered audiences accept at most 200 unique IDs, resolve only those IDs, and reject missing/cross-tenant records before writes. The dialog now states the same per-run limit.
- Added regression tests for bounded index use, fail-before-write behavior, exact filtered lookups, duplicate IDs, and cross-tenant denial. This does not implement campaigns over 200 clients; those need a durable resumable and auditable workflow rather than extending a single action fan-out.
- Convex guidance reviewed: indexed query ranges for large tables, bounded reads, and pagination limits. Verification: full Vitest passed (125 files/956 tests), `pnpm run typecheck` passed, production build passed, targeted ESLint had 0 errors and 6 existing warnings (three dialog hook warnings and three i18n Fast Refresh warnings), and `git diff --check` passed. No deployed index rollout, Convex load test, provider send, or production operation was run.

## 2026-10-18 — Bound meter import transaction work

- `readings.importReadings` now budgets aggregate per-switch chain reads and estimated writes across the whole request, reuses preloaded history, and uses an ID map rather than repeatedly scanning each chain while rebasing. Reading period/chain validation occurs before writes; unexpected DB write errors are no longer caught as ordinary row validation, preserving transaction rollback semantics. Expected domain-invalid rows continue to produce per-row errors.
- Added regressions for row-local chronological validation, period validation, and aggregate write-budget stopping alongside the existing large-directory/duplicate-code tests. Integrated verification passed: 125 test files/959 tests, TypeScript, production build, changed-path ESLint (0 errors/warnings), and `git diff --check`. The `convex-test` adapter does not reproduce service transaction/OCC limits or large-import performance; imports exceeding budgets should be split manually until a durable resumable workflow is designed.

## 2026-10-19 — Paginate expense history for large tenants

- Replaced the Expenses page's full-ledger subscription with an indexed 50-row cursor feed. Enrichment and storage URL resolution are page-bounded; filters, exports, selection, and totals remain explicitly scoped to loaded rows until the feed is exhausted. The old list endpoint fails closed above 1,000 rows.
- Added cursor/tenant/attachment-boundary and compatibility-cap tests, and updated the expense workflow, authorization matrix, audit findings, remediation plan, and test coverage. Exact all-time totals for very large tenants remain dependent on a reconciled aggregate; no unverified accounting shortcut was added.

## 2026-10-19 — Paginate user administration directory

- Replaced the Users page's all-user subscription with a bounded cursor feed. Tenant admins remain constrained to their authenticated tenant; platform administrators can page either the active tenant or global overview. Local search and filters are marked as loaded-page scoped. The legacy one-shot query rejects directories above 1,000 users.
- Added handler coverage for page bounds/cursors, tenant isolation, platform overview, role denial, and legacy overflow. Updated route, backend, authorization, findings, remediation, and test documentation. No schema change was required.

## 2026-10-19 — Bound first-admin bootstrap detection

- Added the `users.by_role` index and replaced the first-admin full-table scan with a one-row role-range existence check. This keeps the security check inclusive of phone-only role-bearing accounts while making its read cost independent of roleless-account volume.
- Added a 20,000-roleless-account regression and existing-role denial test. Index readiness/backfill and concurrent initial claims still need disposable Convex-runtime verification; no deployment was performed.

## 2026-10-19 — Bound tenant statistics and cleanup scans

- Tenant data counts now query only UI-visible categories through tenant indexes, cap at 501 rows, and distinguish exact counts, a truthful `500+` lower bound, and unavailable user counts when excluded platform contexts make a lower bound unsafe. Tenant deletion now uses a tenant index for notifications and the existing key index for tenant-prefixed counters.
- Added bounded stats and tenant-only cleanup regression coverage. The new notification index must be deployed/backfilled and deletion needs disposable-runtime recovery/OCC testing before live use.

## 2026-10-19 — Make bill-generation continuation transactional

- A processed bill-generation page now schedules its next page inside the same internal mutation that commits bills and cursor/progress. The worker action no longer has a separate post-commit scheduling step that could be lost after progress advanced.
- Added a Convex-test runtime case that executes the page mutation directly and drains the durable continuation. Deployed scheduler failure/retry behavior remains unverified.

## 2026-10-19 — Validate linked payment history before financial aggregation

- Recording and approval now fail before writes when any payment indexed to a bill has a contradictory bill, tenant, client, or currency link. This protects reserved-due and approved-total calculations without modifying legacy history.
- Added mismatch regression cases for recording and approval. Focused suite passed (17 tests); full suite/typecheck/build reruns are recorded in the delivery report. Convex OCC and production read-budget behavior remain unverified.

## 2026-10-19 — Bound AI Analyst tenant snapshot collection

- The legacy in-memory Analyst snapshot now fails visibly after 10,000 total tenant rows rather than paging through all tables without a total-work bound. The guard loads at most the first overflow row to distinguish exact-ceiling data from oversized data.
- Added exact-ceiling and 100k-row stop-boundary tests. This prevents unbounded action memory/read work but does not provide full analytics for large tenants; question-scoped indexed access and reconciled rollups remain required.

## 2026-10-19 — Bound and minimize AI Analyst snapshot pages

- Snapshot reads now cap each Convex page at 250 rows/2 MiB, reject `SplitRequired` pages, and project only the Analyst resource allowlist rather than retaining full documents. Client contact/address and unrelated fields are excluded from the action snapshot.
- Added a registered-query runtime test for tenant scoping/projection and unit coverage for the page/field guardrails. High-volume global analysis remains unsupported beyond the 10,000-row run limit; no deployed byte/runtime measurement was performed.

## 2026-10-19 — Reduce bounded Overview payment-query latency

- Overview analytics now read bill-linked payment histories in groups of four rather than awaiting one indexed payment query per bill. The total 1,500-row history ceiling, tenant/client/currency checks, and financial calculations are unchanged.
- Added a regression test asserting bounded concurrency and exact totals across multiple bills. Exact million-bill-scale chart totals and 100k-client dashboard counts still require maintained aggregates with complete mutation coverage and a reviewed backfill/reconciliation plan; no aggregate schema or production migration was introduced.
- Overdue summaries now use the same four-at-a-time pattern for linked approved/pending payment reads, preserving the 3,000-row cap and fail-closed behavior. Added an exact-total concurrency regression test.

## 2026-10-19 — Verify aggregate rollout prerequisites

- Traced bill, payment, client, and cabinet write paths plus bulk seed, tenant cleanup, and purge paths. Confirmed the repository has no Aggregate/Migrations component setup and generated component references are empty.
- Documented that exact global summaries remain unavailable above current bounds and that any aggregate rollout must be transactionally complete, backfilled, reconciliation-gated, and tested before becoming authoritative. No dependency, schema, financial source record, or deployment was changed in this audit step.

## 2026-10-19 — Add gated tenant client/cabinet count aggregates

- Added tenant-namespaced status aggregates, idempotent triggers, and resumable client/cabinet backfills. `overview.summary` uses aggregate totals only when both backfills report success; otherwise its prior bounded fallback remains authoritative.
- Trigger coverage includes user-facing client/cabinet mutations, internal/demo creation, tenant deletion chunks, and full data purge chunks. Financial ledger aggregates were deliberately excluded pending a separately audited contribution and reconciliation model.
- Added component-backed runtime coverage above the former 1,000-row ceiling and for subsequent live status changes. Typecheck and focused test results are recorded in the task handoff; deployment, migration, and production-scale resource use remain unverified.
## 2026-10-19 — Scale Collections totals for large tenants

- Added an isolated payment Aggregate component keyed by tenant, currency, and status, plus transactional idempotent triggers for audited payment mutation paths and an idempotent resumable backfill. Collections totals use it only after the backfill status reports complete; otherwise the existing bounded exact query/fail-closed behavior remains.
- Added Convex runtime regression coverage with 8,001 pending rows, rejected and foreign-tenant rows, two currencies, and live create/approval updates. Typecheck and the full unit/runtime suite passed (recorded in the task handoff). Production migration/deployment and financial reconciliation were not run.
- Official Convex guidance recommends bounded indexed reads/pagination for large tables and maintained aggregate components for high-volume sums. Existing Overview monthly financial charts, overdue ageing, and client balance reconciliation remain separately bounded; this change does not alter their period or accounting semantics.

## 2026-10-20 — Scale Overview bill-period analytics

- Replaced the Overview's six-month 250-bill/month and 1,500-payment cap after migration with tenant-namespaced, invoice-period Aggregate sums/counts. Bill totals/status counts, approved payment method totals, and per-bill approved payment validation use disjoint tagged keys in the configured `paymentTotals` component; currency remains separated and current-period method totals remain attributed to invoice period, not payment entry date.
- Registered bill/payment triggers on the existing aggregate-aware mutation wrappers and moved all audited bill insert/status/delete handlers onto those wrappers. Collections all-time payment keys and behavior remain unchanged. Added resumable bill and payment backfills plus a final bill validation pass; Overview switches only after all migrations complete successfully. Existing bounded query behavior remains the fallback before completion.
- Added `billPeriodAnalyticsScale.test.ts` with 1,001 active bills, void/prior-period/foreign-tenant cases, migration gating, and live approval/status/void/delete deltas. Focused verification passed: 3 files / 13 tests, TypeScript no-emit, changed-path ESLint, and diff whitespace check (see handoff). No deployment, migration invocation against a hosted environment, production read, or million-row benchmark was performed.
- Online references reviewed: [Convex indexed reads](https://docs.convex.dev/database/reading-data/indexes/), [cursor pagination](https://docs.convex.dev/database/pagination), [Aggregate component](https://github.com/get-convex/aggregate), and [component transactions](https://docs.convex.dev/components/using). Remaining work: verify the shared tagged keyspace and write coverage on a disposable deployment, measure backfill duration and resource use, reconcile against source data, and address still-bounded overdue/client-balance/all-time expense analytics.

## 2026-10-21 — Verify rollup migration failure recovery

- Added a schema-aware regression that processes a period backfill across batches, introduces an inconsistent cross-tenant bill/client reference, and confirms partially committed aggregate contributions do not become available to bill analytics. After repairing the fixture, the migration resumes and returns exact totals.
- This demonstrates application-level readiness gating and the installed migrations component's local resumability contract. Hosted scheduling, data reconciliation, deployed read/write limits, and large-tenant throughput remain unverified; no hosted data or migration was touched.

## 2026-10-21 — Scope entity audit reads by tenant index

- Added an additive `(tenantId, entity, entityId)` event index and applied it to direct and cabinet-expanded history reads. Guessed foreign entity IDs no longer cause event documents to be read and filtered only afterward.
- Added a regression asserting the tenant-first index is selected and foreign events are excluded. Hosted index build/readiness remains unverified; no deployment was performed.

## 2026-10-21 — Validate live bill/client tenant relationship in rollup trigger

- The bill Aggregate trigger now checks the referenced client exists in the bill's tenant before inserting/updating contributions, matching the migration-time integrity guard. Deletes do not need a live client and remain available for cleanup.
- Added a cross-tenant association regression and reran focused financial aggregate tests. This adds one point read to bill insert/update transactions; production write-budget measurement remains required.

## 2026-10-21 — Harden internal reading seed boundary

- `readings.recordInternal` now validates its tenant, active consumption switch, linked client, authorized same-tenant recorder, valid period and safe chronological values, and rejects an existing switch-period row before inserting. The explicitly supplied initial meter baseline remains unchanged for demo fixture compatibility.
- Added internal-handler coverage for invalid links, role attribution, values, duplicate periods and the valid baseline case. The complete suite passed afterward (144 files/1,018 tests); typecheck, production build, full lint (0 errors/94 warnings), changed-file ESLint, and `git diff --check` passed. Live Convex OCC remains unverified.

## 2026-10-20 — Scale canonical client balances beyond history caps

- Added tenant/client/currency bill and approved-payment contributions to the existing tagged `paymentTotals` DirectAggregate. Audited bill/payment triggers update these contributions transactionally, including bill generation, approval/rejection, void/delete, tenant cleanup, and purge paths covered by the aggregate-aware mutation builders.
- Added resumable `backfillClientBalanceBills` and `backfillClientBalancePayments` migrations and `validateClientBalanceTotals`, which is gated on existing period migration validation and checks per-bill approved totals before client-level net balances are exposed. `clients.balance`, directory/search balances, and cached-balance recomputation now use the rollup only after readiness; before then their previous bounded exact source-history behavior remains.
- Extended `billPeriodAnalyticsScale.test.ts` to 8,001 bills (past the client history cap) and verified pre/post-migration availability, exact per-currency-derived balance, shared aggregate keyspace compatibility with Collections, live payment approval, void, and delete deltas. No accounting formula, currency conversion, or overpayment policy changed.
- Verification: focused scale/financial tests passed (3 files/23 tests); complete Vitest suite passed (133 files/982 tests); typecheck passed; lint completed with 0 errors/94 warnings; production build and `git diff --check` passed. No hosted migration/deployment or 100k-customer/million-bill load test was run. Further rollout verification and overdue ageing/expense analytics remain.
# 2026-10-21 — Scale safeguards and user-account deletion

- Bounded default Bills period pagination to 25 returned rows, 500 scanned rows, and 2 MiB per request, protecting void-heavy periods while preserving existing status filtering and financial calculations.
- Added admin user-account removal with authorization and tenant checks, session invalidation, bounded auth-data cleanup, preserved operational/financial/audit history, and optional archival of a linked customer record. Selecting archive when there is no linked customer simply removes the account; the UI explains that it archives the customer only if one exists.
- Fixed a missing `useQuery` import in the modified Tenants page that blocked TypeScript verification.
- Added regression coverage for Bills read bounds and user deletion/archive behavior. Full Vitest passed (146 files/1,037 tests), root and mobile TypeScript checks and production build passed, full lint completed with 0 errors/93 warnings, changed-file ESLint had 0 errors/3 existing i18n Fast Refresh warnings, and `git diff --check` passed. No hosted Convex deployment or production account was touched.

## 2026-10-23 — Scope Cron Jobs log details to tenant ownership

- Tenant admins still receive generic global-worker heartbeat status for liveness, but global job-log messages, details, and upload IDs are redacted. The response now marks each log's delete permission, and the UI omits delete controls for global rows the tenant admin cannot delete.
- Added regression coverage for global log redaction and own-tenant log controls. Focused job-log/security tests (2 files/29 tests), changed-file ESLint, and root TypeScript passed. Hosted Convex runtime and broader full-suite verification remain outstanding; no deployment or production data was touched.
- Follow-up full verification: root typecheck, full production build, full lint (0 errors/92 warnings), and `git diff --check` passed. The complete Vitest run passed 146 of 147 files (1,041 tests) but timed out `overdueAggregateScale.test.ts` at 90 seconds; that same scale test passed in isolation immediately afterward (1 test/7.28 seconds), consistent with suite resource contention. Do not count this particular full-suite attempt as fully passing.
- Route/callsite review also found that the public `aiReading.processNow` action accepted field and office operators even though its only UI entry point is on the admin-only Cron Jobs page. The action now requires tenant/platform admin; upload managers retain their existing upload/review permissions. Tests cover denial for field, office, collector, and customer roles, tenant-admin tenant scoping, and platform-admin global scope.

## 2026-10-23 — Complete tenant cleanup for bill jobs and task photos

- Schema/source comparison found `billGenerationJobs` and `taskCompletionPhotos` absent from the irreversible tenant-deletion registry. Tenant deletion now removes both using their tenant indexes; completion-photo cleanup passes each storage ID through the shared global-reference check. Added the completion-photo tenant index additively and preserved foreign-tenant rows/shared photo blobs.
- The internal demo reset registry omitted seven newer application tables and did not clean up storage references. The registry now covers all current application schema tables and storage cleanup uses the shared-reference guard. `platformPurge.test.ts` covers table coverage and shared/orphan blobs; no reset action was run.
- Focused verification passed (3 files/11 tests); the full Vitest suite passed (148 files/1,050 tests), root typecheck and production build passed, repository ESLint completed with 0 errors/92 warnings, and `git diff --check` passed. The new schema index must be deployed before using tenant deletion. Full reset and tenant deletion still need disposable Convex runtime verification; no tenant was deleted and no deployment was run.

## 2026-10-23 — Align Overview demo action with backend role policy

- The Overview previously offered demo seeding to tenant admins and office operators even though the backend correctly permits only platform admins. The UI now matches the server-side policy; no backend permission was expanded.
- Added role-predicate and direct-handler denial tests. Focused test run passed (1 file/13 tests); no demo data or accounts were created.
- Reverification after the role change: full Vitest passed (149 files/1,063 tests), root typecheck, changed-file ESLint, production build, and `git diff --check` passed. Full-repository lint was 0 errors/92 warnings immediately before this batch; warning count was not remeasured after the small UI/helper change.
## 2026-10-23 — Validate task due-date calendar values

- Reject impossible `YYYY-MM-DD` due dates in task creation and editing while retaining valid leap dates.
- Added backend regression coverage and documented the task date contract.

## 2026-10-23 — Audit integration configuration changes safely

- Settings changes to AI and WhatsApp integration configuration now emit generic tenant-scoped history events. Event text intentionally excludes credentials, prompt contents, phone IDs, and endpoint values.
- Added regression coverage for event emission and sensitive-value redaction.
- Added Settings handler regressions for tenant-admin override resistance, platform-admin tenant selection, and non-admin mutation denial.
- Verification: full Vitest passed (149 files/1,077 tests), root typecheck, production build, full ESLint (0 errors/92 warnings), and `git diff --check`. No hosted Convex runtime or production operation was used.

## 2026-10-23 — Claim WhatsApp reminders before provider dispatch

- Added an atomic, two-minute dispatch lease and unique worker token to queued message logs. Concurrent retry workers skip active claims, stale workers cannot read/finalize reassigned rows, and provider requests have a 30-second abort timeout.
- Added Convex runtime tests for exclusive claims, stale lease recovery, stale completion rejection, and terminal-message refusal.
- Delivery remains at-least-once when Meta accepts a request but the action loses the response before the result is stored; provider idempotency/reconciliation is still unverified. No provider request or deployment was run.
- Verification: clean full Vitest rerun passed (150 files/1,081 tests); root typecheck, production build, full ESLint (0 errors/92 warnings), targeted ESLint, and `git diff --check` passed. A first full-suite attempt under concurrent verification timed out one existing scale fixture; it passed alone and on the clean full-suite rerun.

## 2026-10-23 — Audit user creation and password resets

- Successful account creation and password reset now write generic tenant-scoped audit events through an internal mutation that rechecks actor role and target ownership. The event excludes personal and credential values.
- Auth-provider changes and audit writes cannot be one Convex transaction. If only the audit write fails, the action returns `auditRecorded: false` and the UI explains the credential change succeeded and must not be retried.
- Added runtime authorization/event tests and action partial-failure tests. Tenantless platform-admin password resets still cannot be represented in the tenant-scoped events table and surface the same audit warning.

## 2026-10-23 — Make client portal onboarding failures recoverable

- Portal phone/password validation now runs before client insertion. If user provisioning or linking fails after the client row is saved, the form closes and warns the operator to inspect the user directory and client link before retrying, avoiding duplicate-prone retries after partial Auth/Convex success.
- Added Arabic translation for the recovery warning. No automatic deletion/compensation occurs because a provider outcome may be uncertain.

## 2026-10-23 — Make large tenant deletion bounded and resumable

- The delete action previously could finalize the tenant row after exhausting its 10,000-chunk loop even if cleanup had not reached an empty chunk. It now handles at most 100 chunks per invocation and reports incomplete work; the Tenants page continues bounded calls and can resume after a failed/interrupted run.
- The first invocation marks the tenant archived and sets `deletionStartedAt` before cleanup, clears the acting platform admin's active tenant, blocks shared tenant resolution (including explicit platform-admin overrides), blocks custom admin/bill/AI access paths, and prevents restoring a workspace after irreversible deletion begins. Scheduled AI and WhatsApp workers now skip locked-tenant queue items at claim/render boundaries.
- Added action cap/resume, lock/override, worker-queue skip, archive-state, and no-restore regressions. Full suite passed (155 files/1,107 tests), typecheck and production build passed, full ESLint completed with 0 errors/87 warnings, and `git diff --check` passed. No tenant was deleted and no deployment was performed. Disposable Convex runtime and in-flight external-worker race checks remain open.

## 2026-10-23 — Make bill statement printing one-shot per request

- The Bills page print effect cleared its request state synchronously after reading the reactive result, triggering a cascading-render lint warning. It now uses a request sequence and printed-sequence guard, so each explicit print action prints once (including repeated requests for one bill) and later reactive updates do not reopen printing.
- Full suite passed (155 files/1,107 tests), typecheck and production build passed, full ESLint completed with 0 errors/86 warnings (one fewer than before), and `git diff --check` passed. Browser print behavior was not E2E-tested.

## 2026-10-23 — Cover concurrent bill creation and payment approval

- Added schema-aware concurrent handler tests for repeated generation of the same client/period and competing payment approvals against a bill that cannot cover both. Assertions check bill count, approved totals, status, and cached balance, not only returned results.
- Focused Convex-test run passed (2 files/8 tests); full suite then passed (155 files/1,109 tests), typecheck/build passed, changed-test ESLint and `git diff --check` passed. Full-repository lint remains at the last verified 0 errors/86 warnings. These tests strengthen local concurrency regression coverage but do not substitute for service-level OCC/transaction-limit testing on a disposable Convex deployment.

## 2026-10-23 — Make demo seed actor reuse tenant-safe

- Demo seeding now retains typed IDs for pre-existing accounts only when tenant and role match; conflicting phone ownership is rejected before creating infrastructure. Reading and collection actor IDs are generated Convex user IDs, and missing actors fail explicitly.
- Added a regression for cross-tenant phone conflict. Focused test, typecheck, changed-file ESLint, and diff checks passed. Existing uncommitted `clientIds` bill-generation change was preserved. No demo seeding was run against a deployed workspace.

## 2026-10-24 — Align data grids with cursor pages

- Users, clients, cabinets, bills, collections, readings, history, expenses, tasks, network assets, and client/cabinet detail tables now default to the same number of rows as their Convex cursor page while preserving the Rows per page selector. Next advances through the current page and requests the following cursor page at the loaded boundary; it no longer reports several local pages from the first 25 loaded rows by default.
- First-load exact counts now use tenant-scoped rollups for Clients/Cabinets, the period-directory rollup for Bills, the payment status aggregate (including rejected rows) for Collections, the expense date/month/currency/status aggregate for Expenses, and a bounded indexed probe for Users (up to 5,000 rows). Local table search suppresses the unfiltered exact total. Other grids remain exact only after cursor exhaustion; large-history counts need maintained aggregates and resumable backfills rather than full-history scans.
- Expense count contributions are included in live expense triggers and have their own resumable `backfillExpenseDirectoryCounts` migration, because previously completed expense sum backfills cannot be assumed to contain newly introduced count keys. The UI keeps a bounded exact scan while that migration is incomplete and reports unavailable above 5,000 rows.
## 2026-10-24 — Exact client lookup and direct financial pagination

- Bills and Collections exact client-code/phone searches resolve inside the active tenant, then use indexed pagination over that client's period bills or payment records. Collections adds client/tenant/status/collector indexes so supported filters stay in the database query.
- Added second-page and tenant-collision regression coverage. Invalid phone-shaped input returns no rows without turning a normal search typo into a query exception.
- Free-text names and generic local filters on these tables still operate on rows already loaded by the cursor. The shared table still accumulates cursor pages; direct previous/next cursor-stack navigation remains follow-up work.
- Verification: full Vitest passed (178 files / 1,238 tests); TypeScript passed; production build passed; full ESLint completed with 0 errors / 41 warnings; touched-file ESLint, final typecheck, focused tests, and `git diff --check` passed.
- No deployment or hosted index rollout was performed.
# 2026-10-24 — Stabilize directory search refreshes and verify AI upload guards

- DataTable now keeps the previous visible row count while a debounced remote search refreshes, avoiding expansion to a full skeleton page when the previous search returned only a few records. Search terms below the remote minimum continue to filter only the currently loaded page; the hint clarifies that full-directory search needs two characters. Complete terms are not locally narrowed against a partial cursor page while waiting for the server.
- SearchCombobox results are bounded to a consistent list height and aligned below the trigger where viewport space allows, reducing popover repositioning as remote options change.
- Reused the existing `assertUploadManager` policy for both AI meter upload URL generation and attachment creation, removing duplicated role allowlists and unsafe role assertions. Added direct handler tests for denied roles, foreign-tenant cabinet rejection before upload-intent consumption, and successful same-tenant intent consumption.
- Verification: focused tests passed (7 files / 55 tests); full Vitest passed (182 files / 1,307 tests); `pnpm run typecheck`, full `pnpm run lint` (0 errors / 34 existing warnings), `pnpm run build`, targeted ESLint, and `git diff --check` passed. No authenticated browser interaction or hosted Convex authorization test was available. No deployment or production data operation was performed.

# 2026-10-24 — Remove unused code flagged by lint

- Removed unused imports/declarations from the E2E suites, mobile font hook, Analyst history, bootstrap action, Analyst insights, Auth page, and Landing page. The Auth change removes an unused no-op setter; password-step selection remains derived from authenticated state and URL state.
- Full Vitest passed (182 files / 1,307 tests), web and mobile TypeScript checks passed, full lint passed with 0 errors / 24 warnings (down from 34), production build passed, and `git diff --check` passed. No UI behavior or financial policy changed.

# 2026-10-24 — Preflight bulk collection rejection records

- `payments.approveMany` now validates every selected payment's bill/client/currency relationship and safe positive cent amount before writes, including the established auto-rejection path for void or missing bills. Missing-bill rows still reject when their client and amount are valid. Regression coverage in `paymentsFinancial.test.ts` passed (24 tests); no accounting policy changed.

# 2026-10-24 — Guard bill override cent arithmetic

- Bill status reconciliation now validates payment references and checks aggregate additions remain safe integer cents; pending-fit comparisons avoid overflowing intermediate sums. Existing override semantics remain unchanged. `overrideReconcile.test.ts` and `billsIntegrity.test.ts` passed (30 tests).

# 2026-10-24 — Enforce tenant scope for notification reads

- Public notification list, unread count, single acknowledgement, and paginated mark-all now require active-tenant staff context and verify each returned/updated row's tenant as well as recipient. Customer accounts receive no staff task notifications. Focused runtime tests passed (1 file / 5 tests); full Vitest passed (188 files / 1,357 tests), typecheck and production build passed, full ESLint completed with 0 errors / 24 warnings, and `git diff --check` passed. Hosted Convex behavior remains unverified.

# 2026-10-24 — Reject storage IDs already attached to application records

- Upload-intent consumption now checks indexed cabinet, upload, task, task-completion-photo, and expense references before accepting a storage ID, preventing legacy or current attachments from being reused across records or tenants. Task-photo handler fixtures were updated to model these empty-reference lookups.
- The sign-out action is positioned alongside the user identity in the top bar and is absent from left navigation. Focused storage/task-photo tests passed (3 files / 29 tests); full Vitest passed (188 files / 1,370 tests), typecheck and production build passed, full ESLint completed with 0 errors / 24 warnings, and `git diff --check` passed. Ownership proof for a completely unreferenced storage ID and hosted concurrent-claim behavior remain unverified.

# 2026-10-24 — Stop WhatsApp reminders for archived tenants

- WhatsApp dispatch now checks active tenant lifecycle during claim, message resolution, and immediately before provider invocation. Regression coverage verifies archived-tenant denial for queued and already claimed messages.
- Focused `whatsappDispatchClaims.test.ts` passed (8 tests), including archival between payload resolution and provider dispatch; full Vitest passed (188 files / 1,373 tests), typecheck and production build passed, full ESLint completed with 0 errors / 24 warnings, and `git diff --check` passed. Hosted action/OCC timing and the final query-to-HTTP race remain unverified.

# 2026-10-24 — Verify settings secrets stay write-only for every role

- Added role-matrix regression coverage proving settings reads never return AI or WhatsApp secret values/fields to office, field, collector, tenant-admin, or platform-admin users; customer redaction remains covered separately. Updated the authorization matrix and fixed stale workflow wording for WhatsApp archive handling.
- Focused `settingsAuthorization.test.ts` passed (25 tests); full Vitest passed (188 files / 1,378 tests); root typecheck, changed-file lint, and `git diff --check` passed. No provider credentials were used.
# 2026-10-25 — Add internal notes to client and cabinet details

- Added a tenant-scoped `internalNotes` table with bounded cursor queries, backend role and parent ownership checks, add/edit mutations, and actor-attributed audit events that do not include note text. Tenant deletion and platform demo purge registries clean up note rows.
- Added a Notes tab to client and cabinet detail screens with an accessible add/edit panel, loading/empty states, bounded paging, Arabic strings, and per-record author/editor timestamps. Notes do not appear in customer portal queries.
- `internalNotes.test.ts` covers add/edit, blank/oversized rejection, wrong parent/type, cross-tenant access, role matrix and audit body minimization. Focused verification passed (4 files / 20 tests); full Vitest passed (192 files / 1,425 tests), typecheck and production build passed, full ESLint reported 0 errors / 24 warnings, and `git diff --check` passed. UI browser verification remains unavailable. No deployment command or data migration was intentionally run; the codegen CLI output included “Uploading functions to Convex,” so deployment-side effect status is unknown.
- Follow-up review found that deleting an empty cabinet can leave its notes retained but inaccessible from Cabinet Detail. This is recorded in `docs/history/known-issues.md`; no note data or cabinet lifecycle behavior was changed pending a retention decision.
# 2026-10-25 — Add financial concurrency regressions

- Added registered Convex runtime tests for bill-number allocation while generating different clients concurrently, concurrent repeated paid overrides, and concurrent void retries. Tests verify unique bill numbers and counter state, a single office adjustment, one void event, and correct client balances. Existing collection-race coverage remains in `paymentsAggregateScale.test.ts`.
- Focused tests passed (2 files / 9 tests); full Vitest passed (193 files / 1,428 tests), typecheck and production build passed, ESLint completed with 0 errors / 24 warnings, and `git diff --check` passed. This remains `convex-test` evidence; hosted Convex OCC/read-write budgets and production load remain unverified.

# 2026-10-25 — Extend task template authorization runtime coverage

- Added registered-handler regressions for tenant-admin-only template CRUD, customer template denial, tenant-scoped template reads, and rejection of cross-tenant template IDs when creating tasks. Same-tenant admin creation remains covered as an allowed path; no authorization behavior changed.
- Focused suite passed (`tasksAuthorizationRuntime.test.ts`, 1 file / 6 tests); task authorization suites passed (3 files / 46 tests); full Vitest passed (193 files / 1,430 tests); typecheck, targeted ESLint, and `git diff --check` passed. Hosted Convex behavior remains unverified.

# 2026-10-25 — Verify concurrent tenant-admin deletion guard

- Added a registered Convex mutation concurrency test for deleting both tenant admins concurrently. The final mutation rechecks the tenant's admin count transactionally; exactly one delete succeeds and the workspace retains an administrator. No user-deletion logic changed.
- `usersDelete.test.ts` passed (1 file / 11 tests). Hosted Convex OCC and Auth session-invalidation timing remain unverified.

# 2026-10-25 — Verify first platform-admin claim concurrency

- Added a registered Convex runtime test racing two role-less users through `users.bootstrapAdmin`. Exactly one claim succeeds and only one platform administrator is created. No bootstrap policy changed.
- `usersBootstrapBounds.test.ts` passed (1 file / 3 tests); hosted Convex OCC remains unverified.

# 2026-10-25 — Guard archived-client billing and add note deletion/history tab

- Archived clients can no longer receive new collections or have bills settled, overridden, voided, bulk-voided, or deleted. Cable/switch/client waiver mutations reject archived clients in Convex; bill and collection screens and the client, network, and cabinet detail controls reflect the same policy. Bulk void preserves archived-client bills and reports the skipped count; historical records remain readable.
- Client and cabinet internal notes can be deleted by the roles already allowed to edit those notes. Deletes validate both tenant and parent, preserve the parent and timeline, and emit actor-attributed audit events without note contents. Client Detail now presents history in a dedicated tab, and the timeline labels note events.
- Focused tests passed (4 files / 68 tests); full Vitest passed (196 files / 1,447 tests); root typecheck and production build passed; ESLint completed with 0 errors / 24 warnings; `git diff --check` passed. Hosted authorization/concurrency behavior and browser UI behavior remain unverified.
# 2026-10-25 — Disable archived-client waiver actions in the directory

- The Clients grid now disables payment waiver for archived clients and exposes the reason in its title/accessible label. The UI callback also fails closed, as do Client Detail waiver and office settlement callbacks; Convex guards continue to enforce the policy authoritatively.
- Verification: archived-client and note regressions passed (7 files / 92 tests); full Vitest passed (197 files / 1,462 tests), root typecheck and production build passed, changed-file ESLint passed, and full ESLint reported 0 errors / 24 warnings. `git diff --check` passed. Browser verification was not run.
# 2026-10-25 — Audit tenant creation at the workspace transaction

- The protected onboarding mutation now revalidates its platform-admin actor and records `tenant.created` atomically with the tenant row. Later Auth/setup failures therefore leave an actor-attributed trace for the incomplete workspace; credentials and phone values are not copied into the event. No automatic compensation or retry behavior changed.
- Verification: tenant creation and user onboarding authorization suites passed (3 files / 45 tests), full Vitest passed (197 files / 1,463 tests), root typecheck and focused ESLint passed, and `git diff --check` passed. Hosted Auth failure semantics remain unverified.
# 2026-10-25 — Add cabinet and network asset detail tabs

- Cabinet history now appears in its own tab. Switch and TV cable links from cabinet, client, network, and reading tables open standalone detail routes with dedicated History tabs; switch readings remain paginated and the existing switch editor remains available from its detail page.
- Backend switch/cable detail queries enforce network-view authorization and active-tenant ownership and only return related labels from the same tenant. TV cable history remains read-only because there is no supported cable-history clear mutation.
- Verification: the focused network/cabinet suites passed (4 files / 24 tests), and full Vitest passed (197 files / 1,465 tests) after adding the missing Arabic strings surfaced by the first full run. Root typecheck and production build passed; targeted ESLint had zero errors and six existing Fast Refresh warnings across `main.tsx` and `i18n.tsx`; `git diff --check` passed. Browser visual verification has not been performed.

# 2026-10-26 — Responsive navigation and screen polish

- The Overview navigation item now matches only `/app`. Mobile navigation uses the existing role-filtered section groups in a touch-sized drawer. Collections totals keep currency values together, and narrow tables expose a keyboard-focusable, themed scroll region with a mobile hint. Cron run history is contained in a bounded scroll panel. The browser title now matches the Volta product name.
- Playwright navigated all 17 platform-admin menu routes at 1440×1000 and captured screenshots; a 390×844 Collections view was also captured. No runtime or console errors were observed. Typecheck and production build passed; scoped ESLint had zero errors and four existing Fast Refresh warnings. Further route-specific polish remains listed in the QA report.

# 2026-10-26 — Add dual-view cabinet network explorer

- Network Map now opens in Cabinet Focus and offers Full Network using the same tenant-scoped cabinet cursor and shared graph model. Topology pages load automatically while this view is active (with pause/resume) and remain visibly incomplete until exhausted. The endpoint returns only map/graph metadata, excluding tenant and storage references. Focus shows direct recorded parent/child links, supports cabinet search and back navigation, and shares a details panel with the complete graph view. Full Network includes pan, zoom, fit, minimap navigation, search highlighting, and every loaded node/edge, including isolated cabinets and cycles. Existing Cabinet Detail tree remains unchanged.
- Schema review confirmed that cabinets have one optional `parentCabinetId`; there is no grid-source entity, multiple-feed relation, or live active/standby/disconnected state. The UI does not synthesize these relationships or infer current supply from cabinet status. Focused topology tests passed (2 files / 24 tests), root typecheck passed, changed-file ESLint passed without warnings, and `git diff --check` passed. Production build and browser visual verification are pending.

# 2026-10-26 — Align dashboard profile chip with content edge

- AppShell header right group (tenant badge, workspace switcher, notification bell, account avatar chip) was measured with Playwright at signed-in state: the account chip ended at x≈694 of a 1440 viewport because `justify-between` lost its left flex item when the mobile-only logo was `display:none`, collapsing the whole right group to the start.
- The header now uses `ms-auto` on the right group (robust regardless of sibling visibility) and header padding matches `<main>` (`px-4 sm:px-6 lg:px-8`), so the profile chip's right edge aligns with the dashboard content edge. Item order and spacing are unchanged; verified at 1440/1024/768/375/320px by geometry probe. Root typecheck, 1493-unit tests, and scoped ESLint pass (one pre-existing Fast Refresh warning).

# 2026-10-26 — Make the Cabinets page a natural extension of the Overview dashboard

- Shared topbar (AppShell): the workspace (location) selector and notification bell moved to the header's left cluster; the tenant badge and "Demo Tenant Admin" profile chip remain in a far-right group pushed with `ms-auto` (RTL-safe, keep working when the mobile-only logo hides at desktop). Verified signed-in at 1440/1024/768/375/320px: the chip's right edge equals the content edge (1408/992/744/359/304) and no horizontal overflow exists at any width.
- Cabinets page layout now matches Overview exactly: content container `max-w-[1600px]`, `h1` is `text-2xl font-semibold tracking-tight lg:text-[30px] lg:leading-9`, subtitle spacing `mt-0.5`; cabinet icon and "New cabinet" button placement preserved.
- Connections view status badges now use the shared `CABINET_STATUS_STYLE` token instead of duplicated inline color strings, matching the directory table badges.
- Row actions: edit/delete icon buttons are wrapped in Radix `Tooltip` (accessible tooltip + retained `aria-label`), and deletion now requires an `AlertDialog` confirmation that names the cabinet, states the linked-records guard and irreversibility, and disables the confirm button while the mutation is pending. Cancel path verified in the browser; no record was deleted.
- Demo seeding (`demoData:createAll`) was made idempotent: it now computes a bill's remaining due (pending + approved reservations) via a new `billRemainingDueInternal` internal query and only collects that, and skips the portal-customer link when already linked (`customerLinkedInTenantInternal`). This unblocked the previously failing seed run (root causes: full-amount collection re-recorded against partially reserved bills on retry; portal link re-run after a partial attempt), so the demo tenant admin account is now seeded and verified in the browser. No app-level payment or authorization rules were changed.
- Verification: `tsc --noEmit` exit 0; vitest 1508/1508 pass (includes the i18n dictionary call-site coverage test after adding the AR entries for the new keys); scoped ESLint 0 errors (4 pre-existing Fast Refresh warnings); browser probes at 1440/1024/768/375/320px plus Connections tab and tooltip/confirm-dialog interaction screenshots.
## 2026-10-28 — Bounded topology summaries and Network Map bubble explorer

- Replaced the topology tab's box layout with Cabinet Focus and Full Network bubble views, preserving the existing route, other map tabs, selected cabinet context, and tenant-scoped cursor loading. Added metric lenses, distinct cabinet/subtree roll-ups, expandable collapsed branches, search-to-focus, minimap selection, disconnected-cabinet list, drag/pan/zoom, responsive detail panel, and browser-only trip simulation. Cycles remain visible as warnings while the edge that closes a cycle is omitted from roll-ups.
- Added `cabinets.topologyStatsPage`, a network-authorized tenant-scoped cursor query (8 cabinet rows) that returns only aggregate counts. It derives amperage from the stored switch-type capacity and unique linked-customer counts from currently attached switch/cable records; each asset category is bounded at 100 per cabinet, after which that cabinet's metrics are unavailable rather than partial. No live supply state is inferred and no equipment action is performed. Convex dev code was deployed; no production deployment or backfill ran.
- Verification: serialized Vitest with `--testTimeout=15000` passed 207 files / 1,521 tests. The default 5-second full run had one unrelated AI Analyst timeout, while that file passed on its own. Root typecheck and production build passed; full ESLint had 0 errors / 24 existing warnings, scoped ESLint had 0 errors / 3 existing i18n Fast Refresh warnings, focused graph/topology/translation coverage passed 3 files / 19 tests, and `git diff --check` passed. A remote tenant-admin query returned a bounded stats page, and the collector role was denied. Authenticated browser verification remains pending, as do maximum-budget/OCC checks; local fixtures and one hosted page do not establish those limits.

## 2026-10-28 — Network Map force layout and focused canvas

- Replaced the active deterministic layout with a D3 force simulation using charge, link, center, and collision forces. Focus mode now lays out the selected cabinet's connected upstream/downstream subgraph instead of compressing the full tenant graph into the same viewport; unrelated cabinets remain accessible through search and Full Network. Drag uses node pinning only while held, and collapsed branches contract for 300ms before removal. Reduced-motion preference stops the simulation.
- Added full-screen graph and details-panel hide/show controls, curved links, lens-scaled spring/collision spacing, and removed the switch-pin view/query from Network Map. The separate switch and cable management routes are unchanged.
- Fixed the graph viewport to fit the visible node bounds (not the minimum SVG canvas) and to re-fit only on graph settling, panel/full-screen changes, or viewport resize; force ticks no longer continually reset user zoom/pan. Added bounds-fit regression coverage for compact and large graphs.
- Updated graph regression coverage for force behavior and 575 nodes; registered the Convex `cabinetCounts` aggregate in the duplicate-creation test fixture. Added the missing Arabic translation exposed by the full-suite i18n key check. The viewport now fits actual visible node bounds and re-fits on panel/full-screen/viewport changes rather than re-fitting on force ticks. Full Vitest passed (208 files / 1,525 tests), typecheck and production build passed, full ESLint passed (0 errors / 24 warnings), focused ESLint passed (0 errors / 3 existing i18n Fast Refresh warnings), and `git diff --check` passed. Authenticated visual review has not been performed.
- Duplicate-code cause confirmed in source: repeated `demo:create` calls use additive seeding, which previously appended demo rows. Additive seeding now refuses a populated Dora tenant and internal cabinet creation rejects duplicate tenant/code pairs. Existing duplicate rows were preserved; no data cleanup was performed because their references and retention meaning require operator review.

## 2026-10-28 — Fit collapsed network and compact Overview fallbacks

- The Network Map fit bounds now use only displayed graph nodes. Hidden cabinet positions remain cached for smooth expansion but no longer force the collapsed graph to render as a tiny cluster inside a mostly empty canvas. A focused test ensures hidden cached positions do not affect visible bounds.
- Overview unavailable-chart and no-data containers now use compact minimum heights, and page section spacing is tighter. Exact historical metrics still depend on their documented aggregate backfills; this change only removes reserved blank chart space and does not substitute estimates.
- Expense authorization inventory now lists category CRUD handlers explicitly. Registered Convex endpoint tests prove tenant A cannot rename, archive, or delete tenant B's category and that the foreign category remains unchanged.
- Duplicate cabinet codes shown in the provided list represent distinct historical cabinet records, not repeated rendering. The current public and internal cabinet creation paths reject duplicate codes within a tenant; the demo action now refuses to append fixtures to a populated demo tenant. The Playwright profile test also created a new `E2E-<timestamp>` cabinet on every run without deleting it; it now removes its isolated fixture after asserting creation. Existing demo duplicates were not deleted or merged because their linked assets and histories need an operator-led review.
- Verification: focused graph/expense authorization suites passed (3 files / 27 tests); full Vitest passed (208 files / 1,528 tests); root typecheck, scoped ESLint, production build, and `git diff --check` passed. Build retains the existing Zod annotation and empty vendor-chunk warnings. No authenticated browser or live tenant data inspection was run in this batch.
# 2026-10-28 — Demo seeder: cabinet GPS + upstream feed tree; purge made trigger-safe

## Area
`src/convex/cabinets.ts`, `src/convex/demoData.ts`, `src/convex/platform.ts`

## Issue
Demo cabinets carried formulaic, repeating-lattice GPS coordinates and no upstream links
(`parentCabinetId` existed in the schema/Network Map but `createInternal` did not accept it),
so the Network Map feed topology was empty in demo data. Separately, `platform:purgeAllData`
aborted mid-wipe with "Period analytics contain an inconsistent payment/bill relationship":
`purgeChunkInternal` ran through the triggers-wrapped internal mutation, so deleting an equal-size
chunk of bills before their not-yet-deleted payments tripped the cross-table financial-analytics
invariant on the very next chunk.

## Fix
- `cabinets.createInternal` now accepts optional `parentCabinetId`, validating the parent exists
  in the same tenant (mirrors the cycle-checked update path; seeder creates parents first).
- `demoData.createAll` seeds realistic Dora-area GPS coordinates (deterministic jitter around
  per-zone centers ~33.9138°N/35.5081°E) and builds one feed tree per zone: the first electricity
  cabinet is the zone main root, the next 5 + the zone's TV cabinets star off it, deeper cabinets
  chain/branch below (0.7 chain / 0.3 re-branch, deterministic RNG).
- Tenants seeded: only "Dora, Lebanon" (Jounieh spec already commented out); docstring updated.
- Added `demoData:seedSnapshotInternal` (bounded) reporting tenants, GPS coverage, parent
  coverage, root count, and broken parent links for CLI verification.
- `purgeChunkInternal` uses the raw (trigger-free) `internalMutation` to avoid cross-record
  financial validators during chunked deletion. A later regression exposed stale financial
  aggregate rows after full purge; the purge now explicitly removes payment, bill, and expense
  aggregate contributions before deleting each source row. Non-financial count aggregates remain
  namespaced to deleted tenant IDs and are not currently cleared by the global demo reset.

## Verification
`tsc -b` exit 0; ESLint on touched files clean; `vitest run src/convex` 1,398/1,398 passed.
Dev push via `convex dev --env-file .env.local --once` (dev deployment adept-butterfly-775 only).
`platform:purgeAllData {limit:2000}` completed (170 rounds, all leftover flags false; all 33
tables count 0). `demoData:createAll {reset:false}` created Dora (1,000 clients / 45+6 cabinets /
1,000 bills / 12 payments). `seedSnapshotInternal`: cabinets 51, withGps 51, withParent 48,
roots 3, brokenParentLinks 0, tenants ["Dora, Lebanon"].

## Known notes
- `demo:reset:create` and friends still run `convex run` WITHOUT `--env-file`; the CLI resolves the
  dev deployment, but pinning them to `.env.local` would remove that reliance on stored CLI state.
- Component aggregate tables (clientCounts/periodAnalytics/…) retain rows from purged namespaces;
  they are never queried again, but a dedicated aggregate cleanup would be worth adding to the
  purge if ever needed on prod (purge is not wired for prod at all, by design).
## Network graph visual refinement (2026-10-28)

- Centered the force simulation in the measured viewport and reduced the default graph canvas height to improve the balance between graph and page context.
- Removed repeated page rows by document ID only; separate cabinet records with the same code remain intact and gain disambiguating context in labels/details. Existing create handlers reject duplicate cabinet codes; historical records were not modified.
- Lens sizing is bounded square-root scaling for node radius and link width. Added regression coverage for scaling and duplicate-row/code behavior. Browser screenshot verification remains pending.
# 2026-10-28 — Replace Network Map force graph with a flow explorer

- Replaced drifting force-positioned bubbles with a deterministic left-to-right cabinet flow layout so upstream and downstream relationships and branch totals can be scanned directly. Full Network retains collapse/expand, search, zoom, fit, minimap, and the details panel; Cabinet Focus shows the selected cabinet's connected path. Distinct cabinet records remain separate even when codes are duplicated.
- Clarified that the amperage lens and branch labels are sums of configured switch ratings (capacity), not live measured current. No schema, topology policy, tenant scope, or billing behavior changed. Added layout tests for stable depth/order and a 575-cabinet chain.
- Focused graph/topology/pagination/translation tests passed (4 files / 32 tests), typecheck and production build passed, and changed-file ESLint reported zero errors with three existing Fast Refresh warnings in `i18n.tsx`. The authenticated local Network Map accessibility snapshot confirmed the flow direction labels, branch totals, roll-up rows, search and navigation controls. An isolated Playwright screenshot rendered only the auth loading state, so pixel-level screenshot comparison remains pending.

## 2026-10-29 — Full Network viewport review

- Browser review found that the Full Network Fit action reset to 100% without fitting nodes to the visible graph bounds, and fullscreen placed its details panel below the graph at common laptop widths. Fit now centers and scales the currently visible nodes; entering Full Network/fullscreen, expanding or collapsing all branches, and searching request a fit. Fullscreen shows a hideable right-side details panel from tablet widths. Selected-cabinet outgoing edges now use the downstream theme color. The roll-up table uses a fixed responsive layout to keep all three metric columns within the panel.
- Reviewed Cabinet Focus, Full Network, and fullscreen in the authenticated local browser with the 51-cabinet Dora demo dataset. Confirmed graph labels and branch counts, viewport fit behavior, selected details, and fullscreen context. No underlying duplicate cabinet records were removed; separate records remain visible.
- Verification after this batch: typecheck, focused ESLint, 16 graph helper tests, production build, and `git diff --check` (results recorded in the task report). Build emits existing third-party Zod annotation and empty `convex-vendor` chunk warnings.
# 2026-10-29 — Full Network loaded and visible counts

- The Full Network status now distinguishes the full loaded topology from the connected cabinets currently drawn and those hidden in collapsed branches. Auto-fit reruns when topology pagination completes and when summary loading finishes, so the first complete topology does not wait on all separately paged metrics before fitting. Arabic copy was added.
- Local visual verification was blocked by the development route redirecting to sign-in; the user-provided screenshot and source were reviewed. Network graph and topology suites passed (3 files / 27 tests), typecheck and production build passed, scoped ESLint reported 0 errors and 3 pre-existing i18n Fast Refresh warnings, and `git diff --check` passed after document cleanup.

# 2026-10-29 — Record settings zone-staff endpoint coverage

- Added the registered Convex runtime test for zone-staff assignment/query authorization to the authorization matrix and test-coverage log. It verifies restricted roles and tenant-admin overrides cannot cross tenant boundaries, platform-admin explicit tenant selection remains supported, and concurrent duplicate assignment requests leave one row in `convex-test`. No handler policy changed. The focused Settings run passed (2 files / 26 tests), with typecheck, scoped ESLint, and diff check passing. Hosted OCC remains unverified.

## 2026-10-29 — Full Network fit after force settling

- Auto-fit now waits for the visible force simulation to settle before measuring node bounds, and reruns after branch expansion/collapse or viewport resize. The previous fixed short delay could fit the initial cluster before large expansions had spread, leaving the resulting graph poorly framed. Selection-only navigation, manual panning, graph data, and layout forces are unchanged. The local browser redirected to sign-in, so authenticated visual verification remains pending.

## 2026-10-29 — Test the production Full Network force simulation

- Extracted the D3 force configuration used by `NetworkForceGraph` into `src/lib/network-force.ts`, then replaced tests for an unused deterministic tree layout with tests against the production forces. The tests verify link-spring attraction, reduced-motion alpha target, and finite positions for all 575 nodes in a fully expanded chain. The obsolete fixed-layout helper and its tests were removed; no topology or business data changed.
- Focused graph/force tests passed (2 files / 15 tests); full serialized Vitest passed (213 files / 1,539 tests); typecheck, full lint (0 errors / 24 warnings), production build, and `git diff --check` passed. Browser visual verification remains pending because the local demo sign-in was rejected.

## 2026-10-29 — Show every source's first-level feeders in Full Network

- Review found that first entry into Full Network expanded only the selected cabinet's ancestry, despite the documented overview behavior. Initialization now expands each recorded root once and also preserves the selected cabinet's full upstream path; deeper branches remain collapsed. Added a regression test for multiple sources, feeders, a deeper selected node, and an isolated cabinet. No graph data or business rules changed.

## 2026-10-29 — Close Analyst expense-category ID exposure

- Removed `expenseCategories._id` from the model-selectable field allowlist; existing result-label resolution remains unchanged. Narrowed `analyst.runContext` so the AI action receives only settings consumed by the provider workflow, rather than the complete tenant settings document with unrelated messaging credentials. Tests assert category IDs are rejected and unrelated settings secrets are omitted while required AI settings remain available. Confirmed the insights tool already strips opaque insight IDs before model context. Provider retention and prompt-injection reviews remain open.

## 2026-10-29 — Keep AI Analyst financial insights currency-separated

- Pending/approved collector totals, overdue balances, expense month comparisons, category shares, and unpaid expense summaries now aggregate within the stored currency. Existing magnitude thresholds run against each separate currency bucket; no invoice, payment, dashboard, or ledger calculations changed. Added cross-currency regression cases for each affected summary. The historical threshold currency policy remains unspecified.

## 2026-10-30 — Keep collapsed Full Network at a useful scale

- Signed-in browser review showed that collapsing a 51-cabinet network left three aggregate feeder bubbles and auto-fit enlarged them to 195%, making the overview feel detached from its full-network context. Auto-fit now caps zoom at 135% for sparse collapsed views (eight or fewer visible nodes); larger graphs retain the existing fit ceiling, and manual zoom remains available. Expanded/collapsed transitions, graph data, and summaries are unchanged. Browser verification showed the collapsed view at 106% and the expanded graph at 72%; focused graph tests and root typecheck passed. The local fixture contained 51 cabinets, so 575-cabinet browser rendering remains unverified.
## 2026-10-30 — Restore the prior Network Map experience

- Replaced the new Cabinet Focus/Full Network D3 bubble graph with the existing `CabinetTree` hierarchy and kept the Cabinets GPS map. Full Network loads all cursor pages before it reports the hierarchy complete. Selecting a node shows the existing tenant-scoped network details sheet; its scope control switches between the selected cabinet neighborhood and the full hierarchy. The separate Switches map remains omitted as previously requested. Removed graph-only components, helpers, tests, and the D3 force dependencies. No cabinet or connection data was modified.

## 2026-10-31 — Keep the desktop navigation sized to the viewport

- Updated the shared desktop sidebar to use the dynamic viewport height and constrained its scroll region, so the grouped menu fills the screen and scrolls independently on shorter or resizable viewports. Routes, groups, collapse preference, and authorization visibility are unchanged. Added a source-level layout regression check.

## 2026-10-31 — Search cabinet codes without the type prefix

- Kept the existing indexed prefix lookup for hyphenated cabinet codes and added tenant/kind/status-filtered code-token search for bare queries such as `002`. Added a Convex full-text index on cabinet code; existing records are not rewritten. The new index must finish backfilling on deployment before bare-token search can run there. Focused directory tests, typecheck, ESLint, and diff validation passed. The local `convex-test` matcher splits search text only on whitespace, so the runtime fixture uses `EL 002`; hosted Convex's documented tokenizer splits punctuation such as the hyphen in `EL-002`. No deployment was performed.

## 2026-10-31 — Search client and network asset codes by suffix

- Client, TV cable, and switch directory search now supports a bare code token through tenant-filtered Convex full-text indexes, while preserving full-code prefix lookups, existing client phone search, and asset status/type/billing filters. Cabinets Connections now allows each zone section to collapse independently and provides expand/collapse all controls when multiple zones exist. Registered-handler tests cover suffix lookup and tenant/filter scoping. The indexes must backfill on the target Convex deployment before suffix search works there; no deployment was performed.

## 2026-10-31 — Verify bulk payment approval denials at Convex runtime

- Added registered public-handler coverage proving anonymous, office-operator, and collector callers cannot invoke `payments.approveMany` or the deprecated `payments.approveAll`; denied calls leave payment, bill, client balance, and audit records unchanged. The existing server authorization and financial behavior did not need modification. Focused payment suites passed (3 files / 42 tests), the canonical full suite passed (215 files / 1,554 tests), root typecheck and production build passed, full ESLint had 0 errors and 24 warnings, and `git diff --check` passed. Hosted Convex OCC and transaction-limit verification remain open.

## 2026-10-31 — Add expense category and attachment authorization runtime checks

- Registered Convex tests now prove office operators cannot mutate expense category configuration, and that expense creation rejects an upload intent owned by another tenant or user without consuming either intent or creating an expense/event. Source authorization and category behavior did not change. Focused expense suite passed (6 files / 45 tests), root typecheck passed, and diff validation passed. Hosted upload integration/storage and Convex OCC remain unverified.

## 2026-10-31 — Reject malformed legacy aggregate consumption in bill math

- `computeBillLines` now accepts aggregate consumption only as non-negative safe-integer kWh, aligning its legacy input path with readings validation and preventing malformed quantities from producing charges. Tariff selection, rounding, and persisted bill behavior are unchanged. Focused billing tests passed (4 files / 71 tests), root typecheck, targeted ESLint, and diff validation passed; hosted Convex and production records were not tested.

## 2026-10-31 — Keep outage actions with cabinet details

- The upper impact panel remains focused on potential or simulated amperage, customer, cabinet, and switch totals; its description changes when simulation is active. The selected-cabinet action row keeps “Open details” adjacent to “Simulate off”/“Restore cabinet,” with “Clear simulations” after those actions. A local authenticated screenshot was unavailable because the app redirected to sign-in.

## 2026-10-31 — Remove the WhatsApp reminder recipient cap

- Replaced the synchronous capped bulk mutation with tenant-scoped durable runs that page recipients in batches of 10, deduplicate name/family search results, audit per-recipient outcomes, and expose reactive progress. The dialog now states the full audience will be processed and uses a wider responsive layout; large filtered previews remain explicitly lower bounds until the run gives the exact count. No messages were sent during implementation or tests. Focused WhatsApp tests passed (4 files / 37 tests), typecheck passed, and hosted Convex/provider behavior still requires sandbox verification.

## 2026-10-31 — Repair Expenses filter/table JSX structure

- Closed the responsive filter/action row before the expenses table, preserving the surrounding table card. Full lint now passes with 0 errors / 24 warnings; full Vitest passes (215 files / 1,562 tests), and typecheck/build pass.


