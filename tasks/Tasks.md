# Codex Task: Tasks Module — Audit, Fixes, and Enhancements

## Objective

Review, fix, and enhance `src/pages/app/Tasks.tsx` and its directly related task, template, staff-directory, image-storage, permission, and board/list flows. Preserve existing task management while enforcing ownership, tenant isolation, valid state transitions, and reliable file handling.

The page lists and filters tasks, renders board/list views, creates/edits/removes tasks, changes status, uploads images, and manages reusable task templates.

**Important rules:**
- Inspect task schemas, Convex functions, permission helpers, role definitions, storage upload flow, template logic, and status-task integrations before editing.
- Client-side `canCreateTasks`, `canEditTask`, and `canManageTask` checks are UX only; backend checks are mandatory.
- Preserve task history, assignments, and status semantics.
- Avoid adding task-management dependencies or rewriting the board without evidence.

---

## P0 — Security and Tenant Isolation

- [ ] Verify task/template/staff queries and every mutation require authentication and tenant scope.
- [ ] Confirm create, edit details, update status, remove, remove-all, and template operations enforce role/ownership policy on the backend.
- [ ] Validate task, template, staff, and storage IDs with generated Convex types; remove `as any` casts.
- [ ] Prevent cross-tenant assignee/default-assignee selection and image association.
- [ ] Ensure staff-directory results expose only necessary fields to authorized users.
- [ ] Verify `removeAll` cannot be invoked by non-admins or affect another tenant.
- [ ] Prevent crafted status/detail mutations from changing fields outside the caller's permissions.

## P1 — Task State and Concurrency Integrity

- [ ] Verify allowed task status transitions and prevent invalid or stale transitions.
- [ ] Confirm board moves, list actions, and dialogs update the intended task after sorting/filtering/reactive changes.
- [ ] Prevent duplicate create/update/status/delete operations from repeated clicks, drag/drop, or retries.
- [ ] Handle concurrent edits explicitly; avoid silently overwriting newer title, notes, assignee, due date, or image state.
- [ ] Preserve creator/assignee/audit metadata and timestamps.
- [ ] Validate due dates, priority/type if present, notes, assignee eligibility, and template-derived defaults.
- [ ] Ensure templates cannot reference deleted/ineligible staff without a clear fallback.
- [ ] Verify “delete all” scope and result reporting, including partial/missing records.

## P1 — Image Upload Reliability

- [ ] Validate image MIME type, extension, size, and content expectations.
- [ ] Ensure upload URLs and stored images are tenant-authorized and not publicly guessable unless intentionally designed.
- [ ] Revoke `URL.createObjectURL` previews when replaced/unmounted to prevent leaks.
- [ ] Preserve an existing image unless replacement/removal is intentional.
- [ ] Handle upload success followed by task mutation failure, and clean up orphan files where safe.
- [ ] Reset preview/file state on cancel, success, failure, and switching edit targets.

## P1 — Frontend UX, Accessibility, and i18n

- [ ] Replace manual task/staff/template response assertions with generated types or narrow view models.
- [ ] Distinguish loading, empty, filtered-empty, authorization failure, and backend error states.
- [ ] Provide visible busy/error/retry states and confirmation for destructive actions.
- [ ] Keep selection, filters, board groups, and counts correct through reactive updates.
- [ ] Translate statuses, due labels, staff roles, templates, form fields, confirmations, and errors.
- [ ] Verify locale-aware dates, RTL layout, long text, and responsive board/list behavior.
- [ ] Make drag/drop functionality available through keyboard-accessible actions and ensure status is not color-only.

## P2 — Performance and Maintainability

- [ ] Review list/directory query size and client-side grouping/filtering for scale.
- [ ] Use stable IDs and memoized derived board data with complete dependencies.
- [ ] Reuse central task permission/status helpers across UI and backend without trusting frontend results.
- [ ] Extract form/upload logic only if it removes duplicated create/edit/template behavior.
- [ ] Preserve existing routes, template contracts, and status-task integrations.

## P3 — Testing and Verification

- [ ] Test every role, creator/assignee permissions, unauthenticated access, and cross-tenant task/staff/template/storage IDs.
- [ ] Test create/edit/status/remove/remove-all, invalid transitions, stale writes, concurrent users, and duplicate triggers.
- [ ] Test template create/update/delete, deleted assignees, and derived task defaults.
- [ ] Test image upload/replace/remove/failure, invalid files, preview cleanup, orphan handling, and unauthorized access.
- [ ] Test board/list parity, filters, reactive updates, keyboard alternatives, RTL, and accessibility.
- [ ] Run TypeScript validation, linting, applicable tests, and the production build.

## Required Execution Rules

1. Inspect task permissions and storage lifecycle end to end before editing.
2. Fix verified authorization, ownership, and data-loss defects first.
3. Preserve task identity, assignment, and history.
4. Keep permissions and state validation authoritative on the backend.
5. Avoid unrelated refactoring or new packages.

## Required Final Report

Report confirmed findings by severity, fixes, files modified, role/ownership/tenant protections, state and upload verification, actual tests, compatibility, and remaining risks.

## Success Criteria

The module must expose and mutate only authorized tasks, enforce valid ownership/status transitions, prevent duplicates and stale writes, manage images safely, and preserve board/list/template behavior.
