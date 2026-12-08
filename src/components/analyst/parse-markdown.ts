type Node =
  | { kind: "heading"; level: number; text: string }
  | { kind: "paragraph"; text: string }
  | { kind: "list"; ordered: boolean; items: string[] }
  | { kind: "table"; head: string[]; rows: string[][] }
  | { kind: "code"; text: string };

export function parseMarkdown(src: string): Node[] {
  const out: Node[] = [];
  const lines = src.split("\n");
  let i = 0;

  const isTableRow = (l: string) => /^\s*\|.*\|\s*$/.test(l);
  const cellsOf = (l: string) =>
    l.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());

  while (i < lines.length) {
    const line = lines[i];

    if (line.trim() === "") {
      i += 1;
      continue;
    }

    // fenced code block — tolerated unterminated fence at end of input
    if (/^```/.test(line.trim())) {
      const buf: string[] = [];
      i += 1;
      while (i < lines.length && !/^```/.test(lines[i].trim())) {
        buf.push(lines[i]);
        i += 1;
      }
      i += 1; // closing fence (or past end)
      out.push({ kind: "code", text: buf.join("\n") });
      continue;
    }

    // heading
    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    if (h) {
      out.push({ kind: "heading", level: h[1].length, text: h[2] });
      i += 1;
      continue;
    }

    // table (header row, separator row, then body). Malformed tables
    // (ragged rows, empty headers) fall back to paragraph text rather than
    // crashing or rendering empty cells silently.
    if (isTableRow(line) && i + 1 < lines.length && /^\s*\|[\s:|-]+\|?\s*$/.test(lines[i + 1])) {
      const head = cellsOf(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && isTableRow(lines[i])) {
        rows.push(cellsOf(lines[i]));
        i += 1;
      }
      const cols = head.length;
      const sameShape = rows.every((r) => r.length === cols);
      if (cols > 0 && sameShape) {
        out.push({ kind: "table", head, rows });
      } else {
        // Ragged/void table — re-emit the raw lines as a paragraph.
        const raw = [line, lines[i - 1], ...rows.map((r) => `| ${r.join(" | ")} |`)].filter(Boolean);
        out.push({ kind: "paragraph", text: raw.join("\n") });
      }
      continue;
    }

    // list (bullet or ordered; also • as the old parser accepted)
    if (/^\s*([-*•]|\d+\.)\s+/.test(line)) {
      const ordered = /^\s*\d+\./.test(line);
      const items: string[] = [];
      while (i < lines.length && /^\s*([-*•]|\d+\.)\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*([-*•]|\d+\.)\s+/, ""));
        i += 1;
      }
      out.push({ kind: "list", ordered, items });
      continue;
    }

    // paragraph (consume until blank line / structural start)
    const buf: string[] = [line];
    i += 1;
    while (
      i < lines.length &&
      lines[i].trim() !== "" &&
      !/^(#{1,6})\s/.test(lines[i]) &&
      !/^```/.test(lines[i].trim()) &&
      !/^\s*([-*•]|\d+\.)\s+/.test(lines[i]) &&
      !isTableRow(lines[i])
    ) {
      buf.push(lines[i]);
      i += 1;
    }
    out.push({ kind: "paragraph", text: buf.join("\n") });
  }
  return out;
}
