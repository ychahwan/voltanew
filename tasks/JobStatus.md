# Codex Task: Job Status Module — Audit, Fixes, and Enhancements

## Objective

Review, fix, and enhance `src/pages/app/JobStatus.tsx` and the directly related job-log and AI-reading processing functions. Make operational status accurate, access-controlled, concurrency-safe, and useful for recovery without exposing sensitive internals.

The page displays job health and logs, triggers processing, deletes individual logs, clears a job, and purges all job logs.

**Important rules:**
- Inspect job-log schema/functions, scheduled work, AI-reading action behavior, auth policy, and upload-processing flow before editing.
- Do not expose secrets, raw provider payloads, stack traces, or cross-tenant document data.
- Do not imply a job succeeded or failed when its outcome is unknown.
- Preserve existing operational workflows and log retention rules.

---

## P0 — Security and Operational Isolation

- [ ] Verify job status/log queries and process/delete/clear/purge operations require the intended roles.
- [ ] Determine whether jobs are global, tenant-scoped, or mixed; enforce and present that boundary consistently.
- [ ] Prevent cross-tenant log disclosure and crafted-ID deletion.
- [ ] Validate log IDs with generated `Id<"jobLogs">` types throughout the UI and backend.
- [ ] Sanitize or redact secrets, storage URLs, document content, provider details, and stack traces before returning logs.
- [ ] Ensure manual processing cannot be abused for denial of service, cost amplification, or unauthorized document processing.

## P1 — Job State and Concurrency Correctness

- [ ] Verify health derivation and status labels for idle, queued, running, delayed, failed, unhealthy, and stale jobs.
- [ ] Confirm timestamps use consistent units and sources and that relative time updates correctly.
- [ ] Prevent overlapping `processNow` requests unless concurrency is intentionally supported.
- [ ] Make retries and unknown outcomes safe; do not create duplicate processing for the same upload.
- [ ] Review clear/purge behavior while jobs are active and prevent inconsistent status or lost diagnostic state.
- [ ] Ensure reactive updates do not reset user selection, reopen dialogs, or show stale operation results.
- [ ] Report partial deletion/purge outcomes accurately.

## P1 — Frontend UX, Accessibility, and i18n

- [ ] Distinguish loading, no jobs/logs, authorization failure, query failure, and healthy idle state.
- [ ] Provide clear busy states and disable repeated processing and destructive actions.
- [ ] Require explicit confirmation for clearing a job and purging all logs.
- [ ] Translate job health, log levels, time labels, confirmations, errors, and empty states.
- [ ] Verify RTL layout and long-message/stack-text wrapping.
- [ ] Ensure status is not color-only and all controls/log expansions are keyboard and screen-reader accessible.

## P2 — Type Safety, Performance, and Maintainability

- [ ] Use generated Convex return types for jobs/logs and exhaustive status/level unions.
- [ ] Review log query bounds, ordering, and pagination for operational scale.
- [ ] Avoid expensive rerenders from timers; update relative-time display at an appropriate cadence.
- [ ] Reuse error and status formatting patterns.
- [ ] Preserve backend contracts and scheduled processing behavior.

## P3 — Testing and Verification

- [ ] Test every role, unauthenticated access, and tenant/global isolation boundaries.
- [ ] Test job health derivation across idle/running/stale/failed states and timestamp edge cases.
- [ ] Test manual processing duplication, concurrent clicks, retries, and action failures.
- [ ] Test individual deletion, clear, purge, active-job constraints, and mixed/missing IDs.
- [ ] Test log redaction, long content, reactive updates, RTL, and accessibility.
- [ ] Run TypeScript validation, linting, applicable tests, and the production build.

## Required Execution Rules

1. Inspect job producers, consumers, schedules, and auth policy before editing.
2. Fix verified access-control, secret-exposure, and duplicate-processing defects first.
3. Preserve diagnostic value and retention policy.
4. Keep operational state authoritative on the backend.
5. Avoid unrelated refactoring.

## Required Final Report

Report confirmed findings by severity, fixes, files modified, authorization/redaction protections, concurrency and job-state verification, actual tests, compatibility, and remaining operational risks.

## Success Criteria

The page must expose only appropriate operational data, represent job health accurately, prevent accidental duplicate processing, protect logs, and provide safe, auditable recovery and cleanup actions.
