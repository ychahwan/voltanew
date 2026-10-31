// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { makeFunctionReference } from "convex/server";
import { describe, expect, it, vi } from "vitest";
import schema from "../schema";
import { modules } from "../test.setup";
import { processReminderRun, retryPendingSweep } from "../whatsapp";

const claimForDispatch = makeFunctionReference<"mutation">("whatsapp:claimForDispatch");
const markDispatched = makeFunctionReference<"mutation">("whatsapp:markDispatched");
const getLogForDispatch = makeFunctionReference<"query">("whatsapp:getLogForDispatch");
const canDispatchClaim = makeFunctionReference<"query">("whatsapp:canDispatchClaim");
const pendingLogIds = makeFunctionReference<"query">("whatsapp:pendingLogIds");

async function fixture() {
  const t = convexTest(schema, modules);
  const rows = await t.run(async (ctx) => {
    const tenantId = await ctx.db.insert("tenants", { name: "Tenant A", createdAt: 1 });
    const senderId = await ctx.db.insert("users", { role: "office_operator", tenantId });
    const logId = await ctx.db.insert("messageLog", {
      tenantId,
      to: "+96170000000",
      body: "Reminder",
      status: "pending",
      provider: "none",
      sentBy: senderId,
      createdAt: 1,
    });
    return { logId, tenantId };
  });
  return { t, ...rows };
}

describe("WhatsApp dispatch claims", () => {
  it("allows only one active dispatcher to claim a pending message", async () => {
    const { t, logId } = await fixture();

    const claims = await Promise.all([
      t.mutation(claimForDispatch, { logId, claimToken: "worker-a" }),
      t.mutation(claimForDispatch, { logId, claimToken: "worker-b" }),
    ]);
    expect(claims.filter(Boolean)).toHaveLength(1);
    expect(claims.filter((claimed) => !claimed)).toHaveLength(1);
    const row = await t.run((ctx) => ctx.db.get(logId));
    expect(row?.status).toBe("pending");
    expect(["worker-a", "worker-b"]).toContain(row?.dispatchClaimToken);
  });

  it("permits recovery after an expired lease and rejects stale completion", async () => {
    const { t, logId } = await fixture();
    await t.run(async (ctx) => ctx.db.patch(logId, {
      dispatchClaimToken: "expired-worker",
      dispatchLeaseUntil: Date.now() - 1,
    }));

    await expect(t.mutation(claimForDispatch, { logId, claimToken: "retry-worker" })).resolves.toBe(true);
    await expect(t.mutation(markDispatched, {
      logId,
      claimToken: "expired-worker",
      ok: true,
      simulated: false,
    })).rejects.toThrow(/claim is no longer active/);

    await t.mutation(markDispatched, {
      logId,
      claimToken: "retry-worker",
      ok: true,
      simulated: false,
      body: "Current verified reminder",
    });
    const row = await t.run((ctx) => ctx.db.get(logId));
    expect(row).toMatchObject({ status: "sent", provider: "whatsapp", body: "Current verified reminder" });
    expect(row).not.toHaveProperty("dispatchClaimToken");
    expect(row).not.toHaveProperty("dispatchLeaseUntil");
  });

  it("does not claim a message after it has reached a terminal state", async () => {
    const { t, logId } = await fixture();
    await t.run(async (ctx) => ctx.db.patch(logId, { status: "failed" }));

    await expect(t.mutation(claimForDispatch, { logId, claimToken: "retry-worker" })).resolves.toBe(false);
  });

  it("does not claim queued messages after tenant deletion starts", async () => {
    const { t, logId } = await fixture();
    await t.run(async (ctx) => {
      const row = await ctx.db.get(logId);
      if (!row) throw new Error("Missing message log fixture");
      await ctx.db.patch(row.tenantId, { deletionStartedAt: Date.now(), archived: true });
    });

    await expect(t.mutation(claimForDispatch, { logId, claimToken: "retry-worker" })).resolves.toBe(false);
  });

  it("does not claim or return queued messages for an archived tenant", async () => {
    const { t, logId, tenantId } = await fixture();
    await t.run(async (ctx) => ctx.db.patch(tenantId, { archived: true }));

    await expect(t.mutation(claimForDispatch, { logId, claimToken: "retry-worker" })).resolves.toBe(false);
    await expect(t.query(getLogForDispatch, { logId, claimToken: "existing-claim" })).resolves.toBeNull();
  });

  it("rechecks archived workspace status on an already claimed message before send", async () => {
    const { t, logId } = await fixture();
    await t.run(async (ctx) => {
      await ctx.db.patch(logId, {
        dispatchClaimToken: "existing-claim",
        dispatchLeaseUntil: Date.now() + 60_000,
      });
      const tenant = await ctx.db.query("tenants").first();
      if (!tenant) throw new Error("Missing tenant fixture");
      await ctx.db.patch(tenant._id, { archived: true });
    });

    await expect(t.query(canDispatchClaim, { logId, claimToken: "existing-claim" })).resolves.toBe(false);
  });

  it("does not call the provider when archival happens between payload resolution and dispatch", async () => {
    const runMutation = vi.fn()
      .mockResolvedValueOnce({ logIds: ["messageLogs:1"], sequence: 1 })
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(undefined);
    const runQuery = vi.fn()
      .mockResolvedValueOnce({ to: "+96170000000", body: "Reminder", tenantId: "tenants:1" })
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(false);
    const runAction = vi.fn();
    const ctx = { runMutation, runQuery, runAction };
    const handler = processReminderRun as unknown as {
      _handler: (context: unknown, args: Record<string, unknown>) => Promise<unknown>;
    };

    await expect(handler._handler(ctx, { runId: "reminderRuns:1" })).resolves.toBeNull();
    expect(runAction).not.toHaveBeenCalled();
    expect(runMutation).toHaveBeenCalledTimes(3); // prepare, claim, then finalize batch
  });

  it("reports only successfully claimed work as retried", async () => {
    const ctx = {
      runQuery: vi.fn(async () => ["active-log"]),
      runMutation: vi.fn(async () => false),
      runAction: vi.fn(),
    };
    const handler = retryPendingSweep as unknown as {
      _handler: (ctx: unknown, args: Record<string, never>) => Promise<Record<string, number>>;
    };

    await expect(handler._handler(ctx, {})).resolves.toEqual({ retried: 0, delivered: 0, failed: 0 });
  });

  it("dispatches stale pending rows and reports provider outcomes", async () => {
    const staleMessageId = "messageLogs:stale";
    const runQuery = vi.fn()
      .mockResolvedValueOnce([staleMessageId])
      .mockResolvedValueOnce({ to: "+96170000000", body: "Reminder", tenantId: "tenants:1" })
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce({ phoneNumberId: "phone-id", token: "token", from: "+96170000001" })
      .mockResolvedValueOnce(true);
    const runMutation = vi.fn()
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(undefined);
    const runAction = vi.fn().mockResolvedValueOnce({
      delivered: true,
      simulated: false,
      error: undefined,
    });
    const ctx = { runQuery, runMutation, runAction };
    const handler = retryPendingSweep as unknown as {
      _handler: (ctx: unknown, args: Record<string, never>) => Promise<Record<string, number>>;
    };

    await expect(handler._handler(ctx, {})).resolves.toEqual({
      retried: 1,
      delivered: 1,
      failed: 0,
    });
    expect(runQuery.mock.calls[0]?.[1]).toMatchObject({ limit: 50 });
    expect(runAction).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      to: "+96170000000",
      body: "Reminder",
    }));
    expect(runMutation).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({
      logId: staleMessageId,
      ok: true,
    }));
  });

  it("finds old pending messages even when newer pending rows exceed the sweep page", async () => {
    const t = convexTest(schema, modules);
    const { tenantId, senderId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Sweep tenant", createdAt: 1 });
      const senderId = await ctx.db.insert("users", { role: "office_operator", tenantId });
      // Insert newer messages first so a bounded status-only read can be
      // filled by recent rows before the older stuck row is reached.
      for (let index = 0; index < 51; index += 1) {
        await ctx.db.insert("messageLog", {
          tenantId, to: `+961700000${String(index).padStart(2, "0")}`,
          body: "Recent", status: "pending", provider: "none", sentBy: senderId,
          createdAt: 900,
        });
      }
      await ctx.db.insert("messageLog", {
        tenantId, to: "+96179999999", body: "Stuck", status: "pending",
        provider: "none", sentBy: senderId, createdAt: 100,
      });
      return { tenantId, senderId };
    });

    const staleIds = await t.query(pendingLogIds, { olderThan: 500, limit: 50 });
    expect(staleIds).toHaveLength(1);
    await t.run(async (ctx) => {
      const stale = await ctx.db.query("messageLog")
        .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
        .collect();
      expect(stale.find((row) => row._id === staleIds[0])?.body).toBe("Stuck");
      expect(stale.every((row) => row.sentBy === senderId)).toBe(true);
    });
  });
});
