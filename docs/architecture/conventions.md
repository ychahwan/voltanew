# Conventions

- Source of truth for roles, validators, and indexes: `src/convex/schema.ts`; access helpers: `src/convex/roles.ts`.
- Prefer generated `Id`, `Doc`, and function types. Avoid `any`, non-null assertions, unchecked casts, lint suppressions, and manual generated-code edits.
- Keep tenant filters and mutation invariants server-side. Validate model/OCR/import outputs as untrusted data.
- Preserve money and meter semantics; add focused tests when changing either.
- UI strings use the existing translation helper/catalog. Preserve RTL layout.
- Use repository scripts for typecheck/build/lint and Vitest directly (`npx vitest run --maxWorkers=2`); package has no `test` script as of this audit.
