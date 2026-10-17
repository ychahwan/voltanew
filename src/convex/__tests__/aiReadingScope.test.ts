import { describe, expect, it } from "vitest";
import { getFunctionName } from "convex/server";
import { nextPendingUpload, processNow } from "../aiReading";

describe("manual AI upload processing scope", () => {
  it("passes the caller tenant to the worker", async () => {
    const calls: { name: string; args: Record<string, unknown> }[] = [];
    const handler = processNow as unknown as {
      _handler: (ctx: unknown, args: Record<string, never>) => Promise<void>;
    };
    await handler._handler(
      {
        runQuery: async (ref: Parameters<typeof getFunctionName>[0]) => {
          expect(getFunctionName(ref)).toBe("aiReading:viewerRole");
          return { role: "field_operator", tenantId: "tenant-a", tenantActive: true };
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
          runQuery: async () => ({ role: "office_operator", tenantId: "tenant-a", tenantActive: false }),
          runAction,
        },
        {},
      ),
    ).rejects.toThrow(/active tenant/);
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
    const handler = nextPendingUpload as unknown as {
      _handler: (ctx: unknown, args: { tenantId?: string }) => Promise<string | null>;
    };
    const result = await handler._handler(
      {
        db: {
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
              take: async () => [],
              first: async () => ({ _id: "upload-a" }),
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
});
