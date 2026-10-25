/**
 * Query layer for the AI analyst's `queryData` tool.
 *
 * The agent never writes SQL. It emits a small declarative spec which is
 * validated here against a whitelist (resources, fields, operators) and then
 * executed in-memory over the tenant's rows. The executor lives in this pure
 * module so it can be unit-tested without Convex.
 *
 * Hard guarantees:
 *  - read-only: there is no API shape that can mutate anything,
 *  - tenant-scoped: the caller passes pre-scoped rows; ids never leak,
 *  - capped: row limit + group-key limit + stringified cell size.
 */

export const ANALYST_RESOURCES = [
  "clients",
  "cabinets",
  "tvCables",
  "switches",
  "readings",
  "bills",
  "payments",
  "expenses",
  "expenseCategories",
  "users",
  "tasks",
  "zoneStaffAssignments",
] as const;

export type AnalystResource = (typeof ANALYST_RESOURCES)[number];

type ClientStatus = "active" | "suspended" | "archived";
type CabinetKind = "tv" | "electricity";
type AssetStatus = ClientStatus;
type BillStatus = "open" | "partial" | "paid" | "void";
type PaymentStatus = "pending" | "approved" | "rejected";
type StaffRole = "platform_admin" | "tenant_admin" | "office_operator" | "field_operator" | "collector";
type TaskStatus = "todo" | "in_progress" | "done";

export const MAX_ROWS = 200;
export const MAX_GROUP_KEYS = 20;
const MAX_CELL_CHARS = 220;

/** Fields the agent may reference (per resource). "_" = internal id fields. */
export const RESOURCE_FIELDS: Record<AnalystResource, string[]> = {
  // The provider receives only fields explicitly selected through this
  // whitelist. Exclude direct identity/contact and precise-location fields;
  // account codes remain available for staff to resolve results in Volta.
  clients: ["code", "status", "waived", "createdAt"],
  cabinets: ["kind", "code", "zone", "status"],
  tvCables: ["cabinetId", "clientId", "code", "price", "status", "waived"],
  switches: ["cabinetId", "clientId", "code", "cableCode", "type", "billingMode", "price", "status", "waived"],
  readings: ["switchId", "clientId", "year", "month", "prevValue", "currValue", "kwh", "via", "createdAt"],
  bills: ["clientId", "year", "month", "number", "currency", "lines", "total", "kwh", "status", "dueDate", "createdAt"],
  payments: ["billId", "clientId", "amount", "currency", "method", "status", "collectedBy", "createdAt", "reviewedAt"],
  expenses: ["categoryId", "amount", "currency", "date", "status", "createdAt"],
  expenseCategories: ["_id", "name", "status"],
  users: ["role"],
  tasks: ["status", "priority", "assigneeId", "creatorId", "dueDate", "createdAt", "completedAt"],
  zoneStaffAssignments: ["zone", "userId", "kind"],
};

/** Labels for id-fields the UI/agent should see resolved (kept tiny on purpose). */
export const LOOKUP_FIELDS: Partial<Record<AnalystResource, Record<string, string>>> = {
  payments: { collectedBy: "users", clientId: "clients", billId: "bills" },
  bills: { clientId: "clients" },
  tvCables: { clientId: "clients", cabinetId: "cabinets" },
  switches: { clientId: "clients", cabinetId: "cabinets" },
  readings: { switchId: "switches", clientId: "clients" },
  clients: { userId: "users" },
  expenses: { categoryId: "expenseCategories" },
  tasks: { assigneeId: "users", creatorId: "users" },
  zoneStaffAssignments: { userId: "users" },
};

export interface QueryFilter {
  eq?: unknown;
  ne?: unknown;
  gt?: unknown;
  gte?: unknown;
  lt?: unknown;
  lte?: unknown;
  in?: unknown[];
}

export interface QuerySpec {
  resource: AnalystResource;
  filters?: Record<string, QueryFilter | unknown>;
  select?: string[];
  groupBy?: string;
  aggregate?: { field?: string; fn: "sum" | "count" | "avg" | "min" | "max" }[];
  sort?: { by: string; dir?: "asc" | "desc" };
  limit?: number;
}

export type AnalystQueryBudget = {
  reservePageSize(maxPageSize: number): number;
  recordPage(documents: number, bytes: number): void;
};

/** Bounds repeated queryData tool calls within one Analyst run. */
export function createAnalystQueryBudget(
  maxDocuments: number,
  maxBytes: number,
): AnalystQueryBudget {
  let documentsRead = 0;
  let bytesRead = 0;
  let exhausted = false;

  return {
    reservePageSize(maxPageSize) {
      if (exhausted) throw new Error("This analysis reached its total query read budget. Start a narrower analysis.");
      const remaining = maxDocuments - documentsRead;
      if (remaining <= 0) {
        exhausted = true;
        throw new Error("This analysis reached its total query read budget. Start a narrower analysis.");
      }
      // Read at most one extra row past the cap to detect an oversized query;
      // that row is counted and the whole query result is discarded.
      return Math.min(maxPageSize, remaining + 1);
    },
    recordPage(pageDocuments, pageBytes) {
      if (
        exhausted ||
        !Number.isSafeInteger(pageDocuments) || pageDocuments < 0 ||
        !Number.isSafeInteger(pageBytes) || pageBytes < 0
      ) {
        exhausted = true;
        throw new Error("This analysis reached its total query read budget. Start a narrower analysis.");
      }
      documentsRead += pageDocuments;
      bytesRead += pageBytes;
      if (
        !Number.isSafeInteger(documentsRead) ||
        !Number.isSafeInteger(bytesRead) ||
        documentsRead > maxDocuments ||
        bytesRead > maxBytes
      ) {
        exhausted = true;
        throw new Error("This analysis reached its total query read budget. Start a narrower analysis.");
      }
    },
  };
}

/** Indexed, tenant-constrained scope required before the Analyst may read rows. */
export type AnalystQueryScope =
  | { resource: "clients"; kind: "status"; value: ClientStatus }
  | { resource: "clients"; kind: "code"; value: string }
  | { resource: "cabinets"; kind: "code"; value: string }
  | { resource: "cabinets"; kind: "kind"; value: CabinetKind }
  | { resource: "tvCables"; kind: "code"; value: string }
  | { resource: "switches"; kind: "code"; value: string }
  | { resource: "switches"; kind: "status"; value: AssetStatus }
  | { resource: "readings"; kind: "period"; year: number; month: number }
  | { resource: "bills"; kind: "period"; year: number; month: number; status?: BillStatus }
  | { resource: "payments"; kind: "status"; value: PaymentStatus }
  | { resource: "expenses"; kind: "date"; value: string }
  | { resource: "expenseCategories"; kind: "name"; value: string }
  | { resource: "users"; kind: "role"; value: StaffRole }
  | { resource: "tasks"; kind: "status"; value: TaskStatus }
  | { resource: "zoneStaffAssignments"; kind: "zone"; value: string };

export type AnalystQueryScopeResult =
  | { ok: true; scope: AnalystQueryScope }
  | { ok: false; error: string };

export interface QueryRow {
  [k: string]: unknown;
}

export interface QueryResult {
  ok: boolean;
  error?: string;
  rows?: QueryRow[];
  groups?: { key: unknown; values: Record<string, number | string> }[];
  truncated?: boolean;
  totalMatching?: number;
}

export type ParsedQuerySpec =
  | { ok: true; spec: QuerySpec }
  | { ok: false; error: string };

// ── Validation ───────────────────────────────────────────────────────────────

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isAnalystResource(value: string): value is AnalystResource {
  return ANALYST_RESOURCES.some((resource) => resource === value);
}

function resourceOf(field: string): string | null {
  const dot = field.indexOf(".");
  if (dot === -1) return null;
  const res = field.slice(0, dot);
  return isAnalystResource(res) ? res : null;
}

function plainField(field: string): string {
  const dot = field.indexOf(".");
  return dot === -1 ? field : field.slice(dot + 1);
}

function parseShape(input: unknown): ParsedQuerySpec {
  if (!isRecord(input)) return { ok: false, error: "Query spec must be an object" };
  if (typeof input.resource !== "string" || !isAnalystResource(input.resource)) {
    return {
      ok: false,
      error: `Unknown resource "${String(input.resource)}". Allowed: ${ANALYST_RESOURCES.join(", ")}`,
    };
  }
  if (input.filters !== undefined && !isRecord(input.filters)) {
    return { ok: false, error: "filters must be an object" };
  }
  if (input.select !== undefined &&
    (!Array.isArray(input.select) || !input.select.every((field) => typeof field === "string"))) {
    return { ok: false, error: "select must be an array of field names" };
  }
  if (input.groupBy !== undefined && typeof input.groupBy !== "string") {
    return { ok: false, error: "groupBy must be a field name" };
  }
  if (input.aggregate !== undefined && !Array.isArray(input.aggregate)) {
    return { ok: false, error: "aggregate must be an array" };
  }
  const aggregate: NonNullable<QuerySpec["aggregate"]> = [];
  for (const item of input.aggregate ?? []) {
    if (!isRecord(item) ||
      (item.fn !== "sum" && item.fn !== "count" && item.fn !== "avg" && item.fn !== "min" && item.fn !== "max") ||
      (item.field !== undefined && typeof item.field !== "string")) {
      return { ok: false, error: "aggregate entries require a supported fn and optional field" };
    }
    aggregate.push({ fn: item.fn, ...(typeof item.field === "string" ? { field: item.field } : {}) });
  }
  if (input.sort !== undefined &&
    (!isRecord(input.sort) || typeof input.sort.by !== "string" ||
      (input.sort.dir !== undefined && input.sort.dir !== "asc" && input.sort.dir !== "desc"))) {
    return { ok: false, error: "sort requires a field and optional asc/desc direction" };
  }
  if (input.limit !== undefined && typeof input.limit !== "number") {
    return { ok: false, error: "limit must be a number" };
  }

  const select: string[] | undefined = Array.isArray(input.select)
    ? input.select.filter((field): field is string => typeof field === "string")
    : undefined;
  const sort = isRecord(input.sort) && typeof input.sort.by === "string"
    ? {
        by: input.sort.by,
        ...(input.sort.dir === "asc" ? { dir: "asc" as const } :
          input.sort.dir === "desc" ? { dir: "desc" as const } : {}),
      }
    : undefined;
  const spec: QuerySpec = {
    resource: input.resource,
    ...(isRecord(input.filters) ? { filters: input.filters } : {}),
    ...(select ? { select } : {}),
    ...(typeof input.groupBy === "string" ? { groupBy: input.groupBy } : {}),
    ...(aggregate.length ? { aggregate } : input.aggregate !== undefined ? { aggregate } : {}),
    ...(sort ? { sort } : {}),
    ...(typeof input.limit === "number" ? { limit: input.limit } : {}),
  };
  return { ok: true, spec };
}

function validateParsedSpec(spec: QuerySpec): string | null {
  if (!isAnalystResource(spec.resource)) {
    return `Unknown resource "${String(spec.resource)}". Allowed: ${ANALYST_RESOURCES.join(", ")}`;
  }
  const fields = RESOURCE_FIELDS[spec.resource];
  const checkField = (raw: string, usage: string): string | null => {
    if (typeof raw !== "string" || raw.length === 0) return `${usage}: empty field`;
    const res = resourceOf(raw);
    if (res === null) return `${usage}: "${raw}" must be prefixed like "${spec.resource}.field"`;
    if (res !== spec.resource) return `${usage}: "${raw}" references ${res}, not ${spec.resource}`;
    if (!fields.includes(plainField(raw))) {
      return `${usage}: unknown field "${raw}" for ${spec.resource}`;
    }
    return null;
  };

  if (spec.filters) {
    for (const [k, v] of Object.entries(spec.filters)) {
      const err = checkField(k, "filters");
      if (err) return err;
      if (v && typeof v === "object" && !Array.isArray(v)) {
        const ops = Object.keys(v);
        const allowed = ["eq", "ne", "gt", "gte", "lt", "lte", "in"];
        if (ops.some((o) => !allowed.includes(o))) {
          return `filters.${k}: allowed operators are ${allowed.join(", ")}`;
        }
      }
    }
  }
  if (spec.select) {
    if (!Array.isArray(spec.select) || spec.select.length === 0 || spec.select.length > 12) {
      return "select: 1..12 fields";
    }
    for (const f of spec.select) {
      const err = checkField(f, "select");
      if (err) return err;
    }
  }
  if (spec.groupBy !== undefined) {
    const err = checkField(spec.groupBy, "groupBy");
    if (err) return err;
  }
  if (spec.aggregate) {
    if (!Array.isArray(spec.aggregate) || spec.aggregate.length === 0 || spec.aggregate.length > 4) {
      return "aggregate: 1..4 functions";
    }
    for (const agg of spec.aggregate) {
      if (!["sum", "count", "avg", "min", "max"].includes(agg.fn)) {
        return `aggregate: unknown fn "${agg.fn}"`;
      }
      if (agg.fn !== "count") {
        if (typeof agg.field !== "string") return "aggregate: field is required for sum/avg/min/max";
        const err = checkField(agg.field, "aggregate");
        if (err) return err;
      }
    }
  }
  if (spec.groupBy && !spec.aggregate) {
    return "groupBy requires aggregate";
  }
  if (spec.sort) {
    const err = checkField(spec.sort.by, "sort");
    if (err) return err;
  }
  if (spec.limit !== undefined && (!Number.isInteger(spec.limit) || spec.limit < 1 || spec.limit > MAX_ROWS)) {
    return `limit: integer 1..${MAX_ROWS}`;
  }
  return null;
}

export function validateSpec(input: unknown): string | null {
  const parsed = parseShape(input);
  return parsed.ok ? validateParsedSpec(parsed.spec) : parsed.error;
}

export function parseQuerySpec(input: unknown): ParsedQuerySpec {
  const parsed = parseShape(input);
  if (!parsed.ok) return parsed;
  const error = validateParsedSpec(parsed.spec);
  return error ? { ok: false, error } : parsed;
}

function exactFilter(spec: QuerySpec, field: string): unknown {
  const raw = spec.filters?.[`${spec.resource}.${field}`];
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    return "eq" in raw ? Reflect.get(raw, "eq") : undefined;
  }
  return raw;
}

function stringExact(spec: QuerySpec, field: string): string | undefined {
  const value = exactFilter(spec, field);
  return typeof value === "string" && value.trim() ? value : undefined;
}

function integerExact(spec: QuerySpec, field: string): number | undefined {
  const value = exactFilter(spec, field);
  return typeof value === "number" && Number.isSafeInteger(value) ? value : undefined;
}

function oneOf<T extends string>(value: string | undefined, values: readonly T[]): T | undefined {
  return values.find((candidate) => candidate === value);
}

/**
 * Select a real compound-index range for queryData. The bounded result limit
 * is not considered a scope: without one of these indexed constraints a small
 * response could still require scanning an entire tenant table.
 */
export function planAnalystQueryScope(spec: QuerySpec): AnalystQueryScopeResult {
  switch (spec.resource) {
    case "clients": {
      const code = stringExact(spec, "code");
      if (code) return { ok: true, scope: { resource: "clients", kind: "code", value: code } };
      const status = oneOf(stringExact(spec, "status"), ["active", "suspended", "archived"]);
      if (status) return { ok: true, scope: { resource: "clients", kind: "status", value: status } };
      break;
    }
    case "cabinets": {
      const kindValue = oneOf(stringExact(spec, "kind"), ["tv", "electricity"]);
      if (kindValue) return { ok: true, scope: { resource: "cabinets", kind: "kind", value: kindValue } };
      const code = stringExact(spec, "code");
      if (code) return { ok: true, scope: { resource: "cabinets", kind: "code", value: code } };
      break;
    }
    case "tvCables":
    case "switches": {
      const code = stringExact(spec, "code");
      if (code) return { ok: true, scope: { resource: spec.resource, kind: "code", value: code } };
      const status = oneOf(stringExact(spec, "status"), ["active", "suspended", "archived"]);
      if (spec.resource === "switches" && status) {
        return { ok: true, scope: { resource: "switches", kind: "status", value: status } };
      }
      break;
    }
    case "readings": {
      const year = integerExact(spec, "year");
      const month = integerExact(spec, "month");
      if (year !== undefined && year >= 1 && year <= 9999 && month !== undefined && month >= 1 && month <= 12) {
        return { ok: true, scope: { resource: "readings", kind: "period", year, month } };
      }
      break;
    }
    case "bills": {
      const year = integerExact(spec, "year");
      const month = integerExact(spec, "month");
      if (year !== undefined && year >= 1 && year <= 9999 && month !== undefined && month >= 1 && month <= 12) {
        const status = oneOf(stringExact(spec, "status"), ["open", "partial", "paid", "void"]);
        return { ok: true, scope: { resource: "bills", kind: "period", year, month, ...(status ? { status } : {}) } };
      }
      break;
    }
    case "payments": {
      const status = oneOf(stringExact(spec, "status"), ["pending", "approved", "rejected"]);
      if (status) return { ok: true, scope: { resource: "payments", kind: "status", value: status } };
      break;
    }
    case "expenses": {
      const date = stringExact(spec, "date");
      if (date) return { ok: true, scope: { resource: "expenses", kind: "date", value: date } };
      break;
    }
    case "expenseCategories": {
      const name = stringExact(spec, "name");
      if (name) return { ok: true, scope: { resource: "expenseCategories", kind: "name", value: name } };
      break;
    }
    case "users": {
      const role = oneOf(stringExact(spec, "role"), ["platform_admin", "tenant_admin", "office_operator", "field_operator", "collector"]);
      if (role) return { ok: true, scope: { resource: "users", kind: "role", value: role } };
      break;
    }
    case "tasks": {
      const status = oneOf(stringExact(spec, "status"), ["todo", "in_progress", "done"]);
      if (status) return { ok: true, scope: { resource: "tasks", kind: "status", value: status } };
      break;
    }
    case "zoneStaffAssignments": {
      const zone = stringExact(spec, "zone");
      if (zone) return { ok: true, scope: { resource: "zoneStaffAssignments", kind: "zone", value: zone } };
      break;
    }
  }
  return {
    ok: false,
    error: `queryData needs an exact indexed scope for ${spec.resource}; add a supported exact filter (for example ${exampleScope(spec.resource)}). Broad tenant scans are not run.`,
  };
}

function exampleScope(resource: AnalystResource): string {
  switch (resource) {
    case "clients": return '"clients.status" or "clients.code"';
    case "cabinets": return '"cabinets.code"';
    case "tvCables": return '"tvCables.code"';
    case "switches": return '"switches.code" or "switches.status"';
    case "readings": return '"readings.year" and "readings.month"';
    case "bills": return '"bills.year" and "bills.month"';
    case "payments": return '"payments.status"';
    case "expenses": return '"expenses.date"';
    case "expenseCategories": return '"expenseCategories.name"';
    case "users": return '"users.role" (non-customer roles)';
    case "tasks": return '"tasks.status"';
    case "zoneStaffAssignments": return '"zoneStaffAssignments.zone"';
  }
}

// ── Filter matching ──────────────────────────────────────────────────────────

function cmp(a: unknown, b: unknown): number | null {
  if (typeof a === "number" && typeof b === "number") return a - b;
  if (typeof a === "string" && typeof b === "string") return a < b ? -1 : a > b ? 1 : 0;
  if (typeof a === "boolean" && typeof b === "boolean") return a === b ? 0 : a ? 1 : -1;
  return null; // incomparable types never match range filters
}

function matchesFilter(value: unknown, filter: QueryFilter | unknown): boolean {
  if (filter && typeof filter === "object" && !Array.isArray(filter)) {
    const f = filter as QueryFilter;
    if (f.eq !== undefined && value !== f.eq) return false;
    if (f.ne !== undefined && value === f.ne) return false;
    if (f.in !== undefined) {
      const list = Array.isArray(f.in) ? f.in : [];
      if (!list.some((x) => x === value)) return false;
    }
    if (f.gt !== undefined || f.gte !== undefined || f.lt !== undefined || f.lte !== undefined) {
      if (f.gt !== undefined) {
        const c = cmp(value, f.gt);
        if (c === null || c <= 0) return false;
      }
      if (f.gte !== undefined) {
        const c = cmp(value, f.gte);
        if (c === null || c < 0) return false;
      }
      if (f.lt !== undefined) {
        const c = cmp(value, f.lt);
        if (c === null || c >= 0) return false;
      }
      if (f.lte !== undefined) {
        const c = cmp(value, f.lte);
        if (c === null || c > 0) return false;
      }
    }
    return true;
  }
  return value === filter;
}

export function filterRows<T extends Record<string, unknown>>(
  rows: T[],
  resource: AnalystResource,
  filters?: QuerySpec["filters"],
): T[] {
  if (!filters) return rows;
  return rows.filter((row) =>
    Object.entries(filters).every(([rawField, filter]) => {
      const field = plainField(rawField);
      return matchesFilter(row[field], filter);
    }),
  );
}

// ── Cell shaping (id resolution + caps) ──────────────────────────────────────

export interface LookupMaps {
  [resource: string]: Map<string, string>;
}

function shapeCell(value: unknown, lookups: LookupMaps): unknown {
  if (value === null || value === undefined) return null;
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (typeof value === "string") {
    // id-looking strings get resolved through the lookup maps (name/label),
    // capped so raw dumps stay small.
    for (const map of Object.values(lookups)) {
      const label = map.get(value);
      if (label !== undefined) return label;
    }
    return value.length > MAX_CELL_CHARS ? value.slice(0, MAX_CELL_CHARS) + "…" : value;
  }
  if (Array.isArray(value)) {
    return value
      .map((v) => (typeof v === "object" ? JSON.stringify(v) : String(v)))
      .join(" | ")
      .slice(0, MAX_CELL_CHARS);
  }
  if (typeof value === "object") {
    return JSON.stringify(value).slice(0, MAX_CELL_CHARS);
  }
  return String(value);
}

// ── Aggregation ──────────────────────────────────────────────────────────────

function aggregateValue(rows: Record<string, unknown>[], agg: { field?: string; fn: string }): number | string {
  if (agg.fn === "count") return rows.length;
  const nums = rows
    .map((r) => r[plainField(agg.field!)])
    .filter((v): v is number => typeof v === "number");
  switch (agg.fn) {
    case "sum":
      return nums.reduce((a, b) => a + b, 0);
    case "avg":
      return nums.length ? Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 100) / 100 : 0;
    case "min":
      return nums.length ? Math.min(...nums) : 0;
    case "max":
      return nums.length ? Math.max(...nums) : 0;
    default:
      return 0;
  }
}

// ── Executor ─────────────────────────────────────────────────────────────────

export function executeQuery(
  input: unknown,
  allRows: Record<string, unknown>[],
  lookups: LookupMaps = {},
): QueryResult {
  const parsed = parseQuerySpec(input);
  if (!parsed.ok) return { ok: false, error: parsed.error };
  const spec = parsed.spec;

  const filtered = filterRows(allRows, spec.resource, spec.filters);
  const totalMatching = filtered.length;
  const limit = Math.min(spec.limit ?? 50, MAX_ROWS);

  // Grouped aggregate path
  if (spec.groupBy && spec.aggregate) {
    const keyField = plainField(spec.groupBy);
    const buckets = new Map<unknown, Record<string, unknown>[]>();
    for (const row of filtered) {
      const key = row[keyField] ?? null;
      const list = buckets.get(key) ?? [];
      list.push(row);
      buckets.set(key, list);
    }
    const groupKeys = [...buckets.keys()];
    const truncated = groupKeys.length > MAX_GROUP_KEYS;
    const keys = groupKeys.slice(0, MAX_GROUP_KEYS);
    const groups = keys.map((key) => {
      const values: Record<string, number | string> = {};
      for (const agg of spec.aggregate!) {
        const label = agg.fn === "count" ? "count" : `${agg.fn}(${plainField(agg.field!)})`;
        values[label] = aggregateValue(buckets.get(key)!, agg);
      }
      return { key: shapeCell(key, lookups), values };
    });
    // default: biggest aggregate first for quick ranking
    const firstAgg = Object.keys(groups[0]?.values ?? {})[0];
    if (firstAgg) {
      groups.sort((a, b) => Number(b.values[firstAgg]) - Number(a.values[firstAgg]));
    }
    return { ok: true, groups, totalMatching, truncated };
  }

  // Plain rows path
  const select = spec.select ?? RESOURCE_FIELDS[spec.resource].slice(0, 6);
  const sorted = spec.sort
    ? [...filtered].sort((a, b) => {
        const av = a[plainField(spec.sort!.by)];
        const bv = b[plainField(spec.sort!.by)];
        const c = cmp(av, bv) ?? 0;
        return spec.sort!.dir === "desc" ? -c : c;
      })
    : filtered;
  const truncated = sorted.length > limit;
  const rows = sorted.slice(0, limit).map((row) => {
    const out: QueryRow = {};
    for (const f of select) {
      out[plainField(f)] = shapeCell(row[plainField(f)], lookups);
    }
    return out;
  });
  return { ok: true, rows, totalMatching, truncated };
}

/** One-line summary of a result for the tool-call log / history UI. */
export function summarizeQuery(spec: QuerySpec, result: QueryResult): string {
  const parts: string[] = [spec.resource];
  if (spec.filters) {
    const rendered = Object.entries(spec.filters).map(([k, v]) => {
      const f = k.split(".").pop();
      if (v && typeof v === "object" && !Array.isArray(v)) {
        const ops = Object.entries(v as QueryFilter)
          .map(([op, val]) => `${op} ${typeof val === "string" ? val : JSON.stringify(val)}`)
          .join(", ");
        return `${f} ${ops}`;
      }
      return `${f} = ${typeof v === "string" ? v : JSON.stringify(v)}`;
    });
    parts.push(rendered.join(", "));
  }
  if (spec.groupBy) parts.push(`by ${spec.groupBy.split(".").pop()}`);
  const n = result.groups ? result.groups.length : result.rows?.length ?? 0;
  const scope = result.groups ? "groups" : "rows";
  const total = result.totalMatching !== undefined ? ` (of ${result.totalMatching})` : "";
  return `${parts.join(" · ")} → ${n} ${scope}${total}`;
}
