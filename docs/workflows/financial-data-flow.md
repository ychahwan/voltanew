# Financial data flow and lifecycle

## Canonical data

| Concept | Authoritative stored values | Derived value / consumer |
|---|---|---|
| Service consumption | `readings.currValue`, `prevValue`, `kwh`; associated `switchId/clientId/tenantId/year/month` | `kwh` is the difference between consecutive chronological meter values. `readings.ts` now recalculates downstream deltas on edits/inserts. |
| Tariff | Current tenant settings and service-level pricing fields in `settings`, `tvCables`, and `switches` | `buildBillDraftLines` resolves supported official/fixed/percent modes. |
| Issued/generated bill | `bills.lines`, `total`, `currency`, `year/month`, `status` | Stored lines are a generated snapshot; subsequent settings changes do not recalculate an existing bill. No historical tariff migration was made. |
| Payment | `payments.amount` (integer minor units), currency, bill/client/tenant IDs, status, method, timestamps | Only `approved` amounts reduce due; `pending` amounts reserve collection capacity; rejected amounts do neither. No external payment processor/webhook was found. |
| Client balance | `clients.balanceDue` denormalized cache | Recomputed as sum of non-void bill totals less approved payments, floored at zero per bill. The payment approval paths now use this canonical recomputation. |
| Audit | `events` rows | Bill/payment/AI approval events are written in the same database mutation for reviewed paths. Admin event deletion exists; retention policy remains unresolved. |

## Confirmed sequence

`client + active service assets + period reading + current tenant tariff settings` → bill lines/total → pending collection (cash/transfer) → admin approval/rejection → bill state and client balance → event history.

TV line prices, fixed switch price, per-service overrides, consumption rates, fixed infrastructure cost, and optional VAT are composed by `src/lib/bill-draft.ts` and `src/lib/bill-math.ts`. The amount representation is integer minor currency units, with VAT rounded using `Math.round`. This audit preserved those rules.

## Issues addressed this phase

- An approved partial collection previously left the bill status at `open` and left `clients.balanceDue` at the full bill amount until final settlement. Single, bulk, and internal approval paths now set `partial`/`paid` from approved totals and recalculate the client balance from canonical bills/payments.
- Approval paths now reject inconsistent payment↔bill↔client tenant/client/currency references and reject over-collection.
- Office settlement now refuses bills with pending collections so an already-reserved collector submission cannot coexist with an independent office settlement.
- Meter entry/correction now recalculates later deltas, preventing stale downstream consumption after out-of-order entry or historical correction.

## Business-policy questions (not changed)

- Whether approved overpayments should create a client credit rather than be rejected/floored at zero.
- Whether cash office settlement should automatically reject pending submissions instead of requiring the operator to resolve them first.
- Whether a corrected reading should cause draft/open bills to be updated automatically. Current generated bill line snapshots are preserved; existing UI provides explicit void/regenerate workflows.
- Meter rollover/replacement and whether decimal meter values are valid. The worksheet/import contract currently requires whole-number manual readings while OCR may produce two decimal places.
- Reversal/refund lifecycle and audit retention. No payment gateway integration or refund flow was identified.
