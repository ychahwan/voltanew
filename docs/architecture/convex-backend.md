# Convex backend

The schema and indexes are defined in `src/convex/schema.ts`; role and tenancy helpers are in `src/convex/roles.ts`. Public handlers are reachable from clients and must check caller identity, role, tenant membership, target ownership, and domain invariants. Internal functions are for trusted server workflows, not a substitute for validating untrusted inputs at public boundaries.

Use indexed tenant-scoped queries and bounded results where practical. Convex mutations are transactional for database writes; external provider calls belong in actions and require retry/idempotency consideration. Never hand-edit generated files. Schema additions should remain backward-compatible unless an approved migration plan exists.

Current focused change: AI OCR now persists review proposals, while explicit approval creates the billable reading atomically; see `../workflows/meter-reading-to-billing.md`.
