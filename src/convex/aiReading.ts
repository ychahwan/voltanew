/**
 * AI meter-reading pipeline.
 *
 * Field operators upload a photo/screenshot of a cabinet (tagged to a month).
 * A scheduled job processes pending uploads one-by-one: the image is sent to
 * Gemini (vision) with a strict JSON prompt, the response is matched against
 * the cabinet's switches, and readings are inserted automatically
 * (kWh = AI value − previous reading).
 *
 * Requires GEMINI_API_KEY in the Convex deployment environment.
 */
import { v } from "convex/values";
import {
  action,
  internalAction,
  internalMutation,
  internalQuery,
  mutation,
  query,
  type MutationCtx,
} from "./_generated/server";
import { internal } from "./_generated/api";
import { cronJobs } from "convex/server";
import { getAuthUserId } from "@convex-dev/auth/server";
import type { Doc, Id } from "./_generated/dataModel";
import { ROLES } from "./schema";
import { assertTenantActive, requireUser } from "./roles";
import { buildPrompt, parseAiMeters } from "../lib/ai-meter";
import { callAi, normalizeProvider, resolveModel } from "../lib/ai-providers";
import { shouldLogIdle } from "../lib/job-status";
import { assertAllowedUpload, normalizeApprovedOpenAiBaseUrl } from "../lib/security";

/** Registered job id — matches jobLogs.KNOWN_JOBS. */
const JOB_ID = "aiMeterReading";

// Auto-tracking alias: always resolves to Google's current flash model
// (fixed snapshots like gemini-2.0-flash get retired and return 404).
const GEMINI_MODEL = "gemini-flash-latest";
const GEMINI_ENDPOINT = (model: string) =>
  `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

const VISION_SYSTEM_PROMPT =
  "You are a precise meter-reading assistant. Return ONLY the requested JSON array — no markdown, no prose.";

// Prompt building + AI response parsing live in ../lib/ai-meter (unit-tested).

// ── Public API ───────────────────────────────────────────────────────────────

/** Short-lived upload URL for direct browser → Convex storage upload. */
export const generateUploadUrl = mutation({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Not authenticated");
    const user = await ctx.db.get(userId);
    if (!user || !user.tenantId) throw new Error("No tenant assigned");
    const allowed = [
      ROLES.FIELD_OPERATOR,
      ROLES.TENANT_ADMIN,
      ROLES.OFFICE_OPERATOR,
      ROLES.PLATFORM_ADMIN,
    ] as const;
    if (!allowed.includes(user.role as (typeof allowed)[number])) {
      throw new Error("Forbidden: operators/admins only");
    }
    await assertTenantActive(ctx, user);
    return await ctx.storage.generateUploadUrl();
  },
});

/** Store an uploaded cabinet photo, tagged to a period. */
export const createUpload = mutation({
  args: {
    storageId: v.id("_storage"),
    mimeType: v.string(),
    cabinetId: v.id("cabinets"),
    year: v.number(),
    month: v.number(),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Not authenticated");
    const user = await ctx.db.get(userId);
    if (!user || !user.tenantId) throw new Error("No tenant assigned");
    const allowed = [
      ROLES.FIELD_OPERATOR,
      ROLES.TENANT_ADMIN,
      ROLES.OFFICE_OPERATOR,
      ROLES.PLATFORM_ADMIN,
    ] as const;
    if (!allowed.includes(user.role as (typeof allowed)[number])) {
      throw new Error("Forbidden: operators/admins only");
    }
    await assertTenantActive(ctx, user);
    if (args.month < 1 || args.month > 12) throw new Error("Invalid month");

    const file = await ctx.db.system.get("_storage", args.storageId);
    assertAllowedUpload(file?.contentType, file?.size ?? 0, { kind: "image" });
    if (file!.contentType !== args.mimeType.toLowerCase()) {
      throw new Error("Upload content type does not match the selected image type");
    }

    const cabinet = await ctx.db.get(args.cabinetId);
    if (!cabinet || cabinet.tenantId !== user.tenantId) {
      throw new Error("Cabinet not found in your tenant");
    }

    const uploadId = await ctx.db.insert("uploads", {
      tenantId: user.tenantId,
      cabinetId: args.cabinetId,
      year: args.year,
      month: args.month,
      storageId: args.storageId,
      mimeType: args.mimeType,
      status: "pending",
      uploadedBy: userId,
      createdAt: Date.now(),
    });
    return uploadId;
  },
});

/**
 * Roles allowed to manage (delete) uploads — same set as createUpload /
 * listUploads: field/office operators and admins. Collectors and customers
 * are excluded (they never upload or process photos).
 */
const UPLOAD_MANAGER_ROLES: readonly string[] = [
  ROLES.FIELD_OPERATOR,
  ROLES.TENANT_ADMIN,
  ROLES.OFFICE_OPERATOR,
  ROLES.PLATFORM_ADMIN,
];

function assertUploadManager(user: Doc<"users">): void {
  if (!UPLOAD_MANAGER_ROLES.includes(user.role ?? "")) {
    throw new Error("Forbidden: operators/admins only");
  }
}

/**
 * Core delete for one upload row (public mutation path). Deletes the stored
 * photo, and optionally the readings the AI inserted from it (readings carry
 * `uploadId`, so they are traceable). Readings already billed are NOT
 * recomputed — removing a billed reading does not change generated bills;
 * regenerate/void-and-regenerate is the explicit admin path for that.
 */
async function deleteUploadCore(
  ctx: MutationCtx,
  user: Doc<"users">,
  uploadId: Id<"uploads">,
  opts: { deleteReadings: boolean },
): Promise<{ ok: boolean; reason?: string; readingsDeleted: number }> {
  const upload = await ctx.db.get(uploadId);
  if (!upload) return { ok: false, reason: "missing", readingsDeleted: 0 };
  if (user.role !== ROLES.PLATFORM_ADMIN && upload.tenantId !== user.tenantId) {
    return { ok: false, reason: "foreign-tenant", readingsDeleted: 0 };
  }
  // In-progress rows are owned by the cron worker right now — deleting one
  // mid-run would make the worker's markUpload patch a vanished document and
  // crash the tick. Skip them; the UI reports them as skipped.
  if (upload.status === "processing") {
    return { ok: false, reason: "processing", readingsDeleted: 0 };
  }

  let readingsDeleted = 0;
  if (opts.deleteReadings) {
    // Readings link back to their source photo via `uploadId`; there is no
    // dedicated index, so a small filtered scan is used (values per photo are
    // a handful of rows).
    const byUpload = await ctx.db
      .query("readings")
      .filter((q) => q.eq(q.field("uploadId"), uploadId))
      .collect();
    for (const r of byUpload) {
      await ctx.db.delete(r._id);
      readingsDeleted++;
    }
  }

  // Remove the stored photo so storage doesn't accumulate orphans (same
  // policy as task image deletion in tasks.ts). Older uploads (or partially
  // cleaned rows) can reference files that are already gone — the delete
  // must keep going instead of failing the whole batch.
  try {
    await ctx.storage.delete(upload.storageId);
  } catch {
    // blob already absent — the row deletion below is still complete
  }
  await ctx.db.delete(uploadId);
  return { ok: true, readingsDeleted };
}

/**
 * Delete one meter-photo upload (and its stored photo). Option:
 * `deleteReadings` also removes the readings the AI inserted from this photo
 * (billed bills are not recomputed — see deleteUploadCore).
 */
export const removeUpload = mutation({
  args: {
    id: v.id("uploads"),
    deleteReadings: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    assertUploadManager(user);
    await assertTenantActive(ctx, user);
    const res = await deleteUploadCore(ctx, user, args.id, {
      deleteReadings: args.deleteReadings ?? false,
    });
    if (!res.ok) {
      throw new Error(
        res.reason === "foreign-tenant"
          ? "Not found in your workspace"
          : res.reason === "processing"
            ? "This photo is being processed right now — try again when it finishes"
            : "Upload not found",
      );
    }
    return res;
  },
});

/**
 * Bulk delete of meter-photo uploads. Rows that vanish mid-call or are
 * being processed are skipped and reported, so a partial pass never throws
 * away the whole batch (matches the expenses bulk-delete UX).
 */
export const removeUploadMany = mutation({
  args: {
    ids: v.array(v.id("uploads")),
    deleteReadings: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    assertUploadManager(user);
    await assertTenantActive(ctx, user);
    if (args.ids.length > 200) {
      throw new Error("Too many uploads at once (max 200)");
    }
    let deleted = 0;
    let skipped = 0;
    let readingsDeleted = 0;
    for (const id of args.ids) {
      // A previous id in the batch may have raced the worker; a vanished row
      // counts as deleted (the goal state — the row is gone).
      const row = await ctx.db.get(id);
      if (!row) {
        deleted++;
        continue;
      }
      const res = await deleteUploadCore(ctx, user, id, {
        deleteReadings: args.deleteReadings ?? false,
      });
      if (res.ok) {
        deleted++;
        readingsDeleted += res.readingsDeleted;
      } else {
        skipped++;
      }
    }
    return { deleted, skipped, readingsDeleted };
  },
});

/** Recent uploads with cabinet + image URL for the UI. */
export const listUploads = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return [];
    const user = await ctx.db.get(userId);
    if (!user || !user.tenantId) return [];
    const allowed = [
      ROLES.FIELD_OPERATOR,
      ROLES.TENANT_ADMIN,
      ROLES.OFFICE_OPERATOR,
      ROLES.PLATFORM_ADMIN,
    ] as const;
    if (!allowed.includes(user.role as (typeof allowed)[number])) {
      throw new Error("Forbidden: operators/admins only");
    }
    await assertTenantActive(ctx, user);
    const uploads = await ctx.db
      .query("uploads")
      .withIndex("by_tenant", (q) => q.eq("tenantId", user.tenantId!))
      .collect();
    const sorted = uploads.sort((a, b) => b.createdAt - a.createdAt).slice(0, 50);
    return await Promise.all(
      sorted.map(async (u) => ({
        _id: u._id,
        cabinetId: u.cabinetId,
        year: u.year,
        month: u.month,
        status: u.status,
        error: u.error,
        readingsCreated: u.readingsCreated,
        createdAt: u.createdAt,
        imageUrl: await ctx.storage.getUrl(u.storageId),
      })),
    );
  },
});

/** Role of the caller (used by the processNow action, which has no db). */
export const viewerRole = internalQuery({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return null;
    const user = await ctx.db.get(userId);
    return user?.role ?? null;
  },
});

/** Manually trigger one upload processing (button in the UI). */
export const processNow = action({
  args: {},
  handler: async (ctx) => {
    const role = await ctx.runQuery(internal.aiReading.viewerRole, {});
    if (!role) throw new Error("Not authenticated");
    // Non-customers can trigger processing (matches page-level access).
    if (role === ROLES.CUSTOMER) {
      throw new Error("Forbidden: customers cannot trigger processing");
    }
    await ctx.runAction(internal.aiReading.processOneUpload, {});
  },
});

// ── Worker internals ─────────────────────────────────────────────────────────

/** One pending upload id (FIFO). */
export const nextPendingUpload = internalQuery({
  args: {},
  handler: async (ctx) => {
    const pending = await ctx.db
      .query("uploads")
      .withIndex("by_status", (q) => q.eq("status", "pending"))
      .collect();
    pending.sort((a, b) => a.createdAt - b.createdAt);
    return pending[0]?._id ?? null;
  },
});

/** Upload + cabinet switch codes + tenant AI config for the worker. */
export const uploadContext = internalQuery({
  args: { uploadId: v.id("uploads") },
  handler: async (ctx, args) => {
    const upload = await ctx.db.get(args.uploadId);
    if (!upload) return null;
    const cabinet = await ctx.db.get(upload.cabinetId);
    if (!cabinet) return null;
    const switches = await ctx.db
      .query("switches")
      .withIndex("by_cabinet", (q) => q.eq("cabinetId", cabinet._id))
      .collect();
    const settings = await ctx.db
      .query("settings")
      .withIndex("by_tenant", (q) => q.eq("tenantId", upload.tenantId))
      .unique();
    return {
      upload,
      cabinetName: cabinet.name,
      switchCodes: switches.filter((s) => s.status === "active").map((s) => s.code),
      aiModel: settings?.aiModel,
      aiPromptExtra: settings?.aiPromptExtra,
      aiProvider: settings?.aiProvider,
      // Per-tenant keys (set in Settings) take precedence over the platform env.
      tenantGeminiKey: settings?.geminiApiKey,
      tenantOpenaiKey: settings?.openaiApiKey,
      tenantOpenaiBaseUrl: settings?.openaiBaseUrl,
    };
  },
});

/** Transition an upload's status (claim / complete / fail). */
export const markUpload = internalMutation({
  args: {
    uploadId: v.id("uploads"),
    status: v.union(
      v.literal("pending"),
      v.literal("processing"),
      v.literal("done"),
      v.literal("failed"),
    ),
    error: v.optional(v.string()),
    readingsCreated: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const patch: Record<string, unknown> = {
      status: args.status,
      processedAt: Date.now(),
    };
    if (args.error !== undefined) patch.error = args.error;
    if (args.readingsCreated !== undefined) patch.readingsCreated = args.readingsCreated;
    await ctx.db.patch(args.uploadId, patch);
  },
});

/** Look up a switch by cabinet + code (case-insensitive). */
export const switchByCode = internalQuery({
  args: { cabinetId: v.id("cabinets"), code: v.string() },
  handler: async (ctx, args) => {
    const switches = await ctx.db
      .query("switches")
      .withIndex("by_cabinet", (q) => q.eq("cabinetId", args.cabinetId))
      .collect();
    return (
      switches.find(
        (s) => s.code.toLowerCase() === args.code.toLowerCase().trim(),
      ) ?? null
    );
  },
});

/** Insert an AI-generated reading (bypasses role checks; duplicate-safe). */
export const insertAiReading = internalMutation({
  args: {
    tenantId: v.id("tenants"),
    switchId: v.id("switches"),
    clientId: v.id("clients"),
    year: v.number(),
    month: v.number(),
    meterValue: v.number(),
    uploadId: v.id("uploads"),
  },
  handler: async (ctx, args) => {
    // Duplicate guard: one reading per switch per period.
    const dup = await ctx.db
      .query("readings")
      .withIndex("by_switch_period", (q) =>
        q.eq("switchId", args.switchId).eq("year", args.year).eq("month", args.month),
      )
      .first();
    if (dup) return null;

    // Previous value = latest reading strictly before this period.
    const all = await ctx.db
      .query("readings")
      .withIndex("by_switch_period", (q) => q.eq("switchId", args.switchId))
      .collect();
    const prior = all
      .filter((r) => r.year < args.year || (r.year === args.year && r.month < args.month))
      .sort((a, b) => b.year - a.year || b.month - a.month)[0];
    const prevValue = prior?.currValue ?? 0;

    const meterValue = Math.round(args.meterValue * 100) / 100;
    const kwh = meterValue - prevValue;
    if (kwh < 0) throw new Error("AI value below previous reading");

    const upload = await ctx.db.get(args.uploadId);
    return await ctx.db.insert("readings", {
      tenantId: args.tenantId,
      switchId: args.switchId,
      clientId: args.clientId,
      year: args.year,
      month: args.month,
      prevValue,
      currValue: meterValue,
      kwh,
      recordedBy: upload!.uploadedBy,
      via: "ai",
      uploadId: args.uploadId,
      createdAt: Date.now(),
    });
  },
});

/**
 * Worker: process ONE pending upload (claim → Gemini → insert readings → done).
 * The cron calls this every minute; pending uploads drain one-by-one.
 */
export const processOneUpload = internalAction({
  args: {},
  handler: async (ctx): Promise<{ processed: boolean; created?: number }> => {
    const startedAt = Date.now();
    // Retention housekeeping first (bounded; keeps the log table small).
    await ctx.runMutation(internal.jobLogs.pruneOld, {});
    const uploadId = await ctx.runQuery(internal.aiReading.nextPendingUpload, {});
    if (!uploadId) {
      // Heartbeat: log the idle tick at most ~once per 5 minutes so the Cron
      // Jobs page can show liveness without flooding the log.
      if (shouldLogIdle(startedAt)) {
        await ctx.runMutation(internal.jobLogsInternal.appendLog, {
          job: JOB_ID,
          level: "info",
          message: "No pending uploads — queue empty",
        });
      }
      return { processed: false };
    }

    const contextData = await ctx.runQuery(internal.aiReading.uploadContext, {
      uploadId,
    });
    if (!contextData) {
      await ctx.runMutation(internal.jobLogsInternal.appendLog, {
        job: JOB_ID,
        level: "error",
        message: "Upload or cabinet missing",
        uploadId,
      });
      await ctx.runMutation(internal.aiReading.markUpload, {
        uploadId,
        status: "failed",
        error: "Upload or cabinet missing",
      });
      return { processed: false };
    }

    const { upload, switchCodes, aiModel, aiPromptExtra, aiProvider, tenantGeminiKey, tenantOpenaiKey, tenantOpenaiBaseUrl } = contextData as typeof contextData & {
      aiModel?: string;
      aiPromptExtra?: string;
      aiProvider?: string;
      tenantGeminiKey?: string;
      tenantOpenaiKey?: string;
      tenantOpenaiBaseUrl?: string;
    };
    const log = (
      level: "info" | "success" | "warn" | "error",
      message: string,
      extra?: { detail?: string; readingsCreated?: number },
    ) =>
      ctx.runMutation(internal.jobLogsInternal.appendLog, {
        job: JOB_ID,
        level,
        message,
        detail: extra?.detail,
        uploadId,
        tenantId: upload.tenantId,
        durationMs: Date.now() - startedAt,
      });
    // Tenant-customized model (free-text in Settings). Empty/whitespace
    // falls back to the provider default; anything else is used as-is.
    const provider = normalizeProvider(aiProvider);
    const model: string = resolveModel(provider, aiModel);
    await ctx.runMutation(internal.aiReading.markUpload, {
      uploadId,
      status: "processing",
    });
    await log("info", `Processing ${upload.year}/${upload.month} photo (${model})`);

    // Tenant key (Settings) wins; platform env key is the fallback.
    const apiKey =
      provider === "openai"
        ? (tenantOpenaiKey || process.env.OPENAI_API_KEY)
        : (tenantGeminiKey || process.env.GEMINI_API_KEY) || "";
    if (!apiKey) {
      const msg =
        provider === "openai"
          ? "OpenAI API key not configured — set it in Settings → AI reading, or the platform Keys panel."
          : "Gemini API key not configured — set it in Settings → AI reading, or the platform Keys panel.";
      await log("error", provider === "openai" ? "OpenAI API key not configured" : "Gemini API key not configured", {
        detail: msg,
      });
      await ctx.runMutation(internal.aiReading.markUpload, {
        uploadId,
        status: "failed",
        error: msg,
      });
      return { processed: false };
    }

    try {
      const blob = await ctx.storage.get(upload.storageId);
      if (!blob) throw new Error("Stored image not found");
      // The default Convex runtime has Web APIs but no Node.js Buffer.
      // Chunk the conversion to avoid exceeding argument limits on large photos.
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let binary = "";
      for (let offset = 0; offset < bytes.length; offset += 0x8000) {
        binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
      }
      const base64 = btoa(binary);

      const visionMessages = [
        {
          role: "user" as const,
          parts: [
            { text: buildPrompt(switchCodes, upload.year, upload.month, aiPromptExtra) },
            { imageUrl: { mimeType: upload.mimeType, base64 } },
          ],
        },
      ];
      const turn =
        provider === "openai"
          ? await callAi({
              provider,
              apiKey,
              model,
              baseUrl: normalizeApprovedOpenAiBaseUrl(tenantOpenaiBaseUrl),
              systemPrompt: VISION_SYSTEM_PROMPT,
              messages: visionMessages,
              temperature: 0,
              maxOutputTokens: 8192,
            })
          : await callAi({
              provider,
              apiKey,
              model,
              systemPrompt: VISION_SYSTEM_PROMPT,
              messages: visionMessages,
              temperature: 0,
              maxOutputTokens: 8192,
            });
      const meters = parseAiMeters(turn.text);

      let created = 0;
      const errors: string[] = [];
      for (const m of meters) {
        const sw = await ctx.runQuery(internal.aiReading.switchByCode, {
          cabinetId: upload.cabinetId,
          code: m.switchCode,
        });
        if (!sw) {
          errors.push(`Unknown switch "${m.switchCode}"`);
          continue;
        }
        if (typeof m.meterValue !== "number" || !isFinite(m.meterValue)) {
          errors.push(`Invalid value for "${m.switchCode}"`);
          continue;
        }
        try {
          const inserted = await ctx.runMutation(internal.aiReading.insertAiReading, {
            tenantId: upload.tenantId,
            switchId: sw._id,
            clientId: sw.clientId,
            year: upload.year,
            month: upload.month,
            meterValue: m.meterValue,
            uploadId,
          });
          if (inserted) created++;
        } catch (e) {
          errors.push(
            `${m.switchCode}: ${e instanceof Error ? e.message : "insert failed"}`,
          );
        }
      }

      await ctx.runMutation(internal.aiReading.markUpload, {
        uploadId,
        status: "done",
        readingsCreated: created,
        error: errors.length ? errors.join("; ").slice(0, 500) : undefined,
      });
      await log(
        errors.length ? "warn" : "success",
        `Read ${created} meter${created === 1 ? "" : "s"} from ${upload.year}/${upload.month} photo`,
        errors.length ? { detail: errors.join("; ").slice(0, 500) } : undefined,
      );
      return { processed: true, created };
    } catch (e) {
      const msg = (e instanceof Error ? e.message : "Unknown error").slice(0, 500);
      await log("error", "Processing failed", { detail: msg });
      await ctx.runMutation(internal.aiReading.markUpload, {
        uploadId,
        status: "failed",
        error: msg,
      });
      return { processed: false };
    }
  },
});

/** Cron: drain pending AI uploads every minute (one per tick). */
const crons = cronJobs();
crons.interval(
  "process AI meter uploads",
  { minutes: 1 },
  internal.aiReading.processOneUpload,
  {},
);
export default crons;

// keep type import referenced
export type UploadId = Id<"uploads">;
