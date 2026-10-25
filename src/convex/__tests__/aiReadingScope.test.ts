import { describe, expect, it } from "vitest";
import { getFunctionName } from "convex/server";
import { canProcessUpload, claimUpload, nextPendingUpload, processNow, uploadContext } from "../aiReading";

describe("manual AI upload processing authorization and scope", () => {
  it("passes the caller tenant to the worker for tenant admins", async () => {
    const calls: { name: string; args: Record<string, unknown> }[] = [];
    const handler = processNow as unknown as {
      _handler: (ctx: unknown, args: Record<string, never>) => Promise<void>;
    };
    await handler._handler(
      {
        runQuery: async (ref: Parameters<typeof getFunctionName>[0]) => {
          expect(getFunctionName(ref)).toBe("aiReading:viewerRole");
          return { role: "tenant_admin", tenantId: "tenant-a", tenantActive: true };
        },
        runAction: async (
          ref: Parameters<typeof getFunctionName>[0],
          args: Record<string, unknown>,
        ) => {
          calls.push({ name: getFunctionName(ref), args });
        },
      },
      {},
    );
    expect(calls).toEqual([
      { name: "aiReading:processOneUpload", args: { tenantId: "tenant-a" } },
    ]);
  });

  it("does not start a tenant worker for an archived tenant", async () => {
    const runAction = async () => {
      throw new Error("worker must not start");
    };
    const handler = processNow as unknown as {
      _handler: (ctx: unknown, args: Record<string, never>) => Promise<void>;
    };
    await expect(
      handler._handler(
        {
          runQuery: async () => ({ role: "tenant_admin", tenantId: "tenant-a", tenantActive: false }),
          runAction,
        },
        {},
      ),
    ).rejects.toThrow(/active tenant/);
  });

  it.each(["field_operator", "office_operator", "collector", "customer"])(
    "denies %s from the admin-only manual processing control",
    async (role) => {
      const runAction = async () => {
        throw new Error("worker must not start");
      };
      const handler = processNow as unknown as {
        _handler: (ctx: unknown, args: Record<string, never>) => Promise<void>;
      };

      await expect(handler._handler({
        runQuery: async () => ({ role, tenantId: "tenant-a", tenantActive: true }),
        runAction,
      }, {})).rejects.toThrow(/Forbidden: admins only/);
    },
  );

  it("keeps platform-admin manual processing global", async () => {
    const calls: Record<string, unknown>[] = [];
    const handler = processNow as unknown as {
      _handler: (ctx: unknown, args: Record<string, never>) => Promise<void>;
    };
    await handler._handler({
      runQuery: async () => ({ role: "platform_admin", tenantId: null, tenantActive: true }),
      runAction: async (_ref: unknown, args: Record<string, unknown>) => calls.push(args),
    }, {});

    expect(calls).toEqual([{}]);
  });

  it("does not start a worker before a temporary password is changed", async () => {
    const runAction = async () => {
      throw new Error("worker must not start");
    };
    const handler = processNow as unknown as {
      _handler: (ctx: unknown, args: Record<string, never>) => Promise<void>;
    };

    await expect(handler._handler({
      runQuery: async () => ({ role: "tenant_admin", tenantId: "tenant-a", tenantActive: true, mustChangePassword: true }),
      runAction,
    }, {})).rejects.toThrow(/Password change required/);
  });

  it("uses the tenant/status compound index for scoped pending uploads", async () => {
    const indexCalls: string[] = [];
    const equality: unknown[][] = [];
    let takeCalls = 0;
    const handler = nextPendingUpload as unknown as {
      _handler: (ctx: unknown, args: { tenantId?: string }) => Promise<string | null>;
    };
    const result = await handler._handler(
      {
        db: {
          get: async () => ({ _id: "tenant-a" }),
          query: (table: string) => {
            expect(table).toBe("uploads");
            const chain = {
              withIndex: (name: string, callback: (q: unknown) => unknown) => {
                indexCalls.push(name);
                const q = {
                  eq: (field: string, value: unknown) => {
                    equality.push([field, value]);
                    return q;
                  },
                };
                callback(q);
                return chain;
              },
              order: () => chain,
              take: async () => {
                takeCalls++;
                return takeCalls === 2 ? [{ _id: "upload-a", tenantId: "tenant-a" }] : [];
              },
            };
            return chain;
          },
        },
      },
      { tenantId: "tenant-a" },
    );
    expect(result).toBe("upload-a");
    expect(indexCalls).toEqual(["by_tenant_status", "by_tenant_status"]);
    expect(equality).toEqual([
      ["tenantId", "tenant-a"],
      ["status", "processing"],
      ["tenantId", "tenant-a"],
      ["status", "pending"],
    ]);
  });

  it("skips archived and deleting tenants in the global AI queue without starving active tenants", async () => {
    const handler = nextPendingUpload as unknown as {
      _handler: (ctx: unknown, args: Record<string, never>) => Promise<string | null>;
    };
    let queryNumber = 0;
    const result = await handler._handler({
      db: {
        get: async (id: string) => {
          if (id === "tenant-deleting") return { _id: id, deletionStartedAt: 10 };
          if (id === "tenant-archived") return { _id: id, archived: true };
          return { _id: id };
        },
        query: () => {
          queryNumber++;
          const rows = queryNumber === 1 ? [] : queryNumber === 2
            ? [
                { _id: "upload-archived", tenantId: "tenant-archived" },
                { _id: "upload-deleting", tenantId: "tenant-deleting" },
                { _id: "upload-active", tenantId: "tenant-active" },
              ]
            : [];
          const cursor = {
            withIndex: (_index: string, select: (q: unknown) => unknown) => {
              const q = { eq: () => q };
              select(q);
              return cursor;
            },
            order: () => cursor,
            take: async () => rows,
          };
          return cursor;
        },
      },
    }, {});

    expect(result).toBe("upload-active");
  });

  it("does not claim a pending upload for an archived tenant", async () => {
    const patches: unknown[] = [];
    const handler = claimUpload as unknown as {
      _handler: (ctx: unknown, args: { uploadId: string }) => Promise<boolean>;
    };
    const result = await handler._handler({
      db: {
        get: async (id: string) => id === "upload-a"
          ? { _id: id, tenantId: "tenant-a", status: "pending", createdAt: 1 }
          : { _id: id, archived: true },
        patch: async (...args: unknown[]) => patches.push(args),
      },
    }, { uploadId: "upload-a" });

    expect(result).toBe(false);
    expect(patches).toEqual([]);
  });

  it("rechecks tenant archive and deletion state for a processing upload", async () => {
    const handler = canProcessUpload as unknown as {
      _handler: (ctx: unknown, args: { uploadId: string }) => Promise<boolean>;
    };
    const ctx = (tenant: Record<string, unknown>, status = "processing") => ({
      db: {
        get: async (id: string) => id === "upload-a"
          ? { _id: id, tenantId: "tenant-a", status }
          : tenant,
      },
    });

    await expect(handler._handler(ctx({ _id: "tenant-a", archived: true }), { uploadId: "upload-a" }))
      .resolves.toBe(false);
    await expect(handler._handler(ctx({ _id: "tenant-a", deletionStartedAt: 1 }), { uploadId: "upload-a" }))
      .resolves.toBe(false);
    await expect(handler._handler(ctx({ _id: "tenant-a", archived: false }), { uploadId: "upload-a", }))
      .resolves.toBe(true);
    await expect(handler._handler(ctx({ _id: "tenant-a", archived: false }, "review"), { uploadId: "upload-a" }))
      .resolves.toBe(false);
  });

  it("leaves a claimed upload resumable when archival races with worker context loading", async () => {
    let indexedReads = 0;
    const handler = uploadContext as unknown as {
      _handler: (ctx: unknown, args: { uploadId: string }) => Promise<unknown>;
    };
    const result = await handler._handler({
      db: {
        get: async (id: string) => id === "upload-a"
          ? { _id: id, tenantId: "tenant-a", cabinetId: "cabinet-a" }
          : { _id: id, archived: true },
        query: () => {
          indexedReads++;
          throw new Error("archived context must not read tenant data");
        },
      },
    }, { uploadId: "upload-a" });

    expect(result).toEqual({ skipped: true });
    expect(indexedReads).toBe(0);
  });
});
