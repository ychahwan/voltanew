import { describe, expect, it } from "vitest";
import {
  MESSAGE_PLACEHOLDERS,
  REMINDER_BULK_CAP,
  assertValidTemplateBody,
  claimReminderSend,
  fmtBalance,
  placeholdersIn,
  planBulkSend,
  releaseReminderSend,
  reminderBalanceFields,
  reminderPreviewBalance,
  reminderPreviewFields,
  reminderPreviewBody,
  renderTemplate,
  type RenderContext,
} from "../messages";

const ctx = (over: Partial<RenderContext> = {}): RenderContext => ({
  name: "Sami",
  family: "Karam",
  code: "CL-000123",
  balance: 1250,
  currency: "USD",
  ...over,
});

describe("fmtBalance", () => {
  it("formats cents as major units, dropping only whole .00", () => {
    expect(fmtBalance(1250)).toBe("12.50");
    expect(fmtBalance(0)).toBe("0");
    expect(fmtBalance(99)).toBe("0.99");
    expect(fmtBalance(125000)).toBe("1250");
  });
});

describe("reminderPreviewBalance", () => {
  it("uses the authoritative balance returned for the preview recipient", () => {
    expect(reminderPreviewBalance({ status: "available", amount: 1250 })).toBe(1250);
  });

  it("shows a loading marker while the authoritative balance is unresolved", () => {
    expect(reminderPreviewBalance(undefined)).toBe("…");
  });

  it("fails closed when the authoritative balance is unavailable", () => {
    expect(reminderPreviewBalance({ status: "unavailable" })).toBe("Balance unavailable");
    expect(reminderPreviewBalance(null)).toBe("Balance unavailable");
  });
});

describe("reminderBalanceFields", () => {
  it("keeps a single currency compatible with existing templates", () => {
    expect(reminderBalanceFields([{ currency: "LBP", amount: 1250 }], "USD"))
      .toEqual({ balance: 1250, currency: "LBP" });
  });

  it("labels every amount when a client has mixed-currency bills", () => {
    expect(reminderBalanceFields([
      { currency: "USD", amount: 1250 },
      { currency: "LBP", amount: 3000 },
    ], "USD")).toEqual({ balance: "12.50 USD · 30 LBP", currency: "" });
    expect(reminderPreviewFields({
      status: "available",
      amount: 4250,
      byCurrency: [
        { currency: "USD", amount: 1250 },
        { currency: "LBP", amount: 3000 },
      ],
    }, "USD")).toEqual({ balance: "12.50 USD · 30 LBP", currency: "" });
  });

  it("uses an explicit fallback currency for a zero balance", () => {
    expect(reminderBalanceFields([], "LBP")).toEqual({ balance: 0, currency: "LBP" });
  });
});

describe("renderTemplate", () => {
  it("replaces all supported placeholders", () => {
    const now = new Date();
    const out = renderTemplate(
      "Hi {{fullname}}, code {{code}} owes {{balance}} {{currency}} ({{month}} {{year}})",
      ctx(),
    );
    expect(out).toBe(
      `Hi Sami Karam, code CL-000123 owes 12.50 USD (${now.toLocaleString("en-US", { month: "long" })} ${now.getFullYear()})`,
    );
  });

  it("splits name/family and tolerates a missing family", () => {
    expect(renderTemplate("{{name}}|{{family}}", ctx())).toBe("Sami|Karam");
    expect(renderTemplate("{{fullname}}", ctx({ family: undefined }))).toBe("Sami");
    expect(renderTemplate("{{name}} {{family}}", ctx({ family: undefined }))).toBe("Sami ");
  });

  it("is case-insensitive and whitespace-tolerant for tokens", () => {
    expect(renderTemplate("{{ NAME }}", ctx())).toBe("Sami");
    expect(renderTemplate("{{Balance}}", ctx())).toBe("12.50");
  });

  it("drops unknown tokens instead of throwing (validation is separate)", () => {
    expect(renderTemplate("x {{bogus}} y", ctx())).toBe("x  y");
  });

  it("leaves text without tokens untouched", () => {
    expect(renderTemplate("plain reminder", ctx())).toBe("plain reminder");
  });
});

describe("placeholdersIn", () => {
  it("lists unique tokens case-insensitively", () => {
    expect(placeholdersIn("{{name}} {{NAME}} {{balance}}")).toEqual([
      "name",
      "balance",
    ]);
  });

  it("returns empty for token-free bodies", () => {
    expect(placeholdersIn("no tokens here")).toEqual([]);
  });
});

describe("assertValidTemplateBody", () => {
  it("accepts valid bodies", () => {
    expect(() => assertValidTemplateBody("Hi {{name}}, you owe {{balance}}")).not.toThrow();
    expect(() => assertValidTemplateBody("plain")).not.toThrow();
  });

  it("rejects empty and whitespace-only bodies", () => {
    expect(() => assertValidTemplateBody("")).toThrow(/required/i);
    expect(() => assertValidTemplateBody("   \n  ")).toThrow(/required/i);
  });

  it("rejects bodies over 1024 characters", () => {
    expect(() => assertValidTemplateBody("x".repeat(1025))).toThrow(/too long/i);
    expect(() => assertValidTemplateBody("x".repeat(1024))).not.toThrow();
  });

  it("rejects unknown placeholders", () => {
    expect(() => assertValidTemplateBody("Hi {{phone}}")).toThrow(/\{\{phone\}\}/);
  });
});

describe("MESSAGE_PLACEHOLDERS", () => {
  it("exposes the documented placeholder list", () => {
    expect(MESSAGE_PLACEHOLDERS).toContain("fullname");
    expect(MESSAGE_PLACEHOLDERS).toHaveLength(8);
  });
});

describe("planBulkSend", () => {
  const n = (count: number, canMessage: boolean) =>
    Array.from({ length: count }, () => ({ canMessage }));

  it("queues every messageable recipient below the cap", () => {
    const plan = planBulkSend([...n(3, true), ...n(2, false), ...n(2, true)]);
    expect(plan.queueIndices).toEqual([0, 1, 2, 5, 6]);
    expect(plan.skippedNoPhone).toBe(2);
    expect(plan.skippedOverCap).toBe(0);
  });

  it("caps dispatched sends — cap counts queued, not skipped rows", () => {
    const plan = planBulkSend(n(250, true));
    expect(plan.queueIndices).toHaveLength(REMINDER_BULK_CAP);
    expect(plan.skippedOverCap).toBe(250 - REMINDER_BULK_CAP);
  });

  it("no-phone rows never consume cap slots", () => {
    // 190 no-phone + 150 with phones = 140 dispatched, 0 over cap.
    const plan = planBulkSend([...n(190, false), ...n(150, true)]);
    expect(plan.queueIndices).toHaveLength(150);
    expect(plan.skippedNoPhone).toBe(190);
    expect(plan.skippedOverCap).toBe(0);
  });

  it("keeps original ordering for queued indices", () => {
    const plan = planBulkSend([
      { canMessage: true },
      { canMessage: false },
      { canMessage: true },
    ]);
    expect(plan.queueIndices).toEqual([0, 2]);
  });

  it("handles the empty audience", () => {
    expect(planBulkSend([])).toEqual({
      queueIndices: [],
      skippedNoPhone: 0,
      skippedOverCap: 0,
    });
  });
});

describe("reminder send safety", () => {
  it("allows only one in-flight send until the action releases the guard", () => {
    const lock = { current: false };

    expect(claimReminderSend(lock)).toBe(true);
    expect(claimReminderSend(lock)).toBe(false);
    releaseReminderSend(lock);
    expect(claimReminderSend(lock)).toBe(true);
  });

  it("previews the selected saved body when sending and the draft while editing", () => {
    expect(reminderPreviewBody("send", "Draft body", "Saved body")).toBe("Saved body");
    expect(reminderPreviewBody("templates", "Draft body", "Saved body")).toBe("Draft body");
    expect(reminderPreviewBody("send", "Draft body", undefined)).toBe("");
  });
});
