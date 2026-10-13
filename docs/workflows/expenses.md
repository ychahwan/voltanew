# Expense workflow

Expense records are tenant scoped. `src/convex/roles.ts` grants expense read/write access to office operators, tenant admins, and platform admins; category management and default-template restoration are tenant/platform-admin operations. The page's role checks control visibility, while public Convex handlers enforce the same policy.

Amounts are stored as positive safe integer minor units and currencies are restricted to USD or LBP. The UI parses at most two decimal places and rejects values that cannot be represented safely. Period totals remain separated by currency; top-category totals are now also grouped by currency. Current totals include both pending and paid records, so the UI labels them **Total expenses** rather than implying a paid-only cash total.

An expense references a tenant-owned category. Deleting a category is allowed only when no expense references it; archiving preserves the category label and history. A used category cannot be renamed, because list rows join their display name from the current category record. Unused categories remain renameable, and duplicate tenant category names are rejected. Restoring the predefined template is an explicit admin action and preserves category IDs referenced by expenses.

Attachments are uploaded using a short-lived tenant/user-bound `expenseAttachment` intent, then attached only after the server normalizes the storage ID and validates the intent, MIME metadata, and 10 MiB limit. Supported metadata types are JPEG, PNG, WebP, and PDF. Editing without selecting a new file preserves the current attachment; replacing or deleting an expense removes the old blob only after cross-table reference checks. Client MIME/size checks provide early feedback; Convex remains authoritative. Storage content signatures are not independently sniffed, and uploaded blobs left by an interrupted attach are not currently cleaned by a dedicated orphan sweep.

`expenses.list` scopes rows by tenant and only joins category/recorder display fields from the same tenant (platform-admin recorders are permitted). Unique category and recorder records are read once per result set, and attachments are resolved concurrently. The query still collects the tenant's complete expense history and returns attachment URLs for all rows; pagination or bounded attachment URL resolution remains a performance follow-up for very large tenants.

## Relevant files

- UI: `src/pages/app/Expenses.tsx`
- Convex policy and data: `src/convex/expenses.ts`, `src/convex/schema.ts`, `src/convex/roles.ts`, `src/convex/storageUploads.ts`, `src/convex/storageReferences.ts`
- Shared validation and display: `src/lib/expenses.ts`, `src/lib/format.ts`, `src/lib/security.ts`
- Regression coverage: `src/convex/__tests__/expensesAuthorization.test.ts`, `expensesMutationAuthorization.test.ts`, `expensesCategoryIntegrity.test.ts`, `expensesFinancial.test.ts`, `expensesStorage.test.ts`, `src/lib/__tests__/expenses.test.ts`
