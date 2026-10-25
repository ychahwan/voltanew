# Convex aggregate backfills: operator guide

## Why these backfills exist

Several Volta screens need exact counts or totals over histories that can grow to hundreds of thousands of clients and millions of bills/payments. Re-reading every source row for every reactive page request is expensive and eventually exceeds Convex query limits.

Volta uses tenant-namespaced Aggregate components for these exact summaries. Normal application mutations maintain aggregate contributions transactionally through the existing trigger-wrapped mutation builders. A backfill seeds contributions for records that existed before the aggregate was introduced. Readiness gates keep the application on its bounded exact-history fallback until the required backfill and validation migrations report success; if the fallback cannot prove an exact result, the UI reports unavailable rather than showing a partial number.

These are data-indexing/aggregate migrations, not tariff changes or bill/payment rewrites. They are not scheduled automatically. Operators start them for a specific deployment after the compatible component, schema/index, and trigger code has been deployed there.

## Where they are implemented

- Aggregate components are mounted in `src/convex/convex.config.ts`.
- Resumable backfills and validators are declared in `src/convex/overviewRollups.ts`.
- Shared readiness gates are in `src/convex/rollupStatus.ts`.
- Aggregate contribution/read helpers and source triggers are in `src/convex/overviewAggregates.ts` and `src/convex/financialAggregates.ts`.
- `overviewRollups.run` is the generic migration runner created by `migrations.runner()`.
- The installed `@convex-dev/migrations` runner processes bounded batches and retains progress. Re-running the same migration resumes an interrupted run or is a no-op after completion.

## When to run them

Run a backfill in a disposable/staging deployment after deploying the code that defines the migration, component configuration, required indexes, and ongoing write triggers. Run only the migrations needed by the exact metrics enabled in that deployment. Run newly introduced backfills once per target deployment; do not rerun completed migrations on every application release unless the migration code or contribution contract has intentionally changed.

Before enabling an exact metric, confirm every required migration is `success` and `isDone: true`, then reconcile its output against canonical source records. Monitor failures and resume the same migration after correcting the underlying source issue. A validation migration that fails is a signal to investigate inconsistent source records; do not bypass it or mark it complete manually.

Do not run these commands against production without an approved, staged rollout plan, an identified operator, monitoring, a reconciliation plan, and explicit production approval. No production backfill is authorized by this guide.

## How to start and inspect a migration

The CLI runs against the selected Convex deployment. Specify the deployment explicitly, double-check it before running, and deploy the matching application/component code first. For the development deployment:

```sh
pnpm exec convex run --deployment dev overviewRollups:run '{"fn":"overviewRollups:backfillClients"}'
```

Use the migration's fully qualified function name in `fn`. Examples include `overviewRollups:backfillCabinets` and `overviewRollups:validatePeriodPaymentTotals`.

Inspect one migration's live status through the installed Migrations component:

```sh
pnpm exec convex run --deployment dev --component migrations lib:getStatus '{"names":["overviewRollups:backfillClients"]}' --watch
```

The status contains the migration name, state, processed count, cursor, and `isDone`. It is complete only when its state is `success` and `isDone` is `true`. `--watch` is for this status query; do not add it to the mutation command. To list recent migration states, use `{"limit":100}` instead of `{"names":[...]}`.

For an interrupted or failed run, inspect the migration's error and source data, repair the underlying issue through the reviewed maintenance path, then run the same `overviewRollups:run` command again. The library uses its saved progress. Do not reset migration component state to force a rerun.

## Backfill catalog and prerequisites

| Migration(s) | What is indexed | Readiness consumer / dependency |
|---|---|---|
| `backfillClients`, `backfillCabinets` | Client and cabinet status counts | `overview.summary`; both must be complete. |
| `backfillTvCables`, `backfillSwitches` | Tenant network asset status counts | `network.directoryCounts`; both must be complete. |
| `backfillReadingPeriodCounts` | Reading counts by tenant and billing period | Readings directory count. |
| `backfillPayments` | Tenant payment totals by currency/status | Collections all-time totals. |
| `backfillBillPeriodDirectory` | Bill counts by period and status, including void bills | Bills period picker/directory. Independent of the financial analytics sequence. |
| `backfillExpenseAnalytics` | Expense sums/counts by date, currency, and category | Overview expense analytics and mobile rolling expense summary. |
| `backfillExpenseDirectoryCounts` | Expense directory counts by date/month/status/currency | Exact Expenses directory counts. |
| `backfillPeriodBills`, `backfillPeriodPayments` | Bill and approved-payment facts by tenant/invoice period/currency/status | Run both before `validatePeriodPaymentTotals`; required by period analytics and overdue rollups. |
| `validatePeriodPaymentTotals` | Verifies bill/payment associations and that approved payments do not exceed each bill | Required before period analytics become authoritative and before `backfillOverdueBills`. Investigate failures; do not skip. |
| `backfillClientBalanceBills`, `backfillClientBalancePayments` | Client/currency bill and approved-payment contributions | Run after period bill/payment backfills. `validateClientBalanceTotals` additionally requires successful period validation and both client contribution backfills. |
| `validateClientBalanceTotals` | Rechecks per-bill non-overpayment and source relationships | Final gate for canonical client balance rollups and large-history balance reconciliation. |
| `backfillOverdueBills` | Remaining due contributions keyed by due date/currency | Run only after period bill/payment backfills and `validatePeriodPaymentTotals` succeed. |

### Recommended dependency order

1. Run the independent count/summary migrations required by the feature: clients, cabinets, cables, switches, readings, payment totals, bill-period directory, expense analytics, and expense directory counts.
2. For period analytics, run `backfillPeriodBills`, then `backfillPeriodPayments`, then `validatePeriodPaymentTotals`.
3. For client balance rollups, after step 2, run `backfillClientBalanceBills` and `backfillClientBalancePayments`, then `validateClientBalanceTotals`.
4. For overdue ageing, after step 2 succeeds, run `backfillOverdueBills`.
5. Check every readiness prerequisite and reconcile representative counts and sums against source rows before relying on exact displays.

Each migration is selected explicitly, for example:

```sh
pnpm exec convex run --deployment dev overviewRollups:run '{"fn":"overviewRollups:backfillPeriodBills"}'
pnpm exec convex run --deployment dev overviewRollups:run '{"fn":"overviewRollups:backfillPeriodPayments"}'
pnpm exec convex run --deployment dev overviewRollups:run '{"fn":"overviewRollups:validatePeriodPaymentTotals"}'
```

Repeat the pattern for the remaining names in the catalog. Start a dependent migration only after its prerequisites show `success` and `isDone: true`.

## How the application uses readiness

`src/convex/rollupStatus.ts` is the authoritative dependency list. Query handlers check it and either use the aggregate or retain the documented bounded source-history path. Do not edit a readiness list to hide an incomplete backfill. If a dashboard shows an “aggregate backfill required” message, identify the relevant metric above, deploy its prerequisites, run them on the intended environment, and confirm status. Raising query limits or substituting a partial aggregate is not a safe workaround.

## Separate operation: legacy bill numbering

`billNumbers.assignMissingNumbers` is not an `overviewRollups` migration. It is a tenant-admin mutation for a selected active tenant, also exposed by the Bills UI. It assigns missing bill numbers chronologically and fills missing `dueDate` values using the tenant's current `billDueDays`; it fails closed above 500 bills and requires review for duplicate/invalid numbering. It is not a resumable million-row operation. Do not call it as part of aggregate backfills or invent a larger numbering policy; see the known issue for the unresolved large-history policy.

## Operational limits

- Local `convex-test` exercises registered functions and backfill recovery, but it does not prove hosted Convex OCC, read/write budgets, scheduler throughput, index build time, or production-scale duration.
- New indexes and component configuration must be deployed before dependent code relies on them.
- Direct out-of-band database writes bypass application triggers and can make aggregate contributions stale. Route imports and application writes through the wrapped mutation paths; reconcile any exceptional direct-write maintenance.
- Rollups preserve source currencies. They do not define a new mixed-currency balance policy, repair source records, or authorize historical bill/payment edits.
