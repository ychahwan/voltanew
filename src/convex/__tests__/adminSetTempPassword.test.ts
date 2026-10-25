import { beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({ modifyAccountCredentials: vi.fn() }));
vi.mock("@convex-dev/auth/server", () => auth);

import { set } from "../adminSetTempPassword";

type Handler = {
  _handler: (
    ctx: unknown,
    args: { phone: string; tempPassword: string },
  ) => Promise<{ userId: string; phone: string; status: string }>;
};

function fixture(user: { _id: string } | null) {
  const runQuery = vi.fn(async () => user);
  const runMutation = vi.fn(async () => null);
  const ctx = { runQuery, runMutation };
  return { ctx, runQuery, runMutation };
}

describe("internal temporary-password maintenance action", () => {
  beforeEach(() => auth.modifyAccountCredentials.mockReset());

  it("rejects weak passwords before looking up or modifying an account", async () => {
    const { ctx, runQuery, runMutation } = fixture({ _id: "user-a" });
    const handler = set as unknown as Handler;

    await expect(handler._handler(ctx, {
      phone: "+9613111103",
      tempPassword: "short",
    })).rejects.toThrow(/at least 8 characters/);

    expect(runQuery).not.toHaveBeenCalled();
    expect(auth.modifyAccountCredentials).not.toHaveBeenCalled();
    expect(runMutation).not.toHaveBeenCalled();
  });

  it("changes credentials and forces rotation for the resolved user", async () => {
    const { ctx, runQuery, runMutation } = fixture({ _id: "user-a" });
    const handler = set as unknown as Handler;

    await expect(handler._handler(ctx, {
      phone: "+9613111103",
      tempPassword: "safe-temp-123",
    })).resolves.toEqual({
      userId: "user-a",
      phone: "+9613111103",
      status: "temp-password-set",
    });

    expect(runQuery).toHaveBeenCalledOnce();
    expect(auth.modifyAccountCredentials).toHaveBeenCalledOnce();
    expect(runMutation).toHaveBeenCalledOnce();
  });

  it("sets the rotation gate before changing the Auth credential", async () => {
    const order: string[] = [];
    const runQuery = vi.fn(async () => ({ _id: "user-a" }));
    const runMutation = vi.fn(async () => { order.push("rotation-gate"); return null; });
    auth.modifyAccountCredentials.mockImplementation(async () => { order.push("auth-credential"); });
    const handler = set as unknown as Handler;

    await handler._handler({ runQuery, runMutation }, {
      phone: "+9613111103",
      tempPassword: "safe-temp-123",
    });

    expect(order).toEqual(["rotation-gate", "auth-credential"]);
  });

  it("does not change credentials when the phone has no account", async () => {
    const { ctx, runMutation } = fixture(null);
    const handler = set as unknown as Handler;

    await expect(handler._handler(ctx, {
      phone: "+9613111199",
      tempPassword: "safe-temp-123",
    })).rejects.toThrow(/No user found/);

    expect(auth.modifyAccountCredentials).not.toHaveBeenCalled();
    expect(runMutation).not.toHaveBeenCalled();
  });
});
