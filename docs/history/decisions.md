# Engineering decisions

## 2026-10-12 — Separate tenant onboarding from idempotent demo seeding

- Context: `tenants.createInternal` intentionally returns an existing tenant when a normalized name already exists so demo setup can be retried. The public platform-admin onboarding action reused it, then continued creating an admin account against the returned tenant ID.
- Options: remove idempotency from the shared helper; perform a separate preflight query; or add an onboarding-only internal mutation that atomically rejects duplicate names while preserving the seeder contract.
- Decision: use the onboarding-only mutation. Duplicate check and tenant insert happen in the same Convex transaction; account creation remains after it and is explicitly not claimed to be atomic.
- Trade-offs: prevents accidental cross-workspace provisioning for duplicate names, while the tenant/Auth partial-failure window remains until an integration-tested recovery design is approved.
- Affected: `src/convex/tenants.ts`, `src/convex/users.ts`, tenant onboarding tests, authorization/audit docs.

## 2026-10-11 — Human approval boundary for AI meter readings

- Context: OCR output was inserted directly into billable readings and downstream billing consumes readings.
- Options: leave automatic insertion; add a review/proposal state; or build a larger approval subsystem.
- Decision: add backward-compatible optional proposals on uploads and explicit approve/reject mutations, preserving existing tables and billing logic.
- Trade-offs: requires operator review and UI workflow; avoids silently treating uncertain AI output as authoritative. No data migration or historical rewrite.
- Affected: `src/convex/schema.ts`, `aiReading.ts`, `src/lib/ai-meter.ts`, Uploads page, translations, tests.

## 2026-10-11 — Persist concise repository memory

- Context: no root `AGENTS.md` or established architecture docs were found during discovery.
- Decision: create a short navigation/safety contract and focused inventory/workflow documents. Mark incomplete audit areas explicitly instead of implying completeness.

## 2026-10-11 — Canonical partial-payment balance and meter-chain recomputation

- Context: source defines `clients.balanceDue` as total outstanding and recalculates per-bill due from approved payments in the bill override path; ordinary payment approval did not keep this cache aligned. Meter records store cumulative values plus derived previous/delta fields, but edits and deletions did not rebase later readings.
- Decision: compute client balance from non-void bill totals less approved payment amounts; update bill partial/paid state on approval. Re-derive reading deltas in chronological order after insert/edit/delete.
- Trade-offs: recalculation scans a client's bill/payment history; unusually large client histories may need bounded rollups. No historical customer-data backfill ran. Existing generated bill line snapshots remain immutable; business owners must decide whether to regenerate open bills after meter corrections.
- Affected: `src/convex/clientBalance.ts`, `payments.ts`, `bills.ts`, `readings.ts`, `aiReading.ts`, `src/lib/reading-chain.ts`, tests and workflow docs.

## 2026-10-11 — Reviewed, non-automatic legacy balance correction

- Context: earlier payment handling could leave cached client balances overstated. Automatically rewriting balances or silently changing all display consumers would alter historical customer-facing financial data without operator review.
- Options: leave stale caches indefinitely; run an automatic backfill; or expose a read-only tenant-scoped preview followed by an explicit, audited correction for each client.
- Decision: add the admin preview/apply flow. It recomputes from existing non-void bills and approved payments, requires both displayed values to remain current at apply time, and changes only `clients.balanceDue`. It is never scheduled and has not been run against production.
- Trade-offs: one client is processed per page/action; histories above 8,000 bill/payment rows require a separately reviewed aggregate process. Cached list/messaging values remain unverified until an authorized tenant administrator approves corrections.
- Affected: `src/convex/clientBalance.ts`, `src/components/BalanceReconciliationCard.tsx`, `src/pages/app/Clients.tsx`, tests, authorization matrix and financial workflow documentation.

## 2026-11-06 — Put balance corrections in the Clients action queue

- Context: the audited balance-cache correction tool was placed among utility configuration in Settings and showed matching clients, making admins inspect unrelated rows to find exceptions.
- Options: keep it in Settings, place it with bills, or put it beside the client directory. The discrepancy is a client-level cached value reconciled from that client's bills and approved payments.
- Decision: show it on Clients for tenant/platform admins and return only mismatches from the bounded preview query. The UI advances over empty cursor batches automatically; corrections remain manually confirmed one client at a time.
- Trade-offs: launching a review still scans clients in bounded batches and may take time on large tenants; it is user-triggered, read-only until an individual correction is confirmed, and retains tenant/role checks in Convex.
- Affected: `src/convex/clientBalance.ts`, `src/components/BalanceReconciliationCard.tsx`, `src/pages/app/Clients.tsx`, `src/pages/app/Settings.tsx`, tests and client workflow documentation.
