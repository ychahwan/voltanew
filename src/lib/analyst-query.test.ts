import { describe, expect, it } from "vitest";
import {
  executeQuery,
  filterRows,
  summarizeQuery,
  validateSpec,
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

describe("filterRows", () => {
  it("matches equality", () => {
    expect(filterRows(clients, "clients", { "clients.status": "active" })).toHaveLength(2);
  });

  it("supports operator objects (gte, ne, in)", () => {
    const rows = filterRows(clients, "clients", { "clients.balanceDue": { gte: 1500 } });
    expect(rows).toHaveLength(2);
    expect(filterRows(clients, "clients", { "clients.status": { ne: "active" } })).toHaveLength(1);
    expect(
      filterRows(clients, "clients", { "clients.code": { in: ["CL-1", "CL-3"] } }),
    ).toHaveLength(2);
  });
});

describe("executeQuery", () => {
  it("returns capped rows with resolved id labels", () => {
    const res = executeQuery(
      { resource: "clients", select: ["clients.code", "clients.balanceDue"], sort: { by: "clients.balanceDue", dir: "desc" } },
      clients,
      lookups,
    );
    expect(res.ok).toBe(true);
    expect(res.rows?.[0]).toEqual({ code: "CL-3", balanceDue: 4200 });
    expect(res.totalMatching).toBe(3);
  });

  it("groups and aggregates with sum/count", () => {
    const res = executeQuery(
      {
        resource: "clients",
        groupBy: "clients.status",
        aggregate: [{ field: "clients.balanceDue", fn: "sum" }, { fn: "count" }],
      },
      clients,
    );
    expect(res.ok).toBe(true);
    expect(res.groups).toBeDefined();
    // active group: sum 5700 across 2 clients, sorted biggest first
    expect(res.groups?.[0]).toEqual({ key: "active", values: { "sum(balanceDue)": 5700, count: 2 } });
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
