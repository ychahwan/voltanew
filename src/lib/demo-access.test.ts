import { beforeEach, describe, expect, it, vi } from "vitest";
import { ROLES } from "../convex/schema";
import { canLoadDemoData } from "./demo-access";

const authMocks = vi.hoisted(() => ({ getAuthUserId: vi.fn() }));

vi.mock("@convex-dev/auth/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@convex-dev/auth/server")>()),
  ...authMocks,
}));

import { createDummyData } from "../convex/demo";

type ActionHandler = {
  _handler: (ctx: unknown, args: { tenantName?: string }) => Promise<unknown>;
};

describe("demo data access affordance", () => {
  it.each([
    [ROLES.PLATFORM_ADMIN, true],
    [ROLES.TENANT_ADMIN, false],
    [ROLES.OFFICE_OPERATOR, false],
    [ROLES.FIELD_OPERATOR, false],
    [ROLES.COLLECTOR, false],
    [ROLES.CUSTOMER, false],
    [undefined, false],
  ] as const)("role %s canLoadDemoData=%s", (role, expected) => {
    expect(canLoadDemoData(role)).toBe(expected);
  });

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each([
    ROLES.TENANT_ADMIN,
    ROLES.OFFICE_OPERATOR,
    ROLES.FIELD_OPERATOR,
    ROLES.COLLECTOR,
    ROLES.CUSTOMER,
  ])("the backend rejects demo creation for %s before side effects", async (role) => {
    authMocks.getAuthUserId.mockResolvedValue("user-a");
    const ctx = {
      runQuery: vi.fn(async () => role),
      runMutation: vi.fn(),
    };

    await expect(
      (createDummyData as unknown as ActionHandler)._handler(ctx, {}),
    ).rejects.toThrow(/only platform admins/);
    expect(ctx.runMutation).not.toHaveBeenCalled();
  });

  it("rejects unauthenticated demo creation before querying authorization", async () => {
    authMocks.getAuthUserId.mockResolvedValue(null);
    const ctx = { runQuery: vi.fn(), runMutation: vi.fn() };

    await expect(
      (createDummyData as unknown as ActionHandler)._handler(ctx, {}),
    ).rejects.toThrow(/Not authenticated/);
    expect(ctx.runQuery).not.toHaveBeenCalled();
    expect(ctx.runMutation).not.toHaveBeenCalled();
  });

  it("does not append a second dataset to an already seeded tenant", async () => {
    authMocks.getAuthUserId.mockResolvedValue("platform-admin");
    const ctx = {
      runQuery: vi.fn()
        .mockResolvedValueOnce(ROLES.PLATFORM_ADMIN)
        .mockResolvedValueOnce(true),
      runMutation: vi.fn(),
    };

    await expect(
      (createDummyData as unknown as ActionHandler)._handler(ctx, {}),
    ).resolves.toMatchObject({ skipped: true, users: [], paymentId: null });
    expect(ctx.runQuery).toHaveBeenCalledTimes(2);
    expect(ctx.runMutation).not.toHaveBeenCalled();
  });

  it("rejects a demo phone already owned by another tenant before seeding assets", async () => {
    authMocks.getAuthUserId.mockResolvedValue("platform-admin");
    const ctx = {
      runQuery: vi.fn()
        .mockResolvedValueOnce(ROLES.PLATFORM_ADMIN)
        .mockResolvedValueOnce(false)
        .mockResolvedValueOnce({
          _id: "users:existing",
          tenantId: "tenants:other",
          role: ROLES.TENANT_ADMIN,
        }),
      runMutation: vi.fn()
        .mockResolvedValueOnce("tenants:demo")
        .mockResolvedValueOnce("settings:demo"),
    };

    await expect(
      (createDummyData as unknown as ActionHandler)._handler(ctx, {}),
    ).rejects.toThrow(/different tenant or role/);
    expect(ctx.runMutation).toHaveBeenCalledTimes(2);
  });
});
