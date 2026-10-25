import { afterEach, expect, it, vi } from "vitest";
import { getFunctionName } from "convex/server";
import { ask } from "../analyst";
import { callAi } from "../../lib/ai-providers";

vi.mock("../../lib/ai-providers", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../lib/ai-providers")>()),
  callAi: vi.fn(),
}));

afterEach(() => vi.clearAllMocks());

it("answers dashboard questions from bounded summary queries without collecting tenant tables", async () => {
  vi.mocked(callAi)
    .mockResolvedValueOnce({
      text: "",
      toolCalls: [{ name: "overview", args: {} }],
      toolCallIds: ["overview-1"],
    })
    .mockResolvedValueOnce({ text: "There are 42 active clients.", toolCalls: [], toolCallIds: [] });

  const queryNames: string[] = [];
  const mutationNames: string[] = [];
  const queryResults: Record<string, unknown> = {
    "analyst:viewer": { role: "tenant_admin", tenantId: "tenant-a", mustChangePassword: false },
    "tenants:isArchivedInternal": false,
    "analyst:hasActiveRunForUser": false,
    "analyst:runContext": {
      settings: { aiProvider: "gemini", geminiApiKey: "test-only", currency: "USD", zones: [] },
      tenantName: "Test Utility",
    },
    "overview:summary": { available: true, activeClients: 42, cabinetCount: 3 },
    "payments:totalsByCurrency": { available: true, totals: [{ currency: "USD", approved: 1200, pending: 0, total: 1200 }] },
    "bills:analytics": { available: false, reason: "history_limit" },
    "bills:overdueAgeingSummary": { available: false },
    "expenses:summary": { available: true, month: 500 },
  };
  const ctx = {
    auth: { getUserIdentity: async () => ({ subject: "user-a" }) },
    runQuery: async (ref: Parameters<typeof getFunctionName>[0]) => {
      const name = getFunctionName(ref);
      queryNames.push(name);
      if (!(name in queryResults)) throw new Error(`Unexpected query ${name}`);
      if (name === "bills:analytics") throw new Error("history unavailable");
      return queryResults[name];
    },
    runMutation: async (ref: Parameters<typeof getFunctionName>[0]) => {
      const name = getFunctionName(ref);
      mutationNames.push(name);
      return name === "analyst:createRun" ? "run-a" : undefined;
    },
  };

  const result = await (ask as unknown as {
    _handler: (ctx: unknown, args: { question: string }) => Promise<{ answer: string }>;
  })._handler(ctx, { question: "How many active clients are there?" });

  expect(result.answer).toContain("42 active clients");
  expect(queryNames).toEqual(expect.arrayContaining([
    "overview:summary",
    "payments:totalsByCurrency",
    "bills:analytics",
    "bills:overdueAgeingSummary",
    "expenses:summary",
  ]));
  expect(queryNames).not.toContain("analyst:collectPage");
  expect(mutationNames).toContain("analyst:updateRunStatus");
  expect(callAi).toHaveBeenCalledTimes(2);
  expect(vi.mocked(callAi).mock.calls.every(([options]) =>
    typeof options.timeoutMs === "number" && options.timeoutMs > 0 && options.timeoutMs <= 120_000,
  )).toBe(true);
  const finalCall = vi.mocked(callAi).mock.calls[1]?.[0];
  expect(JSON.stringify(finalCall?.messages)).toContain('"available":false');
  expect(JSON.stringify(finalCall?.messages)).toContain("source_query_failed");
  expect(JSON.stringify(finalCall?.messages)).toContain('"activeClients":42');
});
