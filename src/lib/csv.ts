/**
 * Minimal RFC-4180-ish CSV serializer (TDD: covered by csv.test.ts).
 * Quotes fields containing delimiters/quotes/newlines and neutralizes
 * spreadsheet formula injection (=, +, -, @ prefixes).
 */
export function toCsv(headers: string[], rows: (string | number | null | undefined)[][]): string {
  const cell = (v: string | number | null | undefined): string => {
    let s = v === null || v === undefined ? "" : String(v);
    // Quote if the *original* value needs it, then neutralize spreadsheet
    // formula injection (=, +, -, @ prefixes) inside the quoted field.
    const needsQuotes = /[",\n\r]/.test(s);
    if (/^[=+\-@\t\r]/.test(s)) {
      s = `'${s}`;
      return `"${s.replace(/"/g, '""')}"`;
    }
    if (needsQuotes) s = `"${s.replace(/"/g, '""')}"`;
    return s;
  };
  const lines = [headers.map(cell).join(",")];
  for (const row of rows) lines.push(row.map(cell).join(","));
  return lines.join("\n");
}

/** Trigger a client-side CSV file download. */
export function downloadCsv(filename: string, csv: string): void {
  const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
