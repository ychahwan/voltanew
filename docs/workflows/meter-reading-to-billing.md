# Meter photo to billing

## Confirmed path

Upload records are stored in `uploads`; OCR/model parsing is in `src/lib/ai-meter.ts` and processing orchestration in `src/convex/aiReading.ts`. Readings are stored separately and feed billing workflows. Previously OCR wrote readings directly, allowing unreviewed AI output into billable data.

## Current behavior after this change

AI processing stores extracted meter values as upload proposals (`status: review`). Authorized upload managers can approve or reject each proposal. Approval validates tenant/cabinet/switch/client relationships, rejects an existing switch-period reading, inserts the reading through the shared chronological chain writer, updates proposal/upload state, and writes an event. Rejection creates no reading. Existing uploads remain compatible because proposal fields are optional and no migration was run.

Manual worker triggering is tenant-scoped to the authenticated operator; the scheduled worker continues to process the shared queue. Upload file ownership itself is not yet cryptographically bound to the caller that generated an upload URL.

Manual entry, worksheet edits, imports, and reading deletion now re-derive later deltas, preventing stale `prevValue/kWh` after out-of-order changes. Existing generated bill snapshots are intentionally not rewritten.

The model output remains untrusted; validate every field. Period ordering, rollover/replacement, manual correction, and invoice reconciliation policies are not established by this change and must not be inferred. Relevant regression tests: `src/convex/__tests__/aiReading.test.ts`, `aiReadingReview.test.ts`, and `src/lib/__tests__/ai-meter.test.ts`.
