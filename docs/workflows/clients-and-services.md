# Clients and services

Clients connect to infrastructure and billing records through IDs in the Convex schema. Relevant starting points are client list/detail pages, cabinet/network handlers, readings, bills, and payments. Trace current lifecycle behavior from actual handlers before changing onboarding, reassignment, archival, or balances.

Open audit work: document exact client assignment invariants, de-duplication/merge policy, soft deletion/reference retention, and the cross-page canonical balance calculation. Do not infer these from UI affordances alone.

## Client portal identity invariant

`clients.linkUser` links only an existing same-tenant `customer` user, and that account may be linked to at most one client. Linking cannot demote staff. To transfer a portal identity, an authorized operator must unlink the old client first; concurrent uniqueness behavior still needs Convex-runtime verification.

Tenant-scoped reads reject authenticated accounts without an assigned role. Staff client reads require one of the declared staff roles; the customer profile query is limited to customer-role accounts.

Customer calls to `settings.get` retain public display fields (currency, service status, and theme) but do not receive AI prompts/provider/model configuration, switch catalogs, zone lists, or secret-presence hints.

Client Detail reads normalize the route ID through Convex before loading related data; malformed IDs return the not-found state. Approved AI readings can expose their source photo to staff only after the stored upload/proposal relationship and tenant are verified. Portal customers see reading values but not cabinet source images.

Client Detail bill enrichment is bounded to 1,000 linked bill records and a shared 8,000-payment budget. It withholds all accumulated totals and settlement controls if either ceiling is exceeded or a linked bill's tenant does not match the client. The public bill-detail query also caps payment enrichment at 8,000. These are intentionally unavailable states, not partial balances; a cursor-based history/aggregate path is needed for larger histories.

Tenant/platform admins can clear the client detail audit timeline. Direct client events are removed; the client association is detached from current cable/switch events while the original event remains in asset history. Older assignment history is unaffected. The operation is explicitly confirmed, bounded, and itself audited. It does not delete the client, service assets, meter readings, bills, or payments. Event-retention/legal policy remains unspecified; use only where the existing admin history-clearing policy permits it.

## Legacy balance cache review

`clients.balanceDue` remains a denormalized cache used by some existing billing and messaging paths. Tenant/platform admins can inspect one client at a time in Settings; the preview is read-only. Applying a correction re-reads bills and payments in the mutation, compares both results with the displayed preview, updates only the cached balance, and writes a `client.balance_reconciled` event. No historical bill or payment changes. This flow has not been run against production data. It refuses individual client histories above 8,000 bill/payment records; those require a separately reviewed aggregate design.
