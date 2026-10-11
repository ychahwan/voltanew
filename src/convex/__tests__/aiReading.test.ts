import { afterEach, expect, it, vi } from "vitest";
import { Buffer as NodeBuffer } from "node:buffer";
import { getFunctionName } from "convex/server";
import { processOneUpload } from "../aiReading";
import { callAi } from "../../lib/ai-providers";

vi.mock("../../lib/ai-providers", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../lib/ai-providers")>()),
  callAi: vi.fn(),
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it.each([
  { aiProvider: "gemini", size: 5 },
  { aiProvider: "openai", size: 5 },
  { aiProvider: "gemini", size: 200_000 },
  { aiProvider: "openai", size: 200_000 },
])(
  "processes $size-byte cabinet photo without Node Buffer using $aiProvider",
  async ({ aiProvider, size }) => {
    const bytes = Uint8Array.from(
      { length: size },
      (_, i) => [0xff, 0xd8, 0xff, 0x00, 0x80][i % 5],
    );
    const expectedBase64 = NodeBuffer.from(bytes).toString("base64");
    // Convex's default action runtime provides Web APIs, not Node's Buffer.
    vi.stubGlobal("Buffer", undefined);
    Reflect.deleteProperty(globalThis, "Buffer");
    vi.mocked(callAi).mockResolvedValue({
      text: '[{"switchCode":"2A","meterValue":123}]',
      toolCalls: [],
      toolCallIds: [],
    });
    const mutations: { name: string; args: Record<string, unknown> }[] = [];
    const ctx = {
      runQuery: async (ref: Parameters<typeof getFunctionName>[0]) => {
        switch (getFunctionName(ref)) {
          case "aiReading:nextPendingUpload":
            return "upload-2";
          case "aiReading:uploadContext":
            return {
              upload: {
                _id: "upload-2",
                cabinetId: "cabinet-2",
                tenantId: "tenant-a",
                storageId: "photo-2",
                mimeType: "image/jpeg",
                year: 2026,
                month: 10,
              },
              switchCodes: ["2A"],
              aiProvider,
              tenantGeminiKey: "test-only",
              tenantOpenaiKey: "test-only",
            };
          case "aiReading:switchByCode":
            return { _id: "switch-2a", clientId: "client-a", code: "2A" };
          default:
            throw new Error(`Unexpected query ${getFunctionName(ref)}`);
        }
      },
      runMutation: async (
        ref: Parameters<typeof getFunctionName>[0],
        args: Record<string, unknown>,
      ) => {
        const name = getFunctionName(ref);
        mutations.push({ name, args });
        if (name === "aiReading:claimUpload") return true;
        return name === "aiReading:saveAiProposals" ? 1 : undefined;
      },
      storage: { get: async () => new Blob([bytes], { type: "image/jpeg" }) },
    };
    const registered = processOneUpload as unknown as {
      _handler: (ctx: unknown, args: object) => Promise<unknown>;
    };
    const result = await registered._handler(ctx, {});
    const failure = mutations.find(
      (m) => m.name === "aiReading:markUpload" && m.args.status === "failed",
    );
    expect(
      failure,
      `Processing failed: ${failure?.args.error}`,
    ).toBeUndefined();
    expect(result).toEqual({ processed: true, proposed: 1 });
    expect(callAi).toHaveBeenCalledWith(
      expect.objectContaining({
        messages: [
          expect.objectContaining({
            parts: [
              expect.anything(),
              { imageUrl: { mimeType: "image/jpeg", base64: expectedBase64 } },
            ],
          }),
        ],
      }),
    );
    expect(mutations).toContainEqual({
      name: "aiReading:claimUpload",
      args: { uploadId: "upload-2" },
    });
    expect(mutations).toContainEqual({
      name: "aiReading:saveAiProposals",
      args: expect.objectContaining({
        uploadId: "upload-2",
        proposals: [
          expect.objectContaining({
            switchId: "switch-2a",
            switchCode: "2A",
            meterValue: 123,
          }),
        ],
      }),
    });
    expect(mutations.some((m) => m.name === "aiReading:insertAiReading")).toBe(false);
  },
);
