import { describe, expect, it, vi } from "vitest";
import { generateUploadUrl } from "../aiReading";
import { ask } from "../analyst";
import { setArchived } from "../tenantAdmin";
import { myTenantArchived } from "../tenants";
import { currentUserRole, me, myPermissions, updateProfile } from "../users";

type Handler = {
  _handler: (ctx: unknown, args: Record<string, unknown>) => Promise<unknown>;
};

const invoke = (handler: unknown, ctx: unknown, args: Record<string, unknown>) =>
  (handler as Handler)._handler(ctx, args);

function context(role: string, mustChangePassword = true) {
  const user = { _id: "user-a", role, tenantId: "tenant-a", mustChangePassword };
  const patch = vi.fn();
  const query = vi.fn(() => {
    throw new Error("Protected data query must not run");
  });
  return {
    ctx: {
      auth: { getUserIdentity: async () => ({ subject: user._id }) },
      db: {
        normalizeId: (table: string, id: string) =>
          table === "users" && id === user._id ? id : null,
        get: async (id: string) => id === user._id ? user : { _id: "tenant-a", archived: false },
        patch,
        query,
      },
    },
    patch,
    query,
  };
}

describe("temporary-password server boundaries", () => {
  it("keeps only account and archive probes available for app routing", async () => {
    const { ctx } = context("platform_admin");

    await expect(invoke(me, ctx, {})).resolves.toEqual(expect.objectContaining({ mustChangePassword: true }));
    await expect(invoke(myTenantArchived, ctx, {})).resolves.toBe(false);
    await expect(invoke(currentUserRole, ctx, {})).resolves.toBeNull();
    await expect(invoke(myPermissions, ctx, {})).resolves.toEqual({ canManageClients: false, canManageSettings: false });
  });

  it("denies direct profile and tenant-admin mutations", async () => {
    const { ctx, patch } = context("platform_admin");

    await expect(invoke(updateProfile, ctx, { name: "Changed" })).rejects.toThrow(/Password change required/);
    await expect(invoke(setArchived, ctx, { tenantId: "tenant-a", archived: true })).rejects.toThrow(/Password change required/);
    expect(patch).not.toHaveBeenCalled();
  });

  it("validates the caller's profile name before writing", async () => {
    const { ctx, patch } = context("platform_admin", false);

    await expect(invoke(updateProfile, ctx, { name: "  " })).rejects.toThrow(/Name is required/);
    await expect(invoke(updateProfile, ctx, { name: "x".repeat(61) })).rejects.toThrow(/60 characters or fewer/);
    expect(patch).not.toHaveBeenCalled();

    await expect(invoke(updateProfile, ctx, { name: "  Operator Name  " })).resolves.toBeUndefined();
    expect(patch).toHaveBeenCalledWith("user-a", { name: "Operator Name" });
  });

  it("rejects unauthenticated profile updates before reading or writing an account", async () => {
    const get = vi.fn();
    const patch = vi.fn();
    const ctx = {
      auth: { getUserIdentity: async () => null },
      db: { get, patch },
    };

    await expect(invoke(updateProfile, ctx, { name: "Operator" })).rejects.toThrow(/Not authenticated/);
    expect(get).not.toHaveBeenCalled();
    expect(patch).not.toHaveBeenCalled();
  });

  it("denies an upload capability before creating an upload intent", async () => {
    const { ctx, query } = context("field_operator");

    await expect(invoke(generateUploadUrl, ctx, { kind: "meterPhoto" })).rejects.toThrow(/Password change required/);
    expect(query).not.toHaveBeenCalled();
  });

  it("denies AI analysis before reading tenant state or creating a run", async () => {
    const runQuery = vi.fn(async () => ({ role: "tenant_admin", tenantId: "tenant-a", mustChangePassword: true }));
    const runMutation = vi.fn();
    const ctx = {
      auth: { getUserIdentity: async () => ({ subject: "user-a" }) },
      runQuery,
      runMutation,
    };

    await expect(invoke(ask, ctx, { question: "Summarize bills" })).rejects.toThrow(/Password change required/);
    expect(runQuery).toHaveBeenCalledTimes(1);
    expect(runMutation).not.toHaveBeenCalled();
  });
});
