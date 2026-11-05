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

import { changeMyPassword, createTenant, createUser, resetPassword } from "../users";

type Handler = {
  _handler: (ctx: unknown, args: Record<string, unknown>) => Promise<unknown>;
};

function actionContext(options?: {
  role?: string;
  tenantId?: string;
  targetRole?: string;
  targetTenantId?: string;
  archived?: boolean;
  targetArchived?: boolean;
  targetDeletionStartedAt?: number;
  mustChangePassword?: boolean;
  auditWriteFails?: boolean;
  operationOrder?: string[];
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
        const isTargetTenant = options?.targetTenantId !== undefined;
        return {
          _id: isTargetTenant ? options.targetTenantId : caller.tenantId,
          archived: isTargetTenant
            ? options?.targetArchived ?? false
            : options?.archived ?? false,
          deletionStartedAt: isTargetTenant ? options?.targetDeletionStartedAt : undefined,
        };
      }
      if (name === "users:getUserForAdmin") return target;
      return null;
    }),
    runMutation: vi.fn(async (ref: Parameters<typeof getFunctionName>[0]) => {
      const name = getFunctionName(ref);
      mutated.push(name);
      if (name === "users:markMustChangePassword") options?.operationOrder?.push("rotation-gate");
      if (name === "users:recordAdminAccountEventInternal") {
        if (options?.auditWriteFails) throw new Error("audit storage unavailable");
        return true;
      }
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
    expect(mutated).toEqual([
      "users:markMustChangePassword",
      "users:recordAdminAccountEventInternal",
    ]);
  });

  it("sets the forced-rotation gate before updating the Auth credential", async () => {
    const operationOrder: string[] = [];
    const { ctx } = actionContext({ operationOrder });
    auth.modifyAccountCredentials.mockImplementation(async () => {
      operationOrder.push("auth-credential");
    });

    await invoke(ctx);

    expect(operationOrder).toEqual(["rotation-gate", "auth-credential"]);
  });

  it("keeps the rotation gate and reports uncertain Auth outcomes", async () => {
    const operationOrder: string[] = [];
    const { ctx, mutated } = actionContext({ operationOrder });
    auth.modifyAccountCredentials.mockImplementation(async () => {
      operationOrder.push("auth-credential");
      throw new Error("provider request timed out");
    });

    await expect(invoke(ctx)).rejects.toThrow(/outcome is uncertain.*flagged to change/i);

    expect(operationOrder).toEqual(["rotation-gate", "auth-credential"]);
    expect(mutated).toEqual(["users:markMustChangePassword"]);
  });

  it("blocks a platform admin from resetting an account while its tenant is being deleted", async () => {
    const { ctx, queried, mutated } = actionContext({
      role: "platform_admin",
      targetTenantId: "tenant-b",
      targetDeletionStartedAt: 123,
    });

    await expect(invoke(ctx)).rejects.toThrow(/workspace is being permanently deleted/);

    expect(queried).toContain("tenantAdmin:getTenantInternal");
    expect(auth.modifyAccountCredentials).not.toHaveBeenCalled();
    expect(mutated).toEqual([]);
  });

  it("preserves platform-admin password resets for archived tenants", async () => {
    const { ctx } = actionContext({
      role: "platform_admin",
      targetTenantId: "tenant-b",
      targetArchived: true,
    });

    await invoke(ctx);

    expect(auth.modifyAccountCredentials).toHaveBeenCalledOnce();
  });

  it("reports a successful reset if its separate audit write fails", async () => {
    const { ctx, mutated } = actionContext({ auditWriteFails: true });

    await expect(invoke(ctx)).resolves.toEqual({ auditRecorded: false });
    expect(auth.modifyAccountCredentials).toHaveBeenCalledOnce();
    expect(mutated).toEqual([
      "users:markMustChangePassword",
      "users:recordAdminAccountEventInternal",
    ]);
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

  it.each([
    { name: "   ", adminName: "New admin", message: /Workspace name is required/ },
    { name: "New workspace", adminName: "  ", message: /Administrator name is required/ },
  ])("rejects blank names before tenant or Auth writes", async ({ name, adminName, message }) => {
    const runMutation = vi.fn();
    const ctx = {
      runQuery: vi.fn(async (ref: Parameters<typeof getFunctionName>[0]) => {
        if (getFunctionName(ref) === "users:meInternal") {
          return { _id: "platform-admin", role: "platform_admin" };
        }
        return null;
      }),
      runMutation,
    };

    await expect((createTenant as unknown as Handler)._handler(ctx, {
      name,
      adminName,
      adminPhone: "+10000000003",
      adminPassword: "temporary-password",
    })).rejects.toThrow(message);

    expect(ctx.runQuery).toHaveBeenCalledTimes(1);
    expect(runMutation).not.toHaveBeenCalled();
    expect(auth.createAccount).not.toHaveBeenCalled();
  });

  it("trims tenant and administrator names before provisioning", async () => {
    const runMutation = vi.fn(async (
      ref: Parameters<typeof getFunctionName>[0],
      args: Record<string, unknown>,
    ) => getFunctionName(ref) === "tenants:createForAdminInternal" && args.name === "New workspace"
      ? "tenant-new"
      : null);
    const ctx = {
      runQuery: vi.fn(async (ref: Parameters<typeof getFunctionName>[0]) => {
        if (getFunctionName(ref) === "users:meInternal") {
          return { _id: "platform-admin", role: "platform_admin" };
        }
        return null;
      }),
      runMutation,
    };
    auth.createAccount.mockResolvedValue({ user: { _id: "admin-new" } });

    await (createTenant as unknown as Handler)._handler(ctx, {
      name: "  New workspace  ",
      adminName: "  New admin  ",
      adminPhone: "+10000000003",
      adminPassword: "temporary-password",
    });

    expect(getFunctionName(runMutation.mock.calls[0]![0])).toBe("tenants:createForAdminInternal");
    expect(runMutation.mock.calls[0]![1]).toEqual({
      name: "New workspace",
      actorId: "platform-admin",
      adminPhone: "+10000000003",
    });
    expect(auth.createAccount).toHaveBeenCalledWith(ctx, expect.objectContaining({
      profile: expect.objectContaining({ name: "New admin", tenantId: "tenant-new" }),
    }));
  });

  it("returns an incomplete outcome when Auth account creation is uncertain", async () => {
    auth.createAccount.mockRejectedValue(new Error("provider request timed out"));
    const runMutation = vi.fn(async () => "tenant-new");
    const ctx = {
      runQuery: vi.fn(async (ref: Parameters<typeof getFunctionName>[0]) =>
        getFunctionName(ref) === "users:meInternal"
          ? { _id: "platform-admin", role: "platform_admin" }
          : null,
      ),
      runMutation,
    };

    await expect((createTenant as unknown as Handler)._handler(ctx, {
      name: "New workspace",
      adminName: "New admin",
      adminPhone: "+10000000003",
      adminPassword: "temporary-password",
    })).resolves.toEqual({ status: "incomplete", stage: "admin_account", tenantId: "tenant-new" });

    expect(runMutation).toHaveBeenCalledTimes(1);
  });

  it("returns an incomplete outcome when settings setup fails after account creation", async () => {
    auth.createAccount.mockResolvedValue({ user: { _id: "admin-new" } });
    const runMutation = vi.fn(async (ref: Parameters<typeof getFunctionName>[0]) => {
      if (getFunctionName(ref) === "tenants:createForAdminInternal") return "tenant-new";
      if (getFunctionName(ref) === "settings:ensure") throw new Error("settings write failed");
      return null;
    });
    const ctx = {
      runQuery: vi.fn(async (ref: Parameters<typeof getFunctionName>[0]) =>
        getFunctionName(ref) === "users:meInternal"
          ? { _id: "platform-admin", role: "platform_admin" }
          : null,
      ),
      runMutation,
    };

    await expect((createTenant as unknown as Handler)._handler(ctx, {
      name: "New workspace",
      adminName: "New admin",
      adminPhone: "+10000000003",
      adminPassword: "temporary-password",
    })).resolves.toEqual({
      status: "incomplete",
      stage: "workspace_setup",
      tenantId: "tenant-new",
      adminUserId: "admin-new",
    });

    expect(runMutation).toHaveBeenCalledTimes(2);
  });
});

describe("user creation action authorization", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    auth.getAuthUserId.mockResolvedValue("caller");
    auth.createAccount.mockResolvedValue({ user: { _id: "created-user" } });
  });

  const createUserArgs = {
    name: "New operator",
    phone: "+10000000003",
    role: "collector",
    tempPassword: "temporary-password",
  };

  it("denies limited roles before tenant lookup or account creation", async () => {
    const { ctx, queried, mutated } = actionContext({ role: "office_operator" });

    await expect((createUser as unknown as Handler)._handler(ctx, createUserArgs))
      .rejects.toThrow(/only tenant admins can create users/);

    expect(queried).toEqual(["users:meInternal"]);
    expect(auth.createAccount).not.toHaveBeenCalled();
    expect(mutated).toEqual([]);
  });

  it("rejects direct assignment of the platform administrator role", async () => {
    const { ctx, queried } = actionContext({ role: "tenant_admin" });

    await expect((createUser as unknown as Handler)._handler(ctx, {
      ...createUserArgs,
      role: "platform_admin",
    })).rejects.toThrow(/platform administrator role/);

    expect(queried).not.toContain("users:byPhone");
    expect(auth.createAccount).not.toHaveBeenCalled();
  });

  it("allows an authorized tenant admin to create a tenant admin in the same tenant", async () => {
    const { ctx } = actionContext({ role: "tenant_admin", tenantId: "tenant-a" });

    await (createUser as unknown as Handler)._handler(ctx, {
      ...createUserArgs,
      role: "tenant_admin",
    });

    expect(auth.createAccount).toHaveBeenCalledWith(ctx, expect.objectContaining({
      account: { id: "+10000000003", secret: "temporary-password" },
      profile: expect.objectContaining({
        role: "tenant_admin",
        tenantId: "tenant-a",
        mustChangePassword: true,
      }),
    }));
  });

  it("keeps tenant-admin account creation in their own workspace despite a foreign tenant argument", async () => {
    const { ctx } = actionContext({ role: "tenant_admin", tenantId: "tenant-a" });

    await (createUser as unknown as Handler)._handler(ctx, {
      ...createUserArgs,
      tenantId: "tenant-b",
    });

    expect(auth.createAccount).toHaveBeenCalledWith(ctx, expect.objectContaining({
      profile: expect.objectContaining({ role: "collector", tenantId: "tenant-a" }),
    }));
  });

  it("stores the trimmed user name in the Auth profile", async () => {
    const { ctx } = actionContext({ role: "tenant_admin", tenantId: "tenant-a" });

    await (createUser as unknown as Handler)._handler(ctx, {
      ...createUserArgs,
      name: "  New operator  ",
    });

    expect(auth.createAccount).toHaveBeenCalledWith(ctx, expect.objectContaining({
      profile: expect.objectContaining({ name: "New operator" }),
    }));
  });

  it("allows a platform admin to target an explicitly selected active tenant", async () => {
    const { ctx } = actionContext({ role: "platform_admin", targetTenantId: "tenant-b" });

    await (createUser as unknown as Handler)._handler(ctx, {
      ...createUserArgs,
      tenantId: "tenant-b",
    });

    expect(auth.createAccount).toHaveBeenCalledWith(ctx, expect.objectContaining({
      profile: expect.objectContaining({ role: "collector", tenantId: "tenant-b" }),
    }));
  });

  it("rejects a locked tenant before account creation", async () => {
    const { ctx } = actionContext({
      role: "platform_admin",
      targetTenantId: "tenant-b",
      targetDeletionStartedAt: 123,
    });

    await expect((createUser as unknown as Handler)._handler(ctx, {
      ...createUserArgs,
      tenantId: "tenant-b",
    })).rejects.toThrow(/permanently deleted/);

    expect(auth.createAccount).not.toHaveBeenCalled();
  });
});
