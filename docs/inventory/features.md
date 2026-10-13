# Feature inventory (initial)

| Feature | Canonical entry points | Backend/data | Current notes |
|---|---|---|---|
| Cabinets/infrastructure | `src/pages/app/Cabinets.tsx`, `CabinetDetail.tsx`, network pages | cabinets, switches, TV cables, clients, events | Cabinet Detail had prior focused fixes; inspect `convex/cabinets.ts` and `network.ts` for each operation. |
| Clients/services | `src/pages/app/Clients.tsx`, Client Detail | clients, cabinets, switches, readings, bills, payments | Directory balance cells are canonical and page-bounded; general client-list results omit the denormalized balance. Client Detail retains the confirmed admin-only timeline clear and approved AI reading source-photo preview. Cross-feature billing and tenant invariants apply. |
| Metering/AI photos | `src/pages/app/Uploads.tsx`, readings pages | uploads, switches, readings, bills, events | AI output is now review-first; approval creates reading. |
| Bills/collections | Bills, Collections, Client Detail | bills, payments, clients, events | No external gateway/webhook found in this audit. |
| Client balance cache review | Settings page `BalanceReconciliationCard`; `src/convex/clientBalance.ts` | clients, bills, payments, events | Admin-only preview and explicit one-client correction; source values are recomputed and must match the reviewed snapshot. Not automatically run; no production data changed. |
| Current client balance reads | Customer Overview (`src/pages/app/Overview.tsx`), AI Analyst (`src/convex/analyst.ts`), WhatsApp dispatch, mobile client search (`mobile/src/app/(app)/search.tsx`), staff client directory | clients, bills, payments | Customer balance, Analyst/reminder totals, mobile search, and visible staff-directory page use canonical bill/payment history; the generic list omits cached amounts. Per-client and page-batch reads fail closed at the shared 8,000-document bound and render unavailable balances explicitly. |
| AI Analyst | Analyst page and `src/convex/analyst.ts` | tenant-scoped reads, analystRuns/settings | Source describes read-only tools; outputs are provider-generated. |
| Users/tenants/settings | Users, Tenants, Settings | users, tenants, settings, assignments | Must preserve role semantics and tenant isolation. |
| Tasks | `/app/tasks`, mobile Tasks | tasks, taskTemplates, taskCompletionPhotos, uploadIntents | Completion photos use task-scoped authorization and separate storage records; details in `docs/workflows/tasks.md`. |
| Expenses | `/app/expenses`, mobile summary | expenses, expenseCategories, settings, uploadIntents | Tenant role policy, integer minor units, historical category identity, and attachment lifecycle documented in `docs/workflows/expenses.md`. |
| History/jobs | respective `/app/*` pages | events, jobLogs | Retention and authorization need continued review. |

This is a discovery index, not complete feature specifications. Add all consumers, permission rules, backend calls, tests, and behavioral variations during feature-specific work.
