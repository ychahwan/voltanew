import { beforeEach, describe, expect, it, vi } from "vitest";
import { getFunctionName } from "convex/server";

const auth = vi.hoisted(() => ({
  getAuthUserId: vi.fn(),
  modifyAccountCredentials: vi.fn(),
  createAccount: vi.fn(),
  retrieveAccount: vi.fn(),
}));

vi.mock("@convex-dev/auth/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@convex-dev/auth/server")>();
  return { ...actual, ...auth };
});

import { changeMyPassword, createTenant, resetPassword } from "../users";

type Handler = {
  _handler: (ctx: unknown, args: Record<string, unknown>) => Promise<unknown>;
};

function actionContext(options?: {
  role?: string;
  tenantId?: string;
  targetRole?: string;
  targetTenantId?: string;
  archived?: boolean;
  mustChangePassword?: boolean;
}) {
  const caller = {
    _id: "caller",
    role: options?.role ?? "tenant_admin",
    tenantId: options?.tenantId ?? "tenant-a",
    phone: "+10000000001",
    mustChangePassword: options?.mustChangePassword ?? false,
  };
  const target = {
    _id: "target",
    role: options?.targetRole ?? "office_operator",
    tenantId: options?.targetTenantId ?? "tenant-a",
    phone: "+10000000002",
  };
  const queried: string[] = [];
  const mutated: string[] = [];
  const ctx = {
    runQuery: vi.fn(async (ref: Parameters<typeof getFunctionName>[0]) => {
      const name = getFunctionName(ref);
      queried.push(name);
      if (name === "users:meInternal") return caller;
      if (name === "tenantAdmin:getTenantInternal") {
        return { _id: caller.tenantId, archived: options?.archived ?? false };
      }
      if (name === "users:getUserForAdmin") return target;
      return null;
    }),
    runMutation: vi.fn(async (ref: Parameters<typeof getFunctionName>[0]) => {
      mutated.push(getFunctionName(ref));
      return null;
    }),
  };
  return { ctx, queried, mutated };
}

async function invoke(ctx: unknown) {
  return (resetPassword as unknown as Handler)._handler(ctx, {
    userId: "target",
    tempPassword: "new-temporary-password",
  });
}

describe("password reset action authorization", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    auth.getAuthUserId.mockResolvedValue("caller");
    auth.modifyAccountCredentials.mockResolvedValue(undefined);
  });

  it("does not let a tenant admin reset a password in another tenant", async () => {
    const { ctx, mutated } = actionContext({ targetTenantId: "tenant-b" });

    await expect(invoke(ctx)).rejects.toThrow(/belongs to another tenant/);

    expect(auth.modifyAccountCredentials).not.toHaveBeenCalled();
    expect(mutated).toEqual([]);
  });

  it("does not let a tenant admin reset a platform administrator password", async () => {
    const { ctx, mutated } = actionContext({ targetRole: "platform_admin" });

    await expect(invoke(ctx)).rejects.toThrow(/Only platform admins/);

    expect(auth.modifyAccountCredentials).not.toHaveBeenCalled();
    expect(mutated).toEqual([]);
  });

  it("blocks tenant-admin password resets when the caller workspace is archived", async () => {
    const { ctx, queried, mutated } = actionContext({ archived: true });

    await expect(invoke(ctx)).rejects.toThrow(/workspace has been archived/);

    expect(queried).not.toContain("users:getUserForAdmin");
    expect(auth.modifyAccountCredentials).not.toHaveBeenCalled();
    expect(mutated).toEqual([]);
  });

  it("allows an active tenant admin to reset an account in the same tenant", async () => {
    const { ctx, mutated } = actionContext();

    await invoke(ctx);

    expect(auth.modifyAccountCredentials).toHaveBeenCalledWith(ctx, {
      provider: "phonepassword",
      account: { id: "+10000000002", secret: "new-temporary-password" },
    });
    expect(mutated).toEqual(["users:markMustChangePassword"]);
  });

  it("blocks an admin with temporary credentials from resetting another password", async () => {
    const { ctx, queried, mutated } = actionContext({ mustChangePassword: true });

    await expect(invoke(ctx)).rejects.toThrow(/Password change required/);
    expect(queried).toEqual(["users:meInternal"]);
    expect(auth.modifyAccountCredentials).not.toHaveBeenCalled();
    expect(mutated).toEqual([]);
  });

  it("allows the same user to change their own temporary password", async () => {
    const { ctx, mutated } = actionContext({ mustChangePassword: true });
    auth.retrieveAccount.mockResolvedValue({ user: { _id: "caller" } });

    await (changeMyPassword as unknown as Handler)._handler(ctx, {
      currentPassword: "old-temporary-password",
      newPassword: "new-permanent-password",
    });

    expect(auth.modifyAccountCredentials).toHaveBeenCalledWith(ctx, {
      provider: "phonepassword",
      account: { id: "+10000000001", secret: "new-permanent-password" },
    });
    expect(mutated).toEqual(["users:markMustChangePassword"]);
  });

  it("does not clear the password-change requirement when the password is unchanged", async () => {
    const { ctx, mutated } = actionContext({ mustChangePassword: true });
    auth.retrieveAccount.mockResolvedValue({ user: { _id: "caller" } });

    await expect((changeMyPassword as unknown as Handler)._handler(ctx, {
      currentPassword: "same-temporary-password",
      newPassword: "same-temporary-password",
    })).rejects.toThrow(/different from the current password/);

    expect(auth.modifyAccountCredentials).not.toHaveBeenCalled();
    expect(mutated).toEqual([]);
  });

  it("does not rotate credentials when current-password verification returns no account", async () => {
    const { ctx, mutated } = actionContext({ mustChangePassword: true });
    auth.retrieveAccount.mockResolvedValue(null);

    await expect((changeMyPassword as unknown as Handler)._handler(ctx, {
      currentPassword: "incorrect-password",
      newPassword: "new-permanent-password",
    })).rejects.toThrow(/Current password is incorrect/);

    expect(auth.modifyAccountCredentials).not.toHaveBeenCalled();
    expect(mutated).toEqual([]);
  });

  it("does not rotate credentials for an account linked to a different user", async () => {
    const { ctx, mutated } = actionContext({ mustChangePassword: true });
    auth.retrieveAccount.mockResolvedValue({ user: { _id: "other-user" } });

    await expect((changeMyPassword as unknown as Handler)._handler(ctx, {
      currentPassword: "old-temporary-password",
      newPassword: "new-permanent-password",
    })).rejects.toThrow(/Current password is incorrect/);

    expect(auth.modifyAccountCredentials).not.toHaveBeenCalled();
    expect(mutated).toEqual([]);
  });
});

describe("tenant creation action", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    auth.getAuthUserId.mockResolvedValue("platform-admin");
  });

  it("fails on an existing workspace before creating an admin account", async () => {
    const runMutation = vi.fn(async (ref: Parameters<typeof getFunctionName>[0]) => {
      if (getFunctionName(ref) === "tenants:createForAdminInternal") {
        throw new Error("A workspace with this name already exists");
      }
      return null;
    });
    const ctx = {
      runQuery: vi.fn(async (ref: Parameters<typeof getFunctionName>[0]) => {
        if (getFunctionName(ref) === "users:meInternal") {
          return { _id: "platform-admin", role: "platform_admin" };
        }
        if (getFunctionName(ref) === "users:byPhone") return null;
        return null;
      }),
      runMutation,
    };

    await expect(
      (createTenant as unknown as Handler)._handler(ctx, {
        name: "Existing workspace",
        adminName: "New admin",
        adminPhone: "+10000000003",
        adminPassword: "temporary-password",
      }),
    ).rejects.toThrow(/already exists/);

    expect(runMutation).toHaveBeenCalledTimes(1);
    expect(getFunctionName(runMutation.mock.calls[0]![0])).toBe(
      "tenants:createForAdminInternal",
    );
    expect(auth.createAccount).not.toHaveBeenCalled();
  });
});
