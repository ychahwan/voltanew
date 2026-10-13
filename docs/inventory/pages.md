# Page and route inventory

Source: route declarations in `src/main.tsx` (lines 147–364). Access requirements below are routed through app shell/guards and nav filtering; verify backend handlers independently. Route dependencies are documented in each page and are not yet fully enumerated here.

| Route | Page/purpose | Access / notes |
|---|---|---|
| `/` | Landing | Public |
| `/auth` | Authentication | Public |
| `/app` | Overview | Authenticated app; role-aware. Customer balance card uses the tenant/ownership-scoped `clients.balance` query; staff financial summary remains separate. |
| `/app/cabinets` | Cabinet list | Authenticated; network roles |
| `/app/clients` | Client directory, service status and client actions | Authenticated; role-filtered. Reads tenant-scoped `clients.list`; the current table page fetches canonical balances via `clients.balancesForPage` (max 100 IDs / shared 8,000 bill-payment records). Unverifiable balances are explicit; no cache-backed due filter remains. |
| `/app/clients/:id` | Client detail | Authenticated; tenant scoped required |
| `/app/cabinets/:id` | Cabinet detail | Authenticated; tenant scoped required |
| `/app/uploads` | AI meter-photo uploads/review | Upload-manager roles enforced in backend |
| `/app/users` | User administration | Administrative roles |
| `/app/network` | TV cables/switches | Role-filtered; backend authorization required |
| `/app/map` | Network map | Authenticated/role-filtered |
| `/app/readings` | Readings | Authenticated; backend authorization required |
| `/app/readings/worksheet` | Reading worksheet | Authenticated; backend authorization required |
| `/app/bills` | Bills | Billing permissions; the period table searches client names and contact phone numbers from the tenant-scoped client list. |
| `/app/bills/:id/receipt` | Bill receipt | Authenticated; tenant scope required |
| `/app/collections` | Collection workflow | Collector/billing roles; tenant/platform admins can bulk-delete selected pending or rejected records after confirmation. The collector filter offers only recorded collectors and tenant admins, keyed by user ID; platform admins are excluded from those options. Approved payments are protected in the backend. |
| `/app/expenses` | Expenses | Tenant admin/platform admin/office operator; tenant-scoped expenses and categories; amounts are integer minor units, totals are currency-separated, and attachments use user/tenant-bound upload intents. See `docs/workflows/expenses.md`. |
| `/app/tasks` | Tasks | Staff tasks are tenant-scoped; assignee/creator/admin status policy applies. Mobile completion supports optional, separately stored photo evidence. See `docs/workflows/tasks.md`. |
| `/app/analyst` | AI Analyst | Tenant/platform admins in backend |
| `/app/settings` | Tenant/system settings; admin-only paginated balance-cache preview and explicitly confirmed correction | Tenant/platform administrators; reconciliation revalidates the active tenant and source values in Convex |
| `/app/history` | Event history | Role-filtered |
| `/app/jobs` | Job status/logs | Administrative roles |
| `/app/tenants` | Tenant administration | Platform administration |
| `/403` | Forbidden page | Public error route |
| `/dashboard` | Redirect to `/app` | Redirect |
| `*` | Not found | Fallback |

Known route layout/nav definitions and exact component dependencies continue to evolve; route declarations are evidence of routes, not proof of full feature behavior. Update this table with calls, empty/error/loading states, workflow links, and tests as pages are audited.
