# Security and tenancy

Roles currently declared in `src/convex/schema.ts`: `platform_admin`, `tenant_admin`, `office_operator`, `field_operator`, `collector`, and `customer`. `src/convex/roles.ts` centralizes several role/scope helpers, but every public function still needs its own appropriate guard. Platform-wide authority must not be inferred for tenant users missing a tenant ID.

Platform admins can enable or disable new `events` rows through the platform event logging control in Settings. It defaults to enabled; the setting is stored globally and enforced by the shared event writer for every tenant. Turning it off preserves existing rows and suppresses new audit/activity rows, so tenant administrators cannot change or bypass the policy.

The phone/password provider relies on the installed `@convex-dev/auth` credentials flow for failed-login throttling. In the installed package, the default is 10 failed password attempts per hour per existing auth-account ID, with one attempt replenished every six minutes; a successful sign-in clears that account's counter. This is not an IP/device-wide throttle, and unknown phone numbers do not create account-keyed counters. The provider returns the same generic invalid-credentials message for missing accounts and wrong passwords. Review this policy against the deployment's abuse controls before increasing account lockout strictness; no custom limiter or hosted abuse test is currently established.

Tenant IDs supplied by a client are not authorization. Scope reads and writes through the authenticated user, validate related records, and avoid returning more data than a screen needs. AI providers receive tenant data; minimize sensitive fields and preserve provider/configuration boundaries.

When a platform administrator switches active workspace, `AppShell` remounts the page subtree using the authenticated active tenant key, clearing page-local selections, cursors, and dialogs. This prevents stale UI state from carrying between workspaces but is not an authorization mechanism; Convex continues to derive scope from the authenticated user and validate target ownership.

If a platform administrator's selected workspace is missing or locked for deletion, `users.me` reports that the active workspace is unavailable. The web route guard replaces the workspace page with a recovery action that clears the stored selection and returns to the platform overview.

The current audit specifically hardened AI upload processing/review roles and upload tenant scope, archived-tenant account actions, and Analyst provider field minimization. The scheduled AI meter worker also skips archived/deletion-locked tenants and checks lifecycle before storage/provider work and before proposal/status writes; an archival race pauses a claimed upload for later recovery. New storage uploads are created and ownership-bound by the authenticated HTTP action; hosted HTTP/Auth/CORS behavior and interruption recovery remain unverified in `../history/known-issues.md`. This is not an all-handler penetration test.

Temporary-password accounts may authenticate only to read their own account/archive state and rotate their password. Shared Convex guards and direct public admin/action entry points enforce this on the server; `users.changeMyPassword` verifies the current password, requires a different replacement, and clears the flag after the credential update. UI redirects are not the security boundary.

The web auth hook waits for the account query only after Convex Auth reports an authenticated session. Signed-out visitors can reach sign-in from a protected URL even when the workspace backend is unavailable.

The shared tenant resolver now rejects both missing and unrecognized role values before tenant-scoped data reads. Tenant-wide payment history and totals additionally require collector or administrator permission; customers retain only their linked-client payment read. Mobile tabs and deep-link redirects mirror these policies for usability but never replace backend guards. `tabsForRole` returns no screens for platform-admin, unknown, or missing roles; the app layout also blocks these roles before rendering tabs.

If an authenticated account or platform-admin override references a tenant ID whose row no longer exists, shared tenant resolution and admin active-tenant checks now fail closed with a workspace-not-found error. Tenantless platform-admin overview scope remains supported.

Tenant deletion is a resumable irreversible operation. Its first bounded action call marks the tenant archived with `deletionStartedAt`; the shared tenant resolver rejects both ordinary tenant access and platform-admin workspace overrides for that tenant. Public tenant-admin actions and scheduled bill generation also reject the locked tenant. The UI can resume an incomplete deletion; restoring a tenant after deletion starts is forbidden. Hosted worker races and recovery behavior still require disposable-deployment verification.

Storage download URLs are issued by `getVerifiedStorageUrl` only when exactly one consumed upload intent proves the owning tenant and purpose for the referenced storage ID. Attachment mutations also require the server-written `ownershipVerifiedAt` proof; a legacy pending intent with a caller-selected ID cannot be attached. Historical files without that proof remain stored but are not given a new URL. Convex storage URLs are bearer capabilities once issued, so this validation protects URL issuance but does not revoke a copied URL; authenticated file delivery would be needed for revocation. New web/mobile uploads POST bytes to the authenticated `/storage-upload` HTTP action, which verifies the intent and file signature, creates the storage object itself, and records `ownershipVerifiedAt` with its ID. Abandonment and expiry cleanup may delete only a server-bound, unreferenced blob; legacy/native IDs without that proof are never deleted. A process interruption after storage creation but before the bind mutation may still leave an unbound orphan. The legacy `storageUploads.verifyContent` action now refuses caller-selected IDs and is retained only during client rollout.

Meter-reading queries enforce the routed staff roles and tenant scope, with customers restricted to their uniquely linked client history. Reading corrections/removals validate switch and client tenant ownership before recalculating chain values, preserving historical client association when a switch has since been reassigned inside the same tenant.

Client directory/detail authorization follows the actual routes: staff directory, bulk balance, and client-detail/history queries require `canManageClients` (tenant/platform admin or office operator); customers receive only their linked record on customer-owned endpoints. Field operators and collectors cannot call those directory/detail APIs directly. The mobile collection search is a separate `canCollect` projection (collector and admins), returning only name/family/code/phone, status, and per-currency due amounts; it omits address and currencyless balance. Its legacy per-client bill summary is also `canCollect`, while the web Client Detail bill page is `canManageClients`. This preserves existing routed workflows without treating UI navigation as the security boundary.

Payment-read scopes follow the application screens: tenant/platform admins can access the tenant-wide Collections/Approvals feed, collection totals, and admin dashboard activity. Collectors can access only their own rows through the legacy `payments.list` endpoint; the backend enforces the caller's `collectedBy` filter. Customer histories remain linked-client scoped and exclude rejected records. The mobile collector flow uses zone-scoped bills and client search, not tenant-wide payment-review endpoints.

Customer portal client resolution uses `linkedClientForCustomer` and the `(tenantId,userId)` index, reading at most two candidates. Exactly one same-tenant link is required; absent or duplicate local links fail closed. This avoids a malformed foreign legacy link masking a valid account while preventing arbitrary selection among duplicate local links. Index deployment and existing-data audit remain rollout tasks.

`users.listPage` treats global overview scope as an explicit platform-admin privilege. A tenant-admin account without a tenant assignment is rejected before querying users; a missing tenant must never widen scope.

The legacy and paginated user directories validate any effective tenant scope through the shared tenant resolver, including an explicitly selected tenant for a platform admin. This prevents direct directory reads from bypassing an irreversible tenant-deletion lock. Platform admins may still inspect archived tenants until deletion starts.

The Settings zone-staff roster also revalidates each stored assignment's linked user at read time. Missing users, foreign-tenant accounts, and accounts without a recognized staff role cause the roster to fail closed rather than exposing an identity label from corrupt legacy data.

## Focused role matrix (source audit, 2026-11-15)

This summarizes routed pages and shared handler helpers; entity ownership and active-tenant validation still apply. It is not an exhaustive per-function certification.

| Capability | Platform admin | Tenant admin | Office operator | Field operator | Collector | Customer |
|---|---|---|---|---|---|---|
| Client directory/detail (`canManageClients`) | Yes | Yes | Yes | No | No | Own portal only |
| Network view (`canViewNetwork`) | Yes | Yes | Yes | Yes | No | No |
| Readings list/worksheet (`canViewReadings`) | Yes | Yes | Read only | Yes | No | Own history only |
| Manual reading writes (`canRecordReadings`) | Yes | Yes | No | Yes | No | No |
| Collect (`canCollect`) | Yes | Yes | No | No | Assigned scope | No |
| Approve payments (`canApprovePayments`) | Yes | Yes | No | No | No | No |
| Expenses (`canManageExpenses`) | Yes | Yes | Yes | No | No | No |
| Users / Settings routes | Yes | Own tenant | No | No | No | No |
| Tenants route | Yes | No | No | No | No | No |

Platform access to operational data requires the handler's tenant context; a platform-wide menu does not grant arbitrary object access. Bills has additional per-role projections and settlement rules and must be reviewed separately from this matrix.
