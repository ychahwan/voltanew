import { describe, expect, it } from "vitest";
import {
  executeQuery,
  filterRows,
  summarizeQuery,
  validateSpec,
  planAnalystQueryScope,
  createAnalystQueryBudget,
} from "./analyst-query";
import { calculate } from "./analyst-calculator";

const clients = [
  { _id: "c1", code: "CL-1", name: "Ali", status: "active", balanceDue: 1500 },
  { _id: "c2", code: "CL-2", name: "Sara", status: "suspended", balanceDue: 0 },
  { _id: "c3", code: "CL-3", name: "Omar", status: "active", balanceDue: 4200 },
];

const lookups = {
  clients: new Map([
    ["c1", "Ali"],
    ["c2", "Sara"],
    ["c3", "Omar"],
  ]),
};

describe("createAnalystQueryBudget", () => {
  it("caps aggregate rows across separate indexed reads and remains exhausted after overflow", () => {
    const budget = createAnalystQueryBudget(5, 100);
    expect(budget.reservePageSize(4)).toBe(4);
    budget.recordPage(4, 40);
    expect(budget.reservePageSize(4)).toBe(2);
    expect(() => budget.recordPage(2, 20)).toThrow(/total query read budget/);
    expect(() => budget.reservePageSize(1)).toThrow(/total query read budget/);
  });

  it("caps aggregate bytes even when individual page rows stay under the row limit", () => {
    const budget = createAnalystQueryBudget(10, 50);
    budget.recordPage(2, 30);
    expect(() => budget.recordPage(2, 21)).toThrow(/total query read budget/);
  });
});

describe("validateSpec", () => {
  it("rejects unknown resources", () => {
    expect(validateSpec({ resource: "admin" as never })).toMatch(/Unknown resource/);
  });

  it("requires the resource prefix on fields", () => {
    expect(
      validateSpec({ resource: "clients", filters: { name: "Ali" } }),
    ).toMatch(/must be prefixed/);
  });

  it("rejects fields outside the whitelist", () => {
    expect(
      validateSpec({ resource: "clients", filters: { "clients.password": "x" } }),
    ).toMatch(/unknown field/);
  });

  it("excludes direct personal and internal fields from provider-facing queries", () => {
    for (const [resource, field] of [
      ["clients", "name"],
      ["clients", "family"],
      ["clients", "phone"],
      ["cabinets", "location"],
      ["payments", "note"],
      ["expenses", "description"],
      ["users", "name"],
      ["users", "phone"],
      ["tasks", "title"],
      ["bills", "_id"],
    ]) {
      expect(validateSpec({ resource, select: [`${resource}.${field}`] })).toMatch(/unknown field/);
    }
    expect(validateSpec({ resource: "clients", select: ["clients.balanceDue"] }))
      .toMatch(/unknown field/);
  });

  it("rejects groupBy without aggregate", () => {
    expect(
      validateSpec({ resource: "clients", groupBy: "clients.status" }),
    ).toMatch(/groupBy requires aggregate/);
  });

  it("rejects out-of-range limits", () => {
    expect(validateSpec({ resource: "clients", limit: 9999 })).toMatch(/limit/);
  });
});

describe("planAnalystQueryScope", () => {
  it("requires a selective exact filter aligned with a tenant-leading index", () => {
    expect(planAnalystQueryScope({ resource: "bills", filters: { "bills.year": 2026, "bills.month": 10 } })).toMatchObject({ ok: true, scope: { resource: "bills", kind: "period" } });
    expect(planAnalystQueryScope({ resource: "clients", filters: { "clients.status": "active" } })).toMatchObject({ ok: true, scope: { resource: "clients", kind: "status", value: "active" } });
    expect(planAnalystQueryScope({ resource: "expenses", filters: { "expenses.date": "2026-10-20" } })).toMatchObject({ ok: true, scope: { resource: "expenses", kind: "date" } });
    expect(planAnalystQueryScope({ resource: "bills", filters: { "bills.status": { ne: "void" } } })).toMatchObject({ ok: false, error: expect.stringContaining("Broad tenant scans are not run") });
  });

  it("rejects malformed values rather than coercing them into index constraints", () => {
    expect(planAnalystQueryScope({ resource: "readings", filters: { "readings.year": "2026", "readings.month": 10 } })).toMatchObject({ ok: false });
    expect(planAnalystQueryScope({ resource: "bills", filters: { "bills.year": 2026, "bills.month": 13 } })).toMatchObject({ ok: false });
    expect(planAnalystQueryScope({ resource: "users", filters: { "users.role": "customer" } })).toMatchObject({ ok: false });
  });
});

describe("filterRows", () => {
  it("matches equality", () => {
    expect(filterRows(clients, "clients", { "clients.status": "active" })).toHaveLength(2);
  });

  it("supports operator objects (gte, ne, in)", () => {
    expect(filterRows(clients, "clients", { "clients.status": { ne: "active" } })).toHaveLength(1);
    expect(
      filterRows(clients, "clients", { "clients.code": { in: ["CL-1", "CL-3"] } }),
    ).toHaveLength(2);
  });
});

describe("executeQuery", () => {
  it("returns capped rows with resolved id labels", () => {
    const res = executeQuery(
      { resource: "clients", select: ["clients.code", "clients.status"], sort: { by: "clients.code", dir: "desc" } },
      clients,
      lookups,
    );
    expect(res.ok).toBe(true);
    expect(res.rows?.[0]).toEqual({ code: "CL-3", status: "active" });
    expect(res.totalMatching).toBe(3);
  });

  it("groups and aggregates with sum/count", () => {
    const res = executeQuery(
      {
        resource: "clients",
        groupBy: "clients.status",
        aggregate: [{ fn: "count" }],
      },
      clients,
    );
    expect(res.ok).toBe(true);
    expect(res.groups).toBeDefined();
    expect(res.groups?.[0]).toEqual({ key: "active", values: { count: 2 } });
  });

  it("refuses invalid specs instead of throwing", () => {
    const res = executeQuery({ resource: "secrets" as never }, clients);
    expect(res.ok).toBe(false);
    expect(res.error).toBeDefined();
  });
});

describe("summarizeQuery", () => {
  it("renders a one-line human summary", () => {
    const spec = { resource: "bills", filters: { "bills.status": { ne: "void" } } } as const;
    const summary = summarizeQuery(spec, executeQuery(spec, []));
    expect(summary).toContain("bills");
    expect(summary).toContain("status ne void");
  });
});

describe("calculate", () => {
  it("evaluates arithmetic with precedence", () => {
    expect(calculate("2 + 3 * 4")).toEqual({ ok: true, value: 14 });
    expect(calculate("(2 + 3) * 4")).toEqual({ ok: true, value: 20 });
    expect(calculate("2 ^ 3")).toEqual({ ok: true, value: 8 });
  });

  it("supports unary minus", () => {
    expect(calculate("-5 + 2").value).toBe(-3);
  });

  it("rejects code injection and division by zero", () => {
    expect(calculate("process.exit(1)").ok).toBe(false);
    expect(calculate("alert(1)").ok).toBe(false);
    expect(calculate("1/0").ok).toBe(false);
  });
});
