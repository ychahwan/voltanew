import { v } from "convex/values";
import { query, mutation, internalMutation, type MutationCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { requireTenantId, requireUser, canRecordReadings, requireStaff } from "./roles";
import { ROLES } from "./schema";
import { calculateReadingChain } from "../lib/reading-chain";

interface ReadingWriteInput {
  tenantId: Id<"tenants">;
  switchId: Id<"switches">;
  clientId: Id<"clients">;
  year: number;
  month: number;
  currValue: number;
  recordedBy: Id<"users">;
  via?: "manual" | "ai";
  uploadId?: Id<"uploads">;
  allowUpdate?: boolean;
}

/** Persist a reading and recalculate later deltas in the same transaction. */
export async function writeReadingWithChain(
  ctx: MutationCtx,
  input: ReadingWriteInput,
): Promise<{ id: Id<"readings">; created: boolean; kwh: number }> {
  const all = await ctx.db
    .query("readings")
    .withIndex("by_switch_period", (q) => q.eq("switchId", input.switchId))
    .collect();
  const existing = all.find((row) => row.year === input.year && row.month === input.month);
  if (existing && !input.allowUpdate) {
    throw new Error(`A reading already exists for ${input.month}/${input.year} on this switch`);
  }

  const temporaryId = "__pending_reading__";
  const chain = calculateReadingChain([
    ...all.map((row) => ({
      id: row._id,
      year: row.year,
      month: row.month,
      currValue: row.year === input.year && row.month === input.month
        ? input.currValue
        : row.currValue,
    })).filter((row) => !existing || row.id !== existing._id),
    ...(existing
      ? [{ id: existing._id, year: input.year, month: input.month, currValue: input.currValue }]
      : [{ id: temporaryId, year: input.year, month: input.month, currValue: input.currValue }]),
  ]);
  const target = chain.find((row) => row.year === input.year && row.month === input.month);
  if (!target) throw new Error("Could not calculate reading period");

  let id: Id<"readings">;
  const created = !existing;
  if (existing) {
    id = existing._id;
  } else {
    id = await ctx.db.insert("readings", {
      tenantId: input.tenantId,
      switchId: input.switchId,
      clientId: input.clientId,
      year: input.year,
      month: input.month,
      prevValue: target.prevValue,
      currValue: input.currValue,
      kwh: target.kwh,
      recordedBy: input.recordedBy,
      createdAt: Date.now(),
      via: input.via,
      uploadId: input.uploadId,
    });
  }

  for (const row of chain) {
    if (row.id === temporaryId || row.id === id) continue;
    const previous = all.find((item) => item._id === row.id);
    if (previous && (previous.prevValue !== row.prevValue || previous.kwh !== row.kwh)) {
      await ctx.db.patch(previous._id, { prevValue: row.prevValue, kwh: row.kwh });
    }
  }
  if (existing) {
    await ctx.db.patch(id, {
      currValue: input.currValue,
      prevValue: target.prevValue,
      kwh: target.kwh,
      via: input.via ?? "manual",
    });
  }
  return { id, created, kwh: target.kwh };
}

/** Rebase all retained periods after a reading is removed. */
export async function recalculateSwitchReadingChain(
  ctx: MutationCtx,
  switchId: Id<"switches">,
): Promise<void> {
  const rows = await ctx.db
    .query("readings")
    .withIndex("by_switch_period", (q) => q.eq("switchId", switchId))
    .collect();
  const chain = calculateReadingChain(rows.map((row) => ({
    id: row._id,
    year: row.year,
    month: row.month,
    currValue: row.currValue,
  })));
  for (const row of chain) {
    const previous = rows.find((item) => item._id === row.id);
    if (previous && (previous.prevValue !== row.prevValue || previous.kwh !== row.kwh)) {
      await ctx.db.patch(previous._id, { prevValue: row.prevValue, kwh: row.kwh });
    }
  }
}

export const listByPeriod = query({
  args: { year: v.number(), month: v.number() },
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (user.role === ROLES.CUSTOMER) return [];
    if (!tenantId) return [];
    return await ctx.db
      .query("readings")
      .withIndex("by_tenant_period", (q) =>
        q.eq("tenantId", tenantId).eq("year", args.year).eq("month", args.month),
      )
      .collect();
  },
});

/** Reading history for one switch (details popup). */
export const forSwitch = query({
  args: { switchId: v.string() },
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (user.role === ROLES.CUSTOMER) return [];
    if (!tenantId) return [];
    const switchId = ctx.db.normalizeId("switches", args.switchId);
    if (!switchId) return [];
    const sw = await ctx.db.get(switchId);
    if (!sw || sw.tenantId !== tenantId) return [];
    return await ctx.db
      .query("readings")
      .withIndex("by_switch_period", (q) => q.eq("switchId", switchId))
      .order("desc")
      .collect();
  },
});

export const listByClient = query({
  args: { clientId: v.id("clients") },
  handler: async (ctx, args) => {
    const { user, tenantId } = await requireTenantId(ctx);
    const client = await ctx.db.get(args.clientId);
    if (!client) return [];
    if (user.role === ROLES.CUSTOMER && (client.userId !== user._id || client.tenantId !== tenantId)) return [];
    if (user.role !== ROLES.CUSTOMER && client.tenantId !== tenantId) return [];
    const readings = await ctx.db
      .query("readings")
      .withIndex("by_client", (q) => q.eq("clientId", args.clientId))
      .order("desc")
      .collect();
    return readings.filter((reading) => reading.tenantId === tenantId);
  },
});

export const record = mutation({
  args: {
    switchId: v.id("switches"),
    year: v.number(),
    month: v.number(),
    currValue: v.number(),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    canRecordReadings(user);
    const { tenantId } = await requireTenantId(ctx);
    if (!tenantId) throw new Error("No tenant assigned");

    const sw = await ctx.db.get(args.switchId);
    if (!sw || sw.tenantId !== tenantId) throw new Error("Switch not found in your tenant");
    if (sw.status !== "active") throw new Error("Switch is not active");
    if (!Number.isSafeInteger(args.currValue) || args.currValue < 0) {
      throw new Error("Reading must be a non-negative whole number");
    }
    return (await writeReadingWithChain(ctx, {
      tenantId,
      switchId: args.switchId,
      clientId: sw.clientId,
      year: args.year,
      month: args.month,
      currValue: args.currValue,
      recordedBy: user._id,
    })).id;
  },
});

/** Internal: insert a reading without permission checks (demo seeding). */
export const recordInternal = internalMutation({
  args: {
    tenantId: v.id("tenants"),
    switchId: v.id("switches"),
    clientId: v.id("clients"),
    year: v.number(),
    month: v.number(),
    prevValue: v.number(),
    currValue: v.number(),
    recordedBy: v.id("users"),
  },
  handler: async (ctx, args) => {
    return await ctx.db.insert("readings", {
      tenantId: args.tenantId,
      switchId: args.switchId,
      clientId: args.clientId,
      year: args.year,
      month: args.month,
      prevValue: args.prevValue,
      currValue: args.currValue,
      kwh: args.currValue - args.prevValue,
      recordedBy: args.recordedBy,
      createdAt: Date.now(),
    });
  },
});

/** Edit a reading: recompute kWh from the previous period's value. */
export const update = mutation({
  args: {
    id: v.id("readings"),
    currValue: v.number(),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    canRecordReadings(user);
    const reading = await ctx.db.get(args.id);
    if (!reading) throw new Error("Reading not found");
    await requireStaff(ctx, reading.tenantId);
    if (!Number.isSafeInteger(args.currValue) || args.currValue < 0) {
      throw new Error("Reading must be a non-negative whole number");
    }
    await writeReadingWithChain(ctx, {
      tenantId: reading.tenantId,
      switchId: reading.switchId,
      clientId: reading.clientId,
      year: reading.year,
      month: reading.month,
      currValue: args.currValue,
      recordedBy: reading.recordedBy,
      via: "manual",
      allowUpdate: true,
    });
  },
});

// ── Monthly worksheet (Excel-style reading entry) ───────────────────────────

/**
 * One row of the monthly reading worksheet: every ACTIVE consumption switch
 * (fixed-billing switches don't need meter readings), with identity/context
 * columns and the reading state for the requested period.
 */
export const worksheet = query({
  args: { year: v.number(), month: v.number() },
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (user.role === ROLES.CUSTOMER) return [];
    if (!tenantId) return [];

    const [switches, clients, cabinets] = await Promise.all([
      ctx.db.query("switches").withIndex("by_tenant", (q) => q.eq("tenantId", tenantId)).collect(),
      ctx.db.query("clients").withIndex("by_tenant", (q) => q.eq("tenantId", tenantId)).collect(),
      ctx.db.query("cabinets").withIndex("by_tenant", (q) => q.eq("tenantId", tenantId)).collect(),
    ]);

    // Zone (cabinet.zone) + zone staff (collector/field) per switch.
    const zoneByCabinet = new Map(cabinets.map((c) => [c._id, c.zone ?? ""]));
    const assignments = await ctx.db
      .query("zoneStaffAssignments")
      .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
      .collect();
    // Zone name -> collector user ids.
    const staffByZone = new Map<string, Set<string>>();
    for (const a of assignments) {
      if (a.kind !== "collector") continue;
      const set = staffByZone.get(a.zone) ?? new Set();
      set.add(a.userId);
      staffByZone.set(a.zone, set);
    }
    const staffName = new Map<string, string>();
    const uniqStaff = [...new Set(assignments.map((a) => a.userId))];
    await Promise.all(
      uniqStaff.map(async (id) => {
        const u = await ctx.db.get(id);
        if (u) staffName.set(id, u.name ?? u.phone ?? "—");
      }),
    );

    const clientById = new Map(clients.map((c) => [c._id, c]));
    const rows = await Promise.all(
      switches
        .filter((s) => s.billingMode === "consumption")
        .sort((a, b) => a.code.localeCompare(b.code))
        .map(async (s) => {
          const history = await ctx.db
            .query("readings")
            .withIndex("by_switch_period", (q) => q.eq("switchId", s._id))
            .collect();
          history.sort((a, b) => b.year - a.year || b.month - a.month);
          const current = history.find(
            (r) => r.year === args.year && r.month === args.month,
          );
          const prior = history.find(
            (r) => r.year < args.year || (r.year === args.year && r.month < args.month),
          );
          const cab = zoneByCabinet.get(s.cabinetId) ?? "";
          const collectors = [...(staffByZone.get(cab) ?? [])]
            .map((id) => staffName.get(id) ?? "—")
            .sort();
          const client = clientById.get(s.clientId);
          return {
            switchId: s._id,
            switchCode: s.code,
            switchType: s.type,
            status: s.status,
            clientId: s.clientId,
            clientName: client ? `${client.name} ${client.family ?? ""}`.trim() : "—",
            clientCode: client?.code ?? "",
            zone: cab,
            collectors,
            cabinetId: s.cabinetId,
            prevValue: prior?.currValue ?? 0,
            hasPrior: prior !== undefined,
            currValue: current?.currValue ?? null,
            kwh: current?.kwh ?? null,
            via: current?.via ?? null,
          };
        }),
    );
    return rows;
  },
});

/**
 * Upsert one worksheet cell: creates the month's reading or edits it.
 * Only consumption switches; currValue must be ≥ previous reading.
 */
export const setReading = mutation({
  args: {
    switchId: v.id("switches"),
    year: v.number(),
    month: v.number(),
    currValue: v.number(),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    canRecordReadings(user);
    const { tenantId } = await requireTenantId(ctx);
    if (!tenantId) throw new Error("No tenant assigned");
    if (!Number.isSafeInteger(args.currValue) || args.currValue < 0) {
      throw new Error("Reading must be a non-negative whole number");
    }
    if (args.month < 1 || args.month > 12) throw new Error("Invalid month");

    const sw = await ctx.db.get(args.switchId);
    if (!sw || sw.tenantId !== tenantId) throw new Error("Switch not found in your tenant");
    if (sw.status !== "active") throw new Error(`Switch ${sw.code} is not active`);
    if (sw.billingMode !== "consumption") {
      throw new Error(`Switch ${sw.code} is fixed-billing — no meter reading needed`);
    }

    return await writeReadingWithChain(ctx, {
      tenantId,
      switchId: args.switchId,
      clientId: sw.clientId,
      year: args.year,
      month: args.month,
      currValue: args.currValue,
      recordedBy: user._id,
      via: "manual",
      allowUpdate: true,
    });
  },
});

/**
 * Batch upsert from the Excel-import flow. Rows that fail validation are
 * reported per-row; valid rows are still saved (partial success), so the
 * user can fix exactly the flagged cells and re-import.
 */
export const importReadings = mutation({
  args: {
    year: v.number(),
    month: v.number(),
    rows: v.array(
      v.object({
        switchCode: v.string(),
        currValue: v.number(),
      }),
    ),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    canRecordReadings(user);
    const { tenantId } = await requireTenantId(ctx);
    if (!tenantId) throw new Error("No tenant assigned");
    if (args.month < 1 || args.month > 12) throw new Error("Invalid month");
    if (args.rows.length > 2000) throw new Error("Import limited to 2000 rows per batch");

    const duplicateCodes = new Set<string>();
    const codeCounts = new Map<string, number>();
    for (const row of args.rows) {
      const code = row.switchCode.trim().toUpperCase();
      codeCounts.set(code, (codeCounts.get(code) ?? 0) + 1);
    }
    for (const [code, count] of codeCounts) {
      if (count > 1) duplicateCodes.add(code);
    }

    const switches = await ctx.db
      .query("switches")
      .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
      .collect();
    const byCode = new Map(switches.map((s) => [s.code.toUpperCase(), s]));

    const results: {
      switchCode: string;
      ok: boolean;
      error?: string;
      kwh?: number;
    }[] = [];
    for (const row of args.rows) {
      const code = row.switchCode.trim().toUpperCase();
      if (duplicateCodes.has(code)) {
        results.push({ switchCode: code, ok: false, error: "Duplicate switch in this import batch" });
        continue;
      }
      const sw = byCode.get(code);
      if (!sw) {
        results.push({ switchCode: code, ok: false, error: "Unknown switch code" });
        continue;
      }
      if (sw.billingMode !== "consumption") {
        results.push({ switchCode: code, ok: false, error: "Fixed-billing switch" });
        continue;
      }
      if (sw.status !== "active") {
        results.push({ switchCode: code, ok: false, error: "Switch not active" });
        continue;
      }
      if (!Number.isSafeInteger(row.currValue) || row.currValue < 0) {
        results.push({ switchCode: code, ok: false, error: "Value must be a non-negative whole number" });
        continue;
      }
      try {
        const saved = await writeReadingWithChain(ctx, {
          tenantId,
          switchId: sw._id,
          clientId: sw.clientId,
          year: args.year,
          month: args.month,
          currValue: row.currValue,
          recordedBy: user._id,
          via: "manual",
          allowUpdate: true,
        });
        results.push({ switchCode: code, ok: true, kwh: saved.kwh });
      } catch (error) {
        results.push({
          switchCode: code,
          ok: false,
          error: error instanceof Error ? error.message : "Invalid reading sequence",
        });
      }
    }
    return results;
  },
});

export const remove = mutation({
  args: { id: v.id("readings") },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    canRecordReadings(user);
    const reading = await ctx.db.get(args.id);
    if (!reading) return;
    await requireStaff(ctx, reading.tenantId);
    await ctx.db.delete(args.id);
    await recalculateSwitchReadingChain(ctx, reading.switchId);
  },
});
