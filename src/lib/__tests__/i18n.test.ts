/**
 * i18n integrity (TDD): every UI string passed to t()/tr() must exist in the
 * Arabic dictionary, AR values must carry the same {placeholders} as their
 * keys, and the dictionary must not repeat a key.
 *
 * These tests would have caught the "batch script skipped a file" regression
 * where wrapped call sites pointed at keys that silently never got inserted.
 */
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { translate } from "@/lib/i18n";

const I18N_PATH = "src/lib/i18n.tsx";
const SRC_ROOT = "src";

function decodeStringLiteralBody(value: string): string {
  return value.replace(/\\"/g, '"').replace(/\\\\/g, "\\");
}

// ── AR dictionary extraction ─────────────────────────────────────────────────

/** Parse the AR dict source (quoted + bare keys) without executing TSX. */
function parseArDict(): Map<string, string> {
  const src = readFileSync(I18N_PATH, "utf-8");
  const end = src.indexOf("};\n\n/** Translate an English UI string");
  expect(end, "AR dict terminator comment not found").toBeGreaterThan(0);
  const dict = src.slice(0, end);

  const entries = new Map<string, string>();
  const quoted = /^[\t ]+"((?:[^"\\]|\\.)*)"\s*:\s*"((?:[^"\\]|\\.)*)"/gm;
  for (const [, k, v] of dict.matchAll(quoted)) {
    expect(entries.has(k), `duplicate quoted key: ${k}`).toBe(false);
    entries.set(k, decodeStringLiteralBody(v));
  }
  const singleQuoted = /^[\t ]+'((?:[^'\\]|\\.)*)'\s*:\s*"((?:[^"\\]|\\.)*)"/gm;
  for (const [, k, v] of dict.matchAll(singleQuoted)) {
    expect(entries.has(k), `duplicate single-quoted key: ${k}`).toBe(false);
    entries.set(k, decodeStringLiteralBody(v));
  }
  const bare = /^[\t ]+([A-Za-z_$][\w$]*)\s*:\s*"((?:[^"\\]|\\.)*)"/gm;
  for (const [, k, v] of dict.matchAll(bare)) {
    expect(entries.has(k), `duplicate key (bare vs quoted): ${k}`).toBe(false);
    entries.set(k, decodeStringLiteralBody(v));
  }
  return entries;
}

/** Keys referenced anywhere in src via t("…") / tr("…"). */
function collectUsedKeys(): string[] {
  const used = new Set<string>();
  const call = /\b(?:t|tr)\(\s*"((?:[^"\\]|\\.)*)"/g;
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      const st = statSync(p);
      if (st.isDirectory()) {
        if (name !== "_generated") walk(p);
      } else if (/\.tsx?$/.test(name) && name !== "i18n.tsx") {
        const text = readFileSync(p, "utf-8");
        for (const m of text.matchAll(call)) used.add(decodeStringLiteralBody(m[1]));
      }
    }
  };
  walk(SRC_ROOT);
  return [...used];
}

// ── translate() behaviour ────────────────────────────────────────────────────

describe("translate()", () => {
  it("returns the key itself for unknown keys (English-first fallback)", () => {
    expect(translate("en", "No such key {x}")).toBe("No such key {x}");
    expect(translate("ar", "No such key {x}")).toBe("No such key {x}");
  });

  it("returns the English key when lang is en", () => {
    expect(translate("en", "Status")).toBe("Status");
  });

  it("translates a known key to Arabic", () => {
    expect(translate("ar", "Status")).toBe("الحالة");
  });

  it("substitutes {placeholders} from vars", () => {
    expect(translate("ar", "Cable {code} added", { code: "TV-9" })).toBe(
      "أُضيف الكابل TV-9",
    );
  });

  it("leaves an unsubstituted placeholder intact instead of 'undefined'", () => {
    expect(translate("ar", "Cable {code} added")).toContain("{code}");
    expect(translate("en", "Cable {code} added")).toContain("{code}");
  });
});

// ── Dictionary integrity ─────────────────────────────────────────────────────

describe("AR dictionary", () => {
  const dict = parseArDict();

  it("is non-trivially large", () => {
    expect(dict.size).toBeGreaterThan(900);
  });

  it("has no placeholder mismatches between key and value", () => {
    const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
    const broken: string[] = [];
    for (const [k, v] of dict) {
      const kv = new Set(vars(k));
      const vv = new Set(vars(v));
      for (const name of kv) {
        if (!vv.has(name)) broken.push(`missing {${name}} in AR for: ${k}`);
      }
      for (const name of vv) {
        if (!kv.has(name)) broken.push(`extra {${name}} in AR for: ${k}`);
      }
    }
    expect(broken, broken.slice(0, 10).join("\n")).toEqual([]);
  });

  it("covers every t()/tr() call-site key in src", () => {
    const used = collectUsedKeys();
    expect(used.length).toBeGreaterThan(900);
    const missing = used.filter((k) => !dict.has(k));
    expect(missing, missing.slice(0, 20).join("\n")).toEqual([]);
  });
});
