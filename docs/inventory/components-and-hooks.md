# Components and hooks

Canonical shared UI lives in `src/components/` and `src/components/ui/`; shared formatting, auth, and translation code lives in `src/lib/`. Relevant visible shared patterns include DataTable, SearchCombobox, status prompts, history timeline, cabinet tree, and network detail dialogs. This initial pass did not exhaustively inventory props/consumers/accessibility.

Before changing a shared component, use `rg` across `src/` to enumerate consumers and run their relevant tests/build. Keep feature-specific policy out of generic visual primitives.

`BalanceReconciliationCard` (`src/components/BalanceReconciliationCard.tsx`) is Settings-only. It displays a bounded, read-only page and uses the shared accessible AlertDialog before the tenant-admin-only correction mutation; it is not a generic balance editor.

`generateTemporaryPassword` (`src/lib/temporary-password.ts`) is the shared source for temporary staff-account credentials in Users and Tenants. It uses the platform cryptographic UUID generator; it does not replace user-selected password validation or server-side password policy.
