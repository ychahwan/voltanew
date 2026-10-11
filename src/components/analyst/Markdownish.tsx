import { useMemo } from "react";
import { cn } from "@/lib/utils";

/**
 * Safe markdown renderer for analyst answers.
 *
 * Constraint from the brief: no raw HTML. The old custom "Markdownish" parser
 * injected `<strong>`/`<code>` via dangerouslySetInnerHTML after hand-rolled
 * escaping — risky and limited to baby markdown. This renderer is a pure
 * parser producing React elements (no HTML strings anywhere), covering:
 * headings, bold/italic/`code`, bullet + numbered lists, and pipe tables
 * (GFM-style), block code fenced with ``` and paragraphs.
 *
 * Pulling in react-markdown would add ~5 dependencies for a format we fully
 * control on the backend, so a small parser stays the lighter, safer choice.
 */

type Node =
  | { kind: "heading"; level: number; text: string }
  | { kind: "paragraph"; text: string }
  | { kind: "list"; ordered: boolean; items: string[] }
  | { kind: "table"; head: string[]; rows: string[][] }
  | { kind: "code"; text: string };

function parseMarkdown(src: string): Node[] {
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

/** Inline formatting → React nodes (bold **x**, italics *x*, `code`). */
function renderInline(text: string, keyPrefix: string) {
  const parts: React.ReactNode[] = [];
  // Split on **bold**, *italic* (single asterisks not part of double), `code`.
  // The regex is linear and cannot trap on pathological input like `****`
  // (character classes exclude `*`), so no extra backtracking guard is
  // needed; matched tokens are short and bounded by input length.
  const re = /(\*\*[^*]+\*\*|\*[^*\n]+\*|`[^`]+`)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let idx = 0;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    const tok = m[0];
    const key = `${keyPrefix}-${idx++}`;
    if (tok.startsWith("**")) {
      parts.push(
        <strong key={key} className="font-semibold">
          {tok.slice(2, -2)}
        </strong>,
      );
    } else if (tok.startsWith("`")) {
      parts.push(
        <code key={key} className="rounded bg-muted px-1 py-0.5 text-[0.85em]">
          {tok.slice(1, -1)}
        </code>,
      );
    } else {
      parts.push(<em key={key}>{tok.slice(1, -1)}</em>);
    }
    last = m.index + tok.length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

/** Exposed for regression tests — same parser the component uses. */
export function parseMarkdownForTests(src: string): Node[] {
  return parseMarkdown(src);
}

export function Markdownish({ text, className }: { text: string; className?: string }) {
  const nodes = useMemo(() => parseMarkdown(text), [text]);
  return (
    <div className={cn("space-y-3 text-sm leading-relaxed", className)}>
      {nodes.map((n, i) => {
        switch (n.kind) {
          case "heading": {
            const Tag = (n.level <= 1 ? "h3" : n.level === 2 ? "h4" : "h5") as "h3" | "h4" | "h5";
            return (
              <Tag
                key={i}
                className={cn("font-semibold", n.level <= 2 ? "text-base" : "text-sm")}
              >
                {renderInline(n.text, `h${i}`)}
              </Tag>
            );
          }
          case "paragraph":
            return (
              <p key={i} className="whitespace-pre-wrap">
                {renderInline(n.text, `p${i}`)}
              </p>
            );
          case "list":
            return n.ordered ? (
              <ol key={i} className="ml-4 list-decimal space-y-1">
                {n.items.map((it, j) => (
                  <li key={j}>{renderInline(it, `ol${i}-${j}`)}</li>
                ))}
              </ol>
            ) : (
              <ul key={i} className="ml-4 list-disc space-y-1">
                {n.items.map((it, j) => (
                  <li key={j}>{renderInline(it, `ul${i}-${j}`)}</li>
                ))}
              </ul>
            );
          case "table":
            return (
              <div key={i} className="overflow-x-auto">
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="bg-muted/60">
                      {n.head.map((c, j) => (
                        <th key={j} className="border px-2 py-1.5 text-left font-semibold">
                          {c}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {n.rows.map((r, j) => (
                      <tr key={j} className="odd:bg-muted/20">
                        {r.map((c, k) => (
                          <td key={k} className="border px-2 py-1.5">
                            {renderInline(c, `t${i}-${j}-${k}`)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          case "code":
            return (
              <pre key={i} className="overflow-x-auto rounded-lg bg-muted/40 p-2 font-mono text-[11px]">
                {n.text}
              </pre>
            );
        }
      })}
    </div>
  );
}
