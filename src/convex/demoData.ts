import { v } from "convex/values";
import { internalAction } from "./_generated/server";
import { internalMutation as aggregateInternalMutation } from "./overviewAggregates";
import { internalMutation, internalQuery } from "./_generated/server";
import { anyApi, type FunctionReference } from "convex/server";
import {
  createAccount,
  modifyAccountCredentials,
} from "@convex-dev/auth/server";
import { normalizePhone } from "./auth/phonePassword";
import { ROLES, type Role } from "./schema";
import { seedSwitchTypeCatalog } from "../lib/switch-types";
import type { Doc, Id } from "./_generated/dataModel";
import { MAX_BILL_GENERATION_CLIENT_PAGE } from "./bills";
import { normalizeClientProfile, reserveClientCodes } from "./clients";
import { jitteredDemoCabinetCoordinates } from "../lib/demo-cabinet-coordinates";
import { demoElectricityParentId, demoTvParentId } from "../lib/demo-cabinet-topology";

const MAX_ZONE_ASSIGNMENTS_PER_TENANT = 1_000;
/** Upper bound for scanning a bill's reserved payments during demo seeding. */
const MAX_RESERVED_PAYMENTS_SCAN = 200;

/** Untyped api reference — avoids circular type inference between backend modules. */
const api = anyApi;
type ClientSeedRow = {
  tenantId: Id<"tenants">;
  name: string;
  family?: string;
  address: string;
  building?: string;
  street?: string;
  phone?: string;
};
const typedInternal = {
  userByPhone: api.users.byPhone,
  createTenant: api.tenants.createInternal,
  ensureSettings: api.settings.ensure,
  insertClientBatch: api.demoData.insertClientBatch,
  firstOpenBills: api.bills.firstOpenBills,
  billRemainingDue: api.demoData.billRemainingDueInternal,
  customerLinkedInTenant: api.demoData.customerLinkedInTenantInternal,
} as unknown as {
  userByPhone: FunctionReference<
    "query",
    "internal",
    { phone: string },
    Doc<"users"> | null
  >;
  createTenant: FunctionReference<
    "mutation",
    "internal",
    { name: string },
    Id<"tenants">
  >;
  ensureSettings: FunctionReference<
    "mutation",
    "internal",
    { tenantId: Id<"tenants"> },
    Id<"settings">
  >;
  insertClientBatch: FunctionReference<
    "mutation",
    "internal",
    { rows: ClientSeedRow[] },
    Id<"clients">[]
  >;
  firstOpenBills: FunctionReference<
    "query",
    "internal",
    { tenantId: Id<"tenants">; limit: number },
    Id<"bills">[]
  >;
  billRemainingDue: FunctionReference<
    "query",
    "internal",
    { billId: Id<"bills"> },
    number
  >;
  customerLinkedInTenant: FunctionReference<
    "query",
    "internal",
    { userId: Id<"users">; tenantId: Id<"tenants"> },
    boolean
  >;
};

// ── Deterministic demo credentials ───────────────────────────────────────────
// `temp-${last4}-demo`, shared with e2e/profiles.spec.ts. Do not change the
// Dora (+961311110x) credentials — Playwright specs sign in with them.

/** Dora staff/portal accounts (also used by e2e). */
const DORA_E2E_USERS = [
  { name: "Demo Tenant Admin", phone: "+9613111101", role: ROLES.TENANT_ADMIN },
  {
    name: "Demo Office Operator",
    phone: "+9613111102",
    role: ROLES.OFFICE_OPERATOR,
  },
  {
    name: "Demo Field Operator",
    phone: "+9613111103",
    role: ROLES.FIELD_OPERATOR,
  },
  { name: "Demo Collector", phone: "+9613111104", role: ROLES.COLLECTOR },
  { name: "Demo Customer", phone: "+9613111105", role: ROLES.CUSTOMER },
];

function tempPasswordFor(phone: string): string {
  const digits = phone.replace(/\D/g, "").slice(-4);
  return `temp-${digits}-demo`;
}

// ── Deterministic pseudo-random data (no Math.random: re-runs reproducible) ──

/** Small deterministic LCG so demo data is stable across runs. */
function makeRng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const FIRST_NAMES = [
  "Ali",
  "Maria",
  "John",
  "Sara",
  "Khaled",
  "Nour",
  "George",
  "Rania",
  "Hassan",
  "Lina",
  "Elie",
  "Yara",
  "Omar",
  "Mira",
  "Tarek",
  "Dana",
  "Fadi",
  "Hala",
  "Charbel",
  "Rita",
  "Ahmad",
  "Lea",
  "Walid",
  "Nada",
];
const FAMILY_NAMES = [
  "Hassan",
  "Karam",
  "Adams",
  "Khoury",
  "Haddad",
  "Nasr",
  "Aoun",
  "Saab",
  "Gebran",
  "Mansour",
  "Sfeir",
  "Rahme",
  "Chamoun",
  "Barakat",
  "Fares",
];
const STREETS = [
  "Main St",
  "Cedar Ave",
  "Riverside Rd",
  "Olive St",
  "Pine Rd",
  "Sea Side Rd",
  "Old Souk St",
  "Industrial Ave",
];

function pick<T>(rng: () => number, arr: readonly T[]): T {
  return arr[Math.floor(rng() * arr.length) % arr.length];
}

// ── Tenant specs ─────────────────────────────────────────────────────────────

type TenantSpec = {
  name: string;
  zones: string[];
  /** number of electricity cabinets (TV cabinets: 1 per 8 electricity) */
  elecCabinets: number;
  collectors: number;
  fieldOps: number;
  clients: number;
  /** 7-digit stems; each tenant owns a distinct block (+961 31… / +961 32…) */
  staffPhones: string[];
};

const TENANT_SPECS: TenantSpec[] = [
  {
    name: "Dora, Lebanon",
    zones: ["Zone A — North", "Zone B — South", "Zone C — Industrial"],
    elecCabinets: 45,
    collectors: 3,
    fieldOps: 3,
    clients: 1000,
    staffPhones: ["3111101", "3111102", "3111103", "3111104", "3111105"],
  },
  // {
  //   name: "Jounieh, Lebanon",
  //   zones: ["Sahel Nord", "Sahel Sud"],
  //   elecCabinets: 42,
  //   collectors: 2,
  //   fieldOps: 2,
  //   clients: 1000,
  //   staffPhones: ["3222201", "3222202", "3222203", "3222204", "3222205"],
  // },
];

// ── Seeding helpers ──────────────────────────────────────────────────────────

async function ensureUser(
  ctx: import("./_generated/server").ActionCtx,
  opts: { name: string; phone: string; role: Role; tenantId: Id<"tenants"> },
): Promise<string> {
  const phone = normalizePhone(opts.phone);
  const existing = await ctx.runQuery(typedInternal.userByPhone, { phone });
  if (existing) return existing._id;
  const { user } = await createAccount(ctx, {
    provider: "phonepassword",
    account: { id: phone, secret: tempPasswordFor(phone) },
    profile: {
      phone,
      phoneVerificationTime: Date.now(),
      name: opts.name,
      role: opts.role,
      tenantId: opts.tenantId,
      mustChangePassword: false, // demo accounts sign in directly
    },
    shouldLinkViaEmail: false,
    shouldLinkViaPhone: true,
  });
  return user._id;
}

// ── Entry points ─────────────────────────────────────────────────────────────

/**
 * Maintenance: re-sync the Dora demo accounts' passwords to the documented
 * deterministic values (`temp-<last4>-demo`) and clear mustChangePassword.
 * Use if an account's secret drifted (e.g. an e2e run changed its password).
 *
 * Run: `bunx convex run demoData:resyncDemoPasswords '{}'`
 */
export const resyncDemoPasswords = internalAction({
  args: {},
  handler: async (ctx) => {
    const results: { phone: string; status: "synced" | "missing" }[] = [];
    for (const u of DORA_E2E_USERS) {
      const phone = normalizePhone(u.phone);
      const existing = await ctx.runQuery(api.users.byPhone, { phone });
      if (!existing) {
        results.push({ phone, status: "missing" });
        continue;
      }
      await modifyAccountCredentials(ctx, {
        provider: "phonepassword",
        account: { id: phone, secret: tempPasswordFor(phone) },
      });
      await ctx.runMutation(api.users.patchUserInternal, {
        userId: existing._id as string,
        mustChangePassword: false,
      });
      results.push({ phone, status: "synced" });
    }
    return results;
  },
});

/**
 * Recreation of the demo dataset:
 * - Platform admin (+96176683661 / qqqq1111) is re-ensured first.
 * - One tenant: "Dora, Lebanon" (Zone A/B/C) with: a tenant admin, an office
 *   operator, 3 collectors + 3 field operators assigned to zones, 45
 *   electricity cabinets + 6 TV cabinets — each with Dora-area GPS
 *   coordinates and same-kind upstream feed-tree links (Network Map
 *   topology) — 1000+ clients with +961
 *   phones, TV cables and switches, current-period readings for consumption
 *   switches, generated bills, a few pending + approved collections, and
 *   seeded expenses/tasks.
 *
 * Dora keeps the exact e2e credentials (+9613111101..1105 / temp-XXXX-demo).
 *
 * SECURITY: internal-only. It PURGES the whole database (all tenants, all
 * users) and mints accounts with known passwords — as a public action any
 * caller could wipe production data and sign in as platform admin. The CLI
 * runs internal functions directly.
 *
 * Run: `bunx convex run demoData:createAll '{"reset":true}'`
 */
export const createAll = internalAction({
  args: {
    /** purge first (default true); additive seeding is refused for a populated demo tenant */
    reset: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const reset = args.reset ?? true;
    if (reset) {
      await ctx.runAction(api.platform.purgeAllData, {});
    } else if (
      await ctx.runQuery(api.demoData.demoTenantHasSeedDataInternal, {
        name: TENANT_SPECS[0].name,
      })
    ) {
      // This seeder is not safe to append: it generates a fresh set of
      // clients, bills, payments, and asset records on each invocation.
      // Refuse a second non-reset run instead of silently duplicating them.
      return {
        skipped: true,
        reason: "Demo tenant already contains seeded records; no rows were added.",
      };
    }
    // 0. Platform admin (tenant-less; its only capability is creating tenants).
    await ctx.runAction(api.platform.ensurePlatformAdmin, {});

    const summary: Record<string, unknown>[] = [];

    for (const spec of TENANT_SPECS) {
      // 1. Tenant + settings (zones wired into settings for the map/forms).
      const tenantId = await ctx.runMutation(typedInternal.createTenant, {
        name: spec.name,
      });
      await ctx.runMutation(typedInternal.ensureSettings, { tenantId });
      await ctx.runMutation(api.demoData.setZonesInternal, {
        tenantId,
        zones: spec.zones,
      });
      // The switch-type catalog must exist before switches are created —
      // createSwitchInternal validates the label against settings.switchTypes.
      await ctx.runMutation(api.demoData.seedSwitchTypeCatalogInternal, {
        tenantId,
      });

      // 2. Staff. Dora's five fixed accounts keep the e2e credentials;
      //    Jounieh gets its own staff on distinct phones with the same roles.
      const isDora = spec.name === "Dora, Lebanon";
      const collectors: string[] = [];
      const fieldOps: string[] = [];
      let staffIdx = 0;
      for (const u of DORA_E2E_USERS) {
        const entry = isDora
          ? u
          : {
              name: u.name.replace("Demo", "Jounieh"),
              phone: `+961${spec.staffPhones[staffIdx % spec.staffPhones.length]}`,
              role: u.role,
            };
        staffIdx++;
        const id = await ensureUser(ctx, {
          name: entry.name,
          phone: entry.phone,
          role: entry.role,
          tenantId,
        });
        if (entry.role === ROLES.COLLECTOR) collectors.push(id);
        if (entry.role === ROLES.FIELD_OPERATOR) fieldOps.push(id);
      }

      // Extra collectors/field ops beyond the first of each (2–5 total each).
      for (let i = 1; i < spec.collectors; i++) {
        const id = await ensureUser(ctx, {
          name: `Collector ${i + 1}`,
          phone: `+9617${isDora ? 1 : 2}${String(1000 + i).padStart(4, "0")}`,
          role: ROLES.COLLECTOR,
          tenantId,
        });
        collectors.push(id);
      }
      for (let i = 1; i < spec.fieldOps; i++) {
        const id = await ensureUser(ctx, {
          name: `Field Operator ${i + 1}`,
          phone: `+9617${isDora ? 1 : 2}${String(3000 + i).padStart(4, "0")}`,
          role: ROLES.FIELD_OPERATOR,
          tenantId,
        });
        fieldOps.push(id);
      }

      // 3. Zone staff assignments (a collector + a field op per zone).
      for (let zi = 0; zi < spec.zones.length; zi++) {
        await ctx.runMutation(api.demoData.assignZoneStaffInternal, {
          tenantId,
          zone: spec.zones[zi],
          userId: collectors[zi % collectors.length],
          kind: "collector",
        });
        await ctx.runMutation(api.demoData.assignZoneStaffInternal, {
          tenantId,
          zone: spec.zones[zi],
          userId: fieldOps[zi % fieldOps.length],
          kind: "field",
        });
      }

      // 4. Cabinets: N electricity + ceil(N/8) TV cabinets across zones.
      //
      // GPS positions are deterministic and scattered around Dora, Lebanon.
      // The same-kind cabinet hierarchy has one electricity root and one TV
      // root; zone mains branch from the electricity root, and later cabinets
      // form shallow branches. This is demo topology, not live supply data.
      const rng = makeRng(spec.name.length * 7919);
      const elecIds: string[] = [];
      const tvIds: string[] = [];
      const tvCount = Math.ceil(spec.elecCabinets / 8);
      const zoneMainElec: string[] = [];

      const perZone = Math.ceil(spec.elecCabinets / spec.zones.length);
      let seq = 0;
      for (let zi = 0; zi < spec.zones.length && seq < spec.elecCabinets; zi++) {
        const zone = spec.zones[zi];
        let previous: string | null = null;
        for (
          let k = 0;
          k < perZone && seq < spec.elecCabinets;
          k++, seq++
        ) {
          // k=0 is the zone main root; k=1..5 star off it; deeper groups
          // mostly chain off the previous cabinet, occasionally re-branching
          // to the main so the tree stays shallow.
          const parent = demoElectricityParentId(
            zi,
            k,
            zoneMainElec,
            previous ?? undefined,
            rng,
          );
          const status = k % 12 === 5 ? "maintenance" : "operational";
          const coordinates = jitteredDemoCabinetCoordinates(zi, rng);
          elecIds.push(
            (await ctx.runMutation(api.cabinets.createInternal, {
              tenantId,
              kind: "electricity",
              name: `Electricity Cabinet ${seq + 1}`,
              code: `EL-${String(seq + 1).padStart(3, "0")}`,
              location: `Bldg ${10 + ((seq * 7) % 40)}, ${zone}`,
              zone,
              parentCabinetId: parent,
              gpsLat: coordinates.lat,
              gpsLng: coordinates.lng,
              status,
            })) as string,
          );
          if (k === 0) zoneMainElec[zi] = elecIds[elecIds.length - 1]!;
          previous = elecIds[elecIds.length - 1]!;
        }
      }
      for (let i = 0; i < tvCount; i++) {
        const zi = i % spec.zones.length;
        const zone = spec.zones[zi];
        const coordinates = jitteredDemoCabinetCoordinates(zi, rng, 0.0016);
        tvIds.push(
          (await ctx.runMutation(api.cabinets.createInternal, {
            tenantId,
            kind: "tv",
            name: `TV Cabinet ${i + 1}`,
            code: `TV-${String(i + 1).padStart(3, "0")}`,
            location: `Main feed, ${zone}`,
            zone,
            parentCabinetId: demoTvParentId(i, tvIds),
            gpsLat: coordinates.lat,
            gpsLng: coordinates.lng,
            status: "operational",
          })) as string,
        );
      }

      // 5. Clients in chunks of 200; each batch also gets its TV cable +
      //    switch (+ current-period reading for consumption switches).
      const now = new Date();
      const year = now.getFullYear();
      const month = now.getMonth() + 1;
      const BATCH = 200;
      const allClientIds: string[] = [];
      let batchRows: ClientSeedRow[] = [];

      for (let c = 0; c < spec.clients; c++) {
        const rngC = makeRng(c * 31 + spec.name.length * 104729);
        const first = pick(rngC, FIRST_NAMES);
        const family = pick(rngC, FAMILY_NAMES);
        const street = pick(rngC, STREETS);
        const bldg = 1 + (c % 60);
        batchRows.push({
          tenantId,
          name: first,
          family,
          address: `Bldg ${bldg}, ${2 + (c % 5)} floor`,
          building: String(bldg),
          street,
          phone: `+9617${(c % 6) + 1}${String(100000 + c).slice(-5)}`,
        });

        if (batchRows.length >= BATCH || c === spec.clients - 1) {
          const rows = batchRows;
          batchRows = [];
          const ids = await ctx.runMutation(typedInternal.insertClientBatch, {
            rows,
          });
          for (let i = 0; i < ids.length; i++) {
            const seq = allClientIds.length + i;
            const consumption = seq % 4 === 3;
            const switchId = (await ctx.runMutation(
              api.network.createSwitchInternal,
              {
                tenantId,
                cabinetId: elecIds[seq % elecIds.length],
                clientId: ids[i],
                code: `SW-${String(seq + 1).padStart(6, "0")}`,
                cableCode: `ELC-${String(seq + 1).padStart(6, "0")}`,
                type: (["5A", "10A", "15A", "20A", "30A-3Φ"] as const)[seq % 5],
                billingMode: consumption ? "consumption" : "fixed",
              },
            )) as string;
            await ctx.runMutation(api.network.createTvCableInternal, {
              tenantId,
              cabinetId: tvIds[seq % tvIds.length],
              clientId: ids[i],
              code: `TVC-${String(seq + 1).padStart(6, "0")}`,
            });
            if (consumption) {
              const prev = 5000 + seq * 7;
              await ctx.runMutation(api.readings.recordInternal, {
                tenantId,
                switchId,
                clientId: ids[i],
                year,
                month,
                prevValue: prev,
                currValue: prev + 80 + (seq % 220),
                recordedBy: fieldOps[0],
              });
            }
          }
          allClientIds.push(...ids);
        }
      }

      // 6. Bills for the current period, in client chunks.
      const bills = { created: 0, skipped: 0 };
      for (
        let i = 0;
        i < allClientIds.length;
        i += MAX_BILL_GENERATION_CLIENT_PAGE
      ) {
        const slice = allClientIds.slice(
          i,
          i + MAX_BILL_GENERATION_CLIENT_PAGE,
        );
        const res = (await ctx.runMutation(api.bills.generateForPeriodChunk, {
          tenantId,
          year,
          month,
          clientIds: slice,
        })) as { created: number; skipped: number };
        bills.created += res.created;
        bills.skipped += res.skipped;
      }

      // 7. A few collections: mostly pending, every third approved.
      const openBillIds = await ctx.runQuery(typedInternal.firstOpenBills, {
        tenantId,
        limit: 12,
      });
      let paymentCount = 0;
      for (let i = 0; i < openBillIds.length; i++) {
        const bill = (await ctx.runQuery(api.bills.getPublicForAction, {
          billId: openBillIds[i],
        })) as { clientId: string; total: number; currency: string };
        const collector = collectors[i % collectors.length];
        // Idempotent retry: earlier partial runs may already have reserved
        // (pending/approved) collections on these bills; only collect the
        // remaining due instead of failing the whole seeding run.
        const remainingDue = (await ctx.runQuery(typedInternal.billRemainingDue, {
          billId: openBillIds[i],
        })) as number;
        if (remainingDue <= 0) continue;
        const paymentId = (await ctx.runMutation(api.payments.recordInternal, {
          tenantId,
          billId: openBillIds[i],
          clientId: bill.clientId,
          amount: remainingDue,
          currency: bill.currency,
          method: i % 3 === 0 ? "transfer" : "cash",
          collectedBy: collector,
        })) as string;
        paymentCount++;
        if (i % 3 === 0) {
          await ctx.runMutation(api.payments.approveInternal, { paymentId });
        }
      }

      // 8. Link the demo customer user to the first client (portal demo).
      const customerPhone = isDora
        ? "+9613111105"
        : `+961${spec.staffPhones[4]}`;
      const customerUser = await ctx.runQuery(api.users.byPhone, {
        phone: customerPhone,
      });
      if (customerUser && allClientIds[0]) {
        // Idempotent retry: skip when the portal demo customer is already
        // linked to a client of this tenant (linkUserInternal enforces one
        // client per customer).
        const alreadyLinked = (await ctx.runQuery(
          typedInternal.customerLinkedInTenant,
          { userId: customerUser._id, tenantId },
        )) as boolean;
        if (!alreadyLinked) {
          await ctx.runMutation(api.clients.linkUserInternal, {
            clientId: allClientIds[0],
            userId: customerUser._id,
          });
        }
      }

      // 9. Expenses + tasks (idempotent cores; need the tenant admin to exist).
      await ctx.runMutation(api.expenses.seedExpensesInternal, { tenantId });
      await ctx.runMutation(api.tasks.seedTasksInternal, { tenantId });

      summary.push({
        tenant: spec.name,
        tenantId,
        clients: allClientIds.length,
        cabinets: { electricity: elecIds.length, tv: tvIds.length },
        staff: {
          collectors: collectors.length,
          fieldOperators: fieldOps.length,
        },
        bills,
        payments: paymentCount,
      });
    }

    // ── Counts sanity report ────────────────────────────────────────────────
    // One table per transaction — a single query over all 25 tables blows the
    // 32k documents-read limit once the demo DB holds ~34k+ docs.
    const stats = (await ctx.runMutation(
      api.platform.statsAllTablesInternal,
      {},
    )) as Record<string, { count: number; complete: boolean }>;
    return { summary, stats };
  },
});

/**
 * Bounded post-seed verification snapshot: tenants + cabinet GPS / upstream
 * link coverage and same-kind/tenant integrity. Fixture DBs hold ≤ a few
 * hundred cabinets, so one bounded read is enough.
 * Run: `bunx convex run demoData:seedSnapshotInternal '{}'`
 */
export const seedSnapshotInternal = internalQuery({
  args: {},
  handler: async (ctx) => {
    const tenants = await ctx.db.query("tenants").take(10);
    const cabinets = await ctx.db.query("cabinets").take(301);
    const withGps = cabinets.filter(
      (c) => typeof c.gpsLat === "number" && typeof c.gpsLng === "number",
    ).length;
    const withParent = cabinets.filter((c) => c.parentCabinetId).length;
    const byId = new Map(cabinets.map((c) => [c._id, c] as const));
    const rootsByKind = {
      electricity: cabinets.filter((c) => c.kind === "electricity" && !c.parentCabinetId).length,
      tv: cabinets.filter((c) => c.kind === "tv" && !c.parentCabinetId).length,
    };
    return {
      tenants: tenants.map((t) => t.name),
      cabinets: cabinets.length,
      withGps,
      withParent,
      roots: cabinets.length - withParent,
      rootsByKind,
      brokenParentLinks: cabinets.filter((c) => {
        if (!c.parentCabinetId) return false;
        const parent = byId.get(c.parentCabinetId);
        return !parent || parent.tenantId !== c.tenantId;
      }).length,
      parentTypeMismatches: cabinets.filter((c) => {
        const parent = c.parentCabinetId ? byId.get(c.parentCabinetId) : undefined;
        return parent !== undefined && parent.kind !== c.kind;
      }).length,
      sample: cabinets.slice(0, 5).map((c) => ({
        code: c.code,
        kind: c.kind,
        zone: c.zone,
        gpsLat: c.gpsLat,
        gpsLng: c.gpsLng,
        parentCode: c.parentCabinetId
          ? (byId.get(c.parentCabinetId)?.code ?? null)
          : null,
      })),
    };
  },
});

/** Prevent additive demo seeding from duplicating a populated demo tenant. */
export const demoTenantHasSeedDataInternal = internalQuery({
  args: { name: v.string() },
  handler: async (ctx, { name }): Promise<boolean> => {
    const tenant = await ctx.db
      .query("tenants")
      .withIndex("by_name", (q) => q.eq("name", name.trim()))
      .first();
    if (!tenant) return false;
    const [cabinet, client] = await Promise.all([
      ctx.db
        .query("cabinets")
        .withIndex("by_tenant_code", (q) => q.eq("tenantId", tenant._id))
        .first(),
      ctx.db
        .query("clients")
        .withIndex("by_tenant_code", (q) => q.eq("tenantId", tenant._id))
        .first(),
    ]);
    return cabinet !== null || client !== null;
  },
});

// ── Internal helpers (batched writes for the seeder above) ──────────────────

/**
 * Whether a user is already linked to a client of the given tenant — used by
 * demo seeding to keep the portal-link step idempotent across retried runs.
 */
export const customerLinkedInTenantInternal = internalQuery({
  args: { userId: v.id("users"), tenantId: v.id("tenants") },
  handler: async (ctx, args): Promise<boolean> => {
    const linked = await ctx.db
      .query("clients")
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .take(2);
    return linked.length > 0 && linked[0].tenantId === args.tenantId;
  },
});

/**
 * Sum of pending + approved payment reservations against a bill — the same
 * rule recordInternal enforces — so demo seeding only ever collects the
 * remaining due and stays idempotent across retried runs.
 */
export const billRemainingDueInternal = internalQuery({
  args: { billId: v.id("bills") },
  handler: async (ctx, args): Promise<number> => {
    const bill = await ctx.db.get(args.billId);
    if (!bill || !Number.isSafeInteger(bill.total) || bill.total <= 0) return 0;
    let reserved = 0;
    for (const status of ["pending", "approved"] as const) {
      const rows = await ctx.db
        .query("payments")
        .withIndex("by_bill_status", (q) =>
          q.eq("billId", args.billId).eq("status", status),
        )
        .take(MAX_RESERVED_PAYMENTS_SCAN + 1);
      if (rows.length > MAX_RESERVED_PAYMENTS_SCAN) return 0; // conservative skip
      for (const row of rows) {
        if (row.tenantId !== bill.tenantId || row.currency !== bill.currency) {
          throw new Error("Demo bill payment reservation is inconsistent");
        }
        if (Number.isSafeInteger(row.amount) && row.amount > 0) {
          reserved += row.amount;
        }
      }
    }
    return bill.total > reserved ? bill.total - reserved : 0;
  },
});

/** Configure the tenant's distribution zones on its settings row. */
export const setZonesInternal = internalMutation({
  args: { tenantId: v.id("tenants"), zones: v.array(v.string()) },
  handler: async (ctx, args) => {
    const s = await ctx.db
      .query("settings")
      .withIndex("by_tenant", (q) => q.eq("tenantId", args.tenantId))
      .unique();
    if (!s)
      throw new Error("Settings row missing — call settings.ensure first");
    await ctx.db.patch(s._id, { zones: args.zones });
  },
});

/**
 * Ensure the tenant's dynamic switch-type catalog exists (seeder uses these
 * labels for the demo switches). No-op when the admin already has types.
 */
export const seedSwitchTypeCatalogInternal = internalMutation({
  args: { tenantId: v.id("tenants") },
  handler: async (ctx, args) => {
    const s = await ctx.db
      .query("settings")
      .withIndex("by_tenant", (q) => q.eq("tenantId", args.tenantId))
      .unique();
    if (!s)
      throw new Error("Settings row missing — call settings.ensure first");
    if ((s.switchTypes as unknown[] | undefined)?.length) return;
    await ctx.db.patch(s._id, { switchTypes: seedSwitchTypeCatalog() });
  },
});

/** Insert one zone-staff assignment (no permission checks; seeder only). */
export const assignZoneStaffInternal = internalMutation({
  args: {
    tenantId: v.id("tenants"),
    zone: v.string(),
    userId: v.id("users"),
    kind: v.union(v.literal("collector"), v.literal("field")),
  },
  handler: async (ctx, args) => {
    const assignments = await ctx.db
      .query("zoneStaffAssignments")
      .withIndex("by_tenant_zone", (q) =>
        q.eq("tenantId", args.tenantId).eq("zone", args.zone),
      )
      .take(MAX_ZONE_ASSIGNMENTS_PER_TENANT + 1);
    if (assignments.length > MAX_ZONE_ASSIGNMENTS_PER_TENANT) {
      throw new Error("Zone staffing exceeds the demo seed lookup limit");
    }
    if (
      assignments.some((a) => a.userId === args.userId && a.kind === args.kind)
    )
      return;
    await ctx.db.insert("zoneStaffAssignments", {
      tenantId: args.tenantId,
      zone: args.zone,
      userId: args.userId,
      kind: args.kind,
      createdAt: Date.now(),
    });
  },
});

/**
 * Bulk-insert one batch of clients (≤ a few hundred rows) in a single
 * transaction. Codes are computed from an explicit start sequence so they
 * stay unique without rescanning the table per client.
 */
export const insertClientBatch = aggregateInternalMutation({
  args: {
    rows: v.array(
      v.object({
        tenantId: v.id("tenants"),
        name: v.string(),
        family: v.optional(v.string()),
        address: v.string(),
        building: v.optional(v.string()),
        street: v.optional(v.string()),
        phone: v.optional(v.string()),
      }),
    ),
  },
  handler: async (ctx, args): Promise<Id<"clients">[]> => {
    if (args.rows.length === 0) return [];
    const tenantId = args.rows[0]!.tenantId;
    if (args.rows.some((row) => row.tenantId !== tenantId)) {
      throw new Error("Client batch must contain records for one tenant");
    }
    const rows = args.rows.map((row) => {
      const name = row.name.trim();
      const address = row.address.trim();
      return {
        ...row,
        ...normalizeClientProfile({ ...row, name, address }),
      };
    });
    const codes = await reserveClientCodes(ctx, tenantId, rows.length);
    const ids: Id<"clients">[] = [];
    const now = Date.now();
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const id = await ctx.db.insert("clients", {
        tenantId: r.tenantId,
        name: r.name,
        family: r.family,
        address: r.address,
        building: r.building,
        street: r.street,
        phone: r.phone,
        code: codes[i]!,
        status: "active",
        balanceDue: 0,
        createdAt: now,
      });
      ids.push(id);
    }
    return ids;
  },
});
