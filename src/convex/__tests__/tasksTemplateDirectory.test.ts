import { describe, expect, it, vi } from "vitest";
import { templateDirectory } from "../tasks";

type Handler = {
  _handler: (ctx: unknown, args: Record<string, unknown>) => Promise<unknown>;
};

const invoke = (ctx: unknown) =>
  (templateDirectory as unknown as Handler)._handler(ctx, {});

function context(templateCount: number) {
  const templates = Array.from({ length: templateCount }, (_, index) => ({
    _id: `template-${index}`,
    tenantId: "tenant-a",
    name: `Template ${index}`,
  }));
  const take = vi.fn(async () => templates);
  const query = vi.fn(() => ({
    withIndex: (
      index: string,
      select: (q: { eq: ReturnType<typeof vi.fn> }) => unknown,
    ) => {
      expect(index).toBe("by_tenant");
      const q = { eq: vi.fn() };
      q.eq.mockReturnValue(q);
      select(q);
      return { take };
    },
  }));
  const ctx = {
    auth: { getUserIdentity: async () => ({ subject: "user-a" }) },
    db: {
      get: async (id: string) => {
        if (id === "user-a") {
          return { _id: id, role: "office_operator", tenantId: "tenant-a" };
        }
        if (id === "tenant-a") return { _id: id, archived: false };
        return null;
      },
      query,
    },
  };
  return { ctx, take, templates };
}

describe("task template directory bounds", () => {
  it("returns the complete directory when it fits the supported limit", async () => {
    const { ctx, take, templates } = context(500);

    await expect(invoke(ctx)).resolves.toEqual(templates);
    expect(take).toHaveBeenCalledWith(501);
  });

  it("fails closed instead of returning a partial directory on overflow", async () => {
    const { ctx, take } = context(501);

    await expect(invoke(ctx)).rejects.toThrow(/exceeds its safe read limit/);
    expect(take).toHaveBeenCalledWith(501);
  });
});
