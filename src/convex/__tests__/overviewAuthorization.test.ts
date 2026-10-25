import { describe, expect, it } from "vitest";
import { cabinetStatuses, clientStatuses } from "../overview";

type Handler = {
  _handler: (ctx: unknown, args: { paginationOpts: { numItems: number; cursor: string | null } }) => Promise<{
    page: { status: string }[];
    isDone: boolean;
    continueCursor: string;
  }>;
};

function fixture(
  role: string,
  clients: Record<string, unknown>[] = [],
  cabinets: Record<string, unknown>[] = [],
) {
  const users = [{ _id: "user-a", role, tenantId: "tenant-a" }];
  const tables: Record<string, Record<string, unknown>[]> = { clients, cabinets };
  return {
    auth: { getUserIdentity: async () => ({ subject: "user-a" }) },
    db: {
      get: async (id: string) =>
        [...users, { _id: "tenant-a", archived: false }].find((row) => row._id === id) ?? null,
      query: (table: string) => {
        let rows = tables[table] ?? [];
        const cursor = {
          withIndex: (_name: string, select: (q: unknown) => unknown) => {
            const q = { eq: (field: string, value: unknown) => {
              rows = rows.filter((row) => row[field] === value);
              return q;
            } };
            select(q);
            return cursor;
          },
          paginate: async ({ numItems, cursor: pageCursor }: { numItems: number; cursor: string | null }) => {
            const start = pageCursor ? Number(pageCursor) : 0;
            const end = Math.min(start + numItems, rows.length);
            return {
              page: rows.slice(start, end),
              isDone: end >= rows.length,
              continueCursor: String(end),
            };
          },
        };
        return cursor;
      },
    },
  };
}

async function readAll(handler: Handler, ctx: unknown) {
  const rows: { status: string }[] = [];
  let cursor: string | null = null;
  let isDone = false;
  while (!isDone) {
    const page = await handler._handler(ctx, { paginationOpts: { numItems: 200, cursor } });
    rows.push(...page.page);
    cursor = page.continueCursor;
    isDone = page.isDone;
  }
  return rows;
}

describe("overview status summaries", () => {
  it("counts tenant client statuses across multiple pages without returning PII", async () => {
    const clients = Array.from({ length: 1_301 }, (_, index) => ({
      _id: `client-${index}`,
      tenantId: "tenant-a",
      status: index % 2 === 0 ? "active" : "suspended",
      name: `Private Name ${index}`,
      phone: "+96100000000",
    }));
    const result = await readAll(clientStatuses as unknown as Handler, fixture("collector", clients));
    expect(result).toHaveLength(1_301);
    expect(result.filter(({ status }) => status === "active")).toHaveLength(651);
    expect(JSON.stringify(result)).not.toContain("Private Name");
    expect(JSON.stringify(result)).not.toContain("+961");
  });

  it("counts all cabinets and attention states past the old cap", async () => {
    const cabinets = Array.from({ length: 1_205 }, (_, index) => ({
      _id: `cabinet-${index}`,
      tenantId: "tenant-a",
      status: index % 3 === 0 ? "offline" : "operational",
      code: `CAB-${index}`,
    }));
    const result = await readAll(cabinetStatuses as unknown as Handler, fixture("collector", [], cabinets));
    expect(result).toHaveLength(1_205);
    expect(result.filter(({ status }) => status !== "operational")).toHaveLength(402);
    expect(JSON.stringify(result)).not.toContain("CAB-");
  });

  it("does not expose staff summary rows to customer accounts", async () => {
    const ctx = fixture("customer", [{ tenantId: "tenant-a", status: "active" }]);
    await expect((clientStatuses as unknown as Handler)._handler(ctx, {
      paginationOpts: { numItems: 200, cursor: null },
    })).resolves.toEqual({ page: [], isDone: true, continueCursor: "" });
  });

  it("caps caller-requested client and cabinet pages on the server", async () => {
    const clients = Array.from({ length: 300 }, (_, index) => ({
      tenantId: "tenant-a",
      status: "active",
      name: `Private ${index}`,
    }));
    const cabinets = Array.from({ length: 300 }, (_, index) => ({
      tenantId: "tenant-a",
      status: "operational",
      code: `CAB-${index}`,
    }));
    const opts = { numItems: 5_000, cursor: null };
    const clientPage = await (clientStatuses as unknown as Handler)._handler(
      fixture("tenant_admin", clients), { paginationOpts: opts },
    );
    const cabinetPage = await (cabinetStatuses as unknown as Handler)._handler(
      fixture("tenant_admin", [], cabinets), { paginationOpts: opts },
    );
    expect(clientPage.page).toHaveLength(250);
    expect(cabinetPage.page).toHaveLength(250);
    expect(clientPage.continueCursor).toBe("250");
    expect(cabinetPage.continueCursor).toBe("250");
    expect(clientPage.isDone).toBe(false);
    expect(cabinetPage.isDone).toBe(false);
  });
});
