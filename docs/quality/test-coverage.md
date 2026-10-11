# Verification and test coverage

## Commands available

- `rtk npm run typecheck` (`tsc -b`)
- `rtk npm run lint` (`eslint .`)
- `rtk npm run build` (`vite build`)
- `rtk npx vitest run --maxWorkers=2` (package has no `test` script)

## Current run — 2026-10-11

- Typecheck: passed after tenant-scoped manual AI processing, safe expense amounts, archived-tenant action guards, Analyst data minimization, and upload ownership intents.
- Build: passed; bundler emitted dependency annotation notices and an empty `convex-vendor` chunk notice.
- Lint: 0 errors, 240 warnings (previous baseline: 246, net -6). Rule distribution remains concentrated in explicit `any`, unused declarations, React Fast Refresh exports, set-state-in-effect, exhaustive-deps, and purity. Touched backend upload/reference helpers are warning-free; warnings remain across the broader application.
- Full Vitest: passed (47 files, 498 tests), including shared-storage reference safety.
- Focused coverage: payment approval (partial/full, over-collection, bad relationship, role/tenant denial, repeated bulk IDs); reading-chain ordering/invalid sequences; AI proposal approval, rejection, authorization, reapproval prevention, deletion rebasing; manual worker tenant scoping; safe-integer expense amount boundaries; archived-tenant action denials; Analyst PII field denials; upload intent owner/purpose/expiry/replay/storage metadata validation.
- Storage cleanup coverage: shared cabinet, upload, task, and expense references prevent blob deletion; unreferenced objects are deleted.
- E2E: not run. Relevant Playwright specs operate on a persistent dev dataset and include tenant-wide void/regenerate flows; the target backend environment was not verified as disposable.
- Convex-runtime integration/concurrency tests: not run; this repository has no installed `convex-test` framework. Added handler tests use deterministic local DB doubles; true concurrent transaction guarantees need a sandbox integration stage.
- No external payments, production jobs, migrations, or production data were touched.
- `rtk npx convex codegen` was attempted but stalled without output and was interrupted; generated files were not manually edited during this batch. Typecheck/build validated source-derived Convex references.

The full Vitest suite and build passing do not imply full authorization-matrix completion or production readiness.
