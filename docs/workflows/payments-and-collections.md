# Payments and collections

Payment records are implemented in Convex (`src/convex/payments.ts`) and surfaced in Bills/Collections/client views. A gateway SDK or webhook handler was not identified; `cash` and `transfer` are application-recorded collection methods, not verified provider settlement. Do not claim gateway settlement, refunds, or provider reconciliation.

Amounts are integer minor units. Collectors record only positive amounts within approved+pending bill reservations; tenant/platform admins approve or reject pending rows. Approved partial amounts transition bills to `partial` and reduce cached outstanding balance; pending rows reserve capacity but do not count as received. Bulk approval is capped at 500 per invocation and deduplicates IDs. Office settlement refuses unresolved pending collections. These database transitions write events.

On the Collections screen, tenant/platform admins can select multiple visible pending or rejected rows and delete them after confirmation. The backend validates the full tenant-scoped selection, caps each transaction at 100 distinct rows, rejects approved rows and stale IDs before any write, and emits a `payment.deleted` event per removed record. The UI submits larger selections in sequential batches and reports partial progress if a later batch fails. Approved payments remain in financial history; reversing settled money still needs a separately defined policy. Deleting pending rows releases their unapproved bill reservation without changing approved totals or bill status.

Outstanding policy questions: overpayment credits, reversals/refunds, cash reconciliation, and history retention. These were not invented or changed.
