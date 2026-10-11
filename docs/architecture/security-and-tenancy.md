# Security and tenancy

Roles currently declared in `src/convex/schema.ts`: `platform_admin`, `tenant_admin`, `office_operator`, `field_operator`, `collector`, and `customer`. `src/convex/roles.ts` centralizes several role/scope helpers, but every public function still needs its own appropriate guard. Platform-wide authority must not be inferred for tenant users missing a tenant ID.

Tenant IDs supplied by a client are not authorization. Scope reads and writes through the authenticated user, validate related records, and avoid returning more data than a screen needs. AI providers receive tenant data; minimize sensitive fields and preserve provider/configuration boundaries.

The current audit specifically hardened AI upload processing/review roles and upload tenant scope, archived-tenant account actions, and Analyst provider field minimization. This is not an all-handler penetration test. History deletion policy and storage upload-intent ownership remain open questions in `../history/known-issues.md`.
