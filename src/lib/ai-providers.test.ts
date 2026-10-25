import { afterEach, describe, expect, it, vi } from "vitest";
import {
  callGemini,
  callOpenAi,
  isOpenAiReasoningModel,
  openAiCompatRetryBody,
  type AgentMessage,
  type OpenAiOptions,
} from "./ai-providers";

const baseOpts: OpenAiOptions = {
  apiKey: "sk-test-key-1234567890abcdef",
  model: "gpt-4o-mini",
  baseUrl: "https://api.openai.com/v1",
  systemPrompt: "sys",
  messages: [{ role: "user", parts: [{ text: "hi" }] }],
  temperature: 0.2,
  maxOutputTokens: 4096,
};

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const okCompletion = {
  choices: [{ message: { role: "assistant", content: "Answer", tool_calls: [] } }],
};

const okGemini = {
  candidates: [{ content: { parts: [{ text: "Answer" }] } }],
};

type WireToolCall = { id: string };
type WireMessage = {
  role: string;
  content?: unknown;
  tool_calls?: WireToolCall[];
  tool_call_id?: string;
};

function isWireMessage(value: unknown): value is WireMessage {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function wireMessages(body: Record<string, unknown>): WireMessage[] {
  return Array.isArray(body.messages) ? body.messages.filter(isWireMessage) : [];
}

/** Capture request bodies and replay scripted responses in order. */
function stubFetchSequence(responses: { status: number; body: unknown }[]) {
  const bodies: Record<string, unknown>[] = [];
  const fetchMock = vi.fn(async (_url: string | URL, init?: RequestInit) => {
    bodies.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
    const next = responses[bodies.length - 1] ?? responses[responses.length - 1];
    return jsonResponse(next.status, next.body);
  });
  vi.stubGlobal("fetch", fetchMock);
  return bodies;
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("provider request timeout", () => {
  it("honors the caller's remaining-run timeout instead of the global default", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(() => {})));

    const request = callOpenAi({ ...baseOpts, timeoutMs: 1_000 });
    const rejection = expect(request).rejects.toThrow("AI request timed out after 1s");
    await vi.advanceTimersByTimeAsync(1_000);
    await rejection;
  });
});

describe("isOpenAiReasoningModel", () => {
  it("detects o-series and gpt-5 family models", () => {
    expect(isOpenAiReasoningModel("o1")).toBe(true);
    expect(isOpenAiReasoningModel("o3-mini")).toBe(true);
    expect(isOpenAiReasoningModel("o4-mini")).toBe(true);
    expect(isOpenAiReasoningModel("gpt-5")).toBe(true);
    expect(isOpenAiReasoningModel("gpt-5-mini")).toBe(true);
    expect(isOpenAiReasoningModel("gpt-5.1")).toBe(true);
    expect(isOpenAiReasoningModel("  GPT-5-NANO ")).toBe(true);
  });

  it("detects reasoning models behind a vendor prefix (OpenRouter-style ids)", () => {
    expect(isOpenAiReasoningModel("openai/gpt-5")).toBe(true);
    expect(isOpenAiReasoningModel("openai/o3-mini")).toBe(true);
  });

  it("does not flag classic chat models", () => {
    expect(isOpenAiReasoningModel("gpt-4o-mini")).toBe(false);
    expect(isOpenAiReasoningModel("gpt-4.1")).toBe(false);
    expect(isOpenAiReasoningModel("gpt-3.5-turbo")).toBe(false);
    expect(isOpenAiReasoningModel("openai/gpt-4o-mini")).toBe(false);
  });
});

describe("openAiCompatRetryBody", () => {
  it("ignores non-400 errors and unrelated 400s", () => {
    const body = { model: "m", max_completion_tokens: 4096 };
    expect(openAiCompatRetryBody(body, 500, "server exploded")).toBeUndefined();
    expect(
      openAiCompatRetryBody(body, 400, "This model's maximum context length is 8192 tokens"),
    ).toBeUndefined();
    expect(openAiCompatRetryBody(body, 400, "")).toBeUndefined();
  });

  it("falls back to max_tokens when the endpoint rejects max_completion_tokens", () => {
    const body = { model: "m", max_completion_tokens: 4096, temperature: 0.2 };
    const retry = openAiCompatRetryBody(
      body,
      400,
      "Unsupported parameter: 'max_completion_tokens' is not supported with this model. Use 'max_tokens' instead.",
    );
    expect(retry).toBeDefined();
    expect(retry!.max_tokens).toBe(4096);
    expect(retry!.max_completion_tokens).toBeUndefined();
    expect(retry!.model).toBe("m");
    expect(retry!.temperature).toBe(0.2);
  });

  it("drops temperature when the model only supports the default", () => {
    const body = { model: "m", max_completion_tokens: 4096, temperature: 0.2 };
    const retry = openAiCompatRetryBody(
      body,
      400,
      "Unsupported value: 'temperature' does not support 0.2 with this model. Only the default (1) value is supported.",
    );
    expect(retry).toBeDefined();
    expect(retry!.temperature).toBeUndefined();
    expect(retry!.max_completion_tokens).toBe(4096);
  });

  it("follows the API's 'Use x instead' hint when the message names both parameters", () => {
    // The historically reported error names 'max_tokens' as unsupported while
    // also mentioning 'max_completion_tokens' — the hint decides the direction.
    const legacyBody = { model: "m", max_tokens: 4096 };
    const retry = openAiCompatRetryBody(
      legacyBody,
      400,
      "Unsupported parameter: 'max_tokens' is not supported with this model. Use 'max_completion_tokens' instead.",
    );
    expect(retry).toBeDefined();
    expect(retry!.max_completion_tokens).toBe(4096);
    expect(retry!.max_tokens).toBeUndefined();
  });

  it("does not swap into the rejected parameter when the body already matches the hint", () => {
    // Body already uses the suggested parameter — the complaint cannot apply
    // to what we sent, so retrying the same body is pointless (undefined).
    const body = { model: "m", max_completion_tokens: 4096 };
    expect(
      openAiCompatRetryBody(
        body,
        400,
        "Unsupported parameter: 'max_tokens' is not supported with this model. Use 'max_completion_tokens' instead.",
      ),
    ).toBeUndefined();
  });

  it("returns undefined when nothing in the body matches the complaint", () => {
    const body = { model: "m", messages: [] };
    expect(openAiCompatRetryBody(body, 400, "Unknown parameter: 'foo'")).toBeUndefined();
  });
});

describe("callOpenAi", () => {
  it("validates malformed provider tool-call output instead of forwarding it", async () => {
    stubFetchSequence([{
      status: 200,
      body: {
        choices: [{
          message: {
            content: "",
            tool_calls: [
              { id: 42, function: { name: 7, arguments: "[]" } },
              null,
              { function: null },
            ],
          },
        }],
      },
    }]);

    await expect(callOpenAi(baseOpts)).resolves.toMatchObject({
      text: "",
      toolCallIds: ["", ""],
      toolCalls: [{ name: "", args: {} }, { name: "", args: {} }],
    });
  });

  it("sends max_completion_tokens (not deprecated max_tokens) and temperature for classic models", async () => {
    const bodies = stubFetchSequence([{ status: 200, body: okCompletion }]);
    const turn = await callOpenAi(baseOpts);

    expect(turn.text).toBe("Answer");
    expect(bodies).toHaveLength(1);
    expect(bodies[0].max_tokens).toBeUndefined();
    expect(bodies[0].max_completion_tokens).toBe(4096);
    expect(bodies[0].temperature).toBe(0.2);
  });

  it("omits temperature and the token cap for reasoning models", async () => {
    const bodies = stubFetchSequence([{ status: 200, body: okCompletion }]);
    await callOpenAi({ ...baseOpts, model: "gpt-5" });

    expect(bodies[0].temperature).toBeUndefined();
    expect(bodies[0].max_completion_tokens).toBeUndefined();
    expect(bodies[0].max_tokens).toBeUndefined();
  });

  it("omits tools from the wire body for a no-tools wrap-up round (tools: [])", async () => {
    // The analyst's forced wrap-up passes tools: [] so the model must answer
    // in text; the body must not carry an empty tools array.
    const bodies = stubFetchSequence([{ status: 200, body: okCompletion }]);
    const conversation: AgentMessage[] = [
      { role: "user", parts: [{ text: "compare collectors" }] },
      { role: "model", parts: [{ toolCall: { name: "insights", args: {} } }] },
      { role: "user", parts: [{ toolResult: { name: "insights", result: { ok: true } } }] },
      { role: "user", parts: [{ text: "Tool-use limit reached. Answer now." }] },
    ];
    await callOpenAi({ ...baseOpts, messages: conversation, tools: [] });

    expect(bodies[0].tools).toBeUndefined();
    expect(bodies[0].tool_choice).toBeUndefined();
    const msgs = wireMessages(bodies[0]);
    // History keeps the paired assistant/tool messages; the wrap-up prompt is
    // the final user turn.
    expect(msgs[msgs.length - 1].role).toBe("user");
    expect(String(msgs[msgs.length - 1].content)).toContain("Answer now");
  });

  it("retries once with max_tokens when a gateway rejects max_completion_tokens", async () => {
    const bodies = stubFetchSequence([
      {
        status: 400,
        body: {
          error: {
            message:
              "Unsupported parameter: 'max_completion_tokens' is not supported with this model. Use 'max_tokens' instead.",
          },
        },
      },
      { status: 200, body: okCompletion },
    ]);
    const turn = await callOpenAi(baseOpts);

    expect(turn.text).toBe("Answer");
    expect(bodies).toHaveLength(2);
    expect(bodies[0].max_completion_tokens).toBe(4096);
    expect(bodies[1].max_tokens).toBe(4096);
    expect(bodies[1].max_completion_tokens).toBeUndefined();
  });

  it("retries once without temperature when the model rejects it", async () => {
    const bodies = stubFetchSequence([
      {
        status: 400,
        body: {
          error: {
            message:
              "Unsupported value: 'temperature' does not support 0.2 with this model. Only the default (1) value is supported.",
          },
        },
      },
      { status: 200, body: okCompletion },
    ]);
    const turn = await callOpenAi({ ...baseOpts, model: "gpt-4.1-mini" });

    expect(turn.text).toBe("Answer");
    expect(bodies).toHaveLength(2);
    expect(bodies[0].temperature).toBe(0.2);
    expect(bodies[1].temperature).toBeUndefined();
  });

  it("surfaces the API message when the retry also fails", async () => {
    stubFetchSequence([
      {
        status: 400,
        body: { error: { message: "'temperature' does not support 0.2 with this model." } },
      },
      { status: 401, body: { error: { message: "Incorrect API key provided." } } },
    ]);
    await expect(callOpenAi(baseOpts)).rejects.toThrow(
      "OpenAI error 401: Incorrect API key provided.",
    );
  });
});

describe("callOpenAi tool_call id pairing", () => {
  const toolsDecl = [
    { name: "insights", description: "d", parameters: { type: "object", properties: {} } },
  ];

  function findRole(msgs: WireMessage[], role: string): WireMessage | undefined {
    return msgs.find((m) => m.role === role);
  }

  it("pairs each tool result with the assistant tool_call id it answers", async () => {
    // Reproduces the production 400: 'tool_call_id' of 'call_2_insights' not
    // found in 'tool_calls' of previous message. The tool message must carry
    // the id assigned to the assistant echo in the SAME conversion.
    const bodies = stubFetchSequence([{ status: 200, body: okCompletion }]);
    const conversation: AgentMessage[] = [
      { role: "user", parts: [{ text: "health check" }] },
      { role: "model", parts: [{ toolCall: { name: "insights", args: {} } }] },
      { role: "user", parts: [{ toolResult: { name: "insights", result: { ok: true } } }] },
    ];
    await callOpenAi({ ...baseOpts, messages: conversation, tools: toolsDecl });

    const msgs = wireMessages(bodies[0]);
    const assistant = findRole(msgs, "assistant");
    const toolMsg = findRole(msgs, "tool");
    if (!assistant || !toolMsg) throw new Error("Expected an assistant tool call and tool response");
    const assistantToolCall = assistant.tool_calls?.[0];
    if (!assistantToolCall) throw new Error("Expected exactly one assistant tool call");
    expect(assistant.tool_calls).toHaveLength(1);
    expect(toolMsg.tool_call_id).toBe(assistantToolCall.id);
    // The old synthetic fallback id must never reappear.
    expect(toolMsg.tool_call_id).not.toBe("call_2_insights");
  });

  it("prefers converter-assigned ids over stale pendingToolCallIds (legacy field)", async () => {
    // Real API ids from a previous response can never match the rebuilt
    // assistant echo — the converter's own ids are the only valid pairing.
    const bodies = stubFetchSequence([{ status: 200, body: okCompletion }]);
    const conversation: AgentMessage[] = [
      { role: "user", parts: [{ text: "q" }] },
      { role: "model", parts: [{ toolCall: { name: "insights", args: {} } }] },
      {
        role: "user",
        parts: [{ toolResult: { name: "insights", result: { ok: true } } }],
        pendingToolCallIds: ["call_FROM_OLD_RESPONSE"],
      },
    ];
    await callOpenAi({ ...baseOpts, messages: conversation, tools: toolsDecl });

    const msgs = wireMessages(bodies[0]);
    const toolMsg = findRole(msgs, "tool");
    const assistant = findRole(msgs, "assistant");
    if (!assistant || !toolMsg?.tool_call_id) throw new Error("Expected an assistant tool call and tool response");
    const assistantToolCall = assistant.tool_calls?.[0];
    if (!assistantToolCall) throw new Error("Expected an assistant tool call");
    expect(toolMsg.tool_call_id).toBe(assistantToolCall.id);
    expect(toolMsg.tool_call_id).not.toBe("call_FROM_OLD_RESPONSE");
  });

  it("pairs ids across multiple tool rounds (OpenAI validation invariant)", async () => {
    const bodies = stubFetchSequence([{ status: 200, body: okCompletion }]);
    const conversation: AgentMessage[] = [
      { role: "user", parts: [{ text: "q" }] },
      { role: "model", parts: [{ toolCall: { name: "overview", args: {} } }] },
      { role: "user", parts: [{ toolResult: { name: "overview", result: { ok: 1 } } }] },
      { role: "model", parts: [{ toolCall: { name: "insights", args: {} } }] },
      { role: "user", parts: [{ toolResult: { name: "insights", result: { ok: 2 } } }] },
    ];
    await callOpenAi({ ...baseOpts, messages: conversation, tools: toolsDecl });

    const msgs = wireMessages(bodies[0]);
    // Walk the wire conversation exactly like OpenAI's validator: every tool
    // message must reference a tool_call id from the assistant message that
    // immediately precedes it.
    let lastIds: string[] = [];
    let toolCount = 0;
    for (const m of msgs) {
      if (m.role === "assistant" && Array.isArray(m.tool_calls) && m.tool_calls.length > 0) {
        lastIds = m.tool_calls.map((call) => call.id);
      } else if (m.role === "tool") {
        expect(lastIds).toContain(m.tool_call_id);
        toolCount++;
      }
    }
    expect(toolCount).toBe(2);
  });

  it("gives parallel tool calls distinct ids and pairs results in order", async () => {
    const bodies = stubFetchSequence([{ status: 200, body: okCompletion }]);
    const conversation: AgentMessage[] = [
      { role: "user", parts: [{ text: "q" }] },
      {
        role: "model",
        parts: [
          { toolCall: { name: "overview", args: {} } },
          { toolCall: { name: "insights", args: {} } },
        ],
      },
      {
        role: "user",
        parts: [
          { toolResult: { name: "overview", result: { ok: 1 } } },
          { toolResult: { name: "insights", result: { ok: 2 } } },
        ],
      },
    ];
    await callOpenAi({ ...baseOpts, messages: conversation, tools: toolsDecl });

    const msgs = wireMessages(bodies[0]);
    const assistant = findRole(msgs, "assistant");
    const toolMsgs = msgs.filter((m) => m.role === "tool");
    const ids = (assistant?.tool_calls ?? []).map((call) => call.id);
    expect(new Set(ids).size).toBe(2);
    expect(toolMsgs.map((message) => message.tool_call_id)).toEqual(ids);
  });
});

describe("callGemini", () => {
  it("ignores malformed candidate and function-call shapes", async () => {
    stubFetchSequence([{
      status: 200,
      body: {
        candidates: [{
          content: {
            parts: [
              null,
              { text: "safe text" },
              { functionCall: { name: 1, args: [] } },
              { functionCall: { name: "insights", args: { range: "month" } } },
            ],
          },
        }],
      },
    }]);

    await expect(callGemini({
      apiKey: "g-key",
      model: "gemini-flash-latest",
      systemPrompt: "sys",
      messages: baseOpts.messages,
    })).resolves.toEqual({
      text: "safe text",
      toolCallIds: ["gemini_0", "gemini_1"],
      toolCalls: [
        { name: "", args: {} },
        { name: "insights", args: { range: "month" } },
      ],
    });
  });

  it("returns an empty turn for a malformed top-level payload", async () => {
    stubFetchSequence([{ status: 200, body: null }]);

    await expect(callGemini({
      apiKey: "g-key",
      model: "gemini-flash-latest",
      systemPrompt: "sys",
      messages: baseOpts.messages,
    })).resolves.toEqual({ text: "", toolCallIds: [], toolCalls: [] });
  });

  it("defaults maxOutputTokens high enough for thinking models", async () => {
    const bodies = stubFetchSequence([{ status: 200, body: okGemini }]);
    const turn = await callGemini({
      apiKey: "g-key",
      model: "gemini-flash-latest",
      systemPrompt: "s",
      messages: baseOpts.messages,
    });

    expect(turn.text).toBe("Answer");
    const gen = bodies[0].generationConfig as Record<string, unknown>;
    expect(gen.maxOutputTokens).toBe(8192);
    expect(gen.temperature).toBe(0.2);
  });

  it("passes an explicit maxOutputTokens through unchanged", async () => {
    const bodies = stubFetchSequence([{ status: 200, body: okGemini }]);
    await callGemini({
      apiKey: "g-key",
      model: "gemini-flash-latest",
      systemPrompt: "s",
      messages: baseOpts.messages,
      maxOutputTokens: 16384,
    });

    const gen = bodies[0].generationConfig as Record<string, unknown>;
    expect(gen.maxOutputTokens).toBe(16384);
  });

  it("omits tools from the request for a no-tools wrap-up round (tools: [])", async () => {
    const bodies = stubFetchSequence([{ status: 200, body: okGemini }]);
    const conversation: AgentMessage[] = [
      { role: "user", parts: [{ text: "compare collectors" }] },
      { role: "model", parts: [{ toolCall: { name: "insights", args: {} } }] },
      { role: "user", parts: [{ toolResult: { name: "insights", result: { ok: true } } }] },
      { role: "user", parts: [{ text: "Tool-use limit reached. Answer now." }] },
    ];
    await callGemini({
      apiKey: "g-key",
      model: "gemini-flash-latest",
      systemPrompt: "s",
      messages: conversation,
      tools: [],
    });

    expect(bodies[0].tools).toBeUndefined();
    const contents = bodies[0].contents as { role: string; parts: Record<string, unknown>[] }[];
    // The wrap-up user text is the last content; history keeps the paired
    // functionCall / functionResponse parts.
    expect(String(contents[contents.length - 1].parts[0].text)).toContain("Answer now");
    expect(contents[1].parts[0].functionCall).toBeDefined();
    expect(contents[2].parts[0].functionResponse).toBeDefined();
  });

  it("throws a Gemini-prefixed error with the API body", async () => {
    stubFetchSequence([{ status: 400, body: { error: { message: "API key not valid" } } }]);
    await expect(
      callGemini({
        apiKey: "bad",
        model: "gemini-flash-latest",
        systemPrompt: "s",
        messages: baseOpts.messages,
      }),
    ).rejects.toThrow(/Gemini error 400:/);
  });
});
