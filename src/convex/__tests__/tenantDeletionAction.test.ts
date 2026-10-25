import { makeFunctionReference, getFunctionName } from "convex/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const authMocks = vi.hoisted(() => ({ getAuthUserId: vi.fn() }));

vi.mock("@convex-dev/auth/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@convex-dev/auth/server")>()),
  ...authMocks,
}));

import { deleteTenant, setArchived } from "../tenantAdmin";

type Handler = {
  _handler: (
    ctx: unknown,
    args: { tenantId: string },
  ) => Promise<{ name: string; rounds: number; deletedTotal: number; complete: boolean }>;
};

const invoke = (ctx: unknown) =>
  (deleteTenant as unknown as Handler)._handler(ctx, { tenantId: "tenant-a" });

function actionContext(
  onChunk: () => { deleted: number },
  onFinalize: () => { tenantDeleted: boolean; complete: boolean } = () => ({ tenantDeleted: true, complete: true }),
) {
  const runMutation = vi.fn(async (ref: Parameters<typeof getFunctionName>[0]) => {
    const name = getFunctionName(ref);
    if (name === "tenantAdmin:beginTenantDeletionInternal") return { startedAt: 1 };
    if (name === "tenantAdmin:deleteTenantChunkInternal") return onChunk();
    if (name === "tenantAdmin:finalizeTenantDeleteInternal") return onFinalize();
    throw new Error(`Unexpected mutation ${name}`);
  });
  const ctx = {
    runQuery: async (ref: Parameters<typeof getFunctionName>[0]) => {
      const name = getFunctionName(ref);
      if (name === "users:meInternal") return { role: "platform_admin" };
      if (name === "tenantAdmin:getTenantInternal") return { name: "Tenant A" };
      throw new Error(`Unexpected query ${name}`);
    },
    runMutation,
  };
  return { ctx, runMutation };
}

describe("resumable tenant deletion action", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authMocks.getAuthUserId.mockResolvedValue("platform-admin");
  });

  it("does not finalize after the per-invocation chunk bound and resumes on the next call", async () => {
    let remainingChunks = 101;
    const onChunk = () => {
      if (remainingChunks > 0) {
        remainingChunks -= 1;
        return { deleted: 1 };
      }
      return { deleted: 0 };
    };
    const { ctx, runMutation } = actionContext(onChunk);

    const first = await invoke(ctx);
    expect(first).toEqual({ name: "Tenant A", rounds: 100, deletedTotal: 100, complete: false });
    expect(runMutation).toHaveBeenCalledTimes(101);
    expect(getFunctionName(runMutation.mock.calls[0]![0])).toBe("tenantAdmin:beginTenantDeletionInternal");
    expect(runMutation).not.toHaveBeenCalledWith(
      makeFunctionReference("tenantAdmin:finalizeTenantDeleteInternal"),
      expect.anything(),
    );

    const resumed = await invoke(ctx);
    expect(resumed).toEqual({ name: "Tenant A", rounds: 2, deletedTotal: 1, complete: true });
    const lastMutation = runMutation.mock.calls[runMutation.mock.calls.length - 1];
    expect(lastMutation && getFunctionName(lastMutation[0])).toBe("tenantAdmin:finalizeTenantDeleteInternal");
  });

  it("rejects non-platform callers before deleting any chunks", async () => {
    const { ctx, runMutation } = actionContext(() => ({ deleted: 0 }));
    const unauthorizedContext = {
      ...ctx,
      runQuery: async (ref: Parameters<typeof getFunctionName>[0]) => {
        if (getFunctionName(ref) === "users:meInternal") return { role: "tenant_admin" };
        return { name: "Tenant A" };
      },
    };

    await expect(invoke(unauthorizedContext)).rejects.toThrow(/platform admins only/);
    expect(runMutation).not.toHaveBeenCalled();
  });

  it("keeps the tenant deletion resumable when finalization has more context pages", async () => {
    const { ctx, runMutation } = actionContext(
      () => ({ deleted: 0 }),
      () => ({ tenantDeleted: false, complete: false }),
    );

    const result = await invoke(ctx);

    expect(result).toEqual({ name: "Tenant A", rounds: 1, deletedTotal: 0, complete: false });
    const lastMutation = runMutation.mock.calls[runMutation.mock.calls.length - 1];
    expect(lastMutation && getFunctionName(lastMutation[0]))
      .toBe("tenantAdmin:finalizeTenantDeleteInternal");
  });

  it("does not allow restoring a tenant after irreversible deletion has started", async () => {
    const patch = vi.fn();
    const ctx = {
      db: {
        get: async (id: string) => id === "platform-admin"
          ? { _id: id, role: "platform_admin" }
          : { _id: id, name: "Tenant A", archived: true, deletionStartedAt: 1 },
        patch,
      },
    };
    const handler = setArchived as unknown as {
      _handler: (context: unknown, args: { tenantId: string; archived: boolean }) => Promise<void>;
    };

    await expect(handler._handler(ctx, { tenantId: "tenant-a", archived: false }))
      .rejects.toThrow(/deletion is in progress/);
    expect(patch).not.toHaveBeenCalled();
  });
});
