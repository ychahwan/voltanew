import { beforeEach, describe, expect, it, vi } from "vitest";
import { getFunctionName } from "convex/server";

const authMocks = vi.hoisted(() => ({
  getAuthUserId: vi.fn(),
  createAccount: vi.fn(),
  modifyAccountCredentials: vi.fn(),
  retrieveAccount: vi.fn(),
}));

vi.mock("@convex-dev/auth/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@convex-dev/auth/server")>()),
  ...authMocks,
}));

import { createUser, resetPassword } from "../users";

type ActionHandler = {
  _handler: (ctx: unknown, args: Record<string, unknown>) => Promise<unknown>;
};

function fixture(archived: boolean) {
  const user = {
    _id: "user-admin",
    role: "tenant_admin",
    tenantId: "tenant-a",
  };
  const target = {
    _id: "target-user",
    role: "field_operator",
    tenantId: "tenant-a",
    phone: "+96170123456",
  };
  const queried: string[] = [];
  authMocks.getAuthUserId.mockResolvedValue(user._id);
  authMocks.createAccount.mockResolvedValue({ user: { _id: "new-user" } });
  const ctx = {
    runQuery: async (ref: Parameters<typeof getFunctionName>[0]) => {
      const name = getFunctionName(ref);
      queried.push(name);
      if (name === "users:meInternal") return user;
      if (name === "tenantAdmin:getTenantInternal") {
        return { _id: "tenant-a", archived };
      }
      if (name === "users:byPhone") return null;
      if (name === "users:getUserForAdmin") return target;
      throw new Error(`Unexpected query ${name}`);
    },
    runMutation: async () => undefined,
  };
  return { ctx, queried };
}

describe("tenant admin account actions respect archive state", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("blocks user creation in an archived tenant before creating credentials", async () => {
    const { ctx } = fixture(true);
    await expect(
      (createUser as unknown as ActionHandler)._handler(ctx, {
        name: "New operator",
        phone: "+96170123456",
        role: "field_operator",
        tempPassword: "temporary-password",
      }),
    ).rejects.toThrow(/workspace has been archived/);
    expect(authMocks.createAccount).not.toHaveBeenCalled();
  });

  it("preserves user creation for an active tenant", async () => {
    const { ctx } = fixture(false);
    await (createUser as unknown as ActionHandler)._handler(ctx, {
      name: "New operator",
      phone: "+96170123456",
      role: "field_operator",
      tempPassword: "temporary-password",
    });
    expect(authMocks.createAccount).toHaveBeenCalledOnce();
  });

  it("blocks password reset for tenant admins in archived workspaces", async () => {
    const { ctx, queried } = fixture(true);
    await expect(
      (resetPassword as unknown as ActionHandler)._handler(ctx, {
        userId: "target-user",
        tempPassword: "temporary-password",
      }),
    ).rejects.toThrow(/workspace has been archived/);
    expect(queried).not.toContain("users:getUserForAdmin");
    expect(authMocks.modifyAccountCredentials).not.toHaveBeenCalled();
  });
});
