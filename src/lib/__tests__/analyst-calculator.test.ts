import { describe, expect, it } from "vitest";
import { calculate } from "../analyst-calculator";

describe("calculate", () => {
  it("evaluates basic arithmetic", () => {
    expect(calculate("2 + 3 * 4")).toEqual({ ok: true, value: 14 });
    expect(calculate("(2 + 3) * 4")).toEqual({ ok: true, value: 20 });
    expect(calculate("10 / 4")).toEqual({ ok: true, value: 2.5 });
    expect(calculate("10 % 3")).toEqual({ ok: true, value: 1 });
    expect(calculate("2 ^ 10")).toEqual({ ok: true, value: 1024 });
  });

  it("handles unary minus", () => {
    expect(calculate("-5 + 10")).toEqual({ ok: true, value: 5 });
    expect(calculate("2 * -3")).toEqual({ ok: true, value: -6 });
    expect(calculate("--5")).toEqual({ ok: true, value: 5 });
  });

  it("respects precedence and right-assoc powers", () => {
    expect(calculate("2 + 3 * 4 - 5")).toEqual({ ok: true, value: 9 });
    expect(calculate("2 ^ 3 ^ 2")).toEqual({ ok: true, value: 512 });
    expect(calculate("100 - 50 - 25")).toEqual({ ok: true, value: 25 });
  });

  it("does percentage arithmetic on cents", () => {
    expect(calculate("(7500 / 10000) * 100")).toEqual({ ok: true, value: 75 });
    expect(calculate("1234567 - 987654")).toEqual({ ok: true, value: 246913 });
  });

  it("rejects identifiers and injection attempts", () => {
    expect(calculate("process.env").ok).toBe(false);
    expect(calculate("constructor").ok).toBe(false);
    expect(calculate("alert(1)").ok).toBe(false);
    expect(calculate("1; 2").ok).toBe(false);
    expect(calculate("billed - collected").ok).toBe(false);
  });

  it("rejects malformed input", () => {
    expect(calculate("").ok).toBe(false);
    expect(calculate("((1)").ok).toBe(false);
    expect(calculate("1)").ok).toBe(false);
    expect(calculate("1 / 0").ok).toBe(false);
    expect(calculate(".").ok).toBe(false);
    expect(calculate("1 2").ok).toBe(false);
    expect(calculate("1+".repeat(400) + "1").ok).toBe(false);
  });
});
