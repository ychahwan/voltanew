import { describe, expect, it, vi } from "vitest";
import { convexTest } from "convex-test";
import { api } from "../_generated/api";
import schema from "../schema";
import { modules } from "../test.setup";
import { bootstrapAdmin } from "../users";

type Handler = {
  _handler: (ctx: unknown, args: { name?: string }) => Promise<unknown>;
};
type Row = { _id: string; role?: string; name?: string };

function fixture(users: Row[]) {
  const caller = users.find((user) => user._id === "caller");
  const patch = vi.fn(async (_id: string, value: Record<string, unknown>) => {
    if (caller) Object.assign(caller, value);
  });
  const first = vi.fn(async () => users.find((user) => user.role !== undefined) ?? null);
  const collect = vi.fn(async () => users);
  const withIndex = vi.fn((name: string, select: (q: unknown) => unknown) => {
    expect(name).toBe("by_role");
    const q = {
      gte: (field: string, value: string) => {
        expect(field).toBe("role");
        expect(value).toBe("collector");
        return q;
      },
    };
    select(q);
    return { first, collect };
  });
  const ctx = {
    auth: { getUserIdentity: async () => ({ subject: "caller" }) },
    db: {
      get: async (id: string) => users.find((user) => user._id === id) ?? null,
      patch,
      query: vi.fn(() => ({ withIndex })),
    },
  };
  return { ctx, patch, first, collect, withIndex };
}

const invoke = (ctx: unknown, args: { name?: string } = {}) =>
  (bootstrapAdmin as unknown as Handler)._handler(ctx, args);

describe("bounded first-admin bootstrap check", () => {
  it("claims the first roleless account without scanning the user table", async () => {
    const users: Row[] = [
      { _id: "caller" },
      ...Array.from({ length: 20_000 }, (_, index) => ({ _id: `unassigned-${index}` })),
    ];
    const { ctx, patch, collect, withIndex } = fixture(users);

    await invoke(ctx, { name: "First Admin" });

    expect(withIndex).toHaveBeenCalledTimes(1);
    expect(collect).not.toHaveBeenCalled();
    expect(patch).toHaveBeenCalledWith("caller", {
      role: "platform_admin",
      name: "First Admin",
    });
  });

  it("refuses bootstrap when a phone-only or other role-bearing account exists", async () => {
    const { ctx, patch, collect } = fixture([
      { _id: "caller" },
      { _id: "existing", role: "tenant_admin" },
    ]);

    await expect(invoke(ctx)).rejects.toThrow(/An admin already exists/);
    expect(patch).not.toHaveBeenCalled();
    expect(collect).not.toHaveBeenCalled();
  });

  it("allows only one simultaneous first-admin privilege claim", async () => {
    const t = convexTest(schema, modules);
    const [firstId, secondId] = await t.run(async (ctx) => Promise.all([
      ctx.db.insert("users", { phone: "+15550000001" }),
      ctx.db.insert("users", { phone: "+15550000002" }),
    ]));

    const claims = await Promise.allSettled([
      t.withIdentity({ subject: firstId }).mutation(api.users.bootstrapAdmin, { name: "First" }),
      t.withIdentity({ subject: secondId }).mutation(api.users.bootstrapAdmin, { name: "Second" }),
    ]);
    const users = await t.run((ctx) => ctx.db.query("users").collect());

    expect(claims.filter((claim) => claim.status === "fulfilled")).toHaveLength(1);
    expect(claims.filter((claim) => claim.status === "rejected")).toHaveLength(1);
    expect(users.filter((user) => user.role === "platform_admin")).toHaveLength(1);
  });
});
