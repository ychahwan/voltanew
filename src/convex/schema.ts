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
export const currencyValidator = v.union(
  v.literal("USD"),
  v.literal("LBP"),
);

// ── Switch / electricity types ───────────────────────────────────────────────
export const SWITCH_TYPES = ["5A", "10A", "15A", "20A", "TRIPHASE"] as const;
export const switchTypeValidator = v.union(
  ...SWITCH_TYPES.map((t) => v.literal(t)),
);
export type SwitchType = Infer<typeof switchTypeValidator>;

export const SWITCH_BILLING_MODES = { FIXED: "fixed", CONSUMPTION: "consumption" } as const;
export const switchBillingModeValidator = v.union(
  v.literal("fixed"),
  v.literal("consumption"),
);
export type SwitchBillingMode = Infer<typeof switchBillingModeValidator>;

// ── Bill / payment lifecycle ─────────────────────────────────────────────────
export const BILL_STATUSES = ["draft", "open", "paid", "void"] as const;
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

      role: v.optional(roleValidator),
      tenantId: v.optional(v.id("tenants")), // null => platform admin / unassigned
    }).index("email", ["email"]),

    // ── Tenancy ──────────────────────────────────────────────────────────────
    tenants: defineTable({
      name: v.string(),
      createdAt: v.number(),
    }),

    // ── Settings (one row per tenant) ────────────────────────────────────────
    settings: defineTable({
      tenantId: v.id("tenants"),
      currency: currencyValidator, // billing currency: USD | LBP
      defaultCablePrice: v.number(), // cents in tenant currency
      kwhRate: v.optional(v.number()), // cents per kWh
      fixedKwhFee: v.optional(v.number()), // cents/month when no reading
      stationStatus: v.union(v.literal("operational"), v.literal("maintenance"), v.literal("offline")),
      switchTypePrices: v.optional(
        v.record(v.string(), v.number()), // SwitchType -> cents
      ),
    }).index("by_tenant", ["tenantId"]),

    // ── Distribution network ─────────────────────────────────────────────────
    cabinets: defineTable({
      tenantId: v.id("tenants"),
      kind: v.union(v.literal("tv"), v.literal("electricity")),
      name: v.string(),
      code: v.string(),
      location: v.string(),
      gpsLat: v.optional(v.number()),
      gpsLng: v.optional(v.number()),
      status: v.union(v.literal("operational"), v.literal("maintenance"), v.literal("offline")),
    })
      .index("by_tenant", ["tenantId"])
      .index("by_tenant_code", ["tenantId", "code"]),

    clients: defineTable({
      tenantId: v.id("tenants"),
      name: v.string(),
      family: v.optional(v.string()),
      address: v.string(),
      building: v.optional(v.string()),
      street: v.optional(v.string()),
      code: v.string(), // client account code, e.g. CL-000123
      status: v.union(v.literal("active"), v.literal("suspended"), v.literal("archived")),
      userId: v.optional(v.id("users")), // linked portal user (customer role)
      // denormalized realtime balances, kept in sync with bills/payments
      balanceDue: v.number(),
      createdAt: v.number(),
    })
      .index("by_tenant", ["tenantId"])
      .index("by_tenant_code", ["tenantId", "code"])
      .index("by_user", ["userId"]),

    // TV distribution cables assigned to a client
    tvCables: defineTable({
      tenantId: v.id("tenants"),
      cabinetId: v.id("cabinets"), // tv cabinet
      clientId: v.id("clients"),
      code: v.string(),
      price: v.optional(v.number()), // cents; falls back to settings.defaultCablePrice
      status: v.union(v.literal("active"), v.literal("suspended"), v.literal("archived")),
    })
      .index("by_tenant", ["tenantId"])
      .index("by_cabinet", ["cabinetId"])
      .index("by_client", ["clientId"])
      .index("by_tenant_code", ["tenantId", "code"]),

    // Electricity switches assigned to a client, attached to an electricity cabinet
    switches: defineTable({
      tenantId: v.id("tenants"),
      cabinetId: v.id("cabinets"), // electricity cabinet
      clientId: v.id("clients"),
      code: v.string(),
      cableCode: v.string(),
      type: switchTypeValidator, // 5A | 10A | 15A | 20A | TRIPHASE
      billingMode: switchBillingModeValidator, // fixed | consumption
      price: v.optional(v.number()), // override cents for fixed mode
      status: v.union(v.literal("active"), v.literal("suspended"), v.literal("archived")),
    })
      .index("by_tenant", ["tenantId"])
      .index("by_cabinet", ["cabinetId"])
      .index("by_client", ["clientId"])
      .index("by_tenant_code", ["tenantId", "code"]),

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
    })
      .index("by_switch_period", ["switchId", "year", "month"])
      .index("by_tenant_period", ["tenantId", "year", "month"])
      .index("by_client", ["clientId"]),

    // ── Billing ──────────────────────────────────────────────────────────────
    bills: defineTable({
      tenantId: v.id("tenants"),
      clientId: v.id("clients"),
      year: v.number(),
      month: v.number(), // 1..12
      currency: currencyValidator,
      lines: v.array(
        v.object({
          key: v.string(),
          label: v.string(),
          unitPrice: v.number(),
          quantity: v.number(),
          amount: v.number(),
        }),
      ),
      total: v.number(),
      kwh: v.optional(v.number()),
      status: billStatusValidator, // draft -> open -> paid (void)
      createdAt: v.number(),
      updatedAt: v.number(),
    })
      .index("by_client_period", ["clientId", "year", "month"])
      .index("by_tenant_period_status", ["tenantId", "year", "month", "status"])
      .index("by_client_status", ["clientId", "status"])
      .index("by_tenant_status", ["tenantId", "status"]),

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
      .index("by_tenant_status", ["tenantId", "status"])
      .index("by_collector", ["collectedBy", "status"])
      .index("by_client", ["clientId"]),

    // Outbox-style audit log; consumers tail it for realtime updates
    events: defineTable({
      tenantId: v.id("tenants"),
      type: v.string(), // bill.created, bill.updated, payment.created, ...
      entity: v.string(),
      entityId: v.union(v.id("bills"), v.id("payments")),
      clientId: v.optional(v.id("clients")),
      at: v.number(),
      summary: v.optional(v.string()),
    }).index("by_tenant_recent", ["tenantId"]),
  },
  {
    schemaValidation: false,
  },
);

export default schema;
