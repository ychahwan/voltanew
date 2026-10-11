# Codex Task: Clients Module — Audit, Fixes, and Enhancements

## Objective

Review, fix, and enhance `src/pages/app/Clients.tsx` and its directly related client, cabinet, settings, user-creation, account-linking, and notification flows. Preserve current client management while making access control, data integrity, and UI behavior production-ready.

The page lists, filters, creates, edits, removes, links, and notifies clients, with cabinet and settings data used by its forms and presentation.

**Important rules:**
- Inspect client/user/cabinet Convex functions, schemas, auth policy, limits, notification components, and shared naming utilities before editing.
- Treat contact, account, billing summary, and service data as tenant-confidential.
- Do not infer backend permissions from visible buttons.
- Preserve existing client codes, identities, and account links.

---

## P0 — Security and Tenant Isolation

- [ ] Verify authentication and tenant scoping for client lists, create/update/remove, link-user, user creation, settings, and cabinet lookup.
- [ ] Confirm each role sees only the fields and actions it is authorized to access.
- [ ] Prevent cross-tenant cabinet assignment, client mutation, account linking, notification targeting, or user creation.
- [ ] Validate client and related IDs with generated Convex types; remove `as any` casts and duplicate response models.
- [ ] Ensure role values and tenant assignment for newly created users are backend validated and cannot be escalated through crafted action arguments.
- [ ] Verify notification recipients are resolved and authorized on the backend.

## P1 — Client Identity and Lifecycle Integrity

- [ ] Verify client code uniqueness and normalization in the correct tenant scope.
- [ ] Validate names, phones, address fields, zone, cabinet, status, price, and waiver inputs consistently with backend rules.
- [ ] Confirm remove behavior is safe for linked users, bills, payments, readings, network services, and history.
- [ ] Review link-user behavior for ambiguous phone numbers, already-linked users, retries, and concurrent requests.
- [ ] Ensure create-client plus create-user/link flows cannot leave misleading partial state; provide recovery where atomicity is not possible.
- [ ] Verify status and waived changes do not unintentionally alter existing bills or service records.
- [ ] Prevent duplicate creates, updates, removals, links, or notifications while requests are pending.

## P1 — Frontend Correctness and UX

- [ ] Replace unsafe query assertions with generated return types or narrow validated view models.
- [ ] Audit edit/link/delete dialog state for stale targets after reactive query updates.
- [ ] Verify search and filters use consistent normalized client name/code/phone values.
- [ ] Distinguish loading, empty, authorization failure, query failure, and filtered-empty states.
- [ ] Provide useful validation and recovery for partial create/link failures.
- [ ] Confirm DataTable selection, sorting, pagination, and action links remain correct after live updates.
- [ ] Handle long names, family names, addresses, phone numbers, and codes responsively.

## P1 — Accessibility and Internationalization

- [ ] Translate headings, fields, roles, statuses, confirmations, notification text, errors, and empty states.
- [ ] Verify locale-aware financial summaries and RTL layouts.
- [ ] Ensure every dialog has a title/description, form controls have labels, and icon actions have accessible names.
- [ ] Ensure status is not conveyed by color alone and keyboard users can operate tables and actions.

## P2 — Performance and Maintainability

- [ ] Review broad list queries and client-side joins for excess data or repeated scans.
- [ ] Reuse client naming, status, error, and formatting utilities.
- [ ] Stabilize derived visible-client lists and query arguments.
- [ ] Extract form logic only if it reduces duplicated validation or inconsistent state.
- [ ] Preserve routes, limits, and backend contracts.

## P3 — Testing and Verification

- [ ] Test all roles, unauthenticated access, and cross-tenant mutations/lookups.
- [ ] Test create/edit/remove validation, code uniqueness, linked-record deletion constraints, and status changes.
- [ ] Test user creation/linking, duplicate/retry cases, ambiguous phone data, and partial failure recovery.
- [ ] Test notification authorization and recipient isolation.
- [ ] Test loading/error/empty states, reactive updates, responsive layout, and RTL.
- [ ] Run TypeScript validation, linting, applicable tests, and the production build.

## Required Execution Rules

1. Inspect all related frontend/backend client and account-linking code first.
2. Fix verified authorization, tenant-isolation, and identity-integrity defects first.
3. Preserve client identity and historical relationships.
4. Keep permissions and validation authoritative on the backend.
5. Avoid unrelated refactoring.

## Required Final Report

Report confirmed findings by severity, fixes, files modified, authorization protections, client/account integrity, actual test results, compatibility, and remaining risks.

## Success Criteria

The module must manage only authorized tenant clients, preserve identities and relationships, prevent role/account-link abuse and duplicate operations, and maintain the existing client workflow.
