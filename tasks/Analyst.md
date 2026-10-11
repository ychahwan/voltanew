# Codex Task: Analyst Module — Audit, Fixes, and Enhancements

## Objective

Review, fix, and enhance `src/pages/app/Analyst.tsx` and its directly related analyst components and Convex functions. Preserve the existing conversational analysis workflow while making it secure, reliable, typed, and production-ready.

The page currently integrates with `api.analyst.listRuns`, `ask`, `clearHistory`, `deleteRun`, and `reapStaleRuns`, and renders reusable analyst history/composer components.

**Important rules:**
- Inspect the current page, `src/components/analyst`, `src/convex/analyst.ts`, semantic prompt utilities, schema, and auth helpers before changing behavior.
- Do not assume a reported concern is a defect; verify it against the implementation.
- Treat model prompts, run history, generated results, and error details as tenant-confidential data.
- Preserve the existing UX and architecture unless a confirmed issue requires change.
- Do not add dependencies or change model/provider behavior without a demonstrated need.

---

## P0 — Security, Authorization, and Data Isolation

- [ ] Verify authentication and tenant scoping for every analyst query, mutation, and action.
- [ ] Confirm a user cannot list, delete, retry, clear, or reap another tenant's runs by manipulating identifiers.
- [ ] Verify destructive operations enforce permissions on the backend, not only through hidden UI controls.
- [ ] Review prompts and model context for unintended cross-tenant data disclosure, prompt injection, and excessive data exposure.
- [ ] Ensure server errors, provider responses, logs, and traces do not expose secrets or confidential records to the browser.
- [ ] Validate all run IDs with generated Convex ID types and remove unsafe response assertions where possible.

## P1 — Functional Correctness and Reliability

- [ ] Verify the full lifecycle for queued, running, completed, failed, cancelled, and stale runs.
- [ ] Confirm stale-run reaping cannot incorrectly fail active work or race with successful completion.
- [ ] Review retry behavior so it uses the intended original prompt and cannot create accidental duplicate requests.
- [ ] Prevent duplicate submissions from repeated clicks, Enter-key handling, rerenders, or concurrent callbacks.
- [ ] Confirm clearing or deleting history updates the selected run and visible results consistently.
- [ ] Audit hook dependencies, refs, loading flags, and error handling for stale closures and state updates after unmount.
- [ ] Distinguish initial loading, empty history, active processing, recoverable errors, and terminal failures.
- [ ] Verify long-running actions provide actionable recovery without implying that an unknown outcome failed.

## P1 — AI Output Safety and Presentation

- [ ] Review how generated Markdown, links, tables, and structured output are rendered; prevent unsafe HTML or executable links.
- [ ] Ensure output is clearly identified as generated analysis and does not masquerade as authoritative financial records.
- [ ] Preserve source context or data provenance where the current backend provides it.
- [ ] Handle malformed, partial, empty, and unexpectedly large responses without breaking the page.
- [ ] Check copy, retry, delete, and clear controls for keyboard access, labels, and confirmation behavior.
- [ ] Verify responsive layout, scrolling, long unbroken text, code blocks, and RTL content.

## P2 — Type Safety, Performance, and Maintainability

- [ ] Replace duplicated frontend result types and broad assertions with inferred Convex return types where practical.
- [ ] Keep request state transitions explicit and avoid multiple competing sources of truth.
- [ ] Review reactive query behavior and avoid unnecessary rerenders or re-fetch loops.
- [ ] Confirm history rendering remains efficient for large run counts; introduce limits or pagination only if consistent with backend conventions.
- [ ] Reuse established error, i18n, and component patterns.
- [ ] Refactor only when it makes concurrency, state transitions, or permissions easier to verify.

## P2 — Internationalization and Accessibility

- [ ] Translate all user-facing strings, including confirmations, empty states, errors, run statuses, and suggested prompts where applicable.
- [ ] Verify locale-aware dates and RTL layout.
- [ ] Ensure the composer has an accessible label, predictable keyboard behavior, and a visible disabled/busy state.
- [ ] Announce asynchronous status changes appropriately without creating noisy repeated announcements.

## P3 — Testing and Verification

- [ ] Add focused tests for authorization, tenant isolation, malformed run IDs, and destructive actions.
- [ ] Test successful, failed, stale, and concurrent run flows.
- [ ] Test duplicate-submit prevention, retry, delete, clear-all, and reactive updates.
- [ ] Test hostile or malformed generated output and long content rendering.
- [ ] Run TypeScript validation, linting, applicable tests, and the production build.

## Required Execution Rules

1. Inspect the complete frontend and backend analyst flow before editing.
2. Fix confirmed security and state-management defects first.
3. Preserve existing prompts, provider configuration, and product behavior unless evidence justifies a change.
4. Keep authorization and tenant isolation authoritative on the backend.
5. Do not weaken auditability or silently discard run history.
6. Avoid unrelated refactoring.

## Required Final Report

Report confirmed issues by severity, fixes implemented, files modified, security and tenant-isolation verification, state/concurrency behavior, tests actually run, backward compatibility, and remaining risks.

## Success Criteria

The module must expose only authorized analyst runs, submit each intended request once, represent run states accurately, render model output safely, recover cleanly from failures, and remain compatible with the existing analyst workflow.
