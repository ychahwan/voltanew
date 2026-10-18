# Audit findings

## P1 — Bill number counter could restart below legacy numbers (fixed in code)

- Evidence: `allocateBillNumber` inserted counter value `1` when the counter row was absent, without checking existing numbered bills. A tenant with pre-counter numbered bills could issue a duplicate government bill number.
- Fix: allocation reads the tenant's highest number via `by_tenant_number` in descending order, advances from the maximum of it and the counter, and rejects unsafe sequence values. Tests cover missing/lagging counters and foreign-tenant rows. Convex index ordering was checked against official documentation; concurrent transaction/OCC behavior remains to be verified in a disposable runtime. Existing duplicate numbers, if any, require a read-only audit and explicit correction policy.

## P1 — Numbering backfill could reuse reserved numbers (fixed in code)

- Evidence: public and internal `assignMissingNumbers` started at the maximum number still present on bills, ignoring a higher `counters` value. If a numbered bill had been removed, the backfill could reuse a previously allocated number. It also did not reject duplicate or unsafe legacy numbers before assigning more.
- Fix: both paths start at the maximum of current bill numbers and the tenant counter, validate existing uniqueness and safe integer bounds before writes, and retain chronological ordering of missing bills. Tests cover public/internal paths, denied office role, tenant scope and duplicate-history rejection. These handler tests do not prove Convex runtime concurrency; the bounded large-history policy is described below.

## P1 — Large historical numbering could exceed a single mutation's limits (bounded; scalable backfill pending)

- Evidence: the numbering status query and public/internal backfills collected every tenant bill. Backfill also potentially patched every missing number and due date in one transaction.
- Fix: the status query reads at most 501 bills, uses the `by_tenant_number` index for missing-number and maximum-number lookups, and does not present sampled counts as exact totals. It also detects invalid/duplicate legacy numbers or unsafe counters in bounded histories and does not advertise an invalid next number. Both backfill entry points reject histories above 500 bills before writing; the Bills screen explains that review is needed. This is a fail-closed safety bound, not a large-tenant backfill solution. A resumable, chronology-preserving protocol needs explicit policy and Convex-runtime testing before large histories are numbered. No historical bill was changed by this code edit.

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

## P2 — Admin account forms allowed repeated external actions (fixed in UI; server idempotency open)

- Evidence: Users create/reset and Tenants create buttons stayed active while their Convex actions were pending. Rapid clicks could start overlapping auth/tenant work, especially problematic because tenant creation spans separate operations.
- Fix: synchronous in-flight guards disable repeats and keep dialogs open until completion; paired fields stack on mobile. Server-side idempotency and partial-failure compensation still need a separate integration design and test.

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
- Fix: the authenticated public mutation now requires a maximum 200-client batch, deduplicates IDs, and calls the existing indexed per-client generator, which verifies tenant ownership and active/billable state. The Bills page sends sequential batches and reports partial progress; retries skip existing non-void bills.
- Tests: `billGenerationIdempotency.test.ts` verifies retry does not create another bill or increment the balance again, and an oversized batch fails before writes.
- Remaining: local handler doubles do not prove Convex OCC under concurrent generation or quantify worst-case high-asset clients. A future long-running scheduled bill workflow would need a persisted, idempotent job design; current generation is operator-triggered only.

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
- The dialog's single-recipient template preview now also reads the scoped canonical balance query, showing loading/unavailable rather than the cached list field. The preview is illustrative for one recipient; each dispatched message continues to recalculate independently at send time.
- AI Analyst overview outstanding totals now use the canonical bill/payment calculation over its already-collected tenant dataset; it no longer sums cached client amounts. Its month-payment join now uses a bill-ID map rather than a repeated linear search.
- Customer Overview now reads the canonical balance through a tenant/ownership-scoped query; invalid or over-limit source history is shown unavailable rather than falling back to the cache.
- Remaining work: an authorized operator must review production previews and approve any corrections. Staff client lists and bill-generation cache increments still need a safe strategy; large histories need a separately reviewed aggregate path. No production record or message was changed in this implementation.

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

## P2 — Public history queries accepted unbounded caller limits and asset fan-out (fixed in code; Convex runtime verification pending)

- Evidence: `events.recent`, `settingsChanges`, and `forEntity` passed client-provided numeric limits directly to `.take()`. Entity history also performed unbounded asset collection and per-asset event lookups for cabinet/client timelines.
- Risk: large limits or high asset counts could exhaust query runtime/read budgets or make reactive detail views unreliable.
- Fix: all three query limits are clamped to 1–500. Client asset events now use an additive `(clientId, entity)` index; cabinet expansion is capped at 200 related assets and 5,000 event rows and fails explicitly rather than returning a misleading partial timeline. Client history clearing reuses the compound index and retains source asset events. `removeMany` and `removeAll` now reject oversized batches before writes (500 IDs and 5,000 matched events, respectively).
- Tests: `eventsLimits.test.ts` covers query upper limits, foreign resource rejection before event scans, cabinet asset-count overflow, oversized deletion denial, and non-admin deletion denial; `clientsHistory.test.ts` checks timeline results before and after clear. A Convex deployment has not verified index rollout, runtime bounds, or large-cabinet behavior.

## P2 — Cron log status, pruning, and cleanup could scan unbounded history (fixed in code; Convex runtime verification pending)

- Evidence: `jobLogs.jobStatus`, `pruneOld`, and `clearJobLogs` used `.collect()` on growable telemetry indexes. A sufficiently large backlog could make the retention worker fail before it removed any rows, preventing recovery; admin purge/clear could also exceed transaction read limits despite a 4,000-row delete budget.
- Fix: status reads only the retained recent window; pruning processes at most 2,001 oldest rows per tick; cleanup uses a new `(tenantId, job)` index and reads at most `budget + 1` to return explicit `hasMore`. Clear/purge mutations expose their progress and the UI drains at most 20 requests per interaction with partial-progress feedback. `clearJob` now validates registered IDs.
- Tests: `jobLogsBounds.test.ts` covers 4,000-row cleanup chunks, preservation of foreign tenant/other job rows, prune progress, and status read caps; `job-status.test.ts` covers the UI batch ceiling. Existing `security-access.test.ts` covers tenant/platform role scopes.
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
- Tests: `settingsAuthorization.test.ts` asserts private prompt/model/catalog and credential-presence data are not returned.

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
- Remaining: the AI Analyst still collects full tenant datasets for its bounded in-memory tool loop; query-history performance and provider behavior need separate runtime testing. No production data was accessed.

## P1 — Overview billed-period summary combined currencies (fixed in code)

- Evidence: `bills.totalsByPeriod` reduced all non-void bill totals to one scalar, and `Overview.tsx` formatted that scalar using the tenant's current default currency. Bill rows preserve their historical currency, so USD and LBP values could be represented as one false amount.
- Risk: the billed and paid KPI cards could misstate financial totals for tenants with historical mixed-currency records.
- Fix: period totals are now grouped by bill currency and the Overview renders each currency separately. The query reads at most 8,001 period bills and returns an explicit unavailable state above 8,000 rather than a partial sum or an unbounded query. Invalid/overflowing amounts fail closed.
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
- Fix: overdue bill candidates now use the tenant/status/due-date index, avoiding reads of non-overdue bills. Payment history is fetched only through the bill/status index for those candidates, avoiding unrelated tenant payment history. Exact summaries remain bounded at 500 overdue bills per status and 3,000 linked approved/pending payments; overflow still returns unavailable rather than partial receivables. Overview consumes the generated response type and renders buckets separately per currency; Bills shows the unavailable state.
- Tests: bill handler tests cover currency-separated remaining due, fail-closed caps on actual overdue bills/linked payments, and a large unrelated tenant payment history that must not suppress a small overdue result. TypeScript verifies the frontend/backend response contract.
- Follow-up: the legacy `bills.overdueSummary` endpoint shares the same indexed currency-aware implementation. No in-repository frontend consumer was found; external consumers should migrate from the old cross-currency scalar `amount` to `currencies`. The indexed per-overdue-bill payment fan-out and live Convex runtime budgets still need production-like load verification. No browser/E2E or disposable Convex runtime was run.

## P2 — Bill-period directory enumerated the full tenant ledger (fixed with explicit cap)

- Evidence: `bills.listPeriods` collected all tenant bills to build month counts for web Bills and mobile Collections period selectors.
- Risk: lifetime bill history could exceed query read/return limits and break both period pickers.
- Fix: the query reads at most 8,001 documents and returns either complete exact period counts or an explicit unavailable state; it never emits partial counts. Web directs operators to enter a month/year; mobile falls back to month-by-month browsing.
- Tests: `billPeriods.test.ts` covers exact tenant counts/order, customer behavior, and no-partial-results overflow.
- Remaining: large tenants cannot get historical exact period counts from the capped directory; a durable period rollup/backfill is a separate schema and operations decision.

## P1 — Overview bill analytics scanned unbounded history and mixed currencies (fixed with fail-closed bounds)

- Evidence: `bills.analytics` collected every bill in each of six periods and every approved tenant payment. It summed bill/payment minor units across all currencies, while Overview formatted the result using the tenant's current default currency.
- Risk: larger histories could exceed Convex transaction limits and take down the Overview query; mixed historical currencies could produce plausible but financially false trend and payment-method totals.
- Fix: each period now reads at most 251 bills and the tenant payment scan at most 1,501 approved rows, returning an explicit unavailable reason above those bounds. The query refuses to aggregate if the source window contains multiple currencies, validates relevant payment links and integer-cent totals, and reports malformed or overpaid source history as unavailable. Overview consumes the inferred query result and presents an explanatory empty state instead of fabricated totals.
- Tests: `billsAnalytics.test.ts` covers exact single-currency calculations, mixed-currency refusal, both read caps, and inconsistent payment associations. These handler tests do not simulate Convex OCC or the production query runtime.

## P2 — Overview expense chart collected the complete tenant ledger (fixed with explicit bounds)

- Evidence: `bills.expensesByCategory` collected every tenant expense, then looked up each distinct USD category individually. Overview also asserted a bare array response instead of consuming an inferred result contract.
- Risk: lifetime expense history could exceed Convex read/byte limits; unsafe cents or a legacy cross-tenant category association could produce misleading chart totals.
- Fix: the query reads at most 1,500 tenant expenses, validates USD amounts and the tenant ownership of every referenced chart category, checks aggregate safe-integer bounds, and returns unavailable rather than partial output. Overview now uses inferred types and distinguishes unavailable from no expenses.
- Tests: `expensesAnalytics.test.ts` covers tenant/currency filtering, exact aggregation, history overflow, invalid amounts, foreign category references, and customer behavior.

## P2 — Overview aggregate counts collected all tenant clients and cabinets (fixed with explicit cap)

- Evidence: `overview.summary` collected every client and cabinet document to calculate three small staff dashboard counts.
- Risk: growing tenant tables could exhaust query read/byte limits and prevent the Overview summary from loading.
- Fix: both indexed tenant reads are capped at 1,000 documents; if either exceeds the bound, the query returns an explicit unavailable union instead of sampled counts. Overview renders “Unavailable” rather than treating overflow as zero. Existing role and tenant scoping are unchanged.
- Tests: `overviewAuthorization.test.ts` covers aggregate-only authorized output, customer response, and overflow for either table.

## P1 — Office settlement read unbounded client/payment history (fixed with atomic refusal caps)

- Evidence: `bills.settlePrevious` collected every bill for the client and then collected payment history for each prior bill before generating settlement payments and refreshing the cached balance.
- Risk: a long-lived client could exceed Convex's read limits or create an oversized single transaction; there was no explicit preflight cap for the settlement scan.
- Fix: the handler now caps client history at 1,000 bills and shares the existing 8,000-document client-balance budget across bill discovery, per-bill payment validation, and canonical balance refresh. It refuses oversized history before settlement writes; no partial batch semantics or financial policy changed.
- Tests: `billsSettlement.test.ts` covers bill-history and payment-history overflow with no settlement entries or events created, plus existing future-pending and malformed-history cases. The local handler double does not prove transaction rollback/OCC.

## P1 — Collection review loaded and enriched an unbounded tenant history (partially fixed)

- Evidence: `payments.listWithBill` collected every tenant payment and joined bills, collectors, and per-client network assets before returning the complete result to the web Collections and mobile Approvals screens.
- Risk: read cost and response size grew with the tenant's lifetime payment history; a tenant beyond Convex's per-function limits could lose the entire review screen, and the frontends needed all rows in memory to offer bulk actions.
- Fix: added `payments.listWithBillPage`, tenant/status/time and client/tenant/time indexes, a hard 100-row backend page cap, and a shared enrichment helper limited to the returned page. Web and mobile review screens now cursor-paginate and explicitly label bulk actions as loaded-page actions while more rows remain. The mobile dashboard now uses `payments.dashboardActivity`, which performs indexed selected-period aggregation with a 1,000-row cap and returns an explicit overflow state instead of partial totals. Tests cover tenant scoping, status/index use, cursor progression, caller page-size capping, customer rejected-row exclusion, role denial, dashboard amount aggregation, overflow, and safe-integer checks.
- Follow-up: `totalsByCurrency` now reads at most 8,001 pending and 8,001 approved rows, returning no partial aggregate when either status exceeds 8,000; web and mobile identify that state explicitly. Exact totals for larger tenants still require a durable rollup/backfill/repair design. Other overview/analytics queries may have independent unbounded scans; no truncation or stored-balance approximation was introduced.

## P1 — Collector bill worklist exposed to non-collecting staff and performed unbounded scans (fixed with permission parity and fail-closed limits)

- Evidence: `bills.listCollect` and `bills.collectScope` rejected customer accounts but otherwise allowed all recognized staff roles. In contrast, collection recording and review APIs use `canCollect`, which is restricted to collectors and tenant/platform admins. The worklist also collected all period open/partial bills, user zone assignments, tenant cables/switches/cabinets needed for zone matching, and every payment linked to each visible bill.
- Risk: office/field roles could read client contact and receivable metadata outside their intended collection role; large tenant tables could exhaust read budgets or return excessive payment data.
- Fix: both endpoints now enforce `canCollect`; the assignment scan is capped at 100, each topology table at 2,000, each status bill scan at 1,000, and each page's payment enrichment at 3,500 shared rows. Visible bill-client links are verified against tenant scope. Overflow or corrupt links return an explicit unavailable result and no partial page/totals. Mobile Collections shows the unavailable state instead of an empty worklist.
- Tests: `billsCollectScoping.test.ts` covers office/field denial, tenant/zone behavior, each safe cap, partial-page suppression, scope-query overflow, and cross-tenant client-link rejection. After this batch, the full local suite passed (102 files/859 tests), both web and mobile TypeScript checks passed, production build passed, lint had 0 errors/151 warnings, and diff whitespace validation passed.
- Remaining: the bounded worklist still recomputes and sorts its selected period up to 2,000 bills for each page; replace this with indexed streaming/continuation design if real tenant volume approaches the cap. Live Convex read-limit/concurrency behavior and device UX remain unverified.
