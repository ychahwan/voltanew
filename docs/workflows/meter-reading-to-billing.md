# Meter photo to billing

## Confirmed path

Upload records are stored in `uploads`; OCR/model parsing is in `src/lib/ai-meter.ts` and processing orchestration in `src/convex/aiReading.ts`. Readings are stored separately and feed billing workflows. Previously OCR wrote readings directly, allowing unreviewed AI output into billable data.

## Current behavior after this change

AI processing stores extracted meter values as upload proposals (`status: review`). Authorized upload managers can approve or reject each proposal. Proposal generation and approval both require an active consumption-billed switch; approval also validates tenant/cabinet/client relationships, rejects an existing switch-period reading, inserts the reading through the shared chronological chain writer, updates proposal/upload state, and writes an event. This mirrors the manual worksheet's active-consumption eligibility, preventing fixed-billing or newly suspended switches from acquiring billable meter reads through stale AI proposals. Rejection creates no reading. Upload periods require an integer month and a year from 1900 through 9999. Existing uploads remain compatible because proposal fields are optional and no migration was run.

Manual worker triggering is tenant-scoped to the authenticated operator; the scheduled worker continues to process the shared queue. Upload file ownership itself is not yet cryptographically bound to the caller that generated an upload URL.

The mobile meter-photo and task-image upload callers pass the returned short-lived upload-intent ID when attaching the uploaded object. The response body is parsed from `unknown` and checked for a string storage ID. Task image mutation inputs normalize that string to a Convex storage ID server-side before validating/consuming the matching intent; malformed references are rejected before writes. Native upload URLs remain bearer capabilities, and unattached files still lack a discoverable cleanup path.

Manual entry, worksheet edits, imports, and reading deletion now re-derive later deltas, preventing stale `prevValue/kWh` after out-of-order changes. Existing generated bill snapshots are intentionally not rewritten.

Client Detail shows the source photo thumbnail for approved AI readings only when the upload, period, cabinet tenant, and approved proposal-to-reading link still match. Photo URLs are not returned to customer portal users because a cabinet image may expose neighboring meters; staff can open the thumbnail in an accessible dialog. Missing/deleted source objects render as unavailable rather than fabricating provenance.

The model output remains untrusted; validate every field. Period ordering, rollover/replacement, manual correction, and invoice reconciliation policies are not established by this change and must not be inferred. Relevant regression tests: `src/convex/__tests__/aiReading.test.ts`, `aiReadingReview.test.ts`, and `src/lib/__tests__/ai-meter.test.ts`.
