# Components and hooks

Canonical shared UI lives in `src/components/` and `src/components/ui/`; shared formatting, auth, and translation code lives in `src/lib/`. Relevant visible shared patterns include DataTable, SearchCombobox, status prompts, history timeline, cabinet tree, and network detail dialogs. This initial pass did not exhaustively inventory props/consumers/accessibility.

Before changing a shared component, use `rg` across `src/` to enumerate consumers and run their relevant tests/build. Keep feature-specific policy out of generic visual primitives.

`BalanceReconciliationCard` (`src/components/BalanceReconciliationCard.tsx`) appears on the Clients page for tenant/platform admins. Its bounded preview lists only balance mismatches, automatically advances over empty candidate batches, and uses the shared accessible AlertDialog before the protected one-client correction mutation; it is not a generic balance editor.

`CabinetTree` (`src/components/CabinetTree.tsx`) renders the Full Network hierarchy with search/highlight, branch expand/collapse, zoom, and full-screen controls. Selecting a cabinet scopes the hierarchy to its upstream/downstream neighborhood; its Whole network control returns to the complete hierarchy. `CabinetNetworkSheet` opens the selected cabinet's tenant-scoped cable/switch details. The separate Cabinets view remains a GPS map and the separate Switches map view is intentionally omitted; TV cable and switch management remains on `/app/network`.

`generateTemporaryPassword` (`src/lib/temporary-password.ts`) is the shared source for temporary staff-account credentials in Users and Tenants. It uses the platform cryptographic UUID generator; it does not replace user-selected password validation or server-side password policy.

`AppShell` (`src/components/AppShell.tsx`) owns role-filtered grouped desktop navigation and the responsive mobile navigation drawer. The `/app` Overview link uses exact matching so it does not appear active on nested pages. The shared `Table` (`src/components/ui/table.tsx`) exposes a `containerClassName` for bounded scroll regions; its horizontal scroll container is keyboard-focusable and themed in `src/index.css`.
