import { useMemo } from "react";
import { cn } from "@/lib/utils";
import { parseMarkdown } from "./parse-markdown";

/**
 * Safe markdown renderer for analyst answers.
 *
 * Constraint from the brief: no raw HTML. The old custom "Markdownish" parser
 * injected `<strong>`/`<code>` via dangerouslySetInnerHTML after hand-rolled
 * escaping — risky and limited to baby markdown. This renderer is a pure
 * parser with a React renderer (no HTML strings anywhere), covering:
 * headings, bold/italic/`code`, bullet + numbered lists, and pipe tables
 * (GFM-style), block code fenced with ``` and paragraphs.
 *
 * Pulling in react-markdown would add ~5 dependencies for a format we fully
 * control on the backend, so a small parser stays the lighter, safer choice.
 */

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
              <pre key={i} className="overflow-x-auto rounded-lg bg-muted/40 p-2 font-mono text-xs">
                {n.text}
              </pre>
            );
        }
      })}
    </div>
  );
}
