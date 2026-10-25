import { describe, expect, it, vi } from "vitest";
import { listInternal } from "../tenants";

type Handler = {
  _handler: (ctx: unknown, args: Record<string, never>) => Promise<unknown[]>;
};

function fixture(count: number) {
  const rows = Array.from({ length: count }, (_, index) => ({ _id: `tenant-${index}` }));
  const take = vi.fn(async (limit: number) => rows.slice(0, limit));
  const ctx = {
    db: {
      query: vi.fn(() => ({ take })),
    },
  };
  return { ctx, take, rows };
}

describe("internal tenant directory bounds", () => {
  it("returns a complete directory under the cap using a bounded read", async () => {
    const { ctx, take, rows } = fixture(500);
    const result = await (listInternal as unknown as Handler)._handler(ctx, {});

    expect(result).toEqual(rows);
    expect(take).toHaveBeenCalledWith(501);
  });

  it("fails closed when the internal directory exceeds its one-shot cap", async () => {
    const { ctx, take } = fixture(501);

    await expect(
      (listInternal as unknown as Handler)._handler(ctx, {}),
    ).rejects.toThrow(/exceeds the one-shot limit/);
    expect(take).toHaveBeenCalledWith(501);
  });
});
