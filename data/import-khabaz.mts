/**
 * KHABAZ full rebuild — one file drives everything.
 *
 * Source: data/KHABAZ.csv (17 cols, quote-aware), same row order as the
 * previous clients/tvcableswitches files (verified: clientNum joins 1:1).
 * Columns: Region,clientID,clientNum,clientName,clientParticipation,clientType,
 * phone,etage,dishPrice,dishBox,dishNum,elecBox,elecNum,degenteur,oldBalance,
 * clientStatus,discountValue
 *
 * Decisions (user-approved):
 *   - cabinets rebuilt ONLY from boxes referenced by KHABAZ; zone = first
 *     Region occurrence; one cabinet per unique normalized box name.
 *   - clientType: "waves" → skipped; "waived"/"مجاني"/"5 مجاني" → waived;
 *     عادي/normal/كسر/جبل/نقل/سفر/يفك/مدفوع سلف → normal active.
 *   - name cleanup identical to the client importer (strip ampere/plan noise,
 *     Arabic family-first split, companies/Latin kept whole).
 *   - oldBalance and dishPrice are IGNORED.
 *   - clientStatus "دفع قيمة ثابتة"/"حسم قيمة ثابتة" → billingMode fixed +
 *     price = discountValue LBP ÷ 89000 × 100 cents; "حسم %" → percent.
 *   - degenteur "N A" → "NA" mono; "N A x 3" → "NA-3Φ".
 *   - codes: cabinets TV-0001+ / EL-0001+ in first-occurrence order;
 *     clients CL-000001+ over kept rows.
 *
 * Because Convex idioms need real _ids for cables/switches, run in two phases:
 *   node data/import-khabaz.mts            # phase 1: cabinets + clients JSONL
 *   #  import both, then export clients+cabinets (_ids) to:
 *   #    data/khabaz-clients-export.json / data/khabaz-cabinets-export.json
 *   node data/import-khabaz.mts --services # phase 2: cables + switches JSONL
 */
import { readFileSync, writeFileSync } from "node:fs";

function fail(message: string): never {
  console.error(`✗ ${message}`);
  process.exit(1);
}

type Row = {
  region: string; clientID: string; clientNum: string; clientName: string;
  participation: string; type: string; phone: string; etage: string;
  dishPrice: string; dishBox: string; dishNum: string; elecBox: string;
  elecNum: string; degenteur: string; oldBalance: string; status: string;
  discount: string;
};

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

const rawLines = readFileSync("data/KHABAZ.csv", "utf8")
  .replace(/^\uFEFF/, "")
  .split(/\r?\n/)
  .filter((l) => l.trim() !== "");
const header = parseLine(rawLines[0]!);
if (header[0] !== "Region" || header[4] !== "clientParticipation") {
  fail(`Unexpected header: ${header.join("|")}`);
}
const rows: Row[] = rawLines.slice(1).map((l) => {
  const f = parseLine(l);
  return {
    region: (f[0] ?? "").trim(),
    clientID: (f[1] ?? "").trim(),
    clientNum: (f[2] ?? "").trim(),
    clientName: (f[3] ?? "").trim(),
    participation: (f[4] ?? "").trim(),
    type: (f[5] ?? "").trim(),
    phone: (f[6] ?? "").trim(),
    etage: (f[7] ?? "").trim(),
    dishPrice: (f[8] ?? "").trim(),
    dishBox: (f[9] ?? "").trim(),
    dishNum: (f[10] ?? "").trim(),
    elecBox: (f[11] ?? "").trim(),
    elecNum: (f[12] ?? "").trim(),
    degenteur: (f[13] ?? "").trim(),
    oldBalance: (f[14] ?? "").trim(),
    status: (f[15] ?? "").trim(),
    discount: (f[16] ?? "").replace(/\r$/, "").trim(),
  };
});

const TENANT_ID = (JSON.parse(readFileSync("data/clients-import.jsonl", "utf8").split("\n")[0]!) as { tenantId?: string }).tenantId;
if (!TENANT_ID || !/^[0-9a-z]{32}$/.test(TENANT_ID)) fail("Cannot resolve tenantId");

// ── Name cleanup (identical client-importer logic) ───────────────────────────
const ARABIC = /[\u0600-\u06FF]/;
const CAPS_TOKEN = /^[A-Z0-9&.\-]{1,4}$/;
const NUM_TOKEN = /^\d{1,3}%?$/;
const collapseSpace = (s: string): string => s.replace(/\s+/g, " ").trim();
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
      const prev = prevKept(i), next = nextKept(i);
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
function isCompanyName(cleaned: string): boolean {
  return cleaned.startsWith("شركة ");
}
function splitName(cleaned: string): { first: string; family: string } {
  const parts = collapseSpace(cleaned).split(" ").filter(Boolean);
  if (parts.length === 0) return { first: "", family: "" };
  if (parts.length === 1) return { first: parts[0]!, family: "" };
  return { family: parts[0]!, first: parts.slice(1).join(" ") };
}

// ── Pricing ──────────────────────────────────────────────────────────────────
const USD_TO_LBP = 89_000;
const toCents = (lbp: number) => Math.round((lbp / USD_TO_LBP) * 100);
type Priced = { priceMode: "fixed"; price: number } | { priceMode: "percent"; percentOf: number } | {};
function priceOverride(status: string, discount: string, where: string, warnings: string[]): Priced {
  const val = discount.trim();
  if (status.includes("حسم %")) {
    const pct = parseInt(val, 10);
    if (Number.isFinite(pct)) return { priceMode: "percent", percentOf: pct };
    return {};
  }
  if (status.includes("ثابتة") && val) {
    const lbp = parseInt(val.replace(/[^\d]/g, ""), 10);
    if (!Number.isFinite(lbp)) return {};
    const cents = toCents(lbp);
    if (cents === 0) warnings.push(`${where}: discountValue ${val} LBP → 0 USD cents`);
    return { priceMode: "fixed", price: cents };
  }
  return {};
}
function parseType(raw: string): { label: string } | null {
  const m = raw.trim().match(/^(\d{1,3})\s*A(?:\s*x\s*3)?$/i);
  if (!m) return null;
  const capacity = m[1]!;
  const tri = /x\s*3/i.test(raw);
  return { label: tri ? `${capacity}A-3Φ` : `${capacity}A` };
}

const norm = (s: string) => s.replace(/[\s\u00A0]+/g, "").toUpperCase().replace(/[-_]/g, "");
const SKIPPED_TYPES = new Set(["waves"]);
const WAIVED_TYPES = new Set(["waived", "مجاني", "5 مجاني"]);

const now = Date.now();
const phase = process.argv[2] ?? "";

if (phase !== "--services") {
  // ── Phase 1: cabinets + clients ──────────────────────────────────────────
  const warnings: string[] = [];

  const tvZone = new Map<string, string>();   // norm box → Region (first wins)
  const tvDisplay = new Map<string, string>();
  const elZone = new Map<string, string>();
  const elDisplay = new Map<string, string>();
  for (const r of rows) {
    if (r.dishBox) {
      const k = norm(r.dishBox);
      if (!tvZone.has(k)) { tvZone.set(k, r.region); tvDisplay.set(k, r.dishBox); }
    }
    if (r.elecBox) {
      const k = norm(r.elecBox);
      if (!elZone.has(k)) { elZone.set(k, r.region); elDisplay.set(k, r.elecBox); }
    }
  }
  const cabinets: string[] = [];
  let tvSeq = 0;
  let elSeq = 0;
  for (const [k, zone] of tvZone) {
    tvSeq++;
    cabinets.push(JSON.stringify({
      tenantId: TENANT_ID, kind: "tv",
      name: tvDisplay.get(k)!, code: `TV-${String(tvSeq).padStart(4, "0")}`,
      location: "", zone, status: "operational",
    }));
  }
  for (const [k, zone] of elZone) {
    elSeq++;
    cabinets.push(JSON.stringify({
      tenantId: TENANT_ID, kind: "electricity",
      name: elDisplay.get(k)!, code: `EL-${String(elSeq).padStart(4, "0")}`,
      location: "", zone, status: "operational",
    }));
  }

  const clients: string[] = [];
  let clientSeq = 0;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i]!;
    const w = `row ${i + 2}`;
    const cleaned = cleanName(r.clientName);
    if (!cleaned) { warnings.push(`${w}: unnamable "${r.clientName}" — skipped (no client)`); continue; }
    if (SKIPPED_TYPES.has(r.type)) continue;
    clientSeq++;
    const waived = WAIVED_TYPES.has(r.type) || r.type.toLowerCase().includes("مجاني");
    let first: string, family: string;
    if (isCompanyName(cleaned)) { first = cleaned; family = ""; }
    else { const s = splitName(cleaned); first = s.first; family = s.family; }
    const phone = r.phone && r.phone !== "0" ? r.phone : undefined;
    clients.push(JSON.stringify({
      tenantId: TENANT_ID,
      name: first || cleaned,
      family: family || undefined,
      address: r.etage,
      code: `CL-${String(clientSeq).padStart(6, "0")}`,
      phone,
      status: "active",
      waived,
      balanceDue: 0,
      createdAt: now,
    }));
  }

  writeFileSync("data/khabaz-cabinets.jsonl", cabinets.join("\n") + "\n", "utf8");
  writeFileSync("data/khabaz-clients.jsonl", clients.join("\n") + "\n", "utf8");

  console.log(`✓ KHABAZ phase 1 (cabinets + clients)`);
  console.log(`  rows:          ${rows.length}`);
  console.log(`  TV cabinets:   ${tvZone.size}`);
  console.log(`  elec cabinets: ${elZone.size}`);
  console.log(`  clients:       ${clientSeq} (skipped waves ${rows.length - clientSeq - 1 > 0 ? "and unnamable" : ""})`);
  if (warnings.length) {
    console.log(`  warnings: ${warnings.length}`);
    for (const w of warnings.slice(0, 10)) console.log(`    - ${w}`);
  }
} else {
  // ── Phase 2: cables + switches (needs real _ids) ──────────────────────────
  type X = { _id: string; name?: string };
  const clientsX = JSON.parse(readFileSync("data/khabaz-clients-export.json", "utf8")) as Array<{ _id: string; code: string; name: string; family?: string }>;
  const cabsX = JSON.parse(readFileSync("data/khabaz-cabinets-export.json", "utf8")) as Array<{ _id: string; kind: "tv" | "electricity"; name: string }>;
  // Exports are in import order == our lockstep order? Build maps by normalized name.
  const tvByName = new Map<string, X>();
  const elByName = new Map<string, X>();
  for (const c of cabsX) {
    (c.kind === "tv" ? tvByName : elByName).set(norm(c.name!), c);
  }

  // Lockstep client walk: same skip rules as phase 1.
  const warnings: string[] = [];
  let clientIdx = 0;
  const cables: string[] = [];
  const switches: string[] = [];
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i]!;
    const w = `row ${i + 2}`;
    const cleaned = cleanName(r.clientName);
    if (!cleaned || SKIPPED_TYPES.has(r.type)) continue;
    const client = clientsX[clientIdx];
    if (!client) fail(`${w}: ran out of exported clients`);
    clientIdx++;

    const wantTv = r.participation.includes("دش");
    const wantElec = r.participation.includes("كهرباء");
    const priced = priceOverride(r.status, r.discount, w, warnings);

    if (wantTv) {
      if (!r.dishBox) { warnings.push(`${w}: دش wanted but no dishBox`); }
      else {
        const cab = tvByName.get(norm(r.dishBox));
        if (!cab) fail(`${w}: dishBox "${r.dishBox}" has no TV cabinet`);
        cables.push(JSON.stringify({
          tenantId: TENANT_ID,
          cabinetId: cab!._id,
          clientId: client!._id,
          code: r.dishNum || "0",
          status: "active",
          ...priced,
        }));
      }
    }
    if (wantElec) {
      if (!r.elecBox) { warnings.push(`${w}: كهرباء wanted but no elecBox`); }
      else {
        const cab = elByName.get(norm(r.elecBox));
        if (!cab) fail(`${w}: elecBox "${r.elecBox}" has no electricity cabinet`);
        const parsedType = r.degenteur ? parseType(r.degenteur) : null;
        if (r.degenteur && !parsedType) warnings.push(`${w}: unparsable type "${r.degenteur}" → 10A`);
        const fixedBilling = r.status.includes("ثابتة");
        const row: Record<string, unknown> = {
          tenantId: TENANT_ID,
          cabinetId: cab!._id,
          clientId: client!._id,
          code: r.elecNum || "0",
          cableCode: `${r.elecBox} ${r.elecNum}`.replace(/\s+/g, " ").trim(),
          type: parsedType?.label ?? "10A",
          billingMode: fixedBilling ? "fixed" : "consumption",
          status: "active",
        };
        if (fixedBilling && "priceMode" in priced) Object.assign(row, priced);
        if (!fixedBilling && "priceMode" in priced) {
          warnings.push(`${w}: non-fixed billing "${r.status}" with override — check`);
        }
        switches.push(JSON.stringify(row));
      }
    }
  }

  writeFileSync("data/khabaz-cables.jsonl", cables.join("\n") + "\n", "utf8");
  writeFileSync("data/khabaz-switches.jsonl", switches.join("\n") + "\n", "utf8");

  console.log(`✓ KHABAZ phase 2 (cables + switches)`);
  console.log(`  clients matched: ${clientIdx} of ${clientsX.length}`);
  console.log(`  TV cables:       ${cables.length}`);
  console.log(`  switches:        ${switches.length}`);
  if (warnings.length) {
    console.log(`  warnings: ${warnings.length}`);
    for (const w of warnings.slice(0, 40)) console.log(`    - ${w}`);
  }
}
