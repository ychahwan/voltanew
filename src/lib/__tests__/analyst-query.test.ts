import { describe, expect, it } from "vitest";
import {
  ANALYST_RESOURCES,
  executeQuery,
  filterRows,
  summarizeQuery,
  validateSpec,
  type QuerySpec,
} from "../analyst-query";
import { buildSystemPrompt } from "../analyst-semantic";

const bills = [
  { _id: "b1", clientId: "Client A", year: 2026, month: 8, total: 1000, status: "open", lines: [{ key: "tv:C1", label: "Cable", amount: 1000 }], dueDate: 1, createdAt: 1 },
  { _id: "b2", clientId: "Client B", year: 2026, month: 9, total: 2500, status: "paid", lines: [{ key: "sw:5A:kwh", label: "5A", amount: 2500 }], dueDate: 2, createdAt: 2 },
  { _id: "b3", clientId: "Client A", year: 2026, month: 9, total: 400, status: "void", lines: [], dueDate: 3, createdAt: 3 },
  { _id: "b4", clientId: "Client C", year: 2026, month: 9, total: 900, status: "open", lines: [{ key: "tv:C2", label: "Cable", amount: 500 }, { key: "sw:10A:fixed", label: "10A", amount: 400 }], dueDate: 4, createdAt: 4 },
];

describe("validateSpec", () => {
  it("accepts a valid spec", () => {
    expect(
      validateSpec({ resource: "bills", filters: { "bills.year": 2026 }, select: ["bills.total", "bills.status"] }),
    ).toBeNull();
  });

  it("rejects unknown resources and non-prefixed fields", () => {
    expect(validateSpec({ resource: "secrets" as QuerySpec["resource"] })).toMatch(/Unknown resource/);
    expect(validateSpec({ resource: "bills", select: ["total"] })).toMatch(/must be prefixed/);
    expect(validateSpec({ resource: "bills", select: ["payments.amount"] })).toMatch(/references payments/);
    expect(validateSpec({ resource: "bills", select: ["bills.nope"] })).toMatch(/unknown field/);
  });

  it("rejects PII and internal identifiers from provider-facing fields", () => {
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
      ["expenseCategories", "_id"],
    ]) {
      expect(validateSpec({ resource, select: [`${resource}.${field}`] })).toMatch(/unknown field/);
    }
  });

  it("rejects disallowed filter operators and groupBy without aggregate", () => {
    expect(validateSpec({ resource: "bills", filters: { "bills.total": { $regex: "x" } } })).toMatch(/allowed operators/);
    expect(validateSpec({ resource: "bills", groupBy: "bills.status" })).toMatch(/groupBy requires aggregate/);
  });

  it("returns a validation error for malformed model output instead of throwing", () => {
    expect(validateSpec(null)).toMatch(/object/);
    expect(validateSpec({ resource: "bills", select: [null] })).toMatch(/array of field names/);
    expect(validateSpec({ resource: "bills", sort: "total" })).toMatch(/sort requires/);
  });
});

describe("executeQuery", () => {
  it("fails closed on malformed untrusted tool input", () => {
    expect(executeQuery(null, bills)).toMatchObject({ ok: false });
    expect(executeQuery({ resource: "bills", aggregate: [{ fn: { unexpected: true } }] }, bills))
      .toMatchObject({ ok: false });
  });

  it("filters and selects rows", () => {
    const r = executeQuery(
      { resource: "bills", filters: { "bills.year": 2026, "bills.month": 9 }, select: ["bills.clientId", "bills.total"] },
      bills,
    );
    expect(r.ok).toBe(true);
    expect(r.rows).toHaveLength(3);
    expect(r.rows!.map((x) => x.total).sort((a, b) => (a as number) - (b as number))).toEqual([400, 900, 2500]);
  });

  it("supports comparison operators and ne", () => {
    const r = executeQuery(
      { resource: "bills", filters: { "bills.total": { gte: 900 }, "bills.status": { ne: "void" } }, select: ["bills.total"] },
      bills,
    );
    expect(r.rows!.map((x) => x.total).sort((a, b) => Number(a) - Number(b))).toEqual([900, 1000, 2500]);
  });

  it("groups and aggregates with ranking", () => {
    const r = executeQuery(
      { resource: "bills", filters: { "bills.status": { ne: "void" } }, groupBy: "bills.clientId", aggregate: [{ field: "bills.total", fn: "sum" }] },
      bills,
    );
    expect(r.ok).toBe(true);
    expect(r.groups![0]).toEqual({ key: "Client B", values: { "sum(total)": 2500 } });
    expect(r.groups).toHaveLength(3);
  });

  it("counts rows per group", () => {
    const r = executeQuery(
      { resource: "bills", groupBy: "bills.status", aggregate: [{ fn: "count" }] },
      bills,
    );
    const open = r.groups!.find((g) => g.key === "open");
    expect(open!.values.count).toBe(2);
  });

  it("sorts and limits with a truncation flag", () => {
    const r = executeQuery(
      { resource: "bills", select: ["bills.total"], sort: { by: "bills.total", dir: "desc" }, limit: 2 },
      bills,
    );
    expect(r.rows!.map((x) => x.total)).toEqual([2500, 1000]);
    expect(r.truncated).toBe(true);
    expect(r.totalMatching).toBe(4);
  });

  it("caps rows at MAX_ROWS and shape-caps big cells", () => {
    const many = Array.from({ length: 500 }, (_, i) => ({ _id: `b${i}`, total: i, lines: [{ key: `tv:${i}`, label: "x".repeat(500), amount: 1 }] }));
    const r = executeQuery({ resource: "bills", select: ["bills.total"] }, many);
    expect(r.rows!.length).toBeLessThanOrEqual(200);
    const shaped = executeQuery(
      { resource: "bills", select: ["bills.lines"], limit: 1 },
      many,
    );
    expect(String(shaped.rows![0].lines).length).toBeLessThanOrEqual(221);
  });

  it("returns errors instead of throwing on bad specs", () => {
    const r = executeQuery({ resource: "bills", filters: { "bills.hack": 1 } }, bills);
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/unknown field/);
  });
});

describe("summarizeQuery", () => {
  it("renders a one-line human summary", () => {
    const spec: QuerySpec = { resource: "payments", filters: { "payments.status": "approved", "payments.amount": { gte: 100 } } };
    const res = executeQuery(spec, [{ amount: 500, status: "approved" }]);
    const s = summarizeQuery(spec, res);
    expect(s).toContain("payments");
    expect(s).toContain("status = approved");
    expect(s).toContain("1 rows");
  });
});

describe("buildSystemPrompt", () => {
  it("embeds dictionary, metrics, joins and context", () => {
    const p = buildSystemPrompt({
      today: "2026-09-25",
      currency: "USD",
      tenantName: "North Grid",
      zones: ["Zone A"],
      vatEnabled: true,
      vatRatePercent: 10,
    });
    expect(p).toContain("North Grid");
    expect(p).toContain("2026-09-25");
    expect(p).toContain("integer cents");
    expect(p).toContain("Collection rate");
    expect(p).toContain("payments.billId → bills._id");
    expect(p).toContain("queryData");
    expect(p).toContain("calculate");
    expect(p).toContain("enabled at 10%");
    expect(p).toContain("Zone A");
  });

  it("handles no zones and VAT off", () => {
    const p = buildSystemPrompt({ today: "2026-09-25", currency: "LBP", tenantName: "T", zones: [], vatEnabled: false });
    expect(p).toContain("(none configured)");
    expect(p).toContain("disabled for this tenant");
    expect(p).toContain("LBP");
  });
});

describe("resources", () => {
  it("exposes the documented resources only", () => {
    expect(ANALYST_RESOURCES).toContain("bills");
    expect(ANALYST_RESOURCES).not.toContain("settings");
  });

  it("queries zone staff assignments (the collector playbook resource)", () => {
    // The ontology/playbooks tell the agent to check zoneStaffAssignments; it
    // used to be missing from the whitelist, wasting a tool round on every
    // collector question ("Unknown resource \"zoneStaffAssignments\"").
    expect(ANALYST_RESOURCES).toContain("zoneStaffAssignments");
    const rows = [
      { _id: "z1", zone: "Zone A", userId: "u1", kind: "collector" },
      { _id: "z2", zone: "Zone B", userId: "u2", kind: "collector" },
      { _id: "z3", zone: "Zone A", userId: "u3", kind: "field" },
    ];
    const lookups = { users: new Map([["u1", "Charbel"], ["u2", "Nadine"], ["u3", "Joe"]]) };
    expect(
      validateSpec({
        resource: "zoneStaffAssignments",
        filters: { "zoneStaffAssignments.kind": "collector" },
        select: ["zoneStaffAssignments.zone", "zoneStaffAssignments.userId"],
      }),
    ).toBeNull();
    const grouped = executeQuery(
      { resource: "zoneStaffAssignments", groupBy: "zoneStaffAssignments.kind", aggregate: [{ fn: "count" }] },
      rows,
      lookups,
    );
    expect(grouped.ok).toBe(true);
    expect(grouped.groups!.find((g) => g.key === "collector")!.values.count).toBe(2);
    expect(grouped.groups!.find((g) => g.key === "field")!.values.count).toBe(1);
    // userId resolves through the users lookup map for display.
    const listed = executeQuery(
      { resource: "zoneStaffAssignments", select: ["zoneStaffAssignments.userId"], limit: 1 },
      rows,
      lookups,
    );
    expect(listed.rows![0].userId).toBe("Charbel");
  });

  it("still rejects unknown fields on zoneStaffAssignments", () => {
    expect(validateSpec({ resource: "zoneStaffAssignments", select: ["zoneStaffAssignments.salary"] })).toMatch(
      /unknown field/,
    );
  });
});

describe("filterRows direct use", () => {
  it("filters without a spec object", () => {
    const out = filterRows(bills, "bills", { "bills.status": "open" });
    expect(out).toHaveLength(2);
  });
});
