import { describe, expect, it, vi } from "vitest";
import { assignZoneStaffInternal } from "../demoData";

type Handler = {
  _handler: (
    ctx: unknown,
    args: {
      tenantId: string;
      zone: string;
      userId: string;
      kind: "collector" | "field";
    },
  ) => Promise<void>;
};

function fixture(rows: Array<{ userId: string; kind: string }> = []) {
  const take = vi.fn(async (limit: number) => rows.slice(0, limit));
  const insert = vi.fn(async () => "new-assignment");
  const ctx = {
    db: {
      query: vi.fn(() => ({
        withIndex: vi.fn((_index: string, select: (q: unknown) => unknown) => {
          const q = {
            eq: vi.fn(() => q),
          };
          select(q);
          return { take };
        }),
      })),
      insert,
    },
  };
  return { ctx, take, insert };
}

describe("demo zone-staff assignment lookup bounds", () => {
  const handler = assignZoneStaffInternal as unknown as Handler;
  const args = {
    tenantId: "tenant-a",
    zone: "North",
    userId: "user-new",
    kind: "field" as const,
  };

  it("uses a bounded indexed lookup and inserts below the tenant cap", async () => {
    const { ctx, take, insert } = fixture([{ userId: "user-other", kind: "field" }]);

    await handler._handler(ctx, args);

    expect(take).toHaveBeenCalledWith(1_001);
    expect(insert).toHaveBeenCalledWith("zoneStaffAssignments", expect.objectContaining(args));
  });

  it("fails closed above the cap without inserting", async () => {
    const { ctx, take, insert } = fixture(
      Array.from({ length: 1_001 }, (_, index) => ({ userId: `user-${index}`, kind: "field" })),
    );

    await expect(handler._handler(ctx, args)).rejects.toThrow(/exceeds the demo seed lookup limit/);

    expect(take).toHaveBeenCalledWith(1_001);
    expect(insert).not.toHaveBeenCalled();
  });

  it("keeps duplicate seeding idempotent", async () => {
    const { ctx, insert } = fixture([{ userId: args.userId, kind: args.kind }]);

    await handler._handler(ctx, args);

    expect(insert).not.toHaveBeenCalled();
  });
});
