# Frontend architecture

Routes are declared in `src/main.tsx` and application role-aware navigation/layout is under `src/components/` and `src/lib/`. Pages use generated `api.*` references with Convex React hooks; forms, tables, dialogs, toasts, and translations are shared selectively rather than through a centralized feature framework.

Route inventory and current audit notes: `../inventory/pages.md`. Shared component consumers remain to be fully cataloged; see `../inventory/components-and-hooks.md`.

Use backend authorization as the security boundary. Keep page loading/undefined states distinct from not-found/error states, use generated Convex types, and preserve translations including Arabic/RTL behavior. Avoid generic abstractions without a stable shared domain contract.
