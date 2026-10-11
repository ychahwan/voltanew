# Domain model

Schema tables observed in `src/convex/schema.ts` include auth users, tenants, settings, cabinets, zone staff assignments, clients, TV cables, switches, readings, bills, counters, payments, events, uploads, expense categories/expenses, tasks/templates, message templates/logs, notifications, analyst runs, and job logs.

The schema is the authoritative source for fields and unions. Financial amounts use the repository's existing integer/minor-unit conventions in relevant flows; do not alter representation or tariff formulas without tracing every consumer and tests. Readings connect switches, periods, and client billing. AI uploads are evidence/proposals; a human approval is now required before a proposal creates a reading.

Exact table-by-table lifecycle documentation is still in progress. Do not infer soft-delete, retention, invoice immutability, or settlement policy from names alone.
