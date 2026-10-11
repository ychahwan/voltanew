# Page and route inventory

Source: route declarations in `src/main.tsx` (lines 147–364). Access requirements below are routed through app shell/guards and nav filtering; verify backend handlers independently. Route dependencies are documented in each page and are not yet fully enumerated here.

| Route | Page/purpose | Access / notes |
|---|---|---|
| `/` | Landing | Public |
| `/auth` | Authentication | Public |
| `/app` | Overview | Authenticated app; role-aware |
| `/app/cabinets` | Cabinet list | Authenticated; network roles |
| `/app/clients` | Client list | Authenticated; role-filtered |
| `/app/clients/:id` | Client detail | Authenticated; tenant scoped required |
| `/app/cabinets/:id` | Cabinet detail | Authenticated; tenant scoped required |
| `/app/uploads` | AI meter-photo uploads/review | Upload-manager roles enforced in backend |
| `/app/users` | User administration | Administrative roles |
| `/app/network` | TV cables/switches | Role-filtered; backend authorization required |
| `/app/map` | Network map | Authenticated/role-filtered |
| `/app/readings` | Readings | Authenticated; backend authorization required |
| `/app/readings/worksheet` | Reading worksheet | Authenticated; backend authorization required |
| `/app/bills` | Bills | Billing permissions |
| `/app/bills/:id/receipt` | Bill receipt | Authenticated; tenant scope required |
| `/app/collections` | Collection workflow | Collector/billing roles |
| `/app/expenses` | Expenses | Role-filtered |
| `/app/tasks` | Tasks | Authenticated; assignments and roles apply |
| `/app/analyst` | AI Analyst | Tenant/platform admins in backend |
| `/app/settings` | Tenant/system settings | Administrative roles |
| `/app/history` | Event history | Role-filtered |
| `/app/jobs` | Job status/logs | Administrative roles |
| `/app/tenants` | Tenant administration | Platform administration |
| `/403` | Forbidden page | Public error route |
| `/dashboard` | Redirect to `/app` | Redirect |
| `*` | Not found | Fallback |

Known route layout/nav definitions and exact component dependencies continue to evolve; route declarations are evidence of routes, not proof of full feature behavior. Update this table with calls, empty/error/loading states, workflow links, and tests as pages are audited.
