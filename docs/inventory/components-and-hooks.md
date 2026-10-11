# Components and hooks

Canonical shared UI lives in `src/components/` and `src/components/ui/`; shared formatting, auth, and translation code lives in `src/lib/`. Relevant visible shared patterns include DataTable, SearchCombobox, status prompts, history timeline, cabinet tree, and network detail dialogs. This initial pass did not exhaustively inventory props/consumers/accessibility.

Before changing a shared component, use `rg` across `src/` to enumerate consumers and run their relevant tests/build. Keep feature-specific policy out of generic visual primitives.
