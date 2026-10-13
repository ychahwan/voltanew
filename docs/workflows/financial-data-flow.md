# Financial data flow and lifecycle

## Canonical data

| Concept | Authoritative stored values | Derived value / consumer |
|---|---|---|
| Service consumption | `readings.currValue`, `prevValue`, `kwh`; associated `switchId/clientId/tenantId/year/month` | `kwh` is the difference between consecutive chronological meter values. `readings.ts` now recalculates downstream deltas on edits/inserts. |
| Tariff | Current tenant settings and service-level pricing fields in `settings`, `tvCables`, and `switches` | `buildBillDraftLines` resolves supported official/fixed/percent modes. |
| Issued/generated bill | `bills.lines`, `total`, `currency`, `year/month`, `status` | Stored lines are a generated snapshot; subsequent settings changes do not recalculate an existing bill. No historical tariff migration was made. |
| Payment | `payments.amount` (integer minor units), currency, bill/client/tenant IDs, status, method, timestamps | Only `approved` amounts reduce due; `pending` amounts reserve collection capacity; rejected amounts do neither. No external payment processor/webhook was found. |
| Client balance | `clients.balanceDue` denormalized cache | Recomputed as sum of non-void bill totals less approved payments, floored at zero per bill. Payment approval paths use this calculation. `clientBalance.previewReconciliation` provides a read-only, paginated comparison for legacy cache values; `applyReconciliation` updates one reviewed client only when both the cached and authoritative values still match the preview, then audits the change. |
| Client directory balance | Indexed bill/payment history for the current visible page | `clients.balancesForPage` computes canonical per-client balances with one shared 8,000-document read budget for up to 100 page IDs. Invalid, over-budget, missing, or foreign-tenant histories return `null` (“balance unavailable”), never the cache. `clients.list` no longer exposes `clients.balanceDue`; directory balance sorting and the cache-backed “Due > 0” filter were removed because they could return incorrect financial results. |
| Mobile client search balance | Indexed per-client bill/payment history for up to eight matching clients | `clients.quickSearch` computes each visible balance with the canonical formula and a shared 8,000-document read budget. Invalid or over-budget history returns `null` (“balance unavailable”), never the legacy cache. |
| WhatsApp reminder balance | Non-void bills plus approved payments for the tenant-owned client | The single displayed template-preview recipient reads the scoped `clients.balance` query; queued `{{balance}}` is independently rendered at dispatch using the same canonical formula and 8,000-document history limit. Loading/unavailable preview states never fall back to the client cache. Unsafe or oversized dispatch history fails closed without a provider call; the log retains a non-financial placeholder. |
| Audit | `events` rows | Bill/payment/AI approval events are written in the same database mutation for reviewed paths. Admin event deletion exists; retention policy remains unresolved. |

## Confirmed sequence

`client + active service assets + period reading + current tenant tariff settings` → bill lines/total → pending collection (cash/transfer) → admin approval/rejection → bill state and client balance → event history.

TV line prices, fixed switch price, per-service overrides, consumption rates, fixed infrastructure cost, and optional VAT are composed by `src/lib/bill-draft.ts` and `src/lib/bill-math.ts`. The amount representation is integer minor currency units, with VAT rounded using `Math.round`. This audit preserved those rules.

## Issues addressed this phase

- An approved partial collection previously left the bill status at `open` and left `clients.balanceDue` at the full bill amount until final settlement. Single, bulk, and internal approval paths now set `partial`/`paid` from approved totals and recalculate the client balance from canonical bills/payments.
- Approval paths now reject inconsistent payment↔bill↔client tenant/client/currency references and reject over-collection.
- Payment recording derives tenant, client, bill, and currency from the validated bill rather than client-supplied associations; handler regressions cover role/tenant denial, safe positive minor units, pending reservation limits, and recent duplicate submissions.
- Bill payment-history reads used by recording and approval totals use indexed bounded reads. Approval additionally shares an 8,000-document budget across all bill histories and affected-client balance histories, preventing individually bounded reads from exceeding the aggregate budget; unsafe source cents fail closed.
- Office settlement now refuses bills with pending collections so an already-reserved collector submission cannot coexist with an independent office settlement.
- The pending-collection guard applies only to bills through the selected settlement period; future bills are excluded before their payment history is inspected.
- Meter entry/correction now recalculates later deltas, preventing stale downstream consumption after out-of-order entry or historical correction.
- Tenant/platform admins can review cached balance discrepancies from Settings. Each page and confirmation covers one client; the server recomputes source amounts and rejects stale previews. The mutation does not run automatically, and no production reconciliation has been performed.
- Balance history reads are bounded to 8,000 bill/payment rows per client. A client beyond that limit fails closed and needs a separately reviewed aggregate process; it must not be partially reconciled.
- WhatsApp reminder amounts are resolved from canonical bill/payment history immediately before dispatch and the rendered body is retained in the message log. A balance that cannot be verified is never sent from the denormalized cache.
- AI Analyst's outstanding KPI now derives from its already tenant-scoped bill/payment dataset using the same canonical per-bill floor and approved-payment rules; it does not use `clients.balanceDue`.
- Customer Overview reads the authenticated client's canonical balance via a bounded query; it shows an unavailable state on invalid or oversized source history rather than returning a stale cache.
- Mobile collector search now shows canonical balances from non-void bills and approved payments; invalid or oversized source history is labeled unavailable instead of displaying stale cached cents.
- Staff Clients now requests canonical balances only for the visible table page, bounded to 100 client IDs and a shared 8,000-document history budget. The general client list omits the denormalized cache, so identity/picker consumers cannot accidentally display it. An unverifiable page balance displays “Balance unavailable”; the former “Due > 0” client-side filter and cached-balance sorting are removed rather than returning stale results.
- Web bill generation now sends at most 200 client IDs per public mutation. The server rechecks each client's tenant and active/billable state, and keeps the existing per-client-period skip behavior. The UI runs batches sequentially; if a later batch fails it reports completed counts, and retrying skips already-created non-void bills. No scheduled bill-generation job exists in the repository; only AI uploads are cron-processed.

## Business-policy questions (not changed)

- Whether approved overpayments should create a client credit rather than be rejected/floored at zero.
- Whether cash office settlement should automatically reject pending submissions instead of requiring the operator to resolve them first.
- Whether a corrected reading should cause draft/open bills to be updated automatically. Current generated bill line snapshots are preserved; existing UI provides explicit void/regenerate workflows.
- Meter rollover/replacement and whether decimal meter values are valid. The worksheet/import contract currently requires whole-number manual readings while OCR may produce two decimal places.
- Reversal/refund lifecycle and audit retention. No payment gateway integration or refund flow was identified.
