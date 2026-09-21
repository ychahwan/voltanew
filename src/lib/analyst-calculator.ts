/**
 * Safe calculator for the AI analyst's `calculate` tool.
 *
 * Tokenizer + shunting-yard evaluator supporting + - * / % ^ and parentheses.
 * No eval, no Function constructor, no identifiers — the agent can only do
 * arithmetic, never execute code. Amounts are integer cents; results are
 * plain numbers the agent formats itself.
 */

export interface CalcResult {
  ok: boolean;
  value?: number;
  error?: string;
}

type Token =
  | { t: "num"; v: number }
  | { t: "op"; v: "+" | "-" | "*" | "/" | "%" | "^" | "u-" | "u+" }
  | { t: "lp" }
  | { t: "rp" };

const PRECEDENCE: Record<string, number> = {
  "u-": 4,
  "u+": 4,
  "^": 3,
  "*": 2,
  "/": 2,
  "%": 2,
  "+": 1,
  "-": 1,
};

const RIGHT_ASSOC = new Set(["^", "u-", "u+"]);

function tokenize(input: string): Token[] | null {
  const tokens: Token[] = [];
  let i = 0;
  let prevWasValue = false; // number or ")" → "-" is subtraction, not unary
  while (i < input.length) {
    const ch = input[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/[0-9]/.test(ch) || ch === ".") {
      const m = /^\d*\.?\d+(e[+-]?\d+)?/i.exec(input.slice(i));
      if (!m) return null; // stray "." or malformed number
      const v = Number(m[0]);
      if (!Number.isFinite(v)) return null;
      tokens.push({ t: "num", v });
      i += m[0].length;
      prevWasValue = true;
      continue;
    }
    if (ch === "(") {
      tokens.push({ t: "lp" });
      i++;
      prevWasValue = false;
      continue;
    }
    if (ch === ")") {
      tokens.push({ t: "rp" });
      i++;
      prevWasValue = true;
      continue;
    }
    if (ch === "*" || ch === "/" || ch === "%" || ch === "^" || ch === "+" || ch === "-") {
      const unary = !prevWasValue && (ch === "-" || ch === "+");
      tokens.push({ t: "op", v: unary ? (`u${ch}` as "u-" | "u+") : (ch as Exclude<typeof ch, "(" | ")">) });
      i++;
      prevWasValue = false;
      continue;
    }
    return null; // any other character (letters, etc.) is rejected
  }
  return tokens;
}

function toRpn(tokens: Token[]): Token[] | null {
  const out: Token[] = [];
  const stack: Token[] = [];
  for (const tok of tokens) {
    if (tok.t === "num") {
      out.push(tok);
    } else if (tok.t === "op") {
      while (stack.length > 0) {
        const top = stack[stack.length - 1];
        if (top.t !== "op") break;
        const pTop = PRECEDENCE[top.v];
        const pCur = PRECEDENCE[tok.v];
        if (pTop > pCur || (pTop === pCur && !RIGHT_ASSOC.has(tok.v))) {
          out.push(stack.pop()!);
        } else break;
      }
      stack.push(tok);
    } else if (tok.t === "lp") {
      stack.push(tok);
    } else {
      // rp
      let found = false;
      while (stack.length > 0) {
        const top = stack.pop()!;
        if (top.t === "lp") {
          found = true;
          break;
        }
        out.push(top);
      }
      if (!found) return null; // unmatched ")"
    }
  }
  while (stack.length > 0) {
    const top = stack.pop()!;
    if (top.t === "lp") return null; // unmatched "("
    out.push(top);
  }
  return out;
}

function evalRpn(rpn: Token[]): number | null {
  const stack: number[] = [];
  for (const tok of rpn) {
    if (tok.t === "num") {
      stack.push(tok.v);
    } else if (tok.t === "op") {
      if (tok.v === "u-" || tok.v === "u+") {
        const a = stack.pop();
        if (a === undefined) return null;
        stack.push(tok.v === "u-" ? -a : a);
        continue;
      }
      const b = stack.pop();
      const a = stack.pop();
      if (a === undefined || b === undefined) return null;
      switch (tok.v) {
        case "+":
          stack.push(a + b);
          break;
        case "-":
          stack.push(a - b);
          break;
        case "*":
          stack.push(a * b);
          break;
        case "/":
          stack.push(b === 0 ? NaN : a / b);
          break;
        case "%":
          stack.push(b === 0 ? NaN : a % b);
          break;
        case "^":
          stack.push(a ** b);
          break;
      }
    }
  }
  return stack.length === 1 ? stack[0] : null;
}

/** Evaluate an arithmetic expression; never throws, never executes code. */
export function calculate(expression: string): CalcResult {
  const trimmed = expression.trim().slice(0, 500);
  if (!trimmed) return { ok: false, error: "Empty expression" };
  const tokens = tokenize(trimmed);
  if (!tokens) return { ok: false, error: "Expression contains invalid characters" };
  const rpn = toRpn(tokens);
  if (!rpn) return { ok: false, error: "Mismatched parentheses" };
  const value = evalRpn(rpn);
  if (value === null || Number.isNaN(value) || !Number.isFinite(value)) {
    return { ok: false, error: "Invalid expression or division by zero" };
  }
  const rounded = Math.round(value * 1e6) / 1e6;
  return { ok: true, value: rounded };
}
