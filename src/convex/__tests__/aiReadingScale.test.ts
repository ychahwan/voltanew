import { describe, expect, it } from "vitest";
import { getFunctionName } from "convex/server";
import { processOneUpload, switchByCode, uploadContext } from "../aiReading";

type Handler = {
  _handler: (ctx: unknown, args: Record<string, unknown>) => Promise<unknown>;
};

async function invoke(fn: unknown, ctx: unknown, args: Record<string, unknown>) {
  return (fn as Handler)._handler(ctx, args);
}

describe("AI reading cabinet data bounds", () => {
  it("uses the exact cabinet/code index before a bounded legacy case-insensitive scan", async () => {
    const indexes: string[] = [];
    const ctx = {
      db: {
        query: () => {
          let exact: Record<string, unknown> | null = null;
          const cursor = {
            withIndex: (name: string, select: (q: unknown) => unknown) => {
              indexes.push(name);
              let cabinetId: unknown;
              let code: unknown;
              const q = { eq: (field: string, value: unknown) => {
                if (field === "cabinetId") cabinetId = value;
                if (field === "code") code = value;
                return q;
              } };
              select(q);
              if (name === "by_cabinet_code" && cabinetId === "cabinet-a" && code === "el-1") {
                exact = { _id: "switch-a", cabinetId, code };
              }
              return cursor;
            },
            first: async () => exact,
            take: async () => {
              throw new Error("Exact match should not scan the cabinet");
            },
          };
          return cursor;
        },
      },
    };

    await expect(invoke(switchByCode, ctx, { cabinetId: "cabinet-a", code: "el-1" }))
      .resolves.toEqual({ _id: "switch-a", cabinetId: "cabinet-a", code: "el-1" });
    expect(indexes).toEqual(["by_cabinet_code"]);
  });

  it("fails the upload context closed after at most 1,001 cabinet switches", async () => {
    let requestedLimit = 0;
    const ctx = {
      db: {
        get: async (id: string) => id === "upload-a"
          ? { _id: id, cabinetId: "cabinet-a", tenantId: "tenant-a" }
          : id === "cabinet-a"
            ? { _id: id, tenantId: "tenant-a" }
            : id === "tenant-a"
              ? { _id: id }
              : null,
        query: (table: string) => ({
          withIndex: (name: string, select: (q: unknown) => unknown) => {
            expect(table).toBe("switches");
            expect(name).toBe("by_cabinet");
            const q = { eq: () => q };
            select(q);
            return {
              take: async (limit: number) => {
                requestedLimit = limit;
                return Array.from({ length: limit }, (_, index) => ({
                  _id: `switch-${index}`,
                  tenantId: "tenant-a",
                  cabinetId: "cabinet-a",
                  code: `EL-${index}`,
                }));
              },
            };
          },
        }),
      },
    };

    const result = await invoke(uploadContext, ctx, { uploadId: "upload-a" });
    expect(requestedLimit).toBe(1_001);
    expect(result).toEqual({ error: expect.stringMatching(/context limit of 1,000 switches/) });
  });

  it("marks an oversized AI upload failed instead of leaving it processing", async () => {
    const mutations: Array<{ name: string; args: Record<string, unknown> }> = [];
    const ctx = {
      runQuery: async (ref: Parameters<typeof getFunctionName>[0]) => {
        const name = getFunctionName(ref);
        if (name === "aiReading:nextPendingUpload") return "upload-a";
        if (name === "aiReading:uploadContext") return { error: "This cabinet exceeds the AI reading context limit of 1,000 switches" };
        throw new Error(`Unexpected query ${name}`);
      },
      runMutation: async (ref: Parameters<typeof getFunctionName>[0], args: Record<string, unknown>) => {
        const name = getFunctionName(ref);
        mutations.push({ name, args });
        return name === "aiReading:claimUpload" ? true : undefined;
      },
    };

    const result = await (processOneUpload as unknown as Handler)._handler(ctx, {});
    expect(result).toEqual({ processed: false });
    expect(mutations).toContainEqual(expect.objectContaining({
      name: "aiReading:markUpload",
      args: expect.objectContaining({ uploadId: "upload-a", status: "failed" }),
    }));
  });

  it("bounds the case-insensitive fallback and rejects a potentially incomplete lookup", async () => {
    let requestedLimit = 0;
    const ctx = {
      db: {
        query: () => {
          let index = "";
          const cursor = {
            withIndex: (name: string, select: (q: unknown) => unknown) => {
              index = name;
              const q = { eq: () => q };
              select(q);
              return cursor;
            },
            first: async () => null,
            take: async (limit: number) => {
              requestedLimit = limit;
              expect(index).toBe("by_cabinet");
              return Array.from({ length: limit }, (_, n) => ({ _id: `switch-${n}`, code: `EL-${n}` }));
            },
          };
          return cursor;
        },
      },
    };

    await expect(invoke(switchByCode, ctx, { cabinetId: "cabinet-a", code: "unknown" }))
      .rejects.toThrow(/safe case-insensitive switch lookup limit/);
    expect(requestedLimit).toBe(1_001);
  });
});
