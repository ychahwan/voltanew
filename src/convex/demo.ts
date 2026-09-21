import { v } from "convex/values";
import { action } from "./_generated/server";
import type { FunctionReference } from "convex/server";
import { anyApi } from "convex/server";
import { createAccount, getAuthUserId } from "@convex-dev/auth/server";
import { normalizePhone } from "./auth/phonePassword";
import { ROLES } from "./schema";

/** Untyped api reference — avoids circular type inference between backend modules. */
const api = anyApi;
/** Narrowly-typed reference for the role-probe query (anyApi is untyped). */
const usersApi = { currentUserRole: anyApi.users.currentUserRole } as unknown as {
  currentUserRole: FunctionReference<"query", "public", {}, string | null>;
};

/**
 * Deterministic demo passwords so demo accounts are predictable for tests
 * and walkthroughs. Demo-only; real users get random temp passwords.
 */
function tempPasswordFor(phone: string): string {
  const digits = phone.replace(/\D/g, "").slice(-4);
  return `temp-${digits}-demo`;
}

/**
 * Creates a full demo dataset. Idempotent per tenant name.
 * SECURITY: tenant admins / platform admins only — this action mints
 * accounts with known passwords, so it must never be callable by
 * customers or field roles (privilege-escalation guard).
 */
export const createDummyData = action({
  args: {
    tenantName: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<{ tenantId: string; users: string[]; bills: { created: number; skipped: number }; paymentId: string | null }> => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Not authenticated");
    const caller = await ctx.runQuery(usersApi.currentUserRole, {});
    if (
      caller !== ROLES.PLATFORM_ADMIN
    ) {
      throw new Error("Forbidden: only platform admins can load demo data");
    }

    const tenantName = args.tenantName ?? "Demo Utility";
    const results: string[] = [];

    // 1. Tenant
    const tenantId = await ctx.runMutation(api.tenants.createInternal, {
      name: tenantName,
    });
    await ctx.runMutation(api.settings.ensure, { tenantId });

    // 2. Demo users, one per role
    const demoUsers = [
      { name: "Demo Tenant Admin", phone: "+9613111101", role: ROLES.TENANT_ADMIN },
      { name: "Demo Office Operator", phone: "+9613111102", role: ROLES.OFFICE_OPERATOR },
      { name: "Demo Field Operator", phone: "+9613111103", role: ROLES.FIELD_OPERATOR },
      { name: "Demo Collector", phone: "+9613111104", role: ROLES.COLLECTOR },
      { name: "Demo Customer", phone: "+9613111105", role: ROLES.CUSTOMER },
    ];

    const created: Record<string, string> = {};
    for (const u of demoUsers) {
      const phone = normalizePhone(u.phone);
      const exists = await ctx.runQuery(api.users.byPhone, { phone });
      if (exists) {
        results.push(`${u.phone}: already exists, skipped`);
        continue;
      }
      const tempPassword = tempPasswordFor(phone);
      const { user } = await createAccount(ctx, {
        provider: "phonepassword",
        account: { id: phone, secret: tempPassword },
        profile: {
          phone,
          phoneVerificationTime: Date.now(),
          name: u.name,
          role: u.role,
          tenantId,
          mustChangePassword: false, // demo accounts can sign in directly
          email: undefined,
        },
        shouldLinkViaEmail: false,
        shouldLinkViaPhone: true,
      });
      created[u.role] = user._id as string;
      results.push(`${u.role}: ${phone} / ${tempPassword}`);
    }

    const tenantIdStr = tenantId as string;

    // 3. Cabinets
    const tvCab = await ctx.runMutation(api.cabinets.createInternal, {
      tenantId: tenantIdStr,
      kind: "tv",
      name: "TV Cabinet A",
      code: "TV-A",
      location: "Main street, bldg 12",
      gpsLat: 33.8938,
      gpsLng: 35.5018,
      status: "operational",
    });
    const elecCab = await ctx.runMutation(api.cabinets.createInternal, {
      tenantId: tenantIdStr,
      kind: "electricity",
      name: "Electricity Cabinet 1",
      code: "EL-1",
      location: "Generator room, zone 3",
      gpsLat: 33.895,
      gpsLng: 35.503,
      status: "operational",
    });

    // 4. Clients
    const clientSpecs = [
      { name: "Ali", family: "Hassan", address: "Bldg 12, 3rd floor", building: "12", street: "Main St" },
      { name: "Maria", family: "Karam", address: "Bldg 5, ground floor", building: "5", street: "Cedar Ave" },
      { name: "John", family: "Adams", address: "Bldg 8, 2nd floor", building: "8", street: "Main St" },
    ];
    const clientIds: string[] = [];
    for (const c of clientSpecs) {
      const id = await ctx.runMutation(api.clients.createInternal, {
        tenantId: tenantIdStr,
        ...c,
      });
      clientIds.push(id);
    }

    // Link demo customer to first client
    if (created[ROLES.CUSTOMER]) {
      await ctx.runMutation(api.clients.linkUserInternal, {
        clientId: clientIds[0],
        userId: created[ROLES.CUSTOMER],
      });
    }

    // 5. TV cables
    const cables = [
      { clientId: clientIds[0], code: "TVC-001", price: undefined as number | undefined },
      { clientId: clientIds[1], code: "TVC-002", price: 700 },
      { clientId: clientIds[2], code: "TVC-003", price: undefined as number | undefined },
    ];
    for (const c of cables) {
      await ctx.runMutation(api.network.createTvCableInternal, {
        tenantId: tenantIdStr,
        cabinetId: tvCab,
        ...c,
      });
    }

    // 6. Switches
    const sw1 = await ctx.runMutation(api.network.createSwitchInternal, {
      tenantId: tenantIdStr,
      cabinetId: elecCab,
      clientId: clientIds[0],
      code: "SW-001",
      cableCode: "ELC-A1",
      type: "10A",
      billingMode: "fixed",
      price: undefined,
    });
    const sw2 = await ctx.runMutation(api.network.createSwitchInternal, {
      tenantId: tenantIdStr,
      cabinetId: elecCab,
      clientId: clientIds[1],
      code: "SW-002",
      cableCode: "ELC-A2",
      type: "15A",
      billingMode: "consumption",
      price: undefined,
    });
    await ctx.runMutation(api.network.createSwitchInternal, {
      tenantId: tenantIdStr,
      cabinetId: elecCab,
      clientId: clientIds[2],
      code: "SW-003",
      cableCode: "ELC-A3",
      type: "30A-3Φ",
      billingMode: "fixed",
      price: 2000,
    });

    // 7. Reading for SW-002 (current month)
    const now = new Date();
    await ctx.runMutation(api.readings.recordInternal, {
      tenantId: tenantIdStr,
      switchId: sw2,
      clientId: clientIds[1],
      year: now.getFullYear(),
      month: now.getMonth() + 1,
      prevValue: 10250,
      currValue: 10370,
      recordedBy: (created[ROLES.FIELD_OPERATOR] ??
        created[ROLES.TENANT_ADMIN]) as any,
    });

    // 8. Bills for the current period
    const gen = await ctx.runMutation(api.bills.generateForPeriodInternal, {
      tenantId: tenantIdStr,
      year: now.getFullYear(),
      month: now.getMonth() + 1,
    });

    // 9. A pending collection on the first open bill (if any)
    const openBillId = await ctx.runQuery(api.bills.firstOpenBill, {
      tenantId: tenantIdStr,
    });
    let paymentId: string | null = null;
    if (openBillId) {
      const bill = await ctx.runQuery(api.bills.getPublicForAction, {
        billId: openBillId,
      });
      const collectorUserId = created[ROLES.COLLECTOR] ?? created[ROLES.TENANT_ADMIN];
      paymentId = await ctx.runMutation(api.payments.recordInternal, {
        tenantId: tenantIdStr,
        billId: openBillId,
        clientId: bill.clientId,
        amount: bill.total,
        currency: bill.currency,
        method: "cash",
        collectedBy: collectorUserId,
      });
    }

    return {
      tenantId: tenantIdStr,
      users: results,
      bills: gen,
      paymentId,
    };
  },
});
