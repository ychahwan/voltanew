/**
 * Multi-provider AI support (Gemini + any OpenAI-compatible API).
 *
 * The AI Analyst agent and the meter-photo reader both call an LLM with a
 * provider-dependent wire format. This module centralizes:
 *   • provider + model resolution (tenant settings → sane defaults)
 *   • the Gemini generateContent call (function calling + vision)
 *   • the OpenAI chat.completions call (tools + vision, incl. custom base
 *     URLs so Azure/OpenRouter/local gateways work)
 */

// ── Provider identity ────────────────────────────────────────────────────────

export type AiProvider = "gemini" | "openai";

export const DEFAULT_GEMINI_MODEL = "gemini-flash-latest";
export const DEFAULT_OPENAI_MODEL = "gpt-4o-mini";

/** Default base URL for OpenAI-compatible endpoints (override in Settings). */
export const OPENAI_BASE_URL = "https://api.openai.com/v1";

export function normalizeProvider(p: string | undefined | null): AiProvider {
  return p === "openai" ? "openai" : "gemini";
}

/** Settings model name may be blank/whitespace — fall back per provider. */
export function resolveModel(provider: AiProvider, rawModel: string | undefined): string {
  const m = rawModel?.trim();
  return m || (provider === "openai" ? DEFAULT_OPENAI_MODEL : DEFAULT_GEMINI_MODEL);
}

/** OpenAI key shapes: legacy "sk-…" and project-scoped "sk-proj-…". */
export function looksLikeOpenAiKey(key: string): boolean {
  return /^sk-[A-Za-z0-9_-]{20,}$/.test(key);
}

/** Trim + collapse an optional base URL; empty → official API. */
export function normalizeBaseUrl(raw: string | undefined): string {
  const u = raw?.trim().replace(/\/+$/, "");
  return u || OPENAI_BASE_URL;
}

// ── Resolved config handed to the call helpers ───────────────────────────────

export interface AiConfig {
  provider: AiProvider;
  apiKey: string;
  model: string;
  baseUrl: string; // OpenAI-compatible only (ignored by Gemini)
}

// ── Tool declarations (provider-neutral description of the agent tools) ─────

export interface ToolDecl {
  name: string;
  description: string;
  /** JSON-Schema-ish parameters (OpenAI style); converted for Gemini. */
  parameters: Record<string, unknown>;
}

/** Convert an OpenAI-style parameters schema to Gemini's Type enum format. */
export function openaiSchemaToGemini(schema: Record<string, unknown>): Record<string, unknown> {
  if (!schema || typeof schema !== "object") return { type: "OBJECT", properties: {} };
  const typeMap: Record<string, string> = {
    object: "OBJECT",
    string: "STRING",
    number: "NUMBER",
    integer: "INTEGER",
    boolean: "BOOLEAN",
    array: "ARRAY",
  };
  const out: Record<string, unknown> = {
    type: typeMap[String(schema.type ?? "object")] ?? "OBJECT",
  };
  if (schema.description) out.description = schema.description;
  if (Array.isArray(schema.required)) out.required = schema.required;
  if (schema.enum) out.enum = schema.enum;
  if (schema.properties && typeof schema.properties === "object") {
    const props: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(schema.properties as Record<string, unknown>)) {
      props[k] = openaiSchemaToGemini(v as Record<string, unknown>);
    }
    out.properties = props;
  }
  if (schema.items !== undefined) {
    out.items = openaiSchemaToGemini(
      (Array.isArray(schema.items) ? schema.items[0] : schema.items) as Record<string, unknown>,
    );
  }
  return out;
}

// ── Neutral conversation shape ───────────────────────────────────────────────

export type AgentPart =
  | { text: string }
  | { imageUrl: { mimeType: string; base64: string } }
  | { toolCall: { name: string; args: Record<string, unknown> } }
  | { toolResult: { name: string; result: unknown } };

export interface AgentMessage {
  role: "user" | "model";
  parts: AgentPart[];
  /**
   * Legacy: caller-supplied tool_call ids for the toolResult parts of this
   * message. The OpenAI converter instead pairs results with the ids it
   * assigned to the immediately preceding assistant tool_calls — the only ids
   * OpenAI accepts, since the assistant echo is rebuilt at conversion time.
   * This field is consulted only as a fallback.
   */
  pendingToolCallIds?: string[];
}

export interface AgentTurnResult {
  text: string;
  /** OpenAI tool_call ids in call order (Gemini turns have none). */
  toolCallIds: string[];
  toolCalls: { name: string; args: Record<string, unknown> }[];
}

// ── Gemini ───────────────────────────────────────────────────────────────────

export const GEMINI_ENDPOINT = (model: string) =>
  `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

export interface AiCallOptions {
  systemPrompt: string;
  messages: AgentMessage[];
  tools?: ToolDecl[];
  temperature?: number;
  maxOutputTokens?: number;
  /** Per-call timeout; multi-step callers should pass their remaining run budget. */
  timeoutMs?: number;
}

function partsToGeminiContents(messages: AgentMessage[]): unknown[] {
  return messages.map((m) => ({
    role: m.role,
    parts: m.parts.map((p) => {
      if ("text" in p) return { text: p.text };
      if ("imageUrl" in p)
        return { inline_data: { mime_type: p.imageUrl.mimeType, data: p.imageUrl.base64 } };
      if ("toolCall" in p)
        return { functionCall: { name: p.toolCall.name, args: p.toolCall.args } };
      return { functionResponse: { name: p.toolResult.name, response: { result: p.toolResult.result } } };
    }),
  }));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function recordField(value: unknown, key: string): Record<string, unknown> | undefined {
  if (!isRecord(value)) return undefined;
  const field = value[key];
  return isRecord(field) ? field : undefined;
}

function arrayField(value: unknown, key: string): unknown[] {
  if (!isRecord(value)) return [];
  const field = value[key];
  return Array.isArray(field) ? field : [];
}

/**
 * fetch with a hard timeout — Convex actions abort after ~10 min, so a hung
 * provider connection must never leave a run stuck in "answering" forever.
 * Uses Promise.race (not just an abort signal): some runtimes ignore
 * AbortController on outbound fetches, and the race always wins.
 */
export async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs = 120_000): Promise<Response> {
  const ctrl = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      ctrl.abort();
      reject(new Error(`AI request timed out after ${Math.round(timeoutMs / 1000)}s`));
    }, timeoutMs);
  });
  const p = fetch(url, { ...init, signal: ctrl.signal });
  // Swallow a late rejection of the losing fetch so it never becomes an
  // unhandled rejection.
  p.catch(() => {});
  try {
    return await Promise.race([p, timeout]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/** One Gemini generateContent round-trip. Throws `Gemini error <status>: …`. */
export async function callGemini(
  opts: AiCallOptions & { apiKey: string; model: string },
): Promise<AgentTurnResult> {
  const res = await fetchWithTimeout(GEMINI_ENDPOINT(opts.model), {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": opts.apiKey },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: opts.systemPrompt }] },
      contents: partsToGeminiContents(opts.messages),
      ...(opts.tools && opts.tools.length > 0
        ? {
            tools: [
              {
                functionDeclarations: opts.tools.map((t) => ({
                  name: t.name,
                  description: t.description,
                  parameters: openaiSchemaToGemini(t.parameters),
                })),
              },
            ],
          }
        : {}),
      generationConfig: {
        temperature: opts.temperature ?? 0.2,
        // Thinking models (Gemini 2.5/3.x) count thinking tokens against this
        // cap, so keep headroom: too small a cap returns empty answers with
        // finishReason MAX_TOKENS.
        maxOutputTokens: opts.maxOutputTokens ?? 8192,
      },
    }),
  }, opts.timeoutMs);
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Gemini error ${res.status}: ${body.slice(0, 300)}`);
  }
  const payload: unknown = await res.json();
  const candidate = arrayField(payload, "candidates")[0];
  const parts = arrayField(recordField(candidate, "content"), "parts").filter(isRecord);
  const toolCalls = parts.flatMap((part) => {
    const call = recordField(part, "functionCall");
    if (!call) return [];
    return [{
      name: typeof call.name === "string" ? call.name : "",
      args: isRecord(call.args) ? call.args : {},
    }];
  });
  return {
    text: parts.flatMap((part) => typeof part.text === "string" ? [part.text] : []).join(""),
    toolCallIds: toolCalls.map((_, i) => `gemini_${i}`),
    toolCalls,
  };
}

// ── OpenAI-compatible ────────────────────────────────────────────────────────

export interface OpenAiOptions extends AiCallOptions {
  apiKey: string;
  model: string;
  baseUrl: string;
}

/**
 * Reasoning-style models (o-series, gpt-5 family) reject sampling params:
 * temperature must stay at the default, and a small completion-token cap is
 * consumed by hidden reasoning tokens (empty answers, finish_reason
 * "length"). Detected by name so the first request is already well-formed;
 * openAiCompatRetryBody catches anything this misses.
 */
export function isOpenAiReasoningModel(model: string): boolean {
  // Strip an optional vendor prefix ("openai/gpt-5" on OpenRouter-style ids)
  // so reasoning detection still applies behind custom gateways.
  const name = model.trim().split("/").pop() ?? model.trim();
  return /^(o\d|gpt-5)/i.test(name);
}

function openAiRequestBody(opts: OpenAiOptions): Record<string, unknown> {
  const reasoning = isOpenAiReasoningModel(opts.model);
  const body: Record<string, unknown> = {
    model: opts.model,
    messages: partsToOpenAiMessages(opts),
  };
  if (!reasoning) {
    body.temperature = opts.temperature ?? 0.2;
    // max_tokens is deprecated (and rejected outright by newer models) in
    // favor of max_completion_tokens.
    body.max_completion_tokens = opts.maxOutputTokens ?? 4096;
  }
  // For reasoning models: omit temperature (only the default is supported)
  // and omit the completion-token cap entirely — a small cap is consumed by
  // hidden reasoning tokens and the answer comes back empty.
  if (opts.tools && opts.tools.length > 0) {
    body.tools = opts.tools.map((t) => ({
      type: "function",
      function: { name: t.name, description: t.description, parameters: t.parameters },
    }));
  }
  return body;
}

function parseOpenAiErrorMessage(raw: string): string {
  try {
    const payload: unknown = JSON.parse(raw);
    const error = recordField(payload, "error");
    return typeof error?.message === "string" ? error.message : "";
  } catch {
    return "";
  }
}

/**
 * One-shot corrected request body for known parameter-compat 400s:
 *   • endpoint rejects max_completion_tokens (older gateways) → max_tokens
 *   • endpoint rejects temperature (reasoning models) → drop it
 * The tokens-parameter direction follows the API's "Use 'x' instead" hint
 * when present — error messages can name BOTH parameters, so a naive
 * name-match can swap into the parameter the API just rejected.
 * Returns undefined when the error is not a recognized parameter complaint.
 */
export function openAiCompatRetryBody(
  body: Record<string, unknown>,
  status: number,
  apiMessage: string,
): Record<string, unknown> | undefined {
  if (status !== 400 || !apiMessage) return undefined;
  const m = apiMessage.toLowerCase();
  if (!/not supported|unsupported|unrecognized|unknown|invalid|does not support/.test(m)) {
    return undefined;
  }
  const candidate: Record<string, unknown> = { ...body };
  let changed = false;
  const suggested = apiMessage.match(/[Uu]se '([a-z_]+)' instead/)?.[1];
  if (suggested === "max_tokens" && candidate.max_completion_tokens !== undefined) {
    candidate.max_tokens = candidate.max_completion_tokens;
    delete candidate.max_completion_tokens;
    changed = true;
  } else if (suggested === "max_completion_tokens" && candidate.max_tokens !== undefined) {
    candidate.max_completion_tokens = candidate.max_tokens;
    delete candidate.max_tokens;
    changed = true;
  } else if (
    !suggested &&
    candidate.max_completion_tokens !== undefined &&
    m.includes("max_completion_tokens")
  ) {
    candidate.max_tokens = candidate.max_completion_tokens;
    delete candidate.max_completion_tokens;
    changed = true;
  }
  if (candidate.temperature !== undefined && m.includes("temperature")) {
    delete candidate.temperature;
    changed = true;
  }
  return changed ? candidate : undefined;
}

type ChatContent =
  | string
  | (
      | { type: "text"; text: string }
      | { type: "image_url"; image_url: { url: string } }
    )[];

function partsToOpenAiMessages(opts: OpenAiOptions): unknown[] {
  const messages: unknown[] = [{ role: "system", content: opts.systemPrompt }];
  // Ids assigned to the most recently emitted assistant tool_calls. OpenAI
  // validates every "tool" message's tool_call_id against the tool_calls of
  // the immediately preceding assistant message, so results must reference
  // the ids generated during THIS conversion — ids from a previous API
  // response can never match, because the assistant echo is rebuilt fresh.
  let lastToolCallIds: string[] = [];

  for (let mi = 0; mi < opts.messages.length; mi++) {
    const m = opts.messages[mi];
    const visionParts: Extract<NonNullable<ChatContent>, unknown[]> = [];
    const texts: string[] = [];
    const toolCalls: { id: string; name: string; args: Record<string, unknown> }[] = [];
    let resultIndex = 0;

    for (const p of m.parts) {
      if ("text" in p) texts.push(p.text);
      else if ("imageUrl" in p)
        visionParts.push({
          type: "image_url",
          image_url: { url: `data:${p.imageUrl.mimeType};base64,${p.imageUrl.base64}` },
        });
      else if ("toolResult" in p) {
        // Results live in their own "tool" messages, before the plain text.
        const id =
          lastToolCallIds[resultIndex] ??
          m.pendingToolCallIds?.[resultIndex] ??
          `call_${mi}_${p.toolResult.name}`;
        resultIndex++;
        messages.push({
          role: "tool",
          tool_call_id: id,
          content: JSON.stringify(p.toolResult.result ?? null),
        });
      } else if ("toolCall" in p) {
        toolCalls.push({
          id: `call_${mi}_${toolCalls.length}_${p.toolCall.name}`,
          name: p.toolCall.name,
          args: p.toolCall.args,
        });
      }
    }

    if (toolCalls.length > 0) {
      // Assistant turn that requested tools — the following results message's
      // tool entries reuse exactly these ids.
      lastToolCallIds = toolCalls.map((c) => c.id);
      messages.push({
        role: "assistant",
        content: texts.join("") || null,
        tool_calls: toolCalls.map((c) => ({
          id: c.id,
          type: "function",
          function: { name: c.name, arguments: JSON.stringify(c.args) },
        })),
      });
    } else if (visionParts.length > 0) {
      // Vision content must ride a user message (assistant cannot carry images).
      messages.push({
        role: "user",
        content: [
          ...visionParts,
          ...texts.map((text) => ({ type: "text", text }) as { type: "text"; text: string }),
        ],
      });
    } else if (texts.length > 0) {
      messages.push({ role: m.role === "model" ? "assistant" : "user", content: texts.join("\n\n") });
    }
  }
  return messages;
}

/**
 * One OpenAI-compatible chat.completions round-trip.
 * Throws `OpenAI error <status>: <api message>`.
 */
export async function callOpenAi(opts: OpenAiOptions): Promise<AgentTurnResult> {
  const url = `${normalizeBaseUrl(opts.baseUrl)}/chat/completions`;
  const requestDeadline = Date.now() + (opts.timeoutMs ?? 120_000);
  const post = (body: Record<string, unknown>) =>
    fetchWithTimeout(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${opts.apiKey}`,
      },
      body: JSON.stringify(body),
    }, Math.max(1, requestDeadline - Date.now()));

  let res = await post(openAiRequestBody(opts));
  if (!res.ok) {
    const raw = await res.text();
    const apiMessage = parseOpenAiErrorMessage(raw);
    // Newer OpenAI models renamed/forbade sampling params and older
    // OpenAI-compatible gateways predate max_completion_tokens — adapt once.
    const retryBody = openAiCompatRetryBody(openAiRequestBody(opts), res.status, apiMessage);
    if (!retryBody) {
      throw new Error(`OpenAI error ${res.status}: ${apiMessage || raw.slice(0, 300)}`);
    }
    res = await post(retryBody);
    if (!res.ok) {
      const raw2 = await res.text();
      const msg2 = parseOpenAiErrorMessage(raw2);
      throw new Error(`OpenAI error ${res.status}: ${msg2 || raw2.slice(0, 300)}`);
    }
  }
  const payload: unknown = await res.json();
  const choice = arrayField(payload, "choices")[0];
  const msg = recordField(choice, "message") ?? {};
  const rawCalls = Array.isArray(msg.tool_calls) ? msg.tool_calls.filter(isRecord) : [];
  const toolCalls = rawCalls.map((call) => {
    let args: Record<string, unknown> = {};
    const fn = recordField(call, "function");
    try {
      const parsed: unknown = JSON.parse(typeof fn?.arguments === "string" ? fn.arguments : "{}");
      args = isRecord(parsed) ? parsed : {};
    } catch {
      args = {};
    }
    return {
      name: typeof fn?.name === "string" ? fn.name : "",
      args,
      id: typeof call.id === "string" ? call.id : "",
    };
  });
  return {
    text: typeof msg.content === "string" ? msg.content : "",
    toolCallIds: toolCalls.map((c: { id: string }) => c.id),
    toolCalls: toolCalls.map((c: { name: string; args: Record<string, unknown> }) => ({ name: c.name, args: c.args })),
  };
}

// ── Dispatch ─────────────────────────────────────────────────────────────────

export type CallAiOptions =
  | (AiCallOptions & { apiKey: string; model: string; provider: "gemini" })
  | (OpenAiOptions & { provider: "openai" });

/** One provider-dispatched LLM round-trip. */
export async function callAi(opts: CallAiOptions): Promise<AgentTurnResult> {
  if (opts.provider === "openai") {
    return callOpenAi({
      systemPrompt: opts.systemPrompt,
      messages: opts.messages,
      tools: opts.tools,
      temperature: opts.temperature,
      maxOutputTokens: opts.maxOutputTokens,
      timeoutMs: opts.timeoutMs,
      apiKey: opts.apiKey,
      model: opts.model,
      baseUrl: opts.baseUrl,
    });
  }
  return callGemini({
    systemPrompt: opts.systemPrompt,
    messages: opts.messages,
    tools: opts.tools,
    temperature: opts.temperature,
    maxOutputTokens: opts.maxOutputTokens,
    timeoutMs: opts.timeoutMs,
    apiKey: opts.apiKey,
    model: opts.model,
  });
}
