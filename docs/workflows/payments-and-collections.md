# Payments and collections

Payment records are implemented in Convex (`src/convex/payments.ts`) and surfaced in Bills/Collections/client views. A gateway SDK or webhook handler was not identified; `cash` and `transfer` are application-recorded collection methods, not verified provider settlement. Do not claim gateway settlement, refunds, or provider reconciliation.

Amounts are integer minor units. Collectors record only positive amounts within approved+pending bill reservations; tenant/platform admins approve or reject pending rows. Approved partial amounts transition bills to `partial` and reduce cached outstanding balance; pending rows reserve capacity but do not count as received. Bulk approval is capped at 500 per invocation and deduplicates IDs. Office settlement refuses unresolved pending collections. These database transitions write events.

Outstanding policy questions: overpayment credits, reversals/refunds, cash reconciliation, and history retention. These were not invented or changed.
