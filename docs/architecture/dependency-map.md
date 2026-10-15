# Cross-feature dependency map

## Financial view/change impact

`clients` + `cabinets/switches/tvCables` + `readings` + tenant `settings` → `bills.generateForPeriod` → stored bill amount/lines. `payments.record` creates a pending reservation; `payments.approve/approveMany` creates approved money, updates bill status and recalculates client balance. `bills.overrideStatus` reconciles synthetic office payments and `bills.voidBill` now refuses any recorded collection. Bills, Collections, Client Detail, Overview/Analyst, reminders and printable statements are downstream consumers; changes to money/status semantics must review all of them. `payments.listWithBill` also joins client network position for Collections; each join needs tenant verification. Runtime concurrency and full-tenant query scale remain unverified.

```text
src/main.tsx routes
  -> pages/components/hooks (src/pages, src/components, src/lib)
  -> generated api references (src/convex/_generated/api)
  -> public Convex functions (src/convex/*.ts)
  -> schema tables/indexes (src/convex/schema.ts)
  -> external providers/storage (AI, WhatsApp, Convex storage)

Readings -> switches/clients -> bills -> payments/collections -> balances/reports
Uploads -> AI OCR proposal -> authorized human review -> readings -> billing
Tenant/user/role helpers -> all sensitive public handlers
Settings -> pricing defaults, AI provider credentials, tenant behavior
Events/history -> sensitive-operation audit trail
```

Changing balance/payment logic requires review of Bills, Client Detail, Collections, Overview, and Analyst. Changing a reading path requires review of Uploads, Readings, bill generation, and period duplicate behavior. Changing role/tenant helpers requires reviewing every public handler. This map is a dependency prompt, not proof every edge has been tested.
