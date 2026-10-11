# Volta engineering guide

Before changing a feature, inspect its source and the linked architecture/workflow documents under `docs/`. Treat source and tests as evidence; update the docs when behavior changes.

## Safety contract

- Preserve customer, meter, bill, payment, collection, and infrastructure records. Never run production migrations/deployments, use live payment actions, change secrets, or operate equipment without explicit approval.
- Enforce authentication, role permissions, tenant scope, validation, and auditability in Convex handlers; UI guards are not security boundaries.
- Do not change tariff/money/meter rules or financial state transitions without an explicit verified business rule. AI/OCR output is untrusted and must not silently become an approved reading.
- Do not edit `src/convex/_generated`. Respect pre-existing worktree changes; never reset/overwrite them.
- Use `rtk` before terminal commands as prescribed in the developer environment's RTK instructions. Never report a check passed unless it ran and passed.

## Navigation

- System and dependencies: `docs/architecture/overview.md`, `dependency-map.md`
- UI and backend: `docs/architecture/frontend.md`, `convex-backend.md`
- Domain, tenancy, conventions: `docs/architecture/domain-model.md`, `security-and-tenancy.md`, `conventions.md`
- Routes/features/functions/integrations: `docs/inventory/`
- End-to-end workflows: `docs/workflows/`
- Findings, decisions, tests and history: `docs/quality/`, `docs/history/`

The inventory is an evolving audit, not a claim that every handler and workflow has been exhaustively verified. Record unknowns as unknown.
