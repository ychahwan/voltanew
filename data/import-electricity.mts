/**
 * Electricity-cabinet importer — XLSX → Convex-importable JSONL.
 *
 * Source format: data/eleccabinets.xlsx (first sheet, header `zone,name,code`).
 * Output:        data/electricity-import.jsonl — one cabinet per line, matching
 *                the app's `cabinets` table schema exactly:
 *                  { tenantId, kind: "electricity", name, code, location: "", zone, status: "operational" }
 *
 * Usage:
 *   node data/import-electricity.mts [xlsxPath] <tenantId>
 *
 * This script is the only validation gate: `npx convex import` writes raw table
 * rows and does NOT run app business logic, so every rule the app would have
 * enforced is enforced here:
 *   - every row must have a non-empty zone and code
 *   - codes are trimmed + uppercased and must be unique inside the file
 *   - empty names fall back to the cabinet code
 *   - location stays empty (per decision)
 *
 * After generation, import with (loads prod deployment + deploy key from .env.render):
 *   set -a; source .env.render; set +a
 *   npx convex import --append --table cabinets data/electricity-import.jsonl
 */
import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";

const require2 = createRequire(import.meta.url);
// SheetJS is an existing project dependency; loads via CommonJS interop.
const XLSX = require2("xlsx") as {
  readFile(path: string): { SheetNames: string[]; Sheets: Record<string, unknown> };
  utils: { sheet_to_json(sheet: unknown, opts: { header: 1; raw: false }): string[][] };
};

const xlsxPath = process.argv[2] ?? "data/eleccabinets.xlsx";
const tenantId = process.argv[3] ?? process.argv[2];

function fail(message: string): never {
  console.error(`✗ ${message}`);
  process.exit(1);
}

if (!tenantId) fail("Usage: node data/import-electricity.mts [xlsxPath] <tenantId>");
if (!/^[0-9a-z]{32}$/.test(tenantId)) {
  fail(`"${tenantId}" does not look like a Convex tenant id (32 lowercase alphanumerics).`);
}

// ── Parse first sheet ─────────────────────────────────────────────────────
let book: { SheetNames: string[]; Sheets: Record<string, unknown> };
try {
  book = XLSX.readFile(xlsxPath);
} catch {
  fail(`Cannot read ${xlsxPath}`);
}
const sheetName = book.SheetNames[0];
if (!sheetName) fail("Workbook has no sheets");
const grid = XLSX.utils.sheet_to_json(book.Sheets[sheetName], { header: 1, raw: false });
if (grid.length === 0) fail("First sheet is empty");

const header = (grid[0] ?? []).map((h) => (h ?? "").toString().trim());
if (header[0] !== "zone" || header[1] !== "name" || header[2] !== "code") {
  fail(`Unexpected header "${header.slice(0, 3).join(",")}" — expected "zone,name,code"`);
}

type Row = { zone: string; name: string; code: string };
const rows: Row[] = [];
const zoneCounts = new Map<string, number>();
const badRows: string[] = [];

for (let i = 1; i < grid.length; i++) {
  const line = grid[i] ?? [];
  const zone = (line[0] ?? "").toString().trim();
  const name = (line[1] ?? "").toString().trim();
  const code = (line[2] ?? "").toString().trim().toUpperCase();

  if (!zone || !code) {
    badRows.push(`sheet row ${i + 1} → zone:"${zone}" code:"${code}"`);
    continue;
  }
  zoneCounts.set(zone, (zoneCounts.get(zone) ?? 0) + 1);
  // Empty display name falls back to the code rather than inserting a blank name.
  rows.push({ zone, name: name || code, code });
}

if (badRows.length > 0) {
  fail(`Row(s) missing zone or code — fix the sheet, nothing was written:\n${badRows.join("\n")}`);
}

// ── Duplicate codes (the app enforces by_tenant_code uniqueness) ───────────
const seen = new Map<string, number>();
for (const row of rows) seen.set(row.code, (seen.get(row.code) ?? 0) + 1);
const dupes = [...seen.entries()].filter(([, n]) => n > 1).map(([code, n]) => `${code} ×${n}`);
if (dupes.length > 0) {
  fail(`Duplicate cabinet code(s) in the sheet — nothing was written:\n${dupes.join("\n")}`);
}

// ── Emit JSONL ─────────────────────────────────────────────────────────────
const outPath = "data/electricity-import.jsonl";
const jsonl =
  rows
    .map((row) =>
      JSON.stringify({
        tenantId,
        kind: "electricity",
        name: row.name,
        code: row.code,
        location: "",
        zone: row.zone,
        status: "operational",
      }),
    )
    .join("\n") + "\n";
writeFileSync(outPath, jsonl, "utf8");

console.log(`✓ ${rows.length} electricity cabinets written to ${outPath}`);
console.log(`  tenant:  ${tenantId}`);
console.log(`  zones:   ${[...zoneCounts.entries()].map(([z, n]) => `${z} (${n})`).join(", ")}`);
const fallbacks = rows.filter((row) => row.name === row.code).length;
if (fallbacks > 0) console.log(`  note:    ${fallbacks} row(s) had an empty name; the code was used as name`);
console.log("\nNext steps (prod):");
console.log("  # 1. Cross-check the sheet's zones against the tenant's configured zones:");
console.log("  set -a; source .env.render; set +a");
console.log('  npx convex run --inline-query \'return (await ctx.db.query("settings").first())?.zones\'');
console.log("  # 2. Import (append; rerunning would insert duplicates!):");
console.log("  npx convex import --append --table cabinets data/electricity-import.jsonl");
console.log("  # 3. Verify:");
console.log('  npx convex run --inline-query \'return (await ctx.db.query("cabinets").collect()).filter((c) => c.kind === "electricity").length\'');
