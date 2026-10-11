# Feature inventory (initial)

| Feature | Canonical entry points | Backend/data | Current notes |
|---|---|---|---|
| Cabinets/infrastructure | `src/pages/app/Cabinets.tsx`, `CabinetDetail.tsx`, network pages | cabinets, switches, TV cables, clients, events | Cabinet Detail had prior focused fixes; inspect `convex/cabinets.ts` and `network.ts` for each operation. |
| Clients/services | Clients and Client Detail | clients, cabinets, switches, readings, bills, payments | Cross-feature billing and tenant invariants apply. |
| Metering/AI photos | `src/pages/app/Uploads.tsx`, readings pages | uploads, switches, readings, bills, events | AI output is now review-first; approval creates reading. |
| Bills/collections | Bills, Collections, Client Detail | bills, payments, clients, events | No external gateway/webhook found in this audit. |
| AI Analyst | Analyst page and `src/convex/analyst.ts` | tenant-scoped reads, analystRuns/settings | Source describes read-only tools; outputs are provider-generated. |
| Users/tenants/settings | Users, Tenants, Settings | users, tenants, settings, assignments | Must preserve role semantics and tenant isolation. |
| History/jobs/tasks/expenses | respective `/app/*` pages | events, jobLogs, tasks, expenses | Retention and authorization need continued review. |

This is a discovery index, not complete feature specifications. Add all consumers, permission rules, backend calls, tests, and behavioral variations during feature-specific work.
