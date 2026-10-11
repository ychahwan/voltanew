# Engineering decisions

## 2026-10-11 — Human approval boundary for AI meter readings

- Context: OCR output was inserted directly into billable readings and downstream billing consumes readings.
- Options: leave automatic insertion; add a review/proposal state; or build a larger approval subsystem.
- Decision: add backward-compatible optional proposals on uploads and explicit approve/reject mutations, preserving existing tables and billing logic.
- Trade-offs: requires operator review and UI workflow; avoids silently treating uncertain AI output as authoritative. No data migration or historical rewrite.
- Affected: `src/convex/schema.ts`, `aiReading.ts`, `src/lib/ai-meter.ts`, Uploads page, translations, tests.

## 2026-10-11 — Persist concise repository memory

- Context: no root `AGENTS.md` or established architecture docs were found during discovery.
- Decision: create a short navigation/safety contract and focused inventory/workflow documents. Mark incomplete audit areas explicitly instead of implying completeness.

## 2026-10-11 — Canonical partial-payment balance and meter-chain recomputation

- Context: source defines `clients.balanceDue` as total outstanding and recalculates per-bill due from approved payments in the bill override path; ordinary payment approval did not keep this cache aligned. Meter records store cumulative values plus derived previous/delta fields, but edits and deletions did not rebase later readings.
- Decision: compute client balance from non-void bill totals less approved payment amounts; update bill partial/paid state on approval. Re-derive reading deltas in chronological order after insert/edit/delete.
- Trade-offs: recalculation scans a client's bill/payment history; unusually large client histories may need bounded rollups. No historical customer-data backfill ran. Existing generated bill line snapshots remain immutable; business owners must decide whether to regenerate open bills after meter corrections.
- Affected: `src/convex/clientBalance.ts`, `payments.ts`, `bills.ts`, `readings.ts`, `aiReading.ts`, `src/lib/reading-chain.ts`, tests and workflow docs.
