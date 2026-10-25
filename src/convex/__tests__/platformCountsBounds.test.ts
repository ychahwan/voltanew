import { describe, expect, it, vi } from "vitest";
import {
  countTableInternal,
  statsInternal,
} from "../platform";

type QueryHandler = {
  _handler: (
    ctx: unknown,
    args: { table: string },
  ) => Promise<{ count: number; complete: boolean } | { hasLeftovers: boolean }>;
};

function queryContext(rows: unknown[]) {
  const take = vi.fn(async (limit: number) => rows.slice(0, limit));
  const ctx = {
    db: {
      query: vi.fn(() => ({ take })),
    },
  };
  return { ctx, take };
}

describe("bounded internal platform table counts", () => {
  it("reports an exact count when the table is within the cap", async () => {
    const { ctx, take } = queryContext(Array.from({ length: 500 }, () => ({})));
    const result = await (statsInternal as unknown as QueryHandler)._handler(ctx, {
      table: "clients",
    });

    expect(result).toEqual({ count: 500, complete: true });
    expect(take).toHaveBeenCalledWith(501);
  });

  it("caps large-table statistics and marks the result incomplete", async () => {
    const { ctx, take } = queryContext(Array.from({ length: 700 }, () => ({})));
    const result = await (statsInternal as unknown as QueryHandler)._handler(ctx, {
      table: "clients",
    });

    expect(result).toEqual({ count: 500, complete: false });
    expect(take).toHaveBeenCalledWith(501);
  });

  it("checks purge leftovers with a one-row probe", async () => {
    const { ctx, take } = queryContext([{}]);
    const result = await (countTableInternal as unknown as QueryHandler)._handler(ctx, {
      table: "bills",
    });

    expect(result).toEqual({ hasLeftovers: true });
    expect(take).toHaveBeenCalledWith(1);
  });

  it("rejects table names outside the internal purge allowlist", async () => {
    const { ctx } = queryContext([]);
    await expect(
      (statsInternal as unknown as QueryHandler)._handler(ctx, { table: "users_private" }),
    ).rejects.toThrow("Unsupported table count request");
  });
});
