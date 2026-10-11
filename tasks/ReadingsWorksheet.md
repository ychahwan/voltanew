# Codex Task: Readings Worksheet Module — Audit, Fixes, and Enhancements

## Objective

Review, fix, and enhance `src/pages/app/ReadingsWorksheet.tsx` and its directly related worksheet, bulk import, cell-save, settings, spreadsheet, role, and billing flows. Preserve efficient keyboard entry while ensuring data integrity, safe imports, and reliable partial-failure handling.

The page loads a period worksheet, supports zone/collector filters and keyboard navigation, saves individual/all cells, and imports XLSX data.

**Important rules:**
- Inspect reading/billing schemas and Convex functions, workbook parsing, validation utilities, auth policy, and downstream bill generation before editing.
- Readings are financial inputs; never silently coerce, drop, or reinterpret values.
- Preserve existing maximums, worksheet semantics, and keyboard workflow.
- Do not add spreadsheet dependencies unless required; `xlsx` is already present.

---

## P0 — Security and Tenant Isolation

- [ ] Verify worksheet, set-reading, import-readings, and settings functions require authentication, correct role, and tenant scope.
- [ ] Validate all switch IDs with generated Convex types and remove `WRow = any` and unsafe casts.
- [ ] Prevent crafted imports from writing readings to switches in another tenant or outside the visible worksheet.
- [ ] Ensure zone/collector filters are presentation only and not accepted as authorization boundaries.
- [ ] Review XLSX parsing for formula injection, malicious/oversized workbooks, excessive rows, and denial-of-service risks.
- [ ] Ensure exported or error content does not expose unrelated client/device data.

## P0 — Reading and Batch Integrity

- [ ] Verify one-reading-per-switch/period uniqueness and concurrency behavior for cell and bulk saves.
- [ ] Centralize authoritative validation for finite values, precision, ranges, chronology, rollover/reset, and negative consumption rules.
- [ ] Confirm `saveAll` and imports report per-row success/failure accurately and never claim full success after partial writes.
- [ ] Prevent duplicate writes caused by blur/Enter/key navigation, repeated clicks, retries, or reactive updates.
- [ ] Define safe behavior for edits to readings already used in generated/finalized bills.
- [ ] Preserve original input/error state when a save fails so users can recover without re-entry.
- [ ] Verify import matching uses stable identifiers and does not ambiguously match names or display labels.

## P1 — Spreadsheet Parsing and Validation

- [ ] Validate expected sheet, headers, row count, data types, empty cells, duplicates, unknown switches, and period metadata.
- [ ] Treat spreadsheet formulas as data only where safe; do not execute or export dangerous formulas.
- [ ] Handle locale decimal separators explicitly and reject ambiguous numbers.
- [ ] Preserve exact row-level validation messages and allow a preview before committing if compatible with existing UX.
- [ ] Ensure importing the same workbook again is idempotent or produces clear conflict results.
- [ ] Avoid blocking the main thread on reasonably large files; add complexity only if measurements justify it.

## P1 — React, Keyboard, and UX Correctness

- [ ] Audit event listeners and remove them on unmount; verify dependencies avoid stale worksheet state.
- [ ] Confirm arrow/Enter/Tab behavior respects focused controls, dialogs, composition/IME, and accessibility expectations.
- [ ] Avoid saving the wrong row after sorting/filtering/reactive updates; use stable IDs rather than positional state.
- [ ] Distinguish loading, empty, filtered-empty, invalid period, unauthorized, import error, and save error states.
- [ ] Show per-cell saving/saved/error state without erasing newer edits.
- [ ] Prevent navigation away with unsaved changes where the current product pattern supports it.
- [ ] Revoke temporary file/object resources and reset file inputs after processing.

## P1 — Accessibility and Internationalization

- [ ] Translate worksheet controls, validation, filters, import results, periods, and empty/error states.
- [ ] Use locale-aware display while keeping numeric input parsing unambiguous.
- [ ] Verify RTL layout without reversing logical spreadsheet keyboard navigation unexpectedly.
- [ ] Provide accessible table/grid semantics, labels, focus indicators, and announced save errors.
- [ ] Ensure status is not conveyed by color alone.

## P2 — Performance and Maintainability

- [ ] Replace manual row models with generated return types plus explicit local edit state.
- [ ] Share reading validation with the standard Readings page and backend.
- [ ] Review memo dependencies, row rendering, lookup maps, and batch sizes for large worksheets.
- [ ] Keep mutation payloads minimal and existing API contracts backward compatible.
- [ ] Avoid an architectural rewrite unless measurements show the current grid cannot scale.

## P3 — Testing and Verification

- [ ] Test role and tenant isolation, including imports containing cross-tenant switch IDs.
- [ ] Test individual save, save-all, duplicate triggers, concurrency, partial failure, retry, and reactive updates.
- [ ] Test malformed/oversized XLSX files, wrong sheets/headers, formulas, duplicate/unknown rows, and locale numbers.
- [ ] Test reading boundaries and edits after bill generation.
- [ ] Test keyboard navigation, focus, filters, unsaved/error states, mobile fallback, RTL, and screen-reader semantics.
- [ ] Run TypeScript validation, linting, applicable tests, and the production build.

## Required Execution Rules

1. Inspect worksheet, standard reading, import, and billing flows before editing.
2. Fix verified authorization, duplicate-write, and data-loss defects first.
3. Preserve efficient keyboard entry and exact user input on recoverable errors.
4. Keep validation and tenant checks authoritative on the backend.
5. Avoid unrelated refactoring or new packages.

## Required Final Report

Report confirmed findings by severity, fixes, files modified, tenant/import protections, cell/batch integrity, spreadsheet cases, actual tests, compatibility, and unresolved reading-policy questions.

## Success Criteria

The worksheet must write only authorized readings, preserve stable row identity, prevent duplicate or silent partial operations, validate imports safely, and remain efficient and accessible for bulk entry.
