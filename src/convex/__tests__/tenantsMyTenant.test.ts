import { describe, expect, it, vi } from "vitest";
import { myTenant, myTenantArchived } from "../tenants";

type Handler = {
  _handler: (ctx: unknown, args: Record<string, unknown>) => Promise<unknown>;
};

function fixture(
  role: string | undefined,
  tenantId?: string,
  deletionStartedAt?: number,
  authenticated = true,
) {
  const users = [{ _id: "user-a", role, tenantId }];
  const tenants = [
    { _id: "tenant-a", name: "Dora, Lebanon", archived: false, deletionStartedAt },
    { _id: "tenant-b", name: "Other workspace", archived: true },
  ];
  const get = vi.fn(async (id: string) =>
    [...users, ...tenants].find((row) => row._id === id) ?? null,
  );
  const ctx = {
    auth: {
      getUserIdentity: async () => authenticated ? { subject: "user-a" } : null,
    },
    db: {
      get,
      query: vi.fn((): unknown => {
        throw new Error("myTenant must not enumerate the tenants table");
      }),
    },
  };
  return { ctx, get };
}

async function invoke(fn: unknown, ctx: unknown, args: Record<string, unknown>) {
  return (fn as Handler)._handler(ctx, args);
}

describe("myTenant (header workspace badge)", () => {
  it.each([
    "tenant_admin",
    "office_operator",
    "field_operator",
    "collector",
    "customer",
  ])("returns exactly the caller's own workspace for %s", async (role) => {
    const { ctx } = fixture(role, "tenant-a");
    await expect(invoke(myTenant, ctx, {})).resolves.toEqual({
      _id: "tenant-a",
      name: "Dora, Lebanon",
      archived: false,
    });
  });

  it("returns null for platform admins (workspace switcher covers them)", async () => {
    const { ctx } = fixture("platform_admin", "tenant-a");
    await expect(invoke(myTenant, ctx, {})).resolves.toBeNull();
  });

  it("returns no workspace information to unauthenticated callers", async () => {
    const { ctx, get } = fixture(undefined, undefined, undefined, false);
    await expect(invoke(myTenant, ctx, {})).resolves.toBeNull();
    await expect(invoke(myTenantArchived, ctx, {})).resolves.toBe(false);
    expect(get).not.toHaveBeenCalled();
  });

  it("returns null when the role is recognized but no workspace is assigned", async () => {
    const { ctx } = fixture("tenant_admin", undefined);
    await expect(invoke(myTenant, ctx, {})).resolves.toBeNull();
  });

  it("answers without throwing for members of an archived workspace", async () => {
    const { ctx } = fixture("tenant_admin", "tenant-b");
    await expect(invoke(myTenant, ctx, {})).resolves.toEqual({
      _id: "tenant-b",
      name: "Other workspace",
      archived: true,
    });
  });

  it("reports a workspace deletion as unavailable to its members", async () => {
    const { ctx } = fixture("tenant_admin", "tenant-a", 123);
    await expect(invoke(myTenant, ctx, {})).resolves.toMatchObject({ archived: true });
    await expect(invoke(myTenantArchived, ctx, {})).resolves.toBe(true);
  });

  it("returns null when the workspace row has disappeared", async () => {
    const { ctx, get } = fixture("tenant_admin", "tenant-a");
    get.mockImplementation(async (id: string) =>
      id === "user-a" ? { _id: "user-a", role: "tenant_admin", tenantId: "tenant-a" } : null,
    );
    await expect(invoke(myTenant, ctx, {})).resolves.toBeNull();
  });

  it("never enumerates the tenants table (index/query must stay unused)", async () => {
    const { ctx } = fixture("tenant_admin", "tenant-a");
    await invoke(myTenant, ctx, {});
    expect(ctx.db.query).not.toHaveBeenCalled();
  });
});
