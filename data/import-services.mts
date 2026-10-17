/**
 * Services importer — tvcableswitches.csv → TV cables + electricity switches.
 *
 * Row alignment (verified): every row of tvcableswitches.csv corresponds 1:1 by
 * position (and clientNum) with clients.csv, and the client importer consumed
 * rows in the same order (skipping `waves` and unnamable rows), assigning codes
 * CL-000001.. in row order. This script replays that lockstep walk so each
 * service row is bound to the right imported client _id.
 *
 * Rules (user-approved):
 *   - participation دش → TV cable; كهرباء → electricity switch; دش+كهرباء → both.
 *   - TV cable cabinet = TV cabinet whose name matches dishBox (normalized).
 *   - Switch cabinet = electricity cabinet whose name matches elecBox; missing
 *     boxes are emitted as NEW cabinets (zone "") in services-newcabinets.jsonl.
 *   - Cable code = dishNum; switch code = elecNum (as in the sheet).
 *   - "دفع قيمة ثابتة"/"حسم قيمة ثابتة" → billingMode "fixed",彭 priceMode
 *     "fixed", price = round(fixedprice / 89000 × 100) USD cents.
 *     "حسم %" → priceMode "percent", percentOf = raw fixedprice value.
 *     Empty billing → official pricing (no override).
 *   - Type "N A" → label "NA"; "N A x 3" → "NA-3Φ".
 *
 * Usage: node data/import-services.mts
 * After first run: import services-newcabinets.jsonl, re-export cabinets, re-run.
 */
import { readFileSync, writeFileSync } from "node:fs";

function fail(message: string): never {
  console.error(`✗ ${message}`);
  process.exit(1);
}

type ClientX = { _id: string; code: string; name: string; family?: string; waived: boolean };
type CabX = { _id: string; kind: "tv" | "electricity"; name: string; zone: string };

const clients = JSON.parse(readFileSync("data/clients-export.json", "utf8")) as ClientX[];
const cabinets = JSON.parse(readFileSync("data/cabinets-export.json", "utf8")) as CabX[];
if (clients.length === 0 || cabinets.length === 0) fail("Empty export files");

// Tenant id is constant across the imported rows.
const TENANT_ID = (JSON.parse(readFileSync("data/clients-import.jsonl", "utf8").split("\n")[0]!) as { tenantId?: string }).tenantId;
if (!TENANT_ID || !/^[0-9a-z]{32}$/.test(TENANT_ID)) fail("Cannot resolve tenantId");

const norm = (s: string) => s.replace(/[\s\u00A0]+/g, "").toUpperCase().replace(/[-_]/g, "");

function parseLine(line: string): string[] {
  const out: string[] = [];
  let cur = "", q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (q) {
      if (ch === '"') {
        if (line[i + 1] === '"') { cur += '"'; i++; } else q = false;
      } else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") { out.push(cur); cur = ""; }
    else cur += ch;
  }
  out.push(cur);
  return out;
}

const tvByName = new Map<string, CabX[]>();
const elByName = new Map<string, CabX[]>();
for (const c of cabinets) {
  const m = c.kind === "tv" ? tvByName : elByName;
  const k = norm(c.name);
  if (!m.has(k)) m.set(k, []);
  m.get(k)!.push(c);
}

// ── CSV rows ─────────────────────────────────────────────────────────────────
const lines = readFileSync("data/tvcableswitches.csv", "utf8")
  .replace(/^\uFEFF/, "")
  .split(/\r?\n/)
  .filter((l) => l.trim() !== "");
const header = parseLine(lines[0]!);
if (header[0] !== "clientNum" || header[2] !== "clientParticipation") {
  fail(`Unexpected header: ${header.join("|")}`);
}
const rows = lines.slice(1).map((l) => {
  const f = parseLine(l);
  return {
    clientNum: (f[0] ?? "").trim(),
    clientName: (f[1] ?? "").trim(),
    participation: (f[2] ?? "").trim(),
    dishBox: (f[3] ?? "").trim(),
    dishNum: (f[4] ?? "").trim(),
    elecBox: (f[5] ?? "").trim(),
    elecNum: (f[6] ?? "").trim(),
    type: (f[7] ?? "").trim(),
    billing: (f[8] ?? "").trim(),
    fixedprice: (f[9] ?? "").trim(),
  };
});

const clientLines = readFileSync("data/clients.csv", "utf8")
  .replace(/^\uFEFF/, "")
  .split(/\r?\n/)
  .filter((l) => l.trim() !== "")
  .slice(1);
if (clientLines.length !== rows.length) {
  fail(`Row-count mismatch: clients.csv ${clientLines.length} vs services ${rows.length}`);
}

// ── Pricing helpers ──────────────────────────────────────────────────────────
const USD_TO_LBP = 89_000;
const toCents = (lbp: number) => Math.round((lbp / USD_TO_LBP) * 100);

type Priced = { priceMode: "fixed"; price: number } | { priceMode: "percent"; percentOf: number } | {};
function priceOverride(billing: string, fixed: string, where: string, warnings: string[]): Priced {
  const val = fixed.trim();
  if (billing.includes("حسم %")) {
    const pct = parseInt(val, 10);
    if (Number.isFinite(pct)) return { priceMode: "percent", percentOf: pct };
    warnings.push(`${where}: حسم % without a number → official pricing`);
    return {};
  }
  if (billing.includes("ثابتة") && val) {
    const lbp = parseInt(val.replace(/[^\d]/g, ""), 10);
    if (!Number.isFinite(lbp)) {
      warnings.push(`${where}: non-numeric fixedprice "${val}" → official pricing`);
      return {};
    }
    const cents = toCents(lbp);
    if (cents === 0) warnings.push(`${where}: fixedprice ${val} LBP → 0 USD cents (rounds to nothing)`);
    return { priceMode: "fixed", price: cents };
  }
  if (billing.trim()) {
    warnings.push(`${where}: unrecognized billing "${billing}" → official pricing`);
  }
  return {};
}

function parseType(raw: string): { label: string; capacity: number } | null {
  const m = raw.trim().match(/^(\d{1,3})\s*A(?:\s*x\s*3)?$/i);
  if (!m) return null;
  const capacity = parseInt(m[1]!, 10);
  const tri = /x\s*3/i.test(raw);
  return { label: tri ? `${capacity}A-3Φ` : `${capacity}A`, capacity };
}

// ── Cabinet name matching (incl. pending new boxes) ──────────────────────────
const missingElec = new Map<string, string>(); // norm → display name
for (const r of rows) {
  if (!r.elecBox) continue;
  const k = norm(r.elecBox);
  if (!elByName.has(k) && !missingElec.has(k)) missingElec.set(k, r.elecBox);
}

// ── Lockstep walk (replicating client importer skips) ────────────────────────
const ARABIC = /[\u0600-\u06FF]/;
const CAPS_TOKEN = /^[A-Z0-9&.\-]{1,4}$/;
const NUM_TOKEN = /^\d{1,3}%?$/;
function collapseSpace(s: string): string { return s.replace(/\s+/g, " ").trim(); }
function dropDecorationTokens(name: string): string {
  const tokens = name.split(" ").filter(Boolean);
  const dropped = new Set<number>();
  for (let i = 0; i < tokens.length; i++) if (NUM_TOKEN.test(tokens[i]!)) dropped.add(i);
  const prevKept = (i: number): number => {
    for (let j = i - 1; j >= 0; j--) if (!dropped.has(j)) return j;
    return -1;
  };
  const nextKept = (i: number): number => {
    for (let j = i + 1; j < tokens.length; j++) if (!dropped.has(j)) return j;
    return -1;
  };
  let changed = true;
  while (changed) {
    changed = false;
    for (let i = 0; i < tokens.length; i++) {
      if (dropped.has(i) || !CAPS_TOKEN.test(tokens[i]!)) continue;
      const prev = prevKept(i);
      const next = nextKept(i);
      const nearArabic =
        (prev >= 0 && ARABIC.test(tokens[prev]!)) || (next >= 0 && ARABIC.test(tokens[next]!));
      const danglingChain =
        (prev === -1 && tokens.slice(0, i).some((_, j) => dropped.has(j))) ||
        (next === -1 && tokens.slice(i + 1).some((_, j) => dropped.has(i + 1 + j)));
      if (nearArabic || danglingChain) { dropped.add(i); changed = true; }
    }
  }
  return collapseSpace(tokens.filter((_, i) => !dropped.has(i)).join(" "));
}
function cleanName(raw: string): string {
  let name = collapseSpace(raw);
  name = name.replace(/\brec\b\s*:?\s*/gi, " ");
  name = name.replace(/[*()]/g, " ");
  name = name.replace(/\bkh\b/gi, " ");
  name = name.replace(/\b\d{1,3}\s*(?:amps?|amp|a|m|d)\b/gi, " ");
  name = name.replace(/\b(?:amps?|amp|a|m|d)\s*\d{1,3}\b/gi, " ");
  name = name.replace(/\b(?:amps?|amp|a|m|d)\b/gi, " ");
  if (!name.startsWith("شركة")) name = dropDecorationTokens(name);
  return collapseSpace(name);
}

const warnings: string[] = [];
let clientIdx = 0;
const cables: Array<Record<string, unknown>> = [];
const switches: Array<Record<string, unknown>> = [];
let noService = 0;
let pendingRefs = 0;

type Ctx = { where: string };
const ctxAt = (i: number): Ctx => ({ where: `row ${i + 2}` });

for (let i = 0; i < rows.length; i++) {
  const r = rows[i]!;
  const w = ctxAt(i).where;
  const cf = parseLine(clientLines[i]!);
  const clientType = (cf[1] ?? "").trim().toLowerCase();
  const cleaned = cleanName(cf[0] ?? "");
  if (!cleaned || clientType === "waves") continue; // mirrors client importer skip

  const client = clients[clientIdx];
  if (!client) fail(`${w}: ran out of exported clients`);
  clientIdx++;

  const wantTv = r.participation.includes("دش");
  const wantElec = r.participation.includes("كهرباء");
  if (!wantTv && !wantElec) { noService++; continue; }

  const priced = priceOverride(r.billing, r.fixedprice, w, warnings);

  if (wantTv) {
    if (!r.dishBox) {
      warnings.push(`${w}: دش wanted but dishBox empty`);
    } else {
      const cab = tvByName.get(norm(r.dishBox))?.[0];
      if (!cab) fail(`${w}: dishBox "${r.dishBox}" has no TV cabinet`);
      cables.push({
        tenantId: TENANT_ID,
        cabinetId: cab!._id,
        clientId: client!._id,
        code: r.dishNum || "0",
        status: "active",
        ...priced,
      });
    }
  }

  if (wantElec) {
    if (!r.elecBox) {
      warnings.push(`${w}: كهرباء wanted but elecBox empty`);
    } else {
      let cab = elByName.get(norm(r.elecBox))?.[0];
      if (!cab) {
        pendingRefs++;
        warnings.push(`${w}: elecBox "${r.elecBox}" not yet a cabinet — import services-newcabinets.jsonl then re-run`);
        continue;
      }
      const parsedType = r.type ? parseType(r.type) : null;
      if (r.type && !parsedType) warnings.push(`${w}: unparsable type "${r.type}" → default 10A`);
      const label = parsedType?.label ?? "10A";
      const fixedBilling = r.billing.includes("ثابتة");
      const row: Record<string, unknown> = {
        tenantId: TENANT_ID,
        cabinetId: cab._id,
        clientId: client!._id,
        code: r.elecNum || "0",
        cableCode: `${r.elecBox} ${r.elecNum}`.replace(/\s+/g, " ").trim(),
        type: label,
        billingMode: fixedBilling ? "fixed" : "consumption",
        status: "active",
      };
      if (fixedBilling && "priceMode" in priced) Object.assign(row, priced);
      switches.push(row);
    }
  }
}

// ── Emit ─────────────────────────────────────────────────────────────────────
const maxElecCode = Math.max(
  0,
  ...cabinets
    .filter((c) => c.kind === "electricity" && /^EL-\d{4}$/.test(c.name))
    .map((c) => parseInt(c.name.slice(3), 10)),
);
let nextCode = Math.max(maxElecCode, 274) + 1;
const newCabJsonl =
  [...missingElec.values()]
    .map((name) => {
      const doc = {
        tenantId: TENANT_ID,
        kind: "electricity",
        name: name.trim(),
        code: `EL-${String(nextCode++).padStart(4, "0")}`,
        location: "",
        zone: "",
        status: "operational",
      };
      return JSON.stringify(doc);
    })
    .join("\n") + (missingElec.size ? "\n" : "");
writeFileSync("data/services-newcabinets.jsonl", newCabJsonl, "utf8");

writeFileSync("data/cables-import.jsonl", cables.map((c) => JSON.stringify(c)).join("\n") + "\n", "utf8");
writeFileSync("data/switches-import.jsonl", switches.map((s) => JSON.stringify(s)).join("\n") + "\n", "utf8");

console.log(`✓ parsed ${rows.length} service rows`);
console.log(`  clients matched:   ${clientIdx} (lockstep)`);
console.log(`  TV cables:         ${cables.length}`);
console.log(`  switches:          ${switches.length}`);
console.log(`  new elec cabinets: ${missingElec.size} codes EL-${String(Math.max(maxElecCode, 274) + 1).padStart(4, "0")}+`);
console.log(`  pending refs:      ${pendingRefs} switch rows need the new cabinets first`);
console.log(`  no-service rows:   ${noService}`);
if (warnings.length) {
  console.log(`  warnings: ${warnings.length}`);
  for (const w of warnings.slice(0, 40)) console.log(`    - ${w}`);
}
console.log("\nNext steps:");
console.log("  1. import services-newcabinets.jsonl to cabinets");
console.log("  2. re-export cabinets to data/cabinets-export.json");
console.log("  3. re-run this script, then import cables + switches");
