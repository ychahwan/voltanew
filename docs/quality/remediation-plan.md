# Remediation plan

## Next

1. Continue handler-by-handler authorization review and add denied-access tests for clients, cabinets/network, users/tenants, settings, tasks, expenses, and history; `authorization-matrix.md` has targeted entries but remains partial.
2. Add Convex-runtime integration tests for concurrent bill/payment/read operations, bulk approval, settlement, and scheduled retries; current handler tests use local database doubles.
3. Evaluate whether stronger binding than native Convex bearer upload URLs is warranted, and define cleanup for failed/unattached uploads. A one-use short-lived tenant/user/purpose intent now gates attachment across AI readings, cabinets, expenses, and tasks; indexed reference checks protect shared blobs during asset/tenant deletion. See known issues for remaining limits.
4. Review Analyst provider retention/configuration, timeouts/retries, and adversarial prompt-injection cases; provider-field minimization and tenant scope are now enforced in code.
5. Confirm business rules for meter rollover, fractional meters, corrected readings vs already-open bills, overpayment credit, refunds, and audit retention.
6. Document and test client/infrastructure assignment, status transitions, and history-retention invariants.
7. Expand route inventory with each page's query/mutation dependencies, loading/error/empty behavior, and consumer tests.
8. Reduce lint warnings in focused batches; changed backend paths are currently warning-free. Avoid unrelated bulk cleanup.

Production migration/deployment/payment actions remain out of scope absent explicit approval.
