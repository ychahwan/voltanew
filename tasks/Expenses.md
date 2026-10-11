# Codex Task: Expenses Module — Audit, Fixes, and Enhancements

## Objective

Review, fix, and enhance `src/pages/app/Expenses.tsx` and its directly related expense, category, settings, attachment-storage, and authorization flows. Preserve current accounting behavior while making monetary data, uploads, categories, and destructive actions production-ready.

The page lists and filters expenses, manages expense categories and templates, creates/updates/removes records, uploads attachments, and computes period/currency views.

**Important rules:**
- Inspect expense schemas, Convex functions, storage upload flow, limits, settings, and authorization helpers before editing.
- Treat amounts and currencies as financial records; do not change units or rounding without evidence.
- Preserve historical category references and attachment access controls.
- Avoid unnecessary migrations, dependencies, or broad UI rewrites.

---

## P0 — Security and Tenant Isolation

- [ ] Verify authentication, role authorization, and tenant scoping for all expense, category, template, settings, and upload operations.
- [ ] Confirm office operators and admins have only the intended create/edit/delete/category permissions.
- [ ] Validate expense, category, and storage IDs with generated Convex types; remove unsafe `as any` casts.
- [ ] Prevent cross-tenant category assignment, expense mutation, attachment association, or attachment access.
- [ ] Ensure upload URLs, stored files, and download links cannot expose another tenant's documents.
- [ ] Verify client-side `canManage` checks are duplicated authoritatively in backend functions.

## P0 — Financial and Historical Integrity

- [ ] Verify amount parsing, integer units, currency precision, rounding, and formatting end to end.
- [ ] Reject invalid, negative, non-finite, overflow, or unsupported-currency amounts according to existing business rules.
- [ ] Confirm edits preserve creation/audit metadata and do not silently rewrite historical meaning.
- [ ] Ensure category archive/delete/restore behavior does not orphan or relabel historical expenses.
- [ ] Verify default-template restoration is idempotent and cannot create duplicates.
- [ ] Confirm totals and filters keep currencies separate and label their scope accurately.
- [ ] Prevent duplicate create/update/delete operations and resolve unknown outcomes safely.

## P1 — Upload and Category Reliability

- [ ] Validate attachment MIME type, extension, size, and content expectations on the backend where possible.
- [ ] Review upload failure sequences and clean up orphan files or records safely.
- [ ] Preserve the existing attachment when an edit does not intentionally replace it.
- [ ] Revoke object URLs/previews if used and reset file state after cancellation or errors.
- [ ] Validate category names/icons/colors, uniqueness, active/archived state, and concurrent edits.
- [ ] Require clear confirmation for archive, delete, restore-defaults, and bulk/destructive actions.

## P1 — Frontend Correctness and UX

- [ ] Replace duplicated response types and unsafe query assertions with generated types or narrow adapters.
- [ ] Audit edit/delete/category dialog state for stale targets after reactive updates.
- [ ] Validate form dates, notes, categories, currency, amount, and attachment state consistently.
- [ ] Distinguish loading, no expenses, filtered-empty, disabled template, unauthorized, and error states.
- [ ] Verify year/month/category/currency filters, sorting, selection, and totals after live updates.
- [ ] Disable repeated submissions and show actionable recovery for partial upload/create failures.
- [ ] Handle long descriptions, filenames, category names, and amounts responsively.

## P1 — Accessibility and Internationalization

- [ ] Translate all categories where appropriate, fields, statuses, confirmations, errors, filters, and empty states.
- [ ] Use locale-aware dates and money without changing stored values.
- [ ] Verify RTL forms/tables and monetary alignment.
- [ ] Ensure dialogs, file controls, category chips, tables, and destructive actions are keyboard/screen-reader accessible.

## P2 — Performance and Maintainability

- [ ] Review list/category/settings queries and client-side filtering for unnecessary work.
- [ ] Reuse shared money/date/error helpers.
- [ ] Centralize payload construction only if it eliminates inconsistent create/update validation.
- [ ] Keep historical data and current routes backward compatible.
- [ ] Avoid schema changes unless a confirmed integrity issue cannot be solved safely otherwise.

## P3 — Testing and Verification

- [ ] Test every role, unauthenticated access, and cross-tenant expense/category/storage IDs.
- [ ] Test amount boundaries, currencies, rounding, dates, categories, edits, and totals.
- [ ] Test category archive/delete/restore with historical expenses and concurrent actions.
- [ ] Test attachment upload/replace/failure, invalid files, orphan cleanup, and unauthorized access.
- [ ] Test duplicate submissions, reactive updates, filters, responsive layout, and RTL.
- [ ] Run TypeScript validation, linting, applicable tests, and the production build.

## Required Execution Rules

1. Inspect all related financial, category, upload, and auth code before editing.
2. Fix verified authorization and financial-integrity defects first.
3. Preserve historical records and category meaning.
4. Keep validation and permissions authoritative on the backend.
5. Avoid unrelated refactoring.

## Required Final Report

Report confirmed findings by severity, fixes, files modified, tenant/access protections, money and category integrity, attachment handling, actual tests, compatibility, and remaining risks.

## Success Criteria

The module must manage only authorized tenant expenses, preserve exact monetary and historical data, handle files safely, maintain valid category relationships, and prevent duplicate or misleading operations.
