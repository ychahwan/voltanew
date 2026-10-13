import { describe, expect, it, vi } from "vitest";
import { detail } from "../clients";

type Handler = {
  _handler: (ctx: unknown, args: Record<string, unknown>) => Promise<unknown>;
};

function fixture(
  role: "office_operator" | "customer" = "office_operator",
  foreignUpload = false,
  foreignCabinet = false,
  proposalStatus: "approved" | "review" = "approved",
) {
  const tables: Record<string, Record<string, unknown>[]> = {
    users: [{ _id: "user-a", role, tenantId: "tenant-a" }],
    tenants: [{ _id: "tenant-a", archived: false }],
    clients: [{ _id: "client-a", tenantId: "tenant-a", userId: role === "customer" ? "user-a" : undefined, name: "Ada", code: "CL-001", balanceDue: 0 }],
    tvCables: [],
    switches: [{ _id: "switch-a", tenantId: "tenant-a", clientId: "client-a", code: "SW-1" }],
    readings: [
      { _id: "reading-ai", tenantId: "tenant-a", clientId: "client-a", switchId: "switch-a", year: 2026, month: 6, prevValue: 100, currValue: 125, kwh: 25, via: "ai", uploadId: "upload-a" },
      { _id: "reading-manual", tenantId: "tenant-a", clientId: "client-a", switchId: "switch-a", year: 2026, month: 5, prevValue: 75, currValue: 100, kwh: 25, via: "manual" },
    ],
    bills: [],
    payments: [],
    uploads: [{ _id: "upload-a", tenantId: foreignUpload ? "tenant-b" : "tenant-a", cabinetId: "cabinet-a", year: 2026, month: 6, storageId: "storage-a", proposals: [{ switchId: "switch-a", status: proposalStatus, readingId: "reading-ai" }] }],
    cabinets: [{ _id: "cabinet-a", tenantId: foreignCabinet ? "tenant-b" : "tenant-a" }],
  };
  const ctx = {
    auth: { getUserIdentity: async () => ({ subject: "user-a" }) },
    db: {
      normalizeId: (table: string, id: string) => table === "clients" && id === "client-a" ? id : null,
      get: async (id: string) => Object.values(tables).flat().find((row) => row._id === id) ?? null,
      query: (table: string) => {
        let selected = [...(tables[table] ?? [])];
        const cursor = {
          withIndex: (_index: string, select: (q: unknown) => unknown) => {
            const q = {
              eq: (field: string, value: unknown) => {
                selected = selected.filter((row) => row[field] === value);
                return q;
              },
            };
            select(q);
            return cursor;
          },
          collect: async () => selected,
        };
        return cursor;
      },
    },
    storage: { getUrl: vi.fn(async (id: string) => `https://storage.example/${id}`) },
  };
  return { ctx, tables };
}

async function invoke(ctx: unknown) {
  return (detail as unknown as Handler)._handler(ctx, { id: "client-a" });
}

describe("client detail AI reading source photos", () => {
  it("includes a source image only for an approved AI reading from the same tenant", async () => {
    const { ctx } = fixture();
    const result = await invoke(ctx) as { readings: Array<{ _id: string; via: string; imageUrl: string | null }> };
    expect(result.readings).toEqual([
      expect.objectContaining({ _id: "reading-ai", via: "ai", imageUrl: "https://storage.example/storage-a" }),
      expect.objectContaining({ _id: "reading-manual", via: "manual", imageUrl: null }),
    ]);
  });

  it("does not expose cabinet source photos to customer portal users", async () => {
    const { ctx } = fixture("customer");
    const result = await invoke(ctx) as { readings: Array<{ _id: string; imageUrl: string | null }> };
    expect(result.readings.find((reading) => reading._id === "reading-ai")?.imageUrl).toBeNull();
  });

  it("rejects a cross-tenant upload association without resolving its storage URL", async () => {
    const { ctx } = fixture("office_operator", true);
    const result = await invoke(ctx) as { readings: Array<{ _id: string; imageUrl: string | null }> };
    expect(result.readings.find((reading) => reading._id === "reading-ai")?.imageUrl).toBeNull();
    expect(ctx.storage.getUrl).not.toHaveBeenCalled();
  });

  it("does not expose the photo for a proposal that is still under review", async () => {
    const { ctx } = fixture("office_operator", false, false, "review");
    const result = await invoke(ctx) as { readings: Array<{ _id: string; imageUrl: string | null }> };
    expect(result.readings.find((reading) => reading._id === "reading-ai")?.imageUrl).toBeNull();
    expect(ctx.storage.getUrl).not.toHaveBeenCalled();
  });

  it("rejects an upload whose cabinet belongs to another tenant", async () => {
    const { ctx } = fixture("office_operator", false, true);
    const result = await invoke(ctx) as { readings: Array<{ _id: string; imageUrl: string | null }> };
    expect(result.readings.find((reading) => reading._id === "reading-ai")?.imageUrl).toBeNull();
    expect(ctx.storage.getUrl).not.toHaveBeenCalled();
  });

  it("returns not found for a malformed route ID without reading related records", async () => {
    const { ctx } = fixture();
    const result = await (detail as unknown as Handler)._handler(ctx, { id: "not-a-client-id" });
    expect(result).toBeNull();
  });
});
