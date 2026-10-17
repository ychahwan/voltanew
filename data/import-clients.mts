/**
 * Clients importer — CSV → Convex-importable JSONL.
 *
 * Source format: data/clients.csv (UTF-8 with BOM, header `clientName,clientType,phone,etage`).
 * Output:        data/clients-import.jsonl — one client per line, matching the app's
 *                `clients` table schema exactly:
 *                  { tenantId, name, family, address, code, phone?, status: "active",
 *                    waived, balanceDue: 0, createdAt }
 *
 * Cleanup rules (per decision):
 *   - clientName: strip ampere/technical suffixes ("A", "20 A", "A 10amp", "A60A",
 *     "20 M", "*", "(1)", "rec:", trailing decorations) and keep only the people name.
 *   - clientType === "waive" → waived: true (bills are fully exempt).
 *   - clientType === "waves" → row is DROPPED entirely (not inserted).
 *   - address: only the etage column (raw value, e.g. "2", "ارض", "سطح").
 *   - Arabic names in the file are "last first" (family comes first), so the
 *     importer splits them into: name = first name, family = last name.
 *   - phone: trimmed; empty stays empty (omitted from the row).
 *
 * Usage:
 *   node data/import-clients.mts [csvPath] <tenantId>
 *
 * This script is the only validation gate: `npx convex import` writes raw table
 * rows and does NOT run app business logic, so every rule the app would have
 * enforced is enforced here.
 *
 * After generation, import with (loads prod deployment + deploy key from .env.render):
 *   set -a; source .env.render; set +a
 *   npx convex import --append --table clients data/clients-import.jsonl
 */
import { readFileSync, writeFileSync } from "node:fs";

const csvPath = process.argv[2] ?? "data/clients.csv";
const tenantId = process.argv[3] ?? process.argv[2];

function fail(message: string): never {
  console.error(`✗ ${message}`);
  process.exit(1);
}

if (!tenantId) fail("Usage: node data/import-clients.mts [csvPath] <tenantId>");
if (!/^[0-9a-z]{32}$/.test(tenantId)) {
  fail(`"${tenantId}" does not look like a Convex tenant id (32 lowercase alphanumerics).`);
}

// ── Text cleanup ─────────────────────────────────────────────────────────────

/** Normalize whitespace: collapse runs + trim. */
function collapseSpace(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}

const ARABIC = /[\u0600-\u06FF]/;
const CAPS_TOKEN = /^[A-Z0-9&.\-]{1,4}$/;
const NUM_TOKEN = /^\d{1,3}%?$/;

/** Drop tokens already removed */
function dropDecorationTokens(name: string): string {
  const tokens = name.split(" ").filter(Boolean);
  const dropped = new Set<number>();
  for (let i = 0; i < tokens.length; i++) {
    if (NUM_TOKEN.test(tokens[i])) dropped.add(i);
  }
  const prevKept = (i: number): number => {
    for (let j = i - 1; j >= 0; j--) if (!dropped.has(j)) return j;
    return -1;
  };
  const nextKept = (i: number): number => {
    for (let j = i + 1; j < tokens.length; j++) if (!dropped.has(j)) return j;
    return -1;
  };
  // All-caps latin tokens next to Arabic words (or trailing/leading a dropped
  // decoration chain) are plan/billing decorations: "20 BC", "BB M", "ASC".
  // Iterate to a fixpoint so chains ("ASC CD5 2 مهران") resolve as neighbors drop.
  let changed = true;
  while (changed) {
    changed = false;
    for (let i = 0; i < tokens.length; i++) {
      if (dropped.has(i) || !CAPS_TOKEN.test(tokens[i])) continue;
      const prev = prevKept(i);
      const next = nextKept(i);
      const nearArabic =
        (prev >= 0 && ARABIC.test(tokens[prev])) ||
        (next >= 0 && ARABIC.test(tokens[next]));
      const danglingAfterDroppedChain =
        (prev === -1 && tokens.slice(0, i).some((_, j) => dropped.has(j))) ||
        (next === -1 && tokens.slice(i + 1).some((_, j) => dropped.has(i + 1 + j)));
      if (nearArabic || danglingAfterDroppedChain) {
        dropped.add(i);
        changed = true;
      }
    }
  }
  return collapseSpace(tokens.filter((_, i) => !dropped.has(i)).join(" "));
}

/**
 * Strip the ampere/plan decoration from a client name and keep only the
 * people part. Handles forms like:
 *   "ابرليان رافي   A", "اسطفان تريز * 20 A", "عبدو جوزيف  20 A",
 *   "بالاكيان مريم  20 A 10amp", "طحان جوزيف  20  A  60A", "عون منصور(1)  A5amp",
 *   "جبران زياد  M", "صالون الياس حداد 20 M", "طانيوس برناديت *  A يفك دش",
 *   "حواط ناجي        rec:", "كوكو بوسنويان rec", "جوزف كيراغوسيان *",
 *   "ميرفت سمعان Kh"
 */
function cleanName(raw: string): string {
  let name = collapseSpace(raw);
  // Remove explicit noise tokens first (case-insensitive for latin bits).
  name = name.replace(/\brec\b\s*:?\s*/gi, " ");
  name = name.replace(/[*()]/g, " ");
  name = name.replace(/\bkh\b/gi, " ");
  // Ampere / plan suffixes: numbers 1-3 digits followed by A/AMP/AMPS/A60A style,
  // in any order/spacing: "20 A", "A 10amp", "A60A", "A5amp", "60A", "20 M", "20 D".
  name = name.replace(/\b\d{1,3}\s*(?:amps?|amp|a|m|d)\b/gi, " ");
  name = name.replace(/\b(?:amps?|amp|a|m|d)\s*\d{1,3}\b/gi, " ");
  // Remaining dangling A/M/D letters attached or standalone ("A5amp" leftovers,
  // trailing " A", " M", " 5amp").
  name = name.replace(/\b(?:amps?|amp|a|m|d)\b/gi, " ");
  // For شركة… rows the pass above could eat real Latin parts (UFS) — company
  // names keep just the global number/letter rules.
  if (!name.startsWith("شركة")) name = dropDecorationTokens(name);
  return collapseSpace(name);
}

/**
 * Company/business names (شركة …) have no person to split into first/last:
 * keep the whole cleaned string as `name` with no family.
 */
function isCompanyName(cleaned: string): boolean {
  return cleaned.startsWith("شركة ") || /^[\u0100-\u02FF\u1E00-\u1EFFA-Za-z0-9&'`.\- ]+$/.test(cleaned);
}

/** Split an Arabic client name into (first, family) — the file writes family first. */
function splitName(cleaned: string): { first: string; family: string } {
  const parts = collapseSpace(cleaned).split(" ").filter(Boolean);
  if (parts.length === 0) return { first: "", family: "" };
  if (parts.length === 1) return { first: parts[0], family: "" };
  const family = parts[0]; // last name written first in this sheet
  const first = parts.slice(1).join(" ");
  return { first, family };
}

// ── Parse ────────────────────────────────────────────────────────────────────
let csv: string;
try {
  csv = readFileSync(csvPath, "utf8");
} catch {
  fail(`Cannot read ${csvPath}`);
}
csv = csv.replace(/^\uFEFF/, "");

const lines = csv.split(/\r?\n/).filter((line) => line.trim() !== "");
if (lines.length === 0) fail("File is empty");
const header = lines[0].replace(/\r$/, "").split(",").map((h) => h.trim());
if (header[0] !== "clientName" || header[1] !== "clientType" || header[2] !== "phone" || header[3] !== "etage") {
  fail(`Unexpected header "${lines[0].replace(/\r$/, "")}" — expected "clientName,clientType,phone,etage"`);
}

type Row = {
  name: string; // first name
  family: string; // last name (was written first in the source)
  address: string; // raw etage value
  phone?: string;
  waived: boolean;
};

const rows: Row[] = [];
const skipped: { line: number; name: string; type: string }[] = [];
const badRows: string[] = [];

for (let i = 1; i < lines.length; i++) {
  const line = lines[i];
  const [nameRaw, typeRaw, phoneRaw, etageRaw] = line.replace(/\r$/, "").split(",");
  const cleanedName = cleanName(nameRaw ?? "");
  const clientType = (typeRaw ?? "").trim().toLowerCase();
  const phone = collapseSpace(phoneRaw ?? "");
  const etage = collapseSpace((etageRaw ?? "").replace(/\r$/, ""));

  if (!cleanedName || !clientType) {
    // Two known CSV anomalies, handled instead of failing the whole run:
    //  - line "شركة جورج توماس,,,0" — a company row with an empty type:
    //    treated as normal (only explicit "waive"/"waves" carry meaning).
    //  - line " M,normal,…" — no people name survives cleaning: cannot be
    //    imported, so it is skipped and reported.
    if (!cleanedName) {
      skipped.push({ line: i + 1, name: (nameRaw ?? "").trim(), type: clientType || "(empty)" });
      continue;
    }
    if (!clientType) {
      console.warn(`⚠ line ${i + 1}: empty clientType for "${cleanedName}" — treated as "normal"`);
    }
  }
  // Decision: clientType "waves" rows are NOT inserted at all.
  if (clientType === "waves") {
    skipped.push({ line: i + 1, name: (nameRaw ?? "").trim(), type: clientType });
    continue;
  }
  // Decision: "waive" clients are bill-exempt in the app.
  const waived = clientType === "waive";

  let first: string;
  let family: string;
  if (isCompanyName(cleanedName)) {
    first = cleanedName;
    family = "";
  } else {
    const split = splitName(cleanedName);
    first = split.first;
    family = split.family;
  }
  rows.push({
    name: first || cleanedName,
    family,
    address: etage,
    phone: phone || undefined,
    waived,
  });
}

// ── Emit JSONL ───────────────────────────────────────────────────────
const outPath = "data/clients-import.jsonl";
const now = Date.now();
const jsonl =
  rows
    .map((row, i) =>
      JSON.stringify({
        tenantId,
        name: row.name,
        family: row.family || undefined,
        address: row.address,
        code: `CL-${String(i + 1).padStart(6, "0")}`,
        phone: row.phone ?? undefined,
        status: "active",
        waived: row.waived,
        balanceDue: 0,
        createdAt: now,
      }),
    )
    .join("\n") + "\n";
writeFileSync(outPath, jsonl, "utf8");

const waivedCount = rows.filter((r) => r.waived).length;
const withPhone = rows.filter((r) => r.phone).length;
console.log(`✓ ${rows.length} clients written to ${outPath}`);
console.log(`  tenant:     ${tenantId}`);
console.log(`  waived:     ${waivedCount}`);
console.log(`  skipped:    ${skipped.length} row(s) with clientType "waves" (not inserted)`);
for (const s of skipped) console.log(`    line ${s.line}: "${s.name}"`);
console.log(`  with phone: ${withPhone} / ${rows.length}`);
console.log(`  codes:      CL-000001 → CL-${String(rows.length).padStart(6, "0")}`);
console.log("\nNext steps (prod):");
console.log("  set -a; source .env.render; set +a");
console.log("  npx convex import --append --table clients data/clients-import.jsonl");
console.log("  # 3. Verify:");
console.log('  npx convex run --inline-query \'return (await ctx.db.query("clients").collect()).length\'');
