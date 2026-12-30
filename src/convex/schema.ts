import { authTables } from "@convex-dev/auth/server";
import { defineSchema, defineTable } from "convex/server";
import { Infer, v } from "convex/values";

// ── Roles ────────────────────────────────────────────────────────────────────
export const ROLES = {
  PLATFORM_ADMIN: "platform_admin",
  TENANT_ADMIN: "tenant_admin",
  OFFICE_OPERATOR: "office_operator",
  FIELD_OPERATOR: "field_operator",
  COLLECTOR: "collector",
  CUSTOMER: "customer",
} as const;

export const roleValidator = v.union(
  v.literal(ROLES.PLATFORM_ADMIN),
  v.literal(ROLES.TENANT_ADMIN),
  v.literal(ROLES.OFFICE_OPERATOR),
  v.literal(ROLES.FIELD_OPERATOR),
  v.literal(ROLES.COLLECTOR),
  v.literal(ROLES.CUSTOMER),
);
export type Role = Infer<typeof roleValidator>;

// ── Currencies ───────────────────────────────────────────────────────────────
export const CURRENCIES = { USD: "USD", LBP: "LBP" } as const;
export const currencyValidator = v.union(v.literal("USD"), v.literal("LBP"));

// ── Switch / electricity types ───────────────────────────────────────────────
// Switch types are a per-tenant, admin-managed catalog (settings.switchTypes):
// each type = { capacity: number (amperes), kind: "mono" | "triphase",
// fixedCost?: cents }. switches.type stores the canonical label derived from
// those attributes ("10A", "30A-3Φ") — see src/lib/switch-types.ts.
export const switchKindValidator = v.union(
  v.literal("mono"),
  v.literal("triphase"),
);
export const switchTypeDefValidator = v.object({
  capacity: v.number(), // amperes, positive integer
  kind: switchKindValidator,
  fixedCost: v.optional(v.number()), // LBP cents/month for fixed-mode billing
});

export const SWITCH_BILLING_MODES = {
  FIXED: "fixed",
  CONSUMPTION: "consumption",
} as const;
export const switchBillingModeValidator = v.union(
  v.literal("fixed"),
  v.literal("consumption"),
);
export type SwitchBillingMode = Infer<typeof switchBillingModeValidator>;

// ── Bill / payment lifecycle ─────────────────────────────────────────────────
// Valid bill statuses. "draft" was removed: nothing ever wrote it (bills are
// created directly as "open"), so the UI filter only ever showed dead state.
export const BILL_STATUSES = ["open", "partial", "paid", "void"] as const;
export const billStatusValidator = v.union(
  ...BILL_STATUSES.map((s) => v.literal(s)),
);
export type BillStatus = Infer<typeof billStatusValidator>;

export const PAYMENT_STATUSES = ["pending", "approved", "rejected"] as const;
export const paymentStatusValidator = v.union(
  ...PAYMENT_STATUSES.map((s) => v.literal(s)),
);
export type PaymentStatus = Infer<typeof paymentStatusValidator>;

const schema = defineSchema(
  {
    // default auth tables using convex auth.
    ...authTables, // do not remove or modify

    users: defineTable({
      name: v.optional(v.string()),
      image: v.optional(v.string()),
      email: v.optional(v.string()),
      emailVerificationTime: v.optional(v.number()),
      isAnonymous: v.optional(v.boolean()),

      // phone-first authentication
      phone: v.optional(v.string()), // E.164, unique credential id for "phonepassword" provider
      phoneVerificationTime: v.optional(v.number()),
      mustChangePassword: v.optional(v.boolean()),

      role: v.optional(roleValidator),
      tenantId: v.optional(v.id("tenants")), // null => platform admin / unassigned
    })
      .index("email", ["email"])
      .index("phone", ["phone"])
      // Staff/directory lookups and per-tenant user listings filter by tenant
      // first — without this Convex would full-scan the users table.
      .index("by_tenant", ["tenantId"])
      .index("by_tenant_role", ["tenantId", "role"])
      // Bootstrap checks only whether any account already has a role; a role
      // index avoids scanning the full user directory at first deployment.
      .index("by_role", ["role"])
      .index("by_tenant_phone", ["tenantId", "phone"])
      .index("by_tenant_role_phone", ["tenantId", "role", "phone"])
      .index("by_role_phone", ["role", "phone"])
      .index("by_tenant_email", ["tenantId", "email"])
      .index("by_tenant_role_email", ["tenantId", "role", "email"])
      .index("by_role_email", ["role", "email"])
      .searchIndex("search_name", {
        searchField: "name",
        filterFields: ["tenantId", "role"],
      }),

    // Singleton platform policy. Missing row defaults event recording to on.
    platformSettings: defineTable({
      key: v.literal("global"),
      eventsEnabled: v.boolean(),
      updatedAt: v.number(),
      updatedBy: v.id("users"),
    }).index("by_key", ["key"]),

    // ── Tenancy ──────────────────────────────────────────────────────────────
    tenants: defineTable({
      name: v.string(),
      createdAt: v.number(),
      // Temporary phone claim prevents concurrent tenant onboarding from
      // creating multiple workspaces for the same administrator identity.
      // Kept after uncertain Auth outcomes until an operator inspects the
      // workspace; cleared only after setup completes.
      provisioningAdminPhone: v.optional(v.string()),
      provisioningActorId: v.optional(v.id("users")),
      provisioningStartedAt: v.optional(v.number()),
      // Soft-archive flag (platform admin only). Non-platform members are
      // blocked by requireTenantId/assertTenantActive; platform admins retain
      // access so they can inspect or restore the workspace.
      archived: v.optional(v.boolean()),
      archivedAt: v.optional(v.number()),
      // Set before chunked permanent deletion so tenant members and platform
      // workspace contexts cannot write new rows while cleanup is in flight.
      deletionStartedAt: v.optional(v.number()),
    })
      .index("by_name", ["name"])
      .index("by_provisioning_admin_phone", ["provisioningAdminPhone"]),

    // ── Settings (one row per tenant) ────────────────────────────────────────
    settings: defineTable({
      tenantId: v.id("tenants"),
      currency: currencyValidator, // UI display preference: USD | LBP
      defaultCablePrice: v.number(), // USD cents per month
      kwhRate: v.optional(v.number()), // LBP cents per kWh
      // Fixed monthly cost charged once per active electricity switch on the
      // bill (infrastructure fee), on top of the switch's own price/kWh.
      switchFixedCost: v.optional(v.number()), // LBP cents/month per switch
      // Generation-time conversion rate: LBP per 1 USD.
      usdToLbpRate: v.optional(v.number()), // LBP per 1 USD
      stationStatus: v.union(
        v.literal("operational"),
        v.literal("maintenance"),
        v.literal("offline"),
      ),
      billDueDays: v.optional(v.number()), // days after period start when a bill becomes overdue
      // Shared web/mobile bill statement paper size, in landscape millimeters.
      receiptPaperWidthMm: v.optional(v.number()),
      receiptPaperHeightMm: v.optional(v.number()),
      // ── TVA / VAT (optional) ─────────────────────────────────────────────
      // Off by default: tenants that don't charge VAT never see it on bills.
      vatEnabled: v.optional(v.boolean()),
      vatRatePercent: v.optional(v.number()), // 0..100, e.g. 10 = 10%
      // Dynamic switch-type catalog (Settings → Electricity). Each entry is
      // { capacity, kind: "mono" | "triphase", fixedCost? }; switches pick
      // from these and fixed-mode bills price via the type's fixedCost.
      // (Replaced the legacy switchTypePrices map — purged.)
      switchTypes: v.optional(v.array(switchTypeDefValidator)),
      // ── AI agent customization (per tenant) ───────────────────────────
      // "gemini" (default) or the official OpenAI API.
      aiProvider: v.optional(v.union(v.literal("gemini"), v.literal("openai"))),
      // Optional per-tenant Gemini API key — overrides the platform env
      // GEMINI_API_KEY when set. Write-only: mutations accept it, queries
      // must never return it (only a boolean hint that it's configured).
      geminiApiKey: v.optional(v.string()),
      // Optional per-tenant OpenAI-compatible key (sk-… / sk-proj-…) —
      // overrides the platform env OPENAI_API_KEY when set. Write-only,
      // same rules as the Gemini key.
      openaiApiKey: v.optional(v.string()),
      // Optional explicit official OpenAI base URL. Empty uses the official
      // endpoint; custom gateways are rejected to prevent SSRF/key exfiltration.
      openaiBaseUrl: v.optional(v.string()),
      aiModel: v.optional(v.string()), // e.g. gemini-flash-latest or gpt-4o-mini
      aiPromptExtra: v.optional(v.string()), // extra instructions for the vision prompt
      // ── Distribution zones (drives the cabinet form + map filters) ────
      zones: v.optional(v.array(v.string())), // e.g. ["Zone A — North", "Zone B — South"]
      // Once the tenant admin removes a predefined expense category, the
      // seed must never re-insert it on page load (admin intent wins).
      expenseTemplateDisabled: v.optional(v.boolean()),
      // Predefined expense categories have been seeded at least once for this
      // tenant (guards the StrictMode double-fire ensureTemplate race).
      expenseTemplateSeeded: v.optional(v.boolean()),
      // ── Per-tenant WhatsApp (Meta Cloud API) credentials ───────────────
      // When set, these override the platform env for this tenant's sends.
      // Write-only: mutations accept them, queries never return them (only
      // a hasWhatsappCredentials boolean hint).
      // WhatsApp Business Account phone-number id (numeric) + permanent
      // access token. Messages are sent from the business number tied to
      // this phone-number id via graph.facebook.com. The from-number is the
      // display number for that id (E.164) — shown in the UI for clarity.
      whatsappPhoneNumberId: v.optional(v.string()),
      whatsappAccessToken: v.optional(v.string()),
      whatsappFromNumber: v.optional(v.string()),
      businessPhoneNumbers: v.optional(v.array(v.string())),
      // ── Appearance ─────────────────────────────────────────────────
      // Which app theme this tenant uses. Validated in settings.update
      // against the THEME_IDS whitelist (src/lib/themes.ts); applied
      // app-wide via <html data-theme> in AppShell.
      theme: v.optional(v.string()),
    }).index("by_tenant", ["tenantId"]),

    // ── Distribution network ─────────────────────────────────────────────────
    cabinets: defineTable({
      tenantId: v.id("tenants"),
      kind: v.union(
        v.literal("tv"),
        v.literal("electricity"),
        v.literal("internet"),
      ),
      name: v.string(),
      code: v.string(),
      location: v.string(),
      zone: v.optional(v.string()), // distribution zone, e.g. "Zone A — North"
      parentCabinetId: v.optional(v.id("cabinets")), // upstream cabinet this one is fed from
      gpsLat: v.optional(v.number()),
      gpsLng: v.optional(v.number()),
      status: v.union(
        v.literal("operational"),
        v.literal("maintenance"),
        v.literal("offline"),
      ),
      // Optional photo (meter/cabinet image, e.g. from the AI reading flow)
      photoStorageId: v.optional(v.id("_storage")),
    })
      .index("by_tenant", ["tenantId"])
      .index("by_tenant_code", ["tenantId", "code"])
      .index("by_tenant_kind_code", ["tenantId", "kind", "code"])
      .index("by_tenant_status_code", ["tenantId", "status", "code"])
      .index("by_tenant_kind_status_code", [
        "tenantId",
        "kind",
        "status",
        "code",
      ])
      .index("by_tenant_name", ["tenantId", "name"])
      .index("by_tenant_kind_name", ["tenantId", "kind", "name"])
      .index("by_tenant_status_name", ["tenantId", "status", "name"])
      .index("by_tenant_kind_status_name", [
        "tenantId",
        "kind",
        "status",
        "name",
      ])
      .searchIndex("search_name", {
        searchField: "name",
        filterFields: ["tenantId", "kind", "status"],
      })
      .searchIndex("search_code", {
        searchField: "code",
        filterFields: ["tenantId", "kind", "status"],
      })
      .index("by_parent", ["parentCabinetId"])
      .index("by_storage", ["photoStorageId"]),

    // Staff assigned to a distribution ZONE (configured in settings.zones):
    // collectors (record payments from clients in the zone) and field
    // operators (maintenance, readings). One row per (zone, user).
    zoneStaffAssignments: defineTable({
      tenantId: v.id("tenants"),
      zone: v.string(), // matches an entry in settings.zones
      userId: v.id("users"),
      // "collector" | "field" — what the person does in this zone
      kind: v.union(v.literal("collector"), v.literal("field")),
      createdAt: v.number(),
    })
      .index("by_tenant_zone", ["tenantId", "zone"])
      .index("by_tenant_zone_user", ["tenantId", "zone", "userId"])
      .index("by_user", ["userId"])
      .index("by_tenant", ["tenantId"]),

    clients: defineTable({
      tenantId: v.id("tenants"),
      name: v.string(),
      family: v.optional(v.string()),
      address: v.string(),
      building: v.optional(v.string()),
      street: v.optional(v.string()),
      code: v.string(), // client account code, e.g. CL-000123
      phone: v.optional(v.string()), // contact phone (E.164 when provided)
      status: v.union(
        v.literal("active"),
        v.literal("suspended"),
        v.literal("archived"),
      ),
      userId: v.optional(v.id("users")), // linked portal user (customer role)
      waived: v.optional(v.boolean()), // true = exempt from bill generation entirely
      // denormalized realtime balances, kept in sync with bills/payments
      balanceDue: v.number(),
      createdAt: v.number(),
    })
      .index("by_tenant", ["tenantId"])
      .index("by_tenant_status", ["tenantId", "status"])
      .index("by_tenant_code", ["tenantId", "code"])
      .index("by_tenant_status_code", ["tenantId", "status", "code"])
      .index("by_tenant_name_family", ["tenantId", "name", "family"])
      .index("by_tenant_status_name_family", [
        "tenantId",
        "status",
        "name",
        "family",
      ])
      .index("by_tenant_phone", ["tenantId", "phone"])
      .index("by_tenant_status_phone", ["tenantId", "status", "phone"])
      .index("by_tenant_user", ["tenantId", "userId"])
      .index("by_user", ["userId"])
      .searchIndex("search_name", {
        searchField: "name",
        filterFields: ["tenantId", "status"],
      })
      .searchIndex("search_family", {
        searchField: "family",
        filterFields: ["tenantId", "status"],
      })
      .searchIndex("search_code", {
        searchField: "code",
        filterFields: ["tenantId", "status"],
      }),

    // Private operational notes. Notes are separate, appendable records so
    // they cannot enlarge client/cabinet documents or overwrite domain data.
    // They are intentionally unavailable to customer portal queries.
    internalNotes: defineTable({
      tenantId: v.id("tenants"),
      clientId: v.optional(v.id("clients")),
      cabinetId: v.optional(v.id("cabinets")),
      body: v.string(),
      createdAt: v.number(),
      createdBy: v.id("users"),
      updatedAt: v.optional(v.number()),
      updatedBy: v.optional(v.id("users")),
    })
      .index("by_tenant_client_created", ["tenantId", "clientId", "createdAt"])
      .index("by_tenant_cabinet_created", [
        "tenantId",
        "cabinetId",
        "createdAt",
      ])
      .index("by_tenant", ["tenantId"]),

    internetPlans: defineTable({
      tenantId: v.id("tenants"),
      name: v.string(),
      allowanceGb: v.number(),
      monthlyPrice: v.number(),
      currency: v.optional(currencyValidator), // Legacy plans without a source currency use USD.
      retired: v.boolean(),
    }).index("by_tenant", ["tenantId"]),
    internetCables: defineTable({
      planAssignments: v.optional(
        v.array(
          v.object({
            effectiveMonth: v.string(),
            planId: v.id("internetPlans"),
          }),
        ),
      ),
      tenantId: v.id("tenants"),
      clientId: v.id("clients"),
      cabinetId: v.id("cabinets"),
      planId: v.id("internetPlans"),
      code: v.string(),
      activationDate: v.string(),
      status: v.union(
        v.literal("active"),
        v.literal("suspended"),
        v.literal("archived"),
      ),
      waived: v.optional(v.boolean()),
    })
      .index("by_tenant_code", ["tenantId", "code"])
      .index("by_tenant_status_code", ["tenantId", "status", "code"])
      .index("by_client", ["clientId"])
      .index("by_cabinet", ["cabinetId"])
      .searchIndex("search_code", {
        searchField: "code",
        filterFields: ["tenantId", "status"],
      }),

    // TV distribution cables assigned to a client
    tvCables: defineTable({
      activationDate: v.optional(v.string()),
      tenantId: v.id("tenants"),
      cabinetId: v.id("cabinets"), // tv cabinet
      clientId: v.id("clients"),
      code: v.string(),
      price: v.optional(v.number()), // cents; falls back to settings.defaultCablePrice
      priceMode: v.optional(
        v.union(
          v.literal("official"),
          v.literal("fixed"),
          v.literal("percent"),
        ),
      ),
      percentOf: v.optional(v.number()), // when priceMode=percent: % of official price
      waived: v.optional(v.boolean()), // true = excluded from billing
      status: v.union(
        v.literal("active"),
        v.literal("suspended"),
        v.literal("archived"),
      ),
    })
      .index("by_tenant", ["tenantId"])
      .index("by_cabinet", ["cabinetId"])
      .index("by_cabinet_code", ["cabinetId", "code"])
      .index("by_client", ["clientId"])
      .index("by_client_status", ["clientId", "status"])
      .index("by_tenant_code", ["tenantId", "code"])
      .index("by_tenant_status_code", ["tenantId", "status", "code"])
      .searchIndex("search_code", {
        searchField: "code",
        filterFields: ["tenantId", "status"],
      }),

    // Electricity switches assigned to a client, attached to an electricity cabinet
    switches: defineTable({
      activationDate: v.optional(v.string()),
      tenantId: v.id("tenants"),
      cabinetId: v.id("cabinets"), // electricity cabinet
      clientId: v.id("clients"),
      code: v.string(),
      cableCode: v.string(),
      type: v.string(), // canonical label from settings.switchTypes, e.g. "10A" / "30A-3Φ"
      billingMode: switchBillingModeValidator, // fixed | consumption
      price: v.optional(v.number()), // override cents for fixed mode
      priceMode: v.optional(
        v.union(
          v.literal("official"),
          v.literal("fixed"),
          v.literal("percent"),
        ),
      ),
      percentOf: v.optional(v.number()), // when priceMode=percent: % of official price
      waived: v.optional(v.boolean()), // true = excluded from billing
      status: v.union(
        v.literal("active"),
        v.literal("suspended"),
        v.literal("archived"),
      ),
    })
      .index("by_tenant", ["tenantId"])
      .index("by_tenant_billing_mode_code", ["tenantId", "billingMode", "code"])
      .index("by_cabinet", ["cabinetId"])
      .index("by_cabinet_code", ["cabinetId", "code"])
      .index("by_client", ["clientId"])
      .index("by_client_status", ["clientId", "status"])
      .index("by_tenant_code", ["tenantId", "code"])
      .index("by_tenant_billing_status_code", [
        "tenantId",
        "billingMode",
        "status",
        "code",
      ])
      .index("by_tenant_status_code", ["tenantId", "status", "code"])
      .index("by_tenant_type_code", ["tenantId", "type", "code"])
      .index("by_tenant_type_status_code", [
        "tenantId",
        "type",
        "status",
        "code",
      ])
      .index("by_tenant_billing_type_code", [
        "tenantId",
        "billingMode",
        "type",
        "code",
      ])
      .index("by_tenant_billing_type_status_code", [
        "tenantId",
        "billingMode",
        "type",
        "status",
        "code",
      ])
      .searchIndex("search_code", {
        searchField: "code",
        filterFields: ["tenantId", "type", "status", "billingMode"],
      }),

    // Monthly kWh readings taken by field operators
    readings: defineTable({
      tenantId: v.id("tenants"),
      switchId: v.id("switches"),
      clientId: v.id("clients"),
      year: v.number(),
      month: v.number(), // 1..12
      prevValue: v.number(),
      currValue: v.number(),
      kwh: v.number(),
      recordedBy: v.id("users"),
      createdAt: v.number(),
      // How this reading was captured: manual entry or AI-extracted from a photo
      via: v.optional(v.union(v.literal("manual"), v.literal("ai"))),
      uploadId: v.optional(v.id("uploads")),
    })
      .index("by_switch_period", ["switchId", "year", "month"])
      .index("by_tenant_period", ["tenantId", "year", "month"])
      .index("by_upload", ["uploadId"])
      .index("by_client", ["clientId"])
      .index("by_client_period", ["clientId", "year", "month"]),

    // ── Billing ──────────────────────────────────────────────────────────────
    bills: defineTable({
      tenantId: v.id("tenants"),
      clientId: v.id("clients"),
      year: v.number(),
      month: v.number(), // 1..12
      /**
       * Government-shared sequential bill number (per-tenant, monotonic).
       * Optional: bills created before this feature (or by legacy seeds) may
       * lack one until the numbering backfill assigns them.
       */
      number: v.optional(v.number()),
      currency: currencyValidator,
      lines: v.array(
        v.object({
          key: v.string(),
          label: v.string(),
          // `unitPrice`/`amount` are canonical LBP cents for new bills. Optional
          // dual fields preserve compatibility with historical bill snapshots.
          unitPrice: v.number(),
          quantity: v.number(),
          amount: v.number(),
          sourceCurrency: v.optional(currencyValidator),
          unitPriceUsd: v.optional(v.number()),
          amountUsd: v.optional(v.number()),
        }),
      ),
      total: v.number(),
      totalUsd: v.optional(v.number()),
      usdToLbpRate: v.optional(v.number()),
      kwh: v.optional(v.number()),
      status: billStatusValidator, // draft -> open -> paid (void)
      /**
       * Payment deadline in ms since epoch, stamped at generation from
       * settings.billDueDays. Used to flag/collect overdue bills.
       */
      dueDate: v.optional(v.number()),
      createdAt: v.number(),
      updatedAt: v.number(),
    })
      .index("by_tenant", ["tenantId"])
      .index("by_client_period", ["clientId", "year", "month"])
      .index("by_client_period_status", ["clientId", "year", "month", "status"])
      .index("by_tenant_period_status", ["tenantId", "year", "month", "status"])
      .index("by_client_status", ["clientId", "status"])
      .index("by_tenant_status", ["tenantId", "status"])
      .index("by_tenant_status_due", ["tenantId", "status", "dueDate"])
      .index("by_tenant_number", ["tenantId", "number"])
      .index("by_tenant_due", ["tenantId", "dueDate"]),

    // Durable cursor/checkpoint for large period bill generation. Each worker
    // transaction processes one bounded page and atomically advances cursor
    // with the created bills, so retries cannot skip clients or duplicate bills.
    billGenerationJobs: defineTable({
      tenantId: v.id("tenants"),
      startedBy: v.id("users"),
      year: v.number(),
      month: v.number(),
      status: v.union(
        v.literal("queued"),
        v.literal("processing"),
        v.literal("completed"),
        v.literal("failed"),
      ),
      cursor: v.optional(v.union(v.string(), v.null())),
      processedClients: v.number(),
      createdBills: v.number(),
      skippedBills: v.number(),
      createdAt: v.number(),
      updatedAt: v.number(),
      error: v.optional(v.string()),
    })
      .index("by_tenant_period_created", [
        "tenantId",
        "year",
        "month",
        "createdAt",
      ])
      .index("by_tenant_period_status", [
        "tenantId",
        "year",
        "month",
        "status",
      ]),

    // Atomic per-tenant counters (bill number, client code sequence, …)
    counters: defineTable({
      key: v.string(), // `${tenantId}:bill_number`
      value: v.number(), // last allocated value
    }).index("by_key", ["key"]),

    // Payments recorded by collectors; approved/rejected by admins
    payments: defineTable({
      tenantId: v.id("tenants"),
      billId: v.id("bills"),
      clientId: v.id("clients"),
      amount: v.number(), // cents, always positive
      currency: currencyValidator,
      method: v.union(v.literal("cash"), v.literal("transfer")),
      note: v.optional(v.string()),
      status: paymentStatusValidator, // pending -> approved | rejected
      collectedBy: v.id("users"), // collector
      reviewedBy: v.optional(v.id("users")), // tenant admin
      createdAt: v.number(),
      reviewedAt: v.optional(v.number()),
    })
      .index("by_bill", ["billId"])
      .index("by_bill_status", ["billId", "status"])
      .index("by_tenant_status", ["tenantId", "status"])
      .index("by_tenant_createdAt", ["tenantId", "createdAt"])
      .index("by_tenant_status_createdAt", ["tenantId", "status", "createdAt"])
      .index("by_tenant_collector_createdAt", [
        "tenantId",
        "collectedBy",
        "createdAt",
      ])
      .index("by_tenant_collector_status_createdAt", [
        "tenantId",
        "collectedBy",
        "status",
        "createdAt",
      ])
      .index("by_client_createdAt", ["clientId", "createdAt"])
      .index("by_client_tenant_createdAt", [
        "clientId",
        "tenantId",
        "createdAt",
      ])
      .index("by_client_tenant_status_createdAt", [
        "clientId",
        "tenantId",
        "status",
        "createdAt",
      ])
      .index("by_client_tenant_collector_createdAt", [
        "clientId",
        "tenantId",
        "collectedBy",
        "createdAt",
      ])
      .index("by_client_tenant_collector_status_createdAt", [
        "clientId",
        "tenantId",
        "collectedBy",
        "status",
        "createdAt",
      ])
      .index("by_collector", ["collectedBy", "status"])
      .index("by_client", ["clientId"]),

    // Outbox-style audit log; consumers tail it for realtime updates
    events: defineTable({
      tenantId: v.id("tenants"),
      type: v.string(), // bill.created, cabinet.status_changed, switch.updated, ...
      entity: v.string(), // "bills" | "payments" | "cabinets" | "clients" | "switches" | "tvCables" | ...
      entityId: v.string(), // generic: the _id of the entity row (any table)
      clientId: v.optional(v.id("clients")),
      actorId: v.optional(v.id("users")), // who made the change
      at: v.number(),
      summary: v.optional(v.string()),
    })
      .index("by_tenant_recent", ["tenantId"])
      // History page: price-change events are queried per (tenant, type) so
      // heavy bill.created traffic can't crowd them out of a recent-N scan.
      .index("by_tenant_type", ["tenantId", "type"])
      // Client Detail timeline reads assigned cable/switch events without an
      // asset-by-asset fan-out. Keep tenant first to prevent corrupt cross-tenant
      // clientId associations from crowding out the owning tenant's events.
      .index("by_tenant_client_entity", ["tenantId", "clientId", "entity"])
      .index("by_client_entity", ["clientId", "entity"])
      // Entity timelines must constrain tenant scope in the database range,
      // not read a guessed cross-tenant ID and filter it only in memory.
      .index("by_tenant_entity_entityId", ["tenantId", "entity", "entityId"])
      .index("by_entity", ["entity", "entityId"]),

    // ── AI meter-reading uploads ────────────────────────────────────────────
    // Field operators photograph/screenshot a cabinet and tag it to a month.
    // A scheduled job sends pending uploads to Gemini (vision) one-by-one,
    // extracts per-switch meter values, and inserts readings automatically.
    uploads: defineTable({
      tenantId: v.id("tenants"),
      cabinetId: v.id("cabinets"),
      year: v.number(),
      month: v.number(), // 1..12 — the period the photo is tagged to
      storageId: v.id("_storage"),
      mimeType: v.string(),
      status: v.union(
        v.literal("pending"),
        v.literal("processing"),
        v.literal("review"),
        v.literal("done"),
        v.literal("failed"),
      ),
      error: v.optional(v.string()),
      uploadedBy: v.id("users"),
      processedAt: v.optional(v.number()),
      // Crash-recovery limit for worker claims. Optional for existing uploads.
      processingAttempts: v.optional(v.number()),
      // number of readings the AI parse inserted
      readingsCreated: v.optional(v.number()),
      // AI extraction is a proposal only. An authorized operator approves or
      // rejects each row before it can become a billable reading.
      proposals: v.optional(
        v.array(
          v.object({
            switchId: v.id("switches"),
            switchCode: v.string(),
            meterValue: v.number(),
            confidence: v.optional(v.number()),
            status: v.union(
              v.literal("pending"),
              v.literal("approved"),
              v.literal("rejected"),
            ),
            reviewedBy: v.optional(v.id("users")),
            reviewedAt: v.optional(v.number()),
            readingId: v.optional(v.id("readings")),
          }),
        ),
      ),
      createdAt: v.number(),
    })
      .index("by_tenant", ["tenantId"])
      .index("by_status", ["status"]) // cron picks up `pending`
      .index("by_tenant_status", ["tenantId", "status"])
      .index("by_cabinet", ["cabinetId"])
      .index("by_cabinet_created_at", ["cabinetId", "createdAt"])
      .index("by_storage", ["storageId"]),

    // Short-lived ownership records for client → Convex storage uploads.
    // The bearer upload URL itself is not tied to an authenticated identity;
    // this row binds the subsequent attachment to its authenticated creator,
    // tenant, intended use, expiry, and one-time storage ID claim.
    uploadIntents: defineTable({
      tenantId: v.id("tenants"),
      userId: v.id("users"),
      kind: v.union(
        v.literal("meterPhoto"),
        v.literal("cabinetPhoto"),
        v.literal("expenseAttachment"),
        v.literal("taskImage"),
      ),
      taskId: v.optional(v.id("tasks")),
      createdAt: v.number(),
      expiresAt: v.number(),
      storageId: v.optional(v.id("_storage")),
      // Set only by the authenticated HTTP upload action after it stores the
      // request body itself. Legacy native upload IDs have no such proof.
      ownershipVerifiedAt: v.optional(v.number()),
      consumedAt: v.optional(v.number()),
      // Keep consumed ownership metadata while its storage object is in use;
      // only pending intents expire on the short-lived cleanup path.
      state: v.optional(v.union(v.literal("pending"), v.literal("consumed"))),
    })
      .index("by_tenant", ["tenantId"])
      .index("by_expires_at", ["expiresAt"])
      .index("by_state_expires_at", ["state", "expiresAt"])
      .index("by_storage", ["storageId"]),

    // ── Tenant expenses ─────────────────────────────────────────────────────
    // Categories come from a predefined template (src/lib/expenses.ts),
    // seeded per tenant; tenants can add custom ones on top.
    expenseCategories: defineTable({
      tenantId: v.id("tenants"),
      name: v.string(),
      icon: v.string(), // lucide icon key
      color: v.string(), // color token key used by the UI
      isTemplate: v.boolean(), // true = from the predefined template
      status: v.union(v.literal("active"), v.literal("archived")),
    })
      .index("by_tenant", ["tenantId"])
      .index("by_tenant_name", ["tenantId", "name"]),

    expenses: defineTable({
      tenantId: v.id("tenants"),
      categoryId: v.id("expenseCategories"),
      amount: v.number(), // integer cents, positive
      currency: currencyValidator,
      date: v.string(), // ISO "YYYY-MM-DD"
      description: v.optional(v.string()),
      refCode: v.optional(v.string()), // receipt/invoice reference
      dueDate: v.optional(v.string()), // ISO "YYYY-MM-DD", when the bill must be paid
      status: v.optional(v.union(v.literal("pending"), v.literal("paid"))), // payment state
      recordedBy: v.id("users"),
      attachmentId: v.optional(v.id("_storage")), // receipt/invoice file
      createdAt: v.number(),
      updatedAt: v.optional(v.number()),
    })
      .index("by_tenant", ["tenantId"])
      .index("by_category", ["categoryId"])
      .index("by_tenant_date", ["tenantId", "date"])
      .index("by_tenant_currency_date", ["tenantId", "currency", "date"])
      .index("by_storage", ["attachmentId"])
      .searchIndex("search_description", {
        searchField: "description",
        filterFields: ["tenantId", "currency"],
      }),

    // ── Tasks (Jira-lite) ─────────────────────────────────────────────────
    // Created by tenant admin / office operator, assigned to staff.
    // Visibility: assignee + creator + tenant admins only.
    tasks: defineTable({
      tenantId: v.id("tenants"),
      title: v.string(),
      description: v.optional(v.string()),
      status: v.union(
        v.literal("todo"),
        v.literal("in_progress"),
        v.literal("done"),
      ),
      priority: v.union(
        v.literal("low"),
        v.literal("medium"),
        v.literal("high"),
        v.literal("urgent"),
      ),
      assigneeId: v.optional(v.id("users")), // unassigned => creator's queue
      creatorId: v.id("users"),
      dueDate: v.optional(v.string()), // ISO "YYYY-MM-DD"
      createdAt: v.number(),
      updatedAt: v.optional(v.number()),
      completedAt: v.optional(v.number()),
      // Optional photo evidence (site photo, damaged part, meter state …).
      imageStorageId: v.optional(v.id("_storage")),
    })
      .index("by_tenant", ["tenantId"])
      .index("by_tenant_createdAt", ["tenantId", "createdAt"])
      .index("by_tenant_assignee_createdAt", [
        "tenantId",
        "assigneeId",
        "createdAt",
      ])
      .index("by_tenant_creator_createdAt", [
        "tenantId",
        "creatorId",
        "createdAt",
      ])
      .index("by_tenant_assignee_status", ["tenantId", "assigneeId", "status"])
      .index("by_tenant_creator_status", ["tenantId", "creatorId", "status"])
      .index("by_tenant_status_createdAt", ["tenantId", "status", "createdAt"])
      .index("by_tenant_assignee_status_createdAt", [
        "tenantId",
        "assigneeId",
        "status",
        "createdAt",
      ])
      .index("by_tenant_creator_status_createdAt", [
        "tenantId",
        "creatorId",
        "status",
        "createdAt",
      ])
      .index("by_tenant_priority_createdAt", [
        "tenantId",
        "priority",
        "createdAt",
      ])
      .index("by_tenant_due_createdAt", ["tenantId", "dueDate", "createdAt"])
      .index("by_tenant_assignee_priority_createdAt", [
        "tenantId",
        "assigneeId",
        "priority",
        "createdAt",
      ])
      .index("by_tenant_creator_priority_createdAt", [
        "tenantId",
        "creatorId",
        "priority",
        "createdAt",
      ])
      .index("by_tenant_assignee_due_createdAt", [
        "tenantId",
        "assigneeId",
        "dueDate",
        "createdAt",
      ])
      .index("by_tenant_creator_due_createdAt", [
        "tenantId",
        "creatorId",
        "dueDate",
        "createdAt",
      ])
      .index("by_assignee", ["assigneeId"])
      .index("by_creator", ["creatorId"])
      .index("by_tenant_status", ["tenantId", "status"])
      // Due-date ordering/overdue scans within a tenant (status not included:
      // the queries filter tenant + a dueDate range and sort by dueDate).
      .index("by_tenant_due", ["tenantId", "dueDate"])
      .index("by_storage", ["imageStorageId"])
      .searchIndex("search_title", {
        searchField: "title",
        filterFields: [
          "tenantId",
          "assigneeId",
          "creatorId",
          "status",
          "priority",
          "dueDate",
        ],
      }),

    // Photos captured when an assigned staff member completes a task.
    // Kept separate from the task's editable site/reference image.
    taskCompletionPhotos: defineTable({
      tenantId: v.id("tenants"),
      taskId: v.id("tasks"),
      storageId: v.id("_storage"),
      createdBy: v.id("users"),
      createdAt: v.number(),
    })
      .index("by_task", ["taskId"])
      .index("by_tenant", ["tenantId"])
      .index("by_storage", ["storageId"]),

    // ── Task templates ───────────────────────────────────────────────────
    // Reusable task blueprints managed by tenant admins. When a switch, TV
    // cable or cabinet changes status, the app proposes creating a task from
    // the template assigned to that status; the actor can skip it.
    taskTemplates: defineTable({
      tenantId: v.id("tenants"),
      name: v.string(),
      title: v.string(),
      description: v.optional(v.string()),
      priority: v.union(
        v.literal("low"),
        v.literal("medium"),
        v.literal("high"),
        v.literal("urgent"),
      ),
      // Entity status this template fires for: cabinets use the cabinet
      // status vocabulary (operational/maintenance/offline); cables and
      // switches use active/suspended/archived.
      triggerStatus: v.string(),
      // Optional default assignee (e.g. a zone's field operator).
      defaultAssigneeId: v.optional(v.id("users")),
      createdAt: v.number(),
      updatedAt: v.optional(v.number()),
    })
      .index("by_tenant", ["tenantId"])
      .index("by_tenant_status", ["tenantId", "triggerStatus"]),

    // ── WhatsApp / SMS client messaging ─────────────────────────────────
    // Reusable message templates the tenant admin maintains. Placeholders
    // like {{name}}, {{code}}, {{balance}} are filled per client at send
    // time by whatsapp.ts.
    messageTemplates: defineTable({
      tenantId: v.id("tenants"),
      name: v.string(),
      body: v.string(),
      createdAt: v.number(),
      updatedAt: v.optional(v.number()),
    })
      .index("by_tenant", ["tenantId"])
      .index("by_tenant_name", ["tenantId", "name"]),

    // Durable, cursor-based WhatsApp sends. Each transaction handles one
    // bounded client page; the requested audience itself has no row cap.
    reminderRuns: defineTable({
      tenantId: v.id("tenants"),
      startedBy: v.id("users"),
      templateId: v.id("messageTemplates"),
      audience: v.union(
        v.literal("all"),
        v.literal("filtered"),
        v.literal("individual"),
      ),
      clientId: v.optional(v.id("clients")),
      search: v.optional(v.string()),
      statusFilter: v.optional(
        v.union(
          v.literal("active"),
          v.literal("suspended"),
          v.literal("archived"),
        ),
      ),
      filterKind: v.optional(
        v.union(v.literal("code"), v.literal("phone"), v.literal("text")),
      ),
      stream: v.union(
        v.literal("primary"),
        v.literal("family"),
        v.literal("complete"),
      ),
      cursor: v.optional(v.union(v.string(), v.null())),
      familyCursor: v.optional(v.union(v.string(), v.null())),
      status: v.union(
        v.literal("queued"),
        v.literal("processing"),
        v.literal("completed"),
        v.literal("failed"),
      ),
      scanned: v.number(),
      queued: v.number(),
      skipped: v.number(),
      delivered: v.number(),
      failed: v.number(),
      batchSequence: v.optional(v.number()),
      finishedBatchSequence: v.optional(v.number()),
      error: v.optional(v.string()),
      createdAt: v.number(),
      updatedAt: v.number(),
    })
      .index("by_tenant_created", ["tenantId", "createdAt"])
      .index("by_tenant_status_updated", ["tenantId", "status", "updatedAt"]),

    // One row per send (individual or one recipient of a bulk send) for
    // auditing and rate awareness. provider: "whatsapp" | "simulated" | "none".
    // status includes "pending": rows are created pending and flipped on
    // dispatch, so a mid-bulk-run crash never leaves phantom "sent" rows.
    messageLog: defineTable({
      tenantId: v.id("tenants"),
      clientId: v.optional(v.id("clients")),
      reminderRunId: v.optional(v.id("reminderRuns")),
      runBatchSequence: v.optional(v.number()),
      to: v.string(),
      body: v.string(),
      /** Original template for queued balance reminders; rendered at dispatch. */
      templateBody: v.optional(v.string()),
      templateName: v.optional(v.string()),
      status: v.union(
        v.literal("pending"),
        v.literal("sent"),
        v.literal("failed"),
        v.literal("skipped"),
      ),
      provider: v.string(),
      /** Short-lived worker ownership prevents overlapping retry dispatches. */
      dispatchLeaseUntil: v.optional(v.number()),
      dispatchClaimToken: v.optional(v.string()),
      error: v.optional(v.string()),
      sentBy: v.id("users"),
      createdAt: v.number(),
    })
      .index("by_tenant", ["tenantId"])
      .index("by_tenant_time", ["tenantId", "createdAt"])
      .index("by_status", ["status"])
      .index("by_status_createdAt", ["status", "createdAt"])
      .index("by_reminder_run", ["reminderRunId"])
      .index("by_reminder_run_client", ["reminderRunId", "clientId"])
      .index("by_reminder_run_batch", ["reminderRunId", "runBatchSequence"])
      .index("by_reminder_run_status", ["reminderRunId", "status"]),

    // In-app notifications (bell). One row per recipient per event.
    notifications: defineTable({
      tenantId: v.id("tenants"),
      userId: v.id("users"), // recipient
      type: v.string(), // task.assigned, task.status, ...
      title: v.string(),
      body: v.string(),
      link: v.string(), // in-app route, e.g. /app/tasks
      readAt: v.optional(v.number()),
      createdAt: v.number(),
    })
      .index("by_user", ["userId"])
      .index("by_user_read_at", ["userId", "readAt"])
      .index("by_tenant", ["tenantId"]),

    // ── AI analyst (financial & technical analysis) ─────────────────────────
    // One row per analysis request: question, the agent's answer, and the
    // evidence it gathered (queries it ran + calculations) so every number in
    // the narrative is traceable. Admin-only.
    analystRuns: defineTable({
      tenantId: v.id("tenants"),
      question: v.string(),
      // "answering" | "done" | "error"
      status: v.union(
        v.literal("answering"),
        v.literal("done"),
        v.literal("error"),
      ),
      answer: v.optional(v.string()), // markdown answer
      error: v.optional(v.string()),
      model: v.optional(v.string()),
      // Analysis level chosen for this run ("auto" | ANALYSIS_LEVELS id) so
      // retry reproduces the original configuration.
      level: v.optional(v.string()),
      toolCalls: v.optional(
        v.array(
          v.object({
            tool: v.string(), // queryData | calculate | overview
            input: v.string(), // JSON-encoded arguments (compact)
            summary: v.string(), // one-line human summary of the result
          }),
        ),
      ),
      startedBy: v.id("users"),
      createdAt: v.number(),
      finishedAt: v.optional(v.number()),
      // Heartbeat, touched by the ask action between agent rounds so the
      // stale-run reaper can distinguish "still working" from "crashed".
      updatedAt: v.optional(v.number()),
    })
      .index("by_tenant_recent", ["tenantId"])
      .index("by_tenant_user_status", ["tenantId", "startedBy", "status"]),

    // ── Background-job telemetry (cron observability) ────────────────────────
    // Background workers (AI meter reading, …) append one row per run so
    // admins can watch status, inspect logs, and purge history. Idle
    // heartbeats are tenant-less (global); real runs carry the tenant.
    jobLogs: defineTable({
      tenantId: v.optional(v.id("tenants")),
      job: v.string(), // "aiMeterReading" | ...
      level: v.union(
        v.literal("info"),
        v.literal("success"),
        v.literal("warn"),
        v.literal("error"),
      ),
      message: v.string(),
      detail: v.optional(v.string()),
      durationMs: v.optional(v.number()),
      uploadId: v.optional(v.id("uploads")),
      createdAt: v.number(),
    })
      .index("by_tenant_recent", ["tenantId"])
      .index("by_tenant_and_job", ["tenantId", "job"])
      .index("by_job", ["job"])
      .index("by_job_and_createdAt", ["job", "createdAt"]),

    // Platform-configurable background-job schedules (see jobSchedules.ts).
    jobSchedules: defineTable({
      key: v.string(),
      intervalMinutes: v.number(),
      enabled: v.boolean(),
      lastRunAt: v.optional(v.number()),
    }).index("by_key", ["key"]),
  },
  {
    schemaValidation: false,
  },
);

export default schema;
