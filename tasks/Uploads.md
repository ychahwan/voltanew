# Codex Task: Reading Uploads Module — Audit, Fixes, and Enhancements

## Objective

Review, fix, and enhance `src/pages/app/Uploads.tsx` and its directly related AI-reading upload, storage, cabinet, processing, job, deletion, and authorization flows. Preserve the current upload workflow while making file handling, processing state, deletion, and tenant isolation production-ready.

The page lists uploads, creates signed upload URLs, uploads files, creates upload records, triggers processing, and supports single/bulk deletion.

**Important rules:**
- Inspect AI-reading actions/mutations, storage access, job scheduling/logs, OCR/model integration, schema, limits, and auth policy before editing.
- Uploaded files may contain customer and infrastructure data; treat them as confidential.
- Do not mark uploads processed until authoritative backend processing completes.
- Avoid new upload dependencies unless a confirmed requirement cannot be met otherwise.

---

## P0 — Security and Tenant Isolation

- [ ] Verify upload list/create/process/delete and cabinet lookup require authentication, correct roles, and tenant scope.
- [ ] Validate upload, cabinet, and storage IDs with generated Convex types; remove `Upload = any` and unsafe casts.
- [ ] Prevent associating another tenant's cabinet or storage object with an upload record.
- [ ] Ensure signed upload/download URLs are short-lived, least-privilege, and not logged or exposed unnecessarily.
- [ ] Validate file size, count, MIME type, extension, and content signature on trusted boundaries.
- [ ] Protect processing actions from cost abuse, repeated triggering, and unauthorized model access.
- [ ] Ensure AI/OCR prompts, logs, and errors do not leak file contents, secrets, or cross-tenant context.

## P0 — Upload and Processing Integrity

- [ ] Define and verify state transitions for uploaded, queued, processing, completed, partial, failed, cancelled, and deleted records.
- [ ] Prevent duplicate upload records or processing jobs from retries, repeated clicks, reactive updates, or unknown outcomes.
- [ ] Ensure processing is idempotent or safely detects previously applied reading results.
- [ ] Verify deletion behavior for active/completed jobs, generated readings, logs, and storage objects.
- [ ] Make single and bulk deletion accurately report missing, inaccessible, active, and partially deleted records.
- [ ] Handle upload success followed by record-creation failure and clean up orphan storage where safe.
- [ ] Preserve original file identity, timestamps, cabinet association, processing result, and audit metadata.

## P1 — Frontend Reliability and UX

- [ ] Distinguish uploading bytes, creating record, queued, processing, completed, failed, empty, unauthorized, and query-error states.
- [ ] Show progress where available and avoid false 100% completion before record creation succeeds.
- [ ] Disable conflicting/repeated upload, process, delete, and bulk-delete actions.
- [ ] Keep row selection stable and valid across filters, pagination, deletion, and reactive updates.
- [ ] Reset file inputs and local form state correctly after success, cancel, and failure.
- [ ] Provide actionable retry/recovery without duplicating records or processing.
- [ ] Handle long filenames, error messages, cabinet labels, and mobile layouts.

## P1 — Accessibility and Internationalization

- [ ] Translate upload/processing statuses, controls, confirmations, errors, and empty states.
- [ ] Use locale-aware dates/file sizes and verify RTL layout.
- [ ] Ensure file input, selection controls, progress, dialogs, and row actions are keyboard/screen-reader accessible.
- [ ] Announce meaningful asynchronous state changes without noisy repetition.
- [ ] Do not rely on color alone for processing status.

## P2 — Performance and Maintainability

- [ ] Replace manual upload/cabinet models with generated types or narrow adapters.
- [ ] Review list bounds/pagination and avoid returning file content or oversized processing payloads.
- [ ] Reuse centralized upload validation, status, and error helpers.
- [ ] Keep processing orchestration on the backend and UI state derived from authoritative records.
- [ ] Preserve existing batch limits and job integrations.

## P3 — Testing and Verification

- [ ] Test all roles, unauthenticated access, cross-tenant cabinet/storage/upload IDs, and signed URL expiry.
- [ ] Test valid/invalid MIME, extension, signature, size, count, corrupted, and oversized files.
- [ ] Test upload/create partial failures, orphan cleanup, duplicate submissions, and retry behavior.
- [ ] Test process concurrency/idempotency, success, partial, failure, unknown outcome, and reactive updates.
- [ ] Test single/bulk deletion with active jobs, generated readings, missing/duplicate/mixed IDs, and storage cleanup.
- [ ] Test loading/error/empty states, mobile, RTL, and accessibility.
- [ ] Run TypeScript validation, linting, applicable tests, and the production build.

## Required Execution Rules

1. Inspect upload, storage, processing, and job lifecycles end to end before editing.
2. Fix verified tenant-isolation, file-validation, and duplicate-processing defects first.
3. Preserve source files and processing history according to current retention policy.
4. Keep authorization and state transitions authoritative on the backend.
5. Avoid unrelated refactoring or new packages.

## Required Final Report

Report findings by severity, fixes, files modified, tenant/file protections, upload/processing/deletion state verification, actual tests, compatibility, and remaining retention/AI risks.

## Success Criteria

The module must upload and process only authorized files, prevent duplicate or misleading operations, protect storage and file content, report partial outcomes accurately, and preserve existing processing workflows.
