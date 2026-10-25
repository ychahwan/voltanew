import { describe, expect, it, vi } from "vitest";
import { createTemplate, listTemplates, updateTemplate } from "../whatsapp";

type Row = Record<string, unknown> & { _id: string };
type Handler = { _handler: (ctx: unknown, args: Record<string, unknown>) => Promise<unknown> };

function fixture(templateCount: number, role = "office_operator") {
  const templates: Row[] = Array.from({ length: templateCount }, (_, index) => ({
    _id: `template-${index}`,
    tenantId: "tenant-a",
    name: index === 0 ? "Original" : `Template ${index}`,
    body: "Hello {{name}}",
    createdAt: index,
  }));
  const tables: Record<string, Row[]> = {
    users: [{ _id: "user-a", tenantId: "tenant-a", role }],
    tenants: [{ _id: "tenant-a", archived: false }],
    messageTemplates: templates,
  };
  const indexNames: string[] = [];
  const takeCounts: number[] = [];
  let queryCount = 0;
  const insert = vi.fn(async (table: string, value: Record<string, unknown>) => {
    const id = `${table}-new`;
    tables[table]?.push({ ...value, _id: id });
    return id;
  });
  const patch = vi.fn(async () => undefined);
  const ctx = {
    auth: { getUserIdentity: async () => ({ subject: "user-a" }) },
    db: {
      get: async (id: string) => Object.values(tables).flat().find((row) => row._id === id) ?? null,
      insert,
      patch,
      query: (table: string) => {
        queryCount++;
        let rows = [...(tables[table] ?? [])];
        const cursor = {
          withIndex: (index: string, select: (q: unknown) => unknown) => {
            indexNames.push(index);
            const q = {
              eq: (field: string, value: unknown) => {
                rows = rows.filter((row) => row[field] === value);
                return q;
              },
            };
            select(q);
            return cursor;
          },
          take: async (count: number) => {
            takeCounts.push(count);
            return rows.slice(0, count);
          },
          collect: vi.fn(async () => rows),
        };
        return cursor;
      },
    },
  };
  return { ctx, insert, patch, indexNames, takeCounts, templates, get queryCount() { return queryCount; } };
}

const invoke = (fn: unknown, ctx: unknown, args: Record<string, unknown> = {}) =>
  (fn as Handler)._handler(ctx, args);

describe("WhatsApp template directory bounds", () => {
  it.each(["field_operator", "collector", "customer"])(
    "denies %s from reading tenant message templates",
    async (role) => {
      const state = fixture(1, role);

      await expect(invoke(listTemplates, state.ctx)).rejects.toThrow(/Forbidden/);
      expect(state.queryCount).toBe(0);
    },
  );

  it("returns a complete tenant template list at the supported limit", async () => {
    const { ctx, takeCounts, indexNames } = fixture(500);

    await expect(invoke(listTemplates, ctx)).resolves.toHaveLength(500);
    expect(takeCounts).toEqual([501]);
    expect(indexNames).toContain("by_tenant");
  });

  it("fails closed instead of returning a partial list above the limit", async () => {
    const { ctx, takeCounts } = fixture(501);

    await expect(invoke(listTemplates, ctx)).rejects.toThrow(/safe limit of 500/);
    expect(takeCounts).toEqual([501]);
  });

  it("checks duplicate names through the tenant/name index before insertion", async () => {
    const { ctx, insert, indexNames, takeCounts } = fixture(1);

    await expect(invoke(createTemplate, ctx, { name: "Original", body: "Hello" }))
      .rejects.toThrow(/already exists/);

    expect(indexNames).toContain("by_tenant_name");
    expect(takeCounts).toEqual([2]);
    expect(insert).not.toHaveBeenCalled();
  });

  it("checks rename collisions through the tenant/name index before patching", async () => {
    const { ctx, patch, indexNames, takeCounts } = fixture(2);

    await expect(invoke(updateTemplate, ctx, {
      id: "template-0",
      name: "Template 1",
    })).rejects.toThrow(/already exists/);

    expect(indexNames).toContain("by_tenant_name");
    expect(takeCounts).toEqual([2]);
    expect(patch).not.toHaveBeenCalled();
  });
});
