/**
 * TV-cabinet importer — CSV → Convex-importable JSONL.
 *
 * Source format: data/tvcabinets.csv (UTF-8 with BOM, CRLF, header `zone,name,code`).
 * Output:        data/cabinets-import.jsonl — one cabinet per line, matching the
 *                app's `cabinets` table schema exactly:
 *                  { tenantId, kind: "tv", name, code, location: "", zone, status: "operational" }
 *
 * Usage:
 *   node data/import-cabinets.mts [csvPath] <tenantId>
 *
 * This script is the only validation gate: `npx convex import` writes raw table
 * rows and does NOT run app business logic, so every rule the app would have
 * enforced is enforced here:
 *   - every row must have a non-empty zone and code
 *   - codes are trimmed + uppercased and must be unique inside the file
 *   - empty names fall back to the cabinet code (the CLI import cannot infer one)
 *   - location stays empty (per decision)
 *
 * After generation, import with (loads prod deployment + deploy key from .env.render):
 *   set -a; source .env.render; set +a
 *   npx convex import --append --table cabinets data/cabinets-import.jsonl
 */
import { readFileSync, writeFileSync } from "node:fs";

type Row = { zone: string; name: string; code: string };

const csvPath = process.argv[2] ?? "data/tvcabinets.csv";
const tenantId = process.argv[3] ?? process.argv[2];

function fail(message: string): never {
  console.error(`✗ ${message}`);
  process.exit(1);
}

if (!tenantId) fail("Usage: node data/import-cabinets.mts [csvPath] <tenantId>");
if (!/^[0-9a-z]{32}$/.test(tenantId)) {
  fail(`"${tenantId}" does not look like a Convex tenant id (32 lowercase alphanumerics).`);
}

// ── Parse ──────────────────────────────────────────────────────────────────
let csv: string;
try {
  csv = readFileSync(csvPath, "utf8");
} catch {
  fail(`Cannot read ${csvPath}`);
}
// Strip BOM; treat \r\n and \n alike.
csv = csv.replace(/^\uFEFF/, "");

const lines = csv.split(/\r?\n/).filter((line) => line.trim() !== "");
if (lines.length === 0) fail("File is empty");
const header = lines[0].replace(/\r$/, "").split(",").map((h) => h.trim());
if (header[0] !== "zone" || header[1] !== "name" || header[2] !== "code") {
  fail(`Unexpected header "${header.join(",")}" — expected "zone,name,code"`);
}

const rows: Row[] = [];
const zoneCounts = new Map<string, number>();
const badRows: string[] = [];

for (let i = 1; i < lines.length; i++) {
  const line = lines[i];
  const [zoneRaw, nameRaw, codeRaw] = line.replace(/\r$/, "").split(",");
  const zone = (zoneRaw ?? "").trim();
  const name = (nameRaw ?? "").trim();
  const code = (codeRaw ?? "").trim().toUpperCase();

  if (!zone || !code) {
    badRows.push(`line ${i + 1} → zone:"${zone}" code:"${code}"`);
    continue;
  }
  zoneCounts.set(zone, (zoneCounts.get(zone) ?? 0) + 1);
  // Empty display name falls back to the code rather than inserting a blank name.
  rows.push({ zone, name: name || code, code });
}

if (badRows.length > 0) {
  fail(`Row(s) missing zone or code — fix the CSV, nothing was written:\n${badRows.join("\n")}`);
}

// ── Duplicate codes (the app enforces by_tenant_code uniqueness) ───────────
const seen = new Map<string, number>();
for (const row of rows) seen.set(row.code, (seen.get(row.code) ?? 0) + 1);
const dupes = [...seen.entries()].filter(([, n]) => n > 1).map(([code, n]) => `${code} ×${n}`);
if (dupes.length > 0) {
  fail(`Duplicate cabinet code(s) in the CSV — nothing was written:\n${dupes.join("\n")}`);
}

// ── Emit JSONL ─────────────────────────────────────────────────────────────
const outPath = "data/cabinets-import.jsonl";
const jsonl =
  rows
    .map((row) =>
      JSON.stringify({
        tenantId,
        kind: "tv",
        name: row.name,
        code: row.code,
        location: "",
        zone: row.zone,
        status: "operational",
      }),
    )
    .join("\n") + "\n";
writeFileSync(outPath, jsonl, "utf8");

console.log(`✓ ${rows.length} TV cabinets written to ${outPath}`);
console.log(`  tenant:  ${tenantId}`);
console.log(`  zones:   ${[...zoneCounts.entries()].map(([z, n]) => `${z} (${n})`).join(", ")}`);
const fallbacks = rows.filter((row) => row.name === row.code).length;
if (fallbacks > 0) console.log(`  note:    ${fallbacks} row(s) had an empty name; the code was used as name`);
console.log("\nNext steps (prod):");
console.log("  # 1. Sanity-check the tenant + configured zones before importing:");
console.log("  set -a; source .env.render; set +a");
console.log('  npx convex run --inline-query \'return (await ctx.db.query("settings").first())?.zones\'');
console.log("  # 2. Import (append; rerunning would insert duplicates!):");
console.log("  npx convex import --append --table cabinets data/cabinets-import.jsonl");
console.log("  # 3. Verify:");
console.log('  npx convex run --inline-query \'return (await ctx.db.query("cabinets").collect()).filter((c) => c.kind === "tv").length\'');
