import { v } from "convex/values";
import { query, mutation, internalMutation } from "./_generated/server";
import type { MutationCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import {
  requireTenantId,
  requireRole,
  canManageSettings,
  requireUser,
  isStaffRole,
} from "./roles";
import { currencyValidator, ROLES } from "./schema";
import { THEME_IDS } from "../lib/themes";
import { audit } from "./events";
import {
  seedSwitchTypeCatalog,
  switchTypeLabel,
} from "../lib/switch-types";
import { normalizeApprovedOpenAiBaseUrl } from "../lib/security";
import { validateSettingsFinancialInput } from "../lib/settings-validation";
import { normalizeReceiptPaperSize } from "../lib/receipt-layout";

const MAX_ZONE_STAFF_PER_ROLE = 500;
const MAX_ZONE_STAFF_ASSIGNMENTS = 1_000;

async function findZoneStaffAssignments(
  ctx: MutationCtx,
  tenantId: Id<"tenants">,
  zone: string,
  userId: Id<"users">,
) {
  const rows = await ctx.db
    .query("zoneStaffAssignments")
    .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
    .take(MAX_ZONE_STAFF_ASSIGNMENTS + 1);
  if (rows.length > MAX_ZONE_STAFF_ASSIGNMENTS) {
    throw new Error("This workspace has too many zone assignments for safe editing; use paginated staffing management.");
  }
  return rows.filter((row) =>
    row.userId === userId && row.zone.trim().toLowerCase() === zone.trim().toLowerCase(),
  );
}

export const get = query({
  args: {
    /** Platform admins only: read another tenant's settings. */
    tenantId: v.optional(v.id("tenants")),
  },
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx, args?.tenantId ?? undefined);
    if (!tenantId) return null;
    const s = await ctx.db
      .query("settings")
      .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
      .unique();
    if (!s) return null;
    // Secrets are write-only: strip the AI keys, the OpenAI base URL and the
    // per-tenant WhatsApp Cloud API credentials from every read — the UI only
    // gets boolean hints (base URL is not secret but follows the same shape).
    const {
      geminiApiKey,
      openaiApiKey,
      openaiBaseUrl,
      whatsappPhoneNumberId,
      whatsappAccessToken,
      whatsappFromNumber,
      ...safe
    } = s;
    const receiptPaperSize = normalizeReceiptPaperSize(s.receiptPaperWidthMm, s.receiptPaperHeightMm);
    if (user.role === ROLES.CUSTOMER) {
      // Customer-facing pages need currency, service status, and appearance;
      // tenant AI instructions/provider configuration and operating catalogs
      // are not part of the customer portal contract.
      return {
        _id: s._id,
        _creationTime: s._creationTime,
        tenantId: s.tenantId,
        currency: s.currency,
        defaultCablePrice: s.defaultCablePrice,
        kwhRate: s.kwhRate,
        switchFixedCost: s.switchFixedCost,
        usdToLbpRate: s.usdToLbpRate,
        stationStatus: s.stationStatus,
        billDueDays: s.billDueDays,
        businessPhoneNumbers: s.businessPhoneNumbers ?? [],
        receiptPaperWidthMm: receiptPaperSize.widthMm,
        receiptPaperHeightMm: receiptPaperSize.heightMm,
        vatEnabled: s.vatEnabled,
        vatRatePercent: s.vatRatePercent,
        theme: s.theme,
        zones: [],
        switchTypes: [],
        hasGeminiKey: false,
        hasOpenaiKey: false,
        hasWhatsappCredentials: false,
      };
    }
    return {
      ...safe,
      receiptPaperWidthMm: receiptPaperSize.widthMm,
      receiptPaperHeightMm: receiptPaperSize.heightMm,
      businessPhoneNumbers: s.businessPhoneNumbers ?? [],
      // Older settings rows predate the optional provider field. The UI uses
      // this value to distinguish the full admin settings shape from the
      // intentionally redacted customer projection, so normalize legacy rows
      // to the same Gemini default already used by SettingsForm and AI calls.
      aiProvider: safe.aiProvider ?? "gemini",
      hasGeminiKey: !!geminiApiKey,
      hasOpenaiKey: !!openaiApiKey,
      openaiBaseUrl: openaiBaseUrl ?? "",
      hasWhatsappCredentials: !!(
        whatsappPhoneNumberId &&
        whatsappAccessToken &&
        whatsappFromNumber
      ),
    };
  },
});

/** Internal: ensure a settings row exists for a (possibly brand-new) tenant. */
export const ensure = internalMutation({
  args: { tenantId: v.id("tenants") },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("settings")
      .withIndex("by_tenant", (q) => q.eq("tenantId", args.tenantId))
      .unique();
    if (existing) {
      // Purge the legacy switchTypePrices field (removed from the schema):
      // strip it from any row that still carries it. No migration — the
      // dynamic switchTypes catalog is the single source of truth. The cast
      // is required because the field no longer exists in the typed schema.
      if ((existing as { switchTypePrices?: unknown }).switchTypePrices !== undefined) {
        await ctx.db.patch(existing._id, { switchTypePrices: undefined } as never);
      }
      return existing._id;
    }
    return await ctx.db.insert("settings", {
      tenantId: args.tenantId,
      currency: "USD",
      defaultCablePrice: 500,
      kwhRate: 10,
      switchFixedCost: 100,
      usdToLbpRate: 89000,
      stationStatus: "operational",
      billDueDays: 20,
      businessPhoneNumbers: [],
      receiptPaperWidthMm: 210,
      receiptPaperHeightMm: 98,
      switchTypes: seedSwitchTypeCatalog(),
    });
  },
});

export const update = mutation({
  args: {
    /** Platform admins only: update another tenant's settings. */
    tenantId: v.optional(v.id("tenants")),
    currency: v.optional(currencyValidator),
    defaultCablePrice: v.optional(v.number()),
    kwhRate: v.optional(v.number()),
    /** Fixed monthly cost applied per active electricity switch. */
    switchFixedCost: v.optional(v.number()),
    /** Exchange rate: how many LBP one USD buys; null is rejected. */
    usdToLbpRate: v.optional(v.union(v.number(), v.null())),
    stationStatus: v.optional(
      v.union(v.literal("operational"), v.literal("maintenance"), v.literal("offline")),
    ),
    billDueDays: v.optional(v.number()),
    receiptPaperWidthMm: v.optional(v.number()),
    receiptPaperHeightMm: v.optional(v.number()),
    businessPhoneNumbers: v.optional(v.array(v.string())),
    // ── TVA / VAT (optional) ────────────────────────────────────────────────
    vatEnabled: v.optional(v.boolean()),
    vatRatePercent: v.optional(v.number()), // 0..100
    /** Dynamic switch-type catalog: { capacity, kind: mono|triphase, fixedCost? }. */
    switchTypes: v.optional(
      v.array(
        v.object({
          capacity: v.number(),
          kind: v.union(v.literal("mono"), v.literal("triphase")),
          fixedCost: v.optional(v.number()),
        }),
      ),
    ),
    aiProvider: v.optional(v.union(v.literal("gemini"), v.literal("openai"))),
    aiModel: v.optional(v.string()),
    aiPromptExtra: v.optional(v.string()),
    zones: v.optional(v.array(v.string())),
    /** write-only: stored, never returned by queries (only hasGeminiKey) */
    geminiApiKey: v.optional(v.string()),
    /** write-only: stored, never returned by queries (only hasOpenaiKey) */
    openaiApiKey: v.optional(v.string()),
    /** OpenAI-compatible base URL override (not secret, echoed back) */
    openaiBaseUrl: v.optional(v.string()),
    // ── Per-tenant WhatsApp Cloud API credentials (optional) ────────────
    // Write-only, override the platform env for this tenant's sends.
    // Empty string clears a stored value; all three must be set to take
    // effect (partial credentials are rejected by the dispatcher).
    whatsappPhoneNumberId: v.optional(v.string()),
    whatsappAccessToken: v.optional(v.string()),
    whatsappFromNumber: v.optional(v.string()),
    /** Appearance theme; must be one of THEME_IDS (src/lib/themes.ts). */
    theme: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { user, tenantId } = await requireTenantId(ctx, args?.tenantId ?? undefined);
    canManageSettings(user);
    if (!tenantId) {
      throw new Error("No tenant assigned to this account");
    }
    const validatedFinancial = validateSettingsFinancialInput(args);

    let existing = await ctx.db
      .query("settings")
      .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
      .unique();

    if (!existing) {
      const settingsId = await ctx.db.insert("settings", {
        tenantId,
        currency: "USD",
        defaultCablePrice: 500,
        kwhRate: 10,
        switchFixedCost: 100,
        usdToLbpRate: 89000,
        stationStatus: "operational",
        billDueDays: 20,
        businessPhoneNumbers: [],
        receiptPaperWidthMm: 210,
        receiptPaperHeightMm: 98,
        switchTypes: seedSwitchTypeCatalog(),
      });
      existing = await ctx.db.get(settingsId);
      if (!existing) throw new Error("Failed to initialize tenant settings");
    }

    const patch: Partial<typeof existing> = {};
    if (args.receiptPaperWidthMm !== undefined || args.receiptPaperHeightMm !== undefined) {
      const paperSize = normalizeReceiptPaperSize(
        args.receiptPaperWidthMm ?? existing.receiptPaperWidthMm,
        args.receiptPaperHeightMm ?? existing.receiptPaperHeightMm,
      );
      patch.receiptPaperWidthMm = paperSize.widthMm;
      patch.receiptPaperHeightMm = paperSize.heightMm;
    }
    if (args.businessPhoneNumbers !== undefined) {
      const businessPhoneNumbers = args.businessPhoneNumbers.map((phone) => phone.trim()).filter(Boolean);
      if (businessPhoneNumbers.length > 5 || businessPhoneNumbers.some((phone) => phone.length > 32 || !/^\+?[\d ()-]{6,31}$/.test(phone))) {
        throw new Error("Enter up to five valid business phone numbers");
      }
      patch.businessPhoneNumbers = businessPhoneNumbers;
    }
    if (args.currency !== undefined) patch.currency = args.currency;
    if (args.defaultCablePrice !== undefined) patch.defaultCablePrice = args.defaultCablePrice;
    if (args.kwhRate !== undefined) patch.kwhRate = args.kwhRate;
    if (args.switchFixedCost !== undefined) {
      const fee = args.switchFixedCost;
      if (!Number.isSafeInteger(fee) || fee < 0) {
        throw new Error("Fixed cost per switch must be a non-negative integer of cents");
      }
      patch.switchFixedCost = fee;
    }
    if (args.usdToLbpRate !== undefined) {
      if (args.usdToLbpRate === null) {
        throw new Error("USD → LBP rate is required for bill generation");
      }
      const rate = args.usdToLbpRate;
      if (!Number.isFinite(rate) || rate <= 0 || rate > 10_000_000) {
        throw new Error("USD → LBP rate must be a positive number");
      }
      patch.usdToLbpRate = rate;
    }
    if (args.stationStatus !== undefined) patch.stationStatus = args.stationStatus;
    if (args.billDueDays !== undefined) patch.billDueDays = args.billDueDays;
    if (args.vatEnabled !== undefined) patch.vatEnabled = args.vatEnabled;
    if (args.vatRatePercent !== undefined) {
      const rate = args.vatRatePercent;
      if (!Number.isFinite(rate) || rate < 0 || rate > 100) {
        throw new Error("TVA rate must be between 0 and 100");
      }
      patch.vatRatePercent = rate;
    }
    if (args.switchTypes !== undefined) {
      patch.switchTypes = validatedFinancial.switchTypes;
    }
    if (args.aiProvider !== undefined) patch.aiProvider = args.aiProvider;
    if (args.aiModel !== undefined) {
      const model = args.aiModel.trim();
      // Free-form but length-capped; validated against the allow-list client-side.
      if (model.length > 80) throw new Error("Model name is too long");
      patch.aiModel = model || undefined;
    }
    if (args.aiPromptExtra !== undefined) {
      if (args.aiPromptExtra.length > 1000) throw new Error("AI instructions are too long (max 1000 chars)");
      patch.aiPromptExtra = args.aiPromptExtra.trim() || undefined;
    }
    if (args.geminiApiKey !== undefined) {
      // No format check: Google has issued keys in several shapes and the
      // platform env key is the fallback if a stored one stops working.
      // Empty string clears the stored key (falls back to the platform env).
      patch.geminiApiKey = args.geminiApiKey.trim() || undefined;
    }
    if (args.openaiApiKey !== undefined) {
      // Light shape check with an escape hatch: OpenAI keys start with
      // sk- (incl. project keys sk-proj-…), but gateways may issue other
      // shapes — accept anything non-empty, warn only on obvious typos.
      const key = args.openaiApiKey.trim();
      if (key && key.length < 20) {
        throw new Error("That OpenAI API key looks too short — paste the full key starting with sk-");
      }
      patch.openaiApiKey = key || undefined;
    }
    if (args.openaiBaseUrl !== undefined) {
      const url = args.openaiBaseUrl.trim();
      patch.openaiBaseUrl = url ? normalizeApprovedOpenAiBaseUrl(url) : undefined;
    }
    if (args.whatsappPhoneNumberId !== undefined) {
      const id = args.whatsappPhoneNumberId.trim();
      // Meta phone-number ids are large numeric strings (15-16 digits).
      if (id && !/^\d{6,20}$/.test(id)) {
        throw new Error(
          "WhatsApp phone number ID must be the numeric ID from Meta (e.g. 123456789012345)",
        );
      }
      patch.whatsappPhoneNumberId = id || undefined;
    }
    if (args.whatsappAccessToken !== undefined) {
      const token = args.whatsappAccessToken.trim();
      if (token && !/^EAA[0-9A-Za-z]{8,}$/.test(token)) {
        throw new Error(
          "WhatsApp access tokens from Meta start with \"EAA\" — paste the permanent token from your business",
        );
      }
      patch.whatsappAccessToken = token || undefined;
    }
    if (args.whatsappFromNumber !== undefined) {
      const from = args.whatsappFromNumber.replace(/[\s()\-.]/g, "");
      if (from && !/^\+\d{7,15}$/.test(from)) {
        throw new Error(
          "WhatsApp sender must be an E.164 number, e.g. +14155238886",
        );
      }
      patch.whatsappFromNumber = from || undefined;
    }
    if (args.theme !== undefined) {
      // Whitelist: unknown values are rejected rather than silently
      // corrected so a UI bug can't persist a theme that renders nothing.
      if (!(THEME_IDS as readonly string[]).includes(args.theme)) {
        throw new Error(`Unknown theme "${args.theme}"`);
      }
      patch.theme = args.theme;
    }
    if (args.zones !== undefined) {
      // Trim, drop empties, dedupe (case-insensitive), cap length and count.
      const seen = new Set<string>();
      const zones: string[] = [];
      for (const raw of args.zones) {
        const z = raw.trim().slice(0, 60);
        if (!z) continue;
        const key = z.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        zones.push(z);
        if (zones.length >= 50) break;
      }
      patch.zones = zones;
    }
    await ctx.db.patch(existing._id, patch);

    // ── Audit the billing-relevant price changes for the History page ────
    // Only changed values are logged, once per save, with old → new.
    const money = (c: number) => `${(c / 100).toFixed(2)}`;
    if (patch.currency !== undefined && patch.currency !== existing.currency) {
      await audit(ctx, {
        tenantId,
        type: "settings.price_changed",
        entity: "settings",
        entityId: existing._id,
        actorId: user._id,
        summary: `Billing currency: ${existing.currency} → ${patch.currency}`,
      });
    }
    if (patch.billDueDays !== undefined && patch.billDueDays !== existing.billDueDays) {
      await audit(ctx, {
        tenantId,
        type: "settings.price_changed",
        entity: "settings",
        entityId: existing._id,
        actorId: user._id,
        summary: `Bill due days: ${existing.billDueDays ?? "—"} → ${patch.billDueDays}`,
      });
    }
    if (patch.kwhRate !== undefined && patch.kwhRate !== (existing.kwhRate ?? null)) {
      await audit(ctx, {
        tenantId,
        type: "settings.price_changed",
        entity: "settings",
        entityId: existing._id,
        actorId: user._id,
        summary: `Price per kWh: ${money(existing.kwhRate ?? 0)} → ${money(patch.kwhRate)} ${existing.currency}`,
      });
    }
    if (
      patch.defaultCablePrice !== undefined &&
      patch.defaultCablePrice !== existing.defaultCablePrice
    ) {
      await audit(ctx, {
        tenantId,
        type: "settings.price_changed",
        entity: "settings",
        entityId: existing._id,
        actorId: user._id,
        summary: `Default cable price: ${money(existing.defaultCablePrice)} → ${money(patch.defaultCablePrice)} ${existing.currency}`,
      });
    }
    if (patch.switchFixedCost !== undefined && patch.switchFixedCost !== (existing.switchFixedCost ?? null)) {
      await audit(ctx, {
        tenantId,
        type: "settings.price_changed",
        entity: "settings",
        entityId: existing._id,
        actorId: user._id,
        summary: `Fixed cost per switch: ${money(existing.switchFixedCost ?? 0)} → ${money(patch.switchFixedCost)} ${existing.currency}`,
      });
    }
    if (patch.switchTypes !== undefined) {
      const describeCatalog = (
        catalog: NonNullable<typeof patch.switchTypes>,
      ) =>
        [...catalog]
          .sort((a, b) => switchTypeLabel(a).localeCompare(switchTypeLabel(b)))
          .map((entry) => `${switchTypeLabel(entry)} ${money(entry.fixedCost ?? 0)}`);
      const before = describeCatalog(existing.switchTypes ?? []);
      const after = describeCatalog(patch.switchTypes);
      if (before.join("|") !== after.join("|")) {
        await audit(ctx, {
          tenantId,
          type: "settings.price_changed",
          entity: "settings",
          entityId: existing._id,
          actorId: user._id,
          summary: `Switch types and fixed prices: [${before.join(", ") || "none"}] → [${after.join(", ") || "none"}] ${existing.currency}`,
        });
      }
    }
    if (
      Object.prototype.hasOwnProperty.call(patch, "usdToLbpRate") &&
      patch.usdToLbpRate !== existing.usdToLbpRate
    ) {
      await audit(ctx, {
        tenantId,
        type: "settings.price_changed",
        entity: "settings",
        entityId: existing._id,
        actorId: user._id,
        summary: `USD → LBP rate: ${existing.usdToLbpRate ?? "—"} → ${patch.usdToLbpRate ?? "—"} LBP per USD`,
      });
    }
    if (patch.vatRatePercent !== undefined && patch.vatRatePercent !== (existing.vatRatePercent ?? null)) {
      await audit(ctx, {
        tenantId,
        type: "settings.price_changed",
        entity: "settings",
        entityId: existing._id,
        actorId: user._id,
        summary: `TVA rate: ${existing.vatRatePercent ?? 0}% → ${patch.vatRatePercent}%`,
      });
    }
    // TVA toggling is its own change (independent of the rate changing).
    if (
      patch.vatEnabled !== undefined &&
      patch.vatEnabled !== (existing.vatEnabled ?? false)
    ) {
      await audit(ctx, {
        tenantId,
        type: "settings.price_changed",
        entity: "settings",
        entityId: existing._id,
        actorId: user._id,
        summary: patch.vatEnabled
          ? `TVA: disabled → enabled (rate ${patch.vatRatePercent ?? existing.vatRatePercent ?? 0}%)`
          : `TVA: enabled → disabled`,
      });
    }

    // Integration settings can change provider behavior, external data
    // handling, and outbound messaging. Record that administrative change,
    // but never copy credentials, prompts, phone IDs, or endpoint values to
    // the general-purpose history feed.
    const aiConfigurationChanged =
      (Object.prototype.hasOwnProperty.call(patch, "aiProvider") && patch.aiProvider !== existing.aiProvider) ||
      (Object.prototype.hasOwnProperty.call(patch, "aiModel") && patch.aiModel !== existing.aiModel) ||
      (Object.prototype.hasOwnProperty.call(patch, "aiPromptExtra") && patch.aiPromptExtra !== existing.aiPromptExtra) ||
      (Object.prototype.hasOwnProperty.call(patch, "openaiBaseUrl") && patch.openaiBaseUrl !== existing.openaiBaseUrl) ||
      args.geminiApiKey !== undefined ||
      args.openaiApiKey !== undefined;
    if (aiConfigurationChanged) {
      await audit(ctx, {
        tenantId,
        type: "settings.integration_changed",
        entity: "settings",
        entityId: existing._id,
        actorId: user._id,
        summary: "AI provider configuration updated",
      });
    }
    const whatsappConfigurationChanged =
      args.whatsappPhoneNumberId !== undefined ||
      args.whatsappAccessToken !== undefined ||
      args.whatsappFromNumber !== undefined;
    if (whatsappConfigurationChanged) {
      await audit(ctx, {
        tenantId,
        type: "settings.integration_changed",
        entity: "settings",
        entityId: existing._id,
        actorId: user._id,
        summary: "WhatsApp integration credentials updated",
      });
    }
  },
});

// ── Zone staff (collectors / field operators per distribution zone) ────────

/**
 * Zone staff roster for the settings screen: every assignment in the tenant
 * joined with the user's display name, plus the staff directory to pick from.
 */
export const zoneStaff = query({
  args: {
    /** Platform admins only: inspect another tenant's zone staff. */
    tenantId: v.optional(v.id("tenants")),
  },
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx, args?.tenantId ?? undefined);
    requireRole(user, [ROLES.TENANT_ADMIN, ROLES.PLATFORM_ADMIN]);
    if (!tenantId) return { assignments: [], staff: [] };

    const assignments = await ctx.db
      .query("zoneStaffAssignments")
      .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
      .take(MAX_ZONE_STAFF_ASSIGNMENTS + 1);
    if (assignments.length > MAX_ZONE_STAFF_ASSIGNMENTS) {
      throw new Error("This workspace has too many zone assignments for the current settings view; use paginated staffing management.");
    }
    const rows = await Promise.all(
      assignments.map(async (a) => {
        const u = await ctx.db.get(a.userId);
        if (!u || u.tenantId !== tenantId || !isStaffRole(u.role)) {
          throw new Error("Zone assignment contains an invalid staff reference; review workspace assignments");
        }
        return {
          _id: a._id,
          zone: a.zone,
          userId: a.userId,
          userName: u.name ?? u.phone ?? "—",
          kind: a.kind,
        };
      }),
    );
    const staffRoles = [
      ROLES.PLATFORM_ADMIN,
      ROLES.TENANT_ADMIN,
      ROLES.OFFICE_OPERATOR,
      ROLES.FIELD_OPERATOR,
      ROLES.COLLECTOR,
    ] as const;
    const staffByRole = await Promise.all(staffRoles.map((role) => ctx.db
      .query("users")
      .withIndex("by_tenant_role", (q) => q.eq("tenantId", tenantId).eq("role", role))
      .take(MAX_ZONE_STAFF_PER_ROLE + 1)));
    if (staffByRole.some((users) => users.length > MAX_ZONE_STAFF_PER_ROLE)) {
      throw new Error("This workspace exceeds the zone staff directory limit; use paginated staffing management.");
    }
    const staff = staffByRole.flat();
    return {
      assignments: rows.sort(
        (a, b) =>
          a.zone.localeCompare(b.zone) ||
          a.userName.localeCompare(b.userName),
      ),
      staff: staff
        .filter((u) => isStaffRole(u.role))
        .map((u) => ({
          _id: u._id,
          name: u.name ?? u.phone ?? "—",
          role: u.role,
        }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    };
  },
});

/** Assign a staff member to a zone as collector or field operator. */
export const assignZoneStaff = mutation({
  args: {
    zone: v.string(),
    userId: v.id("users"),
    kind: v.union(v.literal("collector"), v.literal("field")),
    /** Platform admins only: manage another tenant's zone staff. */
    tenantId: v.optional(v.id("tenants")),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    canManageSettings(user);
    const { tenantId } = await requireTenantId(ctx, args?.tenantId ?? undefined);
    if (!tenantId) throw new Error("No tenant assigned");
    const requestedZone = args.zone.trim();
    if (requestedZone.length > 60) throw new Error("Zone name is too long");
    if (!requestedZone) throw new Error("Zone is required");

    // The zone must be one of the configured zones.
    const s = await ctx.db
      .query("settings")
      .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
      .unique();
    const configured = s?.zones ?? [];
    // Store the canonical configured label. Collector authorization and
    // worksheet joins use indexed exact-match zone values, so accepting a
    // case-insensitive match but storing caller casing would split one zone
    // into multiple effective assignments.
    const zone = configured.find(
      (configuredZone) => configuredZone.trim().toLowerCase() === requestedZone.toLowerCase(),
    );
    if (!zone) throw new Error(`"${requestedZone}" is not a configured zone — add it first`);
    const target = await ctx.db.get(args.userId);
    if (!target || target.tenantId !== tenantId) {
      throw new Error("Staff member not found in this tenant");
    }
    if (target.role === ROLES.CUSTOMER) {
      throw new Error("Customers cannot be assigned to zones");
    }
    if (!isStaffRole(target.role)) {
      throw new Error("Only recognized staff accounts can be assigned to zones");
    }

    // One assignment per (zone, user): re-assigning updates the kind.
    const existing = await findZoneStaffAssignments(ctx, tenantId, zone, args.userId);
    if (existing.length > 1) throw new Error("Duplicate zone assignments need administrator review before editing");
    const mine = existing[0];
    if (mine) {
      if (mine.kind === args.kind && mine.zone === zone) return;
      await ctx.db.patch(mine._id, { kind: args.kind, zone });
    } else {
      await ctx.db.insert("zoneStaffAssignments", {
        tenantId,
        zone,
        userId: args.userId,
        kind: args.kind,
        createdAt: Date.now(),
      });
    }
  },
});

/** Remove a staff member's assignment from a zone. */
export const unassignZoneStaff = mutation({
  args: {
    zone: v.string(),
    userId: v.id("users"),
    /** Platform admins only: manage another tenant's zone staff. */
    tenantId: v.optional(v.id("tenants")),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    canManageSettings(user);
    const { tenantId } = await requireTenantId(ctx, args?.tenantId ?? undefined);
    if (!tenantId) throw new Error("No tenant assigned");
    const requestedZone = args.zone.trim();
    if (!requestedZone) throw new Error("Zone is required");
    // Resolve the current canonical label when possible. If the zone was
    // removed from settings, the submitted name is still matched against
    // stored rows case-insensitively so legacy assignments can be cleaned up.
    const settings = await ctx.db
      .query("settings")
      .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
      .unique();
    const zone = (settings?.zones ?? []).find(
      (configuredZone) => configuredZone.trim().toLowerCase() === requestedZone.toLowerCase(),
    ) ?? requestedZone;
    const existing = await findZoneStaffAssignments(ctx, tenantId, zone, args.userId);
    if (existing.length > 1) throw new Error("Duplicate zone assignments need administrator review before removal");
    const mine = existing[0];
    if (mine) await ctx.db.delete(mine._id);
  },
});

