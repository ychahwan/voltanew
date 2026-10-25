# Clients and services

## Client profile validation

Public create/update and internal seed writers share server-side normalization for required name/address, optional profile fields, configured length limits, and phone normalization. Blank required values and over-limit values fail before client-code reservation or writes. Optional whitespace-only values are stored as absent. Existing stored profiles are not rewritten by this validation.

Clients connect to infrastructure and billing records through IDs in the Convex schema. Relevant starting points are client list/detail pages, cabinet/network handlers, readings, bills, and payments. Trace current lifecycle behavior from actual handlers before changing onboarding, reassignment, archival, or balances.

Open audit work: document exact client assignment invariants, de-duplication/merge policy, soft deletion/reference retention, and the cross-page canonical balance calculation. Do not infer these from UI affordances alone.

## Client portal identity invariant

`clients.linkUser` links only an existing same-tenant `customer` user, and that account may be linked to at most one client. Linking cannot demote staff. A missing phone and a phone owned by another workspace produce the same generic response, so the global phone index cannot be used to enumerate cross-tenant accounts. Link history does not retain the phone number. To transfer a portal identity, an authorized operator must unlink the old client first; concurrent uniqueness behavior still needs Convex-runtime verification.

The internal demo linker follows the same ownership invariant: it requires an existing same-tenant customer and an unclaimed or same-client link, and it never changes the account role or tenant. It is not a public account-transfer mechanism.

Customer-facing client, bill, and payment reads resolve the portal link through the bounded `by_tenant_user` index. The lookup returns a client only when exactly one row matches the authenticated user's tenant and ID; malformed foreign links cannot mask the local row, while duplicate local links fail closed. This index is additive and must be included in deployment rollout; live legacy records were not audited.

Tenant-scoped reads reject authenticated accounts without an assigned role. Staff client reads require one of the declared staff roles; the customer profile query is limited to customer-role accounts.

The Clients directory supports bounded indexed code/phone/name search and a 25-row cursor. When an exact client code or phone is combined with a zone/cabinet selector, `clients.findDirectoryMatch` resolves the one tenant-owned client and checks its bounded service links directly, so the operator does not need to advance through unrelated pages. General zone/cabinet selector filtering remains local to loaded cursor pages; a scalable reverse relationship query/index and exact filtered counts are still open.

Customer calls to `settings.get` retain public display fields (currency, service status, and theme) but do not receive AI prompts/provider/model configuration, switch catalogs, zone lists, or secret-presence hints.

Client Detail reads normalize the route ID through Convex before loading related data; malformed IDs return the not-found state. Approved AI readings can expose their source photo to staff only after the stored upload/proposal relationship and tenant are verified. Portal customers see reading values but not cabinet source images.

Client Detail bill enrichment is bounded to 1,000 linked bill records and a shared 8,000-payment budget. It withholds all accumulated totals and settlement controls if either ceiling is exceeded or a linked bill's tenant does not match the client. The public bill-detail query also caps payment enrichment at 8,000. These are intentionally unavailable states, not partial balances; a cursor-based history/aggregate path is needed for larger histories.

Client Detail has internal Notes and History tabs for office operators and tenant/platform administrators. Cabinet Detail has an internal Notes tab for field operators, office operators, and tenant/platform administrators. Notes are separate, tenant-scoped records, page in batches of 25, and can be added, edited, or deleted by the same roles that can manage the corresponding notes. Deletion removes only that note and writes an actor-attributed event without the note body; other timeline history and the client/cabinet remain intact. Parent and note IDs are checked together, so a note cannot be deleted through another client or cabinet. Customer portal reads do not expose this table. Tenant deletion and platform demo purge include note rows. Notes remain after client archival. Notes on a permanently removed cabinet remain retained; a retrieval/retention workflow is still needed for those orphaned notes.

Archiving a client blocks new collections and prevents changes to that client's bills (office settlement, overrides, single/bulk void, and deletion) and waiver changes on the client, its TV cables, and its switches. A client cannot be archived and have its waiver changed in the same request. Bill and payment history remains readable. Payment approval, rejection, removal, and bill-affecting mutations are denied server-side while the linked client is archived. The Bills and Client Detail screens suppress or disable the corresponding archived-client actions. Reactivating a client restores the normal workflows.

The Clients directory also disables payment-waiver actions for archived rows; both directory and Client Detail handlers guard the action before mutation dispatch. Convex remains authoritative if the client becomes archived after the page data was loaded.

Tenant/platform admins can clear the client detail audit timeline. Direct client events are removed; the client association is detached from current cable/switch events while the original event remains in asset history. Client, cabinet, and switch history queries use tenant-leading event indexes before applying bounds, so corrupt foreign events cannot crowd out local history or block a clear operation. The operation is explicitly confirmed, bounded, and itself audited. It does not delete the client, service assets, meter readings, bills, or payments. Event-retention/legal policy remains unspecified; use only where the existing admin history-clearing policy permits it. `events.by_tenant_client_entity` is additive and must be built during deployment before client-linked history paths are available.

## Legacy balance cache review

`clients.balanceDue` remains a denormalized cache used by some existing billing and messaging paths. Tenant/platform admins can inspect one client at a time in Settings; the preview is read-only. Applying a correction re-reads bills and payments in the mutation, compares both results with the displayed preview, updates only the cached balance, and writes a `client.balance_reconciled` event. No historical bill or payment changes. This flow has not been run against production data. It refuses individual client histories above 8,000 bill/payment records; those require a separately reviewed aggregate design.
# Client portal onboarding recovery

Client creation validates portal-only phone and temporary-password requirements before inserting the customer. Portal account creation and client linking are separate Auth/Convex operations; if either fails after the client row is saved, the UI closes and clears the form and warns operators to inspect the Users directory and client link before retrying. It does not automatically delete the customer or auth account because the provider result may be uncertain.

## Portal account removal

Tenant admins may delete a non-admin account in their tenant; platform admins may delete eligible tenant accounts but cannot delete another platform-admin account through this workflow. Self-deletion and deleting the last tenant admin are rejected. For a linked customer portal account, the Users screen allows either archiving the linked client or leaving the client active but unlinked. Bills, payments, readings, tasks, and audit history are retained; this is account removal, not customer erasure. The public action and internal mutation refuse to proceed once irreversible tenant deletion has started. Convex-runtime tests cover the public action path, tenant isolation, lock behavior, and preserved financial records; Auth-provider failure recovery and purge concurrency still need disposable-deployment verification.

## Portal account removal

Tenant admins may delete a non-admin account in their tenant; platform admins may delete eligible tenant accounts but cannot delete another platform-admin account through this workflow. Self-deletion and deleting the last tenant admin are rejected. For a linked customer portal account, the Users screen allows either archiving the linked client or leaving the client active but unlinked. Bills, payments, readings, tasks, and audit history are retained; this is account removal, not customer erasure. The public action and internal mutation refuse to proceed once irreversible tenant deletion has started. Convex-runtime tests cover the public action path, tenant isolation, lock behavior, and preserved financial records; Auth-provider failure recovery and purge concurrency still need disposable-deployment verification.
