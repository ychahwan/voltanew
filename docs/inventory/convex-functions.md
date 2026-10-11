# Convex functions

Convex modules live in `src/convex/*.ts`; schema/index source is `src/convex/schema.ts`, generated types/API are under `_generated/`. Important audited modules include `roles.ts`, `aiReading.ts`, `analyst.ts`, `payments.ts`, `settings.ts`, `users.ts`, `cabinets.ts`, and `network.ts`.

The public/internal function registry is not yet a complete function-by-function access matrix. For each handler, record public/internal boundary, validator, auth helper, tenant scope, indexed access path, tables, writes/side effects, and tests. Never treat UI role checks as server authorization.
