import { describe, expect, it, vi } from "vitest";
import { sendReminders } from "../whatsapp";

type Handler = {
  _handler: (ctx: unknown, args: Record<string, unknown>) => Promise<unknown>;
};
type Row = Record<string, unknown> & { _id: string };

function fixture(clientRows: Row[]) {
  const users = [{ _id: "user-a", role: "office_operator", tenantId: "tenant-a" }];
  const tenants = [{ _id: "tenant-a", archived: false }];
  const template = { _id: "template-a", tenantId: "tenant-a", name: "Reminder", body: "Hello {{name}}" };
  const logs: Row[] = [];
  const calls: Array<{ table: string; index?: string; filters: Array<[string, unknown]>; take?: number; collect?: boolean }> = [];
  const ctx = {
    auth: { getUserIdentity: async () => ({ subject: "user-a" }) },
    db: {
      get: async (id: string) =>
        users.find((row) => row._id === id) ??
        tenants.find((row) => row._id === id) ??
        clientRows.find((row) => row._id === id) ??
        (template._id === id ? template : null),
      query: (table: string) => {
        let selected = table === "clients" ? [...clientRows] : [];
        const call = { table, filters: [] as Array<[string, unknown]> } as typeof calls[number];
        calls.push(call);
        const cursor = {
          withIndex: (index: string, build: (q: { eq: (field: string, value: unknown) => unknown }) => unknown) => {
            call.index = index;
            const q = { eq: (field: string, value: unknown) => {
              call.filters.push([field, value]);
              selected = selected.filter((row) => row[field] === value);
              return q;
            } };
            build(q);
            return cursor;
          },
          take: async (limit: number) => {
            call.take = limit;
            return selected.slice(0, limit);
          },
          collect: async () => {
            call.collect = true;
            return selected;
          },
          unique: async () => ({ currency: "USD" }),
        };
        return cursor;
      },
      insert: vi.fn(async (_table: string, row: Record<string, unknown>) => {
        const log = { ...row, _id: `log-${logs.length}` };
        logs.push(log);
        return log._id;
      }),
    },
  };
  return { ctx, logs, calls };
}

const invoke = (ctx: unknown, args: Record<string, unknown>) =>
  (sendReminders as unknown as Handler)._handler(ctx, args);

const client = (id: string, tenantId = "tenant-a"): Row => ({
  _id: id,
  tenantId,
  status: "active",
  name: id,
  code: id,
  phone: "+96170000000",
});

const args = (audience: "all" | "filtered", clientIds?: string[]) => ({
  templateId: "template-a",
  audience,
  ...(clientIds ? { clientIds } : {}),
});

describe("bounded WhatsApp reminder audiences", () => {
  it("uses the tenant/status index and refuses oversized all-active audiences before creating logs", async () => {
    const { ctx, logs, calls } = fixture(Array.from({ length: 201 }, (_, i) => client(`client-${i}`)));
    await expect(invoke(ctx, args("all"))).rejects.toThrow(/more than 200 active clients/);
    expect(logs).toHaveLength(0);
    expect(calls.find((call) => call.table === "clients")).toMatchObject({
      index: "by_tenant_status",
      filters: [["tenantId", "tenant-a"], ["status", "active"]],
      take: 201,
    });
    expect(calls.some((call) => call.collect)).toBe(false);
  });

  it("creates only bounded logs for an eligible all-active audience", async () => {
    const { ctx, logs } = fixture([client("client-a"), { ...client("client-b"), phone: undefined }]);
    await expect(invoke(ctx, args("all"))).resolves.toMatchObject({
      logIds: ["log-0"], skipped: 1, overCap: 0,
    });
    expect(logs).toHaveLength(2);
  });

  it("resolves filtered clients by exact IDs and rejects cross-tenant IDs without logs", async () => {
    const { ctx, logs } = fixture([client("client-a"), client("client-foreign", "tenant-b")]);
    await expect(invoke(ctx, args("filtered", ["client-a", "client-foreign"])))
      .rejects.toThrow(/selected clients are unavailable/);
    expect(logs).toHaveLength(0);
  });

  it("rejects oversized and duplicate filtered audiences before any writes", async () => {
    const { ctx, logs } = fixture([]);
    await expect(invoke(ctx, args("filtered", Array.from({ length: 201 }, (_, i) => `c-${i}`))))
      .rejects.toThrow(/no more than 200/);
    await expect(invoke(ctx, args("filtered", ["client-a", "client-a"])))
      .rejects.toThrow(/Duplicate clients/);
    expect(logs).toHaveLength(0);
  });
});
