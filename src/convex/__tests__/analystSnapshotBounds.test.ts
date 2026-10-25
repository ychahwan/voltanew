import { describe, expect, it } from "vitest";
import { collectAnalystSnapshot, projectAnalystDocument } from "../analyst";

describe("AI Analyst tenant snapshot bounds", () => {
  it("accepts exactly the documented per-run document ceiling", async () => {
    const data = await collectAnalystSnapshot(async (table, cursor, numItems) => {
      if (table !== "clients") {
        return { docs: [], isDone: true, continueCursor: "" };
      }
      const start = Number(cursor ?? 0);
      const end = Math.min(10_000, start + numItems);
      return {
        docs: Array.from({ length: end - start }, (_, index) => ({ _id: `client-${start + index}` })),
        isDone: end === 10_000,
        continueCursor: String(end),
      };
    });

    expect(data.clients).toHaveLength(10_000);
    expect(data.bills).toEqual([]);
  });

  it("stops at the first record over the ceiling instead of draining a large tenant table", async () => {
    let rowsRead = 0;
    const requestedPageSizes: number[] = [];

    await expect(collectAnalystSnapshot(async (table, cursor, numItems) => {
      requestedPageSizes.push(numItems);
      if (table !== "clients") {
        return { docs: [], isDone: true, continueCursor: "" };
      }
      const start = Number(cursor ?? 0);
      const count = Math.min(numItems, 100_000 - start);
      rowsRead += count;
      const end = start + count;
      return {
        docs: Array.from({ length: count }, (_, index) => ({ _id: `client-${start + index}` })),
        isDone: end === 100_000,
        continueCursor: String(end),
      };
    })).rejects.toThrow(/limited to 10,000 total tenant records/i);

    expect(rowsRead).toBe(10_001);
    expect(Math.max(...requestedPageSizes)).toBeLessThanOrEqual(250);
    expect(requestedPageSizes[requestedPageSizes.length - 1]).toBe(1);
  });

  it("projects only approved Analyst fields and omits customer PII from the in-memory snapshot", () => {
    expect(projectAnalystDocument("clients", {
      _id: "client-a",
      tenantId: "tenant-a",
      code: "CL-1",
      status: "active",
      waived: false,
      createdAt: 1,
      name: "Private Customer",
      phone: "+15550000000",
      address: "Private Address",
      balanceDue: 9_999,
    })).toEqual({
      _id: "client-a",
      tenantId: "tenant-a",
      code: "CL-1",
      status: "active",
      waived: false,
      createdAt: 1,
    });
  });

  it("refuses an incomplete Convex page instead of analyzing a potentially truncated dataset", async () => {
    await expect(collectAnalystSnapshot(async () => ({
      docs: [{ _id: "bill-a" }],
      isDone: false,
      continueCursor: "cursor-a",
      pageStatus: "SplitRequired",
    }))).rejects.toThrow(/exceeds Convex's safe read size/i);
  });
});
