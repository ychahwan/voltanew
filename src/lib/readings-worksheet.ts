/**
 * Monthly meter-reading worksheet — pure logic shared by the Excel-style
 * grid UI, the XLSX export/import (SheetJS), and the printable route sheet.
 * UI lives in pages/app/ReadingsWorksheet.tsx; backend in convex/readings.ts.
 */

export type WorksheetRow<SwitchId extends string = string> = {
  switchId: SwitchId;
  switchCode: string;
  switchType: string;
  status: string;
  clientId: string;
  clientName: string;
  clientCode: string;
  zone: string;
  collectors: string[];
  cabinetId: string;
  prevValue: number;
  hasPrior: boolean;
  currValue: number | null;
  kwh: number | null;
  via: string | null;
};

/** Columns of the editable grid / XLSX sheet, in order. */
export const WORKSHEET_COLUMNS = [
  "Switch",
  "Client",
  "Code",
  "Zone",
  "Collector",
  "Type",
  "Prev",
  "Current",
  "kWh",
] as const;

/** Parse a user-typed meter value (digits, thin spaces, commas allowed). */
export function parseMeterValue(raw: string): number | null {
  const cleaned = raw.replace(/[\s,'’]/g, "");
  if (!/^\d+$/.test(cleaned)) return null;
  const n = Number(cleaned);
  return Number.isSafeInteger(n) && n >= 0 ? n : null;
}

export type CellIssue = { level: "error" | "warn"; message: string };

/** Validate a typed value against its row; null issues = valid. */
export function validateCell(
  row: WorksheetRow,
  value: number | null,
): CellIssue | null {
  if (value === null) return null;
  if (row.status !== "active") {
    return { level: "error", message: `Switch is ${row.status}` };
  }
  if (row.hasPrior && value < row.prevValue) {
    return {
      level: "error",
      message: `Below previous reading (${row.prevValue.toLocaleString()})`,
    };
  }
  if (row.hasPrior) {
    const kwh = value - row.prevValue;
    if (kwh > 50_000) {
      return { level: "warn", message: `Unusually high consumption (${kwh.toLocaleString()} kWh) — double-check` };
    }
  }
  return null;
}

/** kWh for a filled cell (client-side mirror of the server computation). */
export function kwhFor(row: WorksheetRow, value: number): number {
  return row.hasPrior ? value - row.prevValue : 0;
}

/** Progress summary over a filtered set of rows. */
export function worksheetProgress(rows: WorksheetRow[]): {
  total: number;
  done: number;
} {
  return {
    total: rows.length,
    done: rows.filter((r) => r.currValue !== null).length,
  };
}

/** Rows a collector/field operator can enter: active consumption switches. */
export function isRowEnterable(row: WorksheetRow): boolean {
  return row.status === "active";
}

/**
 * Build the 2D array for the XLSX sheet (header + one row per switch).
 * Empty `Current` cells stay empty so field staff can fill them in Excel.
 */
export function buildWorksheetAoa(rows: WorksheetRow[]): (string | number)[][] {
  const aoa: (string | number)[][] = [ [...WORKSHEET_COLUMNS] ];
  for (const r of rows) {
    aoa.push([
      r.switchCode,
      r.clientName,
      r.clientCode,
      r.zone,
      r.collectors.join(", "),
      r.switchType,
      r.prevValue,
      r.currValue ?? "",
      r.kwh ?? "",
    ]);
  }
  return aoa;
}

export type ImportedRow = { switchCode: string; currValue: number };

/**
 * Parse an imported sheet (2D array from SheetJS) into import rows.
 * Accepts either the full 9-column export format or a 2-column
 * [Switch, Current] shortcut. Values may arrive as numbers or strings
 * (Excel cells with leading zeros, "1 234" formatting, etc.).
 */
export function parseWorksheetAoa(
  aoa: unknown[][],
): { rows: ImportedRow[]; skipped: number } {
  let skipped = 0;
  const rows: ImportedRow[] = [];
  for (const raw of aoa) {
    if (!raw || raw.length < 2) {
      skipped++;
      continue;
    }
    const cells = raw as (string | number | undefined)[];
    // Header row detection: first cell is the literal column name.
    if (typeof cells[0] === "string" && cells[0].trim() === "Switch") {
      continue;
    }
    const code = String(cells[0] ?? "").trim();
    const value = parseMeterValue(String(cells[7] ?? cells[1] ?? "").trim());
    if (!code || value === null) {
      skipped++;
      continue;
    }
    rows.push({ switchCode: code, currValue: value });
  }
  return { rows, skipped };
}

/** Sheet name for the exported workbook. */
export function worksheetSheetName(year: number, month: number): string {
  return `Readings ${year}-${String(month).padStart(2, "0")}`;
}

/** Suggested file name for the export. */
export function worksheetFileName(year: number, month: number): string {
  return `meter-readings-${year}-${String(month).padStart(2, "0")}.xlsx`;
}

/** Escaped HTML text node content. */
function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );
}

/**
 * Printable route sheet (A4-friendly). `blank=true` renders empty Current
 * boxes for paper capture in the field; otherwise filled values + kWh.
 */
export function worksheetPrintHtml(
  rows: WorksheetRow[],
  opts: { year: number; month: number; tenantName: string; blank?: boolean },
): string {
  const { year, month, tenantName, blank } = opts;
  const period = new Date(year, month - 1, 1).toLocaleDateString(undefined, {
    month: "long",
    year: "numeric",
  });
  const head = `
    <tr>
      <th>Switch</th><th>Client</th><th>Code</th><th>Zone</th>
      <th>Collector</th><th>Type</th>
      <th class="r">Prev</th>
      <th class="r">${blank ? "Current (fill in)" : "Current"}</th>
      ${blank ? "" : '<th class="r">kWh</th>'}
    </tr>`;
  const body = rows
    .map((r) => {
      const collector = r.collectors.length ? esc(r.collectors.join(", ")) : "—";
      const prev = r.hasPrior ? r.prevValue.toLocaleString() : "—";
      if (blank) {
        return `<tr>
          <td class="mono">${esc(r.switchCode)}</td>
          <td>${esc(r.clientName)}</td>
          <td>${esc(r.clientCode)}</td>
          <td>${esc(r.zone || "—")}</td>
          <td>${collector}</td>
          <td>${esc(r.switchType)}</td>
          <td class="r">${prev}</td>
          <td class="fill"></td>
        </tr>`;
      }
      const filled = r.currValue !== null;
      return `<tr>
        <td class="mono">${esc(r.switchCode)}</td>
        <td>${esc(r.clientName)}</td>
        <td>${esc(r.clientCode)}</td>
        <td>${esc(r.zone || "—")}</td>
        <td>${collector}</td>
        <td>${esc(r.switchType)}</td>
        <td class="r">${prev}</td>
        <td class="r">${filled ? r.currValue!.toLocaleString() : "—"}</td>
        <td class="r">${filled && r.kwh !== null ? r.kwh.toLocaleString() : "—"}</td>
      </tr>`;
    })
    .join("");
  const done = rows.filter((r) => r.currValue !== null).length;
  return `
  <div class="ws">
    <header>
      <h1>${esc(tenantName)}</h1>
      <h2>Meter reading route sheet — ${esc(period)}</h2>
      <p class="muted">${rows.length} switches${blank ? " · blank sheet for field capture" : ` · ${done} recorded`}</p>
    </header>
    <table>
      <thead>${head}</thead>
      <tbody>${body}</tbody>
    </table>
    <p class="sign muted">Read by: ____________ &nbsp;&nbsp; Checked by: ____________ &nbsp;&nbsp; Date: ____________</p>
  </div>`;
}

/** Print CSS for the route sheet (iframe printing, like receipts). */
export const WORKSHEET_PRINT_CSS = `
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: ui-sans-serif, system-ui, "Segoe UI", Roboto, sans-serif; color: #111; background: #fff; padding: 14px; }
  .ws { max-width: 100%; }
  header { border-bottom: 2px solid #111; padding-bottom: 10px; margin-bottom: 12px; }
  h1 { font-size: 18px; letter-spacing: -.02em; }
  h2 { font-size: 14px; margin-top: 4px; font-weight: 600; }
  .muted { color: #555; font-size: 11px; }
  table { width: 100%; border-collapse: collapse; font-size: 11px; }
  th { background: #f4f4f5; text-align: left; padding: 5px 6px; border: 1px solid #d4d4d8; font-size: 10px; text-transform: uppercase; letter-spacing: .04em; }
  td { padding: 6px; border: 1px solid #d4d4d8; vertical-align: top; }
  .r { text-align: right; font-variant-numeric: tabular-nums; }
  .mono { font-family: ui-monospace, monospace; font-weight: 600; }
  td.fill { min-width: 90px; background: repeating-linear-gradient(45deg, #fafafa, #fafafa 6px, #f4f4f5 6px, #f4f4f5 12px); }
  .sign { margin-top: 14px; }
  thead { display: table-header-group; }
  tr { page-break-inside: avoid; }
  @media print { body { padding: 0; } }
`;
