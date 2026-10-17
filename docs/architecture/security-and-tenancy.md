# Security and tenancy

Roles currently declared in `src/convex/schema.ts`: `platform_admin`, `tenant_admin`, `office_operator`, `field_operator`, `collector`, and `customer`. `src/convex/roles.ts` centralizes several role/scope helpers, but every public function still needs its own appropriate guard. Platform-wide authority must not be inferred for tenant users missing a tenant ID.

Tenant IDs supplied by a client are not authorization. Scope reads and writes through the authenticated user, validate related records, and avoid returning more data than a screen needs. AI providers receive tenant data; minimize sensitive fields and preserve provider/configuration boundaries.

The current audit specifically hardened AI upload processing/review roles and upload tenant scope, archived-tenant account actions, and Analyst provider field minimization. This is not an all-handler penetration test. History deletion policy and storage upload-intent ownership remain open questions in `../history/known-issues.md`.

Temporary-password accounts may authenticate only to read their own account/archive state and rotate their password. Shared Convex guards and direct public admin/action entry points enforce this on the server; `users.changeMyPassword` verifies the current password, requires a different replacement, and clears the flag after the credential update. UI redirects are not the security boundary.

The shared tenant resolver now rejects both missing and unrecognized role values before tenant-scoped data reads. Tenant-wide payment history and totals additionally require collector or administrator permission; customers retain only their linked-client payment read. Mobile tabs and deep-link redirects mirror these policies for usability but never replace backend guards.
