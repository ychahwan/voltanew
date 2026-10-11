# Codex Task: User Administration Module — Audit, Fixes, and Enhancements

## Objective

Review, fix, and enhance `src/pages/app/Users.tsx` and its directly related user listing, creation, password reset, tenant assignment, role, and authentication flows. Prevent privilege escalation and credential exposure while preserving current tenant/platform administration behavior.

The page lists users, optionally across tenants for platform administrators, creates users with assignable roles, and resets passwords.

**Important rules:**
- Inspect user/tenant schemas, auth/session provider, password hashing/reset behavior, Convex actions, role constants, and tenant-admin policy before editing.
- User and credential operations are high-risk; backend authorization is mandatory.
- Never log, persist, or expose passwords beyond the minimum intentional one-time workflow.
- Preserve existing roles and account associations unless a verified defect requires change.

---

## P0 — Authorization and Privilege Escalation

- [ ] Verify user/tenant lists, creation, and password reset require authentication and enforce precise backend role policy.
- [ ] Confirm tenant admins can manage only users in their tenant and cannot assign platform admin or unauthorized roles.
- [ ] Confirm platform-admin overview and tenant assignment cannot be accessed through crafted arguments by other roles.
- [ ] Prevent creation/reset for users in another tenant unless explicitly permitted to platform admins.
- [ ] Validate tenant IDs and any user identifiers with generated Convex types.
- [ ] Ensure role values are closed schema enums and rejected server-side when unknown or disallowed.
- [ ] Review customer-role creation/linkage so an account cannot be attached to the wrong tenant/client.

## P0 — Credential and Account Security

- [ ] Verify passwords are generated/accepted, transported, hashed, stored, and compared securely; never store plaintext.
- [ ] Do not return password hashes or sensitive auth metadata from user queries.
- [ ] Ensure temporary/reset passwords are shown only when necessary, not logged, and cleared from client state promptly.
- [ ] Define whether reset revokes existing sessions/tokens and implement the established security policy.
- [ ] Prevent reset abuse through rate limits, audit logging, confirmation, and duplicate-action protection.
- [ ] Verify usernames/phones/emails are normalized and unique in the intended tenant/global scope.
- [ ] Avoid account enumeration through materially different unauthorized errors.

## P1 — Creation and Reset Correctness

- [ ] Validate name, username/contact identifier, role, tenant, and password requirements consistently on backend and frontend.
- [ ] Ensure tenant creation/user creation integrations cannot leave partial or orphan account state.
- [ ] Prevent duplicate user creation from repeated clicks, retries, or concurrent requests.
- [ ] Revalidate the live target and caller permissions immediately before password reset.
- [ ] Handle action unknown outcomes without encouraging a second unsafe operation.
- [ ] Verify role and tenant labels render correctly for legacy/missing records.
- [ ] Confirm platform overview mode and tenant-scoped mode cannot accidentally share stale form values.

## P1 — Frontend UX, Accessibility, and i18n

- [ ] Replace manual `AppUser`/`TenantRow` assertions with generated return types or narrow safe view models.
- [ ] Distinguish loading, empty, filtered-empty, authorization failure, and backend error states.
- [ ] Provide explicit busy states and confirmations for credential operations.
- [ ] Make one-time credentials easy to copy securely while warning that they will not be shown again, if that is the established flow.
- [ ] Translate roles, tenant labels, form fields, confirmations, validation, errors, and empty states.
- [ ] Verify RTL layout and long usernames/tenant names.
- [ ] Ensure tables, selects, dialogs, password visibility/copy controls, and actions are keyboard/screen-reader accessible.

## P2 — Auditability, Performance, and Maintainability

- [ ] Record creation/reset actor, target, tenant, timestamp, and safe outcome without logging secrets.
- [ ] Review platform-wide user/tenant lists for bounds or pagination.
- [ ] Reuse central role labels, auth errors, validators, and generated types.
- [ ] Keep role-policy code explicit and aligned between UI and backend.
- [ ] Preserve current routes and external auth integrations.

## P3 — Testing and Verification

- [ ] Test unauthenticated, customer, operator, tenant-admin, and platform-admin permissions for lists/create/reset.
- [ ] Test cross-tenant IDs, role escalation attempts, unknown roles, missing tenant, and platform overview boundaries.
- [ ] Test username/contact normalization and concurrent duplicate creation.
- [ ] Test password policy, hashing/non-disclosure, reset confirmation, rate limiting, session invalidation policy, and audit logs.
- [ ] Test duplicate submissions, unknown outcomes, loading/error/empty states, RTL, and accessibility.
- [ ] Run TypeScript validation, linting, applicable tests, and the production build.

## Required Execution Rules

1. Inspect authentication, role, tenant, and credential flows end to end before editing.
2. Fix verified privilege-escalation and credential-exposure defects first.
3. Preserve role semantics and existing identity associations.
4. Keep authorization, uniqueness, and password policy authoritative on the backend.
5. Avoid unrelated refactoring or auth-provider changes.

## Required Final Report

Report findings by severity, fixes, files modified, role/tenant protections, credential handling, account lifecycle verification, actual tests, compatibility, and remaining security-policy questions.

## Success Criteria

Only authorized administrators may list/create/reset users within the correct tenant scope; roles cannot be escalated; credentials remain protected; duplicate account operations are prevented; and existing auth workflows remain compatible.
