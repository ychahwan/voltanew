import { describe, expect, it, vi } from "vitest";
import { createForAdminInternal } from "../tenants";

type Handler = {
  _handler: (ctx: unknown, args: Record<string, unknown>) => Promise<unknown>;
};
type Row = Record<string, unknown> & { _id: string };

function fixture(existingNames: string[] = []) {
  const tenants: Row[] = existingNames.map((name, index) => ({
    _id: `tenant-${index + 1}`,
    name,
  }));
  const insert = vi.fn(async (_table: string, value: Record<string, unknown>) => {
    const id = `tenant-${tenants.length + 1}`;
    tenants.push({ _id: id, ...value });
    return id;
  });
  const ctx = {
    db: {
      query: (table: string) => {
        let rows = table === "tenants" ? [...tenants] : [];
        const cursor = {
          withIndex: (_name: string, select: (q: unknown) => unknown) => {
            const q = {
              eq: (field: string, value: unknown) => {
                rows = rows.filter((row) => row[field] === value);
                return q;
              },
            };
            select(q);
            return cursor;
          },
          first: async () => rows[0] ?? null,
          unique: async () => {
            if (rows.length > 1) throw new Error("multiple matching tenants");
            return rows[0] ?? null;
          },
        };
        return cursor;
      },
      insert,
    },
  };
  return { ctx, tenants, insert };
}

async function invoke(ctx: unknown, name: string) {
  return (createForAdminInternal as unknown as Handler)._handler(ctx, { name });
}

describe("tenant creation for admin onboarding", () => {
  it("rejects a duplicate normalized tenant name without reusing the existing tenant", async () => {
    const { ctx, tenants, insert } = fixture(["Existing Workspace"]);

    await expect(invoke(ctx, " Existing Workspace ")).rejects.toThrow(/already exists/);

    expect(insert).not.toHaveBeenCalled();
    expect(tenants).toHaveLength(1);
  });

  it("creates a new normalized tenant when the name is unused", async () => {
    const { ctx, tenants, insert } = fixture();

    await expect(invoke(ctx, "  New Workspace  ")).resolves.toBe("tenant-1");

    expect(insert).toHaveBeenCalledWith("tenants", {
      name: "New Workspace",
      createdAt: expect.any(Number),
    });
    expect(tenants).toHaveLength(1);
  });
});
