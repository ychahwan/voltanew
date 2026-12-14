/**
 * AI meter-reading pipeline.
 *
 * Field operators upload a photo/screenshot of a cabinet (tagged to a month).
 * A scheduled job processes pending uploads one-by-one: the image is sent to
 * the configured vision provider, extracted values become review proposals,
 * and only explicit authorized approval creates a reading.
 *
 * Requires GEMINI_API_KEY in the Convex deployment environment.
 */
import { ConvexError, v } from "convex/values";
import {
  action,
  internalAction,
  internalMutation,
  internalQuery,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { mutation } from "./overviewAggregates";
import { internal } from "./_generated/api";
import { getAuthUserId } from "@convex-dev/auth/server";
import type { Doc, Id } from "./_generated/dataModel";
import { ROLES } from "./schema";
import { recalculateSwitchReadingChain, writeReadingWithChain } from "./readings";
import { assertPasswordReady, assertTenantActive, requireTenantId, requireUser } from "./roles";
import { audit } from "./events";
import { buildPrompt, parseAiMeters } from "../lib/ai-meter";
import { callAi, normalizeProvider, resolveModel } from "../lib/ai-providers";
import { shouldLogIdle } from "../lib/job-status";
import { normalizeApprovedOpenAiBaseUrl } from "../lib/security";
import { createUploadIntent, consumeUploadIntent, getVerifiedStorageUrl } from "./storageUploads";
import { deleteStorageIfUnreferenced } from "./storageReferences";

const MAX_AI_SWITCHES_PER_CABINET = 1_000;

/** Registered job id — matches jobLogs.KNOWN_JOBS. */
const JOB_ID = "aiMeterReading";

const VISION_SYSTEM_PROMPT =
  "You are a precise meter-reading assistant. Return ONLY the requested JSON array — no markdown, no prose.";

// Prompt building + AI response parsing live in ../lib/ai-meter (unit-tested).

// ── Public API ───────────────────────────────────────────────────────────────

/** Create a short-lived intent for the authenticated storage upload endpoint. */
export const generateUploadUrl = mutation({
  args: { kind: v.union(v.literal("meterPhoto"), v.literal("cabinetPhoto")) },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Not authenticated");
    const user = await ctx.db.get(userId);
    if (!user || !user.tenantId) throw new Error("No tenant assigned");
    assertUploadManager(user);
    await assertTenantActive(ctx, user);
    return await createUploadIntent(ctx, {
      tenantId: user.tenantId,
      userId: user._id,
      kind: args.kind,
    });
  },
});

/** Store an uploaded cabinet photo, tagged to a period. */
export const createUpload = mutation({
  args: {
    storageId: v.string(),
    uploadIntentId: v.id("uploadIntents"),
    mimeType: v.string(),
    cabinetId: v.string(),
    year: v.number(),
    month: v.number(),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Not authenticated");
    const user = await ctx.db.get(userId);
    if (!user || !user.tenantId) throw new Error("No tenant assigned");
    assertUploadManager(user);
    await assertTenantActive(ctx, user);
    if (!Number.isInteger(args.month) || args.month < 1 || args.month > 12) {
      throw new Error("Invalid month");
    }
    if (!Number.isInteger(args.year) || args.year < 1900 || args.year > 9999) {
      throw new Error("Invalid year");
    }

    const storageId = ctx.db.system.normalizeId("_storage", args.storageId);
    const cabinetId = ctx.db.normalizeId("cabinets", args.cabinetId);
    if (!storageId) throw new Error("Invalid uploaded file reference");
    if (!cabinetId) throw new Error("Invalid cabinet reference");
    const cabinet = await ctx.db.get(cabinetId);
    if (!cabinet || cabinet.tenantId !== user.tenantId) {
      throw new Error("Cabinet not found in your tenant");
    }
    await consumeUploadIntent(ctx, {
      intentId: args.uploadIntentId,
      storageId,
      tenantId: user.tenantId,
      userId: user._id,
      kind: "meterPhoto",
      mimeType: args.mimeType,
    });

    const uploadId = await ctx.db.insert("uploads", {
      tenantId: user.tenantId,
      cabinetId,
      year: args.year,
      month: args.month,
      storageId,
      mimeType: args.mimeType,
      status: "pending",
      uploadedBy: userId,
      createdAt: Date.now(),
    });
    // Event-driven: process right away; the cron is only a slower safety net.
    await ctx.scheduler.runAfter(0, internal.aiReading.processOneUpload, {
      tenantId: user.tenantId,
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

const MAX_UPLOAD_READINGS_TO_DELETE = 1_000;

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
    // Use an index rather than scanning the entire readings table. Preflight
    // before deleting so oversized/corrupt historical associations fail
    // atomically instead of partially removing records.
    const byUpload = await ctx.db
      .query("readings")
      .withIndex("by_upload", (q) => q.eq("uploadId", uploadId))
      .take(MAX_UPLOAD_READINGS_TO_DELETE + 1);
    if (byUpload.length > MAX_UPLOAD_READINGS_TO_DELETE) {
      throw new Error("Too many linked readings to remove safely in one operation");
    }
    if (byUpload.some((reading) => reading.tenantId !== upload.tenantId)) {
      throw new Error("Cannot remove upload with a cross-tenant reading association");
    }
    const affectedSwitches = new Set<Id<"switches">>();
    for (const r of byUpload) {
      await ctx.db.delete(r._id);
      affectedSwitches.add(r.switchId);
      readingsDeleted++;
    }
    for (const switchId of affectedSwitches) {
      await recalculateSwitchReadingChain(ctx, switchId);
    }
  }

  await ctx.db.delete(uploadId);
  await deleteStorageIfUnreferenced(ctx, upload.storageId);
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
    ids: v.array(v.string()),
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
    for (const rawId of args.ids) {
      const id = ctx.db.normalizeId("uploads", rawId);
      if (!id) {
        skipped++;
        continue;
      }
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
    const tenantId = user?.tenantId;
    if (!user || !tenantId) return [];
    assertUploadManager(user);
    await assertTenantActive(ctx, user);
    const uploads = await ctx.db
      .query("uploads")
      .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
      .order("desc")
      .take(50);
    const sorted = uploads;
    return await Promise.all(
      sorted.map(async (u) => {
        const cabinet = await ctx.db.get(u.cabinetId);
        return {
          _id: u._id,
          cabinetId: u.cabinetId,
          cabinetCode: cabinet?.tenantId === user.tenantId ? cabinet?.code ?? null : null,
          cabinetName: cabinet?.tenantId === user.tenantId ? cabinet?.name ?? null : null,
          year: u.year,
          month: u.month,
          status: u.status,
          error: u.error,
          readingsCreated: u.readingsCreated,
          proposals: u.proposals,
          createdAt: u.createdAt,
          imageUrl: await getVerifiedStorageUrl(ctx, {
            storageId: u.storageId,
            tenantId,
            kind: "meterPhoto",
          }),
        };
      }),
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
    if (!user) return null;
    const tenant = user.tenantId ? await ctx.db.get(user.tenantId) : null;
    return {
      role: user.role,
      tenantId: user.tenantId ?? null,
      tenantActive: !tenant?.archived && tenant?.deletionStartedAt === undefined,
      mustChangePassword: user.mustChangePassword ?? false,
    };
  },
});

/** Manually trigger one upload processing (button in the UI). */
export const processNow = action({
  args: {},
  handler: async (ctx) => {
    const viewer = await ctx.runQuery(internal.aiReading.viewerRole, {});
    if (!viewer) throw new Error("Not authenticated");
    assertPasswordReady(viewer);
    if (viewer.role !== ROLES.TENANT_ADMIN && viewer.role !== ROLES.PLATFORM_ADMIN) {
      throw new Error("Forbidden: admins only");
    }
    if (viewer.role !== ROLES.PLATFORM_ADMIN && (!viewer.tenantId || !viewer.tenantActive)) {
      throw new Error("No active tenant assigned to this account");
    }
    await ctx.runAction(internal.aiReading.processOneUpload, {
      ...(viewer.role === ROLES.PLATFORM_ADMIN ? {} : { tenantId: viewer.tenantId! }),
    });
  },
});

// ── Worker internals ─────────────────────────────────────────────────────────

/** One pending upload id (FIFO). */
const PROCESSING_LEASE_MS = 15 * 60 * 1000;
const MAX_PROCESSING_ATTEMPTS = 3;
const STALE_PROCESSING_SCAN_LIMIT = 100;

async function tenantAllowsUploadWork(ctx: QueryCtx | MutationCtx, tenantId: Id<"tenants">) {
  const tenant = await ctx.db.get(tenantId);
  return !!tenant && !tenant.archived && tenant.deletionStartedAt === undefined;
}

export const nextPendingUpload = internalQuery({
  args: { tenantId: v.optional(v.id("tenants")) },
  handler: async (ctx, args) => {
    if (args.tenantId && !(await tenantAllowsUploadWork(ctx, args.tenantId))) return null;
    const processing = args.tenantId
      ? await ctx.db
          .query("uploads")
          .withIndex("by_tenant_status", (q) =>
            q.eq("tenantId", args.tenantId!).eq("status", "processing"),
          )
          .order("asc")
          .take(STALE_PROCESSING_SCAN_LIMIT)
      : await ctx.db
          .query("uploads")
          .withIndex("by_status", (q) => q.eq("status", "processing"))
          .order("asc")
          .take(STALE_PROCESSING_SCAN_LIMIT);
    for (const upload of processing) {
      if (
        (upload.processedAt ?? upload.createdAt) <= Date.now() - PROCESSING_LEASE_MS &&
        await tenantAllowsUploadWork(ctx, upload.tenantId)
      ) return upload._id;
    }

    const pendingRows = args.tenantId
      ? await ctx.db
          .query("uploads")
          .withIndex("by_tenant_status", (q) =>
            q.eq("tenantId", args.tenantId!).eq("status", "pending"),
          )
          .order("asc")
          .take(STALE_PROCESSING_SCAN_LIMIT)
      : await ctx.db
          .query("uploads")
          .withIndex("by_status", (q) => q.eq("status", "pending"))
          .order("asc")
          .take(STALE_PROCESSING_SCAN_LIMIT);
    for (const upload of pendingRows) {
      if (await tenantAllowsUploadWork(ctx, upload.tenantId)) return upload._id;
    }
    return null;
  },
});

/** Atomically claim pending or expired-lease uploads, bounding crash retries. */
export const claimUpload = internalMutation({
  args: { uploadId: v.id("uploads") },
  handler: async (ctx, args) => {
    const upload = await ctx.db.get(args.uploadId);
    if (!upload) return false;
    if (!(await tenantAllowsUploadWork(ctx, upload.tenantId))) return false;
    const now = Date.now();
    const isPending = upload.status === "pending";
    const leaseExpired =
      upload.status === "processing" &&
      (upload.processedAt ?? upload.createdAt) <= now - PROCESSING_LEASE_MS;
    if (!isPending && !leaseExpired) return false;

    const attempts = upload.processingAttempts ?? 0;
    if (attempts >= MAX_PROCESSING_ATTEMPTS) {
      await ctx.db.patch(upload._id, {
        status: "failed",
        processedAt: now,
        error: `Worker stopped unexpectedly ${attempts} times; retry limit reached`,
      });
      return false;
    }

    await ctx.db.patch(upload._id, {
      status: "processing",
      processedAt: now,
      processingAttempts: attempts + 1,
      error: undefined,
    });
    return true;
  },
});

/** Upload + cabinet switch codes + tenant AI config for the worker. */
export const uploadContext = internalQuery({
  args: { uploadId: v.id("uploads") },
  handler: async (ctx, args) => {
    const upload = await ctx.db.get(args.uploadId);
    if (!upload) return null;
    if (!(await tenantAllowsUploadWork(ctx, upload.tenantId))) {
      // An archive can race with an already-claimed worker. Keep the upload
      // eligible for processing if the tenant is later restored; do not mark
      // it failed or send its image to an AI provider while archived.
      return { skipped: true as const };
    }
    const cabinet = await ctx.db.get(upload.cabinetId);
    if (!cabinet || cabinet.tenantId !== upload.tenantId) return null;
    const switches = await ctx.db
      .query("switches")
      .withIndex("by_cabinet", (q) => q.eq("cabinetId", cabinet._id))
      .take(MAX_AI_SWITCHES_PER_CABINET + 1);
    if (switches.length > MAX_AI_SWITCHES_PER_CABINET) {
      return { error: "This cabinet exceeds the AI reading context limit of 1,000 switches" };
    }
    const settings = await ctx.db
      .query("settings")
      .withIndex("by_tenant", (q) => q.eq("tenantId", upload.tenantId))
      .unique();
    return {
      upload,
      cabinetName: cabinet.name,
      switchCodes: switches
        .filter((s) => s.status === "active" && s.billingMode === "consumption")
        .map((s) => s.code),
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

/** Recheck tenant lifecycle immediately before storage/provider side effects. */
export const canProcessUpload = internalQuery({
  args: { uploadId: v.id("uploads") },
  handler: async (ctx, args) => {
    const upload = await ctx.db.get(args.uploadId);
    return !!upload && upload.status === "processing" &&
      await tenantAllowsUploadWork(ctx, upload.tenantId);
  },
});

/** Transition an upload's status (claim / review / complete / fail). */
export const markUpload = internalMutation({
  args: {
    uploadId: v.id("uploads"),
    status: v.union(
      v.literal("pending"),
      v.literal("processing"),
      v.literal("review"),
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
    const upload = await ctx.db.get(args.uploadId);
    if (!upload || !(await tenantAllowsUploadWork(ctx, upload.tenantId))) return;
    await ctx.db.patch(args.uploadId, patch);
  },
});

/** Look up a switch by cabinet + code (case-insensitive). */
export const switchByCode = internalQuery({
  args: { cabinetId: v.id("cabinets"), code: v.string() },
  handler: async (ctx, args) => {
    const code = args.code.trim();
    const exact = await ctx.db
      .query("switches")
      .withIndex("by_cabinet_code", (q) => q.eq("cabinetId", args.cabinetId).eq("code", code))
      .first();
    if (exact) return exact;

    // Preserve legacy case-insensitive matching, but bound that fallback. New
    // and normalized codes take the exact composite-index path above.
    const switches = await ctx.db
      .query("switches")
      .withIndex("by_cabinet", (q) => q.eq("cabinetId", args.cabinetId))
      .take(MAX_AI_SWITCHES_PER_CABINET + 1);
    if (switches.length > MAX_AI_SWITCHES_PER_CABINET) {
      throw new Error("This cabinet exceeds the safe case-insensitive switch lookup limit");
    }
    return (
      switches.find(
        (s) => s.code.toLowerCase() === code.toLowerCase(),
      ) ?? null
    );
  },
});

/** Persist AI output as untrusted proposals, never as readings. */
export const saveAiProposals = internalMutation({
  args: {
    uploadId: v.id("uploads"),
    proposals: v.array(v.object({
      switchId: v.id("switches"),
      switchCode: v.string(),
      meterValue: v.number(),
      confidence: v.optional(v.number()),
    })),
  },
  handler: async (ctx, args) => {
    const upload = await ctx.db.get(args.uploadId);
    if (!upload || upload.status !== "processing") {
      throw new Error("Upload is no longer being processed");
    }
    // The provider request may have started before a tenant archive. Never
    // persist its result after the workspace lifecycle lock has committed.
    if (!(await tenantAllowsUploadWork(ctx, upload.tenantId))) return null;
    const proposals: NonNullable<Doc<"uploads">["proposals"]> = [];
    const seen = new Set<string>();
    for (const proposal of args.proposals) {
      if (seen.has(proposal.switchId)) continue;
      seen.add(proposal.switchId);
      const sw = await ctx.db.get(proposal.switchId);
      if (
        !sw ||
        sw.tenantId !== upload.tenantId ||
        sw.cabinetId !== upload.cabinetId ||
        sw.status !== "active" ||
        sw.billingMode !== "consumption" ||
        sw.code.toLowerCase() !== proposal.switchCode.toLowerCase().trim()
      ) {
        continue;
      }
      if (!Number.isFinite(proposal.meterValue) || proposal.meterValue < 0) continue;
      proposals.push({
        switchId: proposal.switchId,
        switchCode: proposal.switchCode,
        meterValue: proposal.meterValue,
        ...(proposal.confidence !== undefined ? { confidence: proposal.confidence } : {}),
        status: "pending",
      });
    }
    await ctx.db.patch(args.uploadId, {
      proposals,
      readingsCreated: 0,
      status: proposals.length ? "review" : "done",
      processedAt: Date.now(),
    });
    return proposals.length;
  },
});

async function getReviewContext(ctx: MutationCtx, uploadId: Id<"uploads">) {
  const user = await requireUser(ctx);
  assertUploadManager(user);
  await assertTenantActive(ctx, user);
  const { tenantId } = await requireTenantId(ctx);
  if (!tenantId) throw new Error("No tenant assigned");
  const upload = await ctx.db.get(uploadId);
  if (!upload || upload.tenantId !== tenantId || upload.status !== "review") {
    throw new Error("Review item not found");
  }
  return { user, tenantId, upload };
}

/** Approve one AI proposal; only this explicit action creates a reading. */
export const approveAiProposal = mutation({
  args: { uploadId: v.id("uploads"), switchId: v.id("switches") },
  handler: async (ctx, args) => {
    const { user, tenantId, upload } = await getReviewContext(ctx, args.uploadId);
    const proposals = upload.proposals ?? [];
    const index = proposals.findIndex((p) => p.switchId === args.switchId);
    const proposal = proposals[index];
    if (!proposal || proposal.status !== "pending") {
      throw new Error("Proposal is no longer pending review");
    }
    const sw = await ctx.db.get(proposal.switchId);
    if (
      !sw ||
      sw.tenantId !== tenantId ||
      sw.cabinetId !== upload.cabinetId ||
      sw.status !== "active" ||
      sw.billingMode !== "consumption" ||
      !sw.clientId
    ) {
      throw new Error(
        "Switch is no longer an active consumption switch assigned to this cabinet and tenant",
      );
    }
    const client = await ctx.db.get(sw.clientId);
    if (!client || client.tenantId !== tenantId) {
      throw new Error("Client is no longer in this tenant");
    }
    const currValue = Math.round(proposal.meterValue * 100) / 100;
    const saved = await writeReadingForReview(ctx, {
      tenantId,
      switchId: sw._id,
      clientId: sw.clientId,
      year: upload.year,
      month: upload.month,
      currValue,
      recordedBy: user._id,
      via: "ai",
      uploadId: upload._id,
    });
    const { id: readingId, kwh } = saved;
    const reviewedAt = Date.now();
    const updated = proposals.map((p, i) => i === index
      ? { ...p, status: "approved" as const, reviewedBy: user._id, reviewedAt, readingId }
      : p);
    const allReviewed = updated.every((p) => p.status !== "pending");
    await ctx.db.patch(upload._id, {
      proposals: updated,
      readingsCreated: (upload.readingsCreated ?? 0) + 1,
      status: allReviewed ? "done" : "review",
      processedAt: allReviewed ? reviewedAt : upload.processedAt,
    });
    await audit(ctx, {
      tenantId,
      type: "reading.ai_approved",
      entity: "readings",
      entityId: readingId,
      actorId: user._id,
      clientId: sw.clientId,
      summary: `AI meter reading approved for ${proposal.switchCode}, ${upload.month}/${upload.year}`,
    });
    return { readingId, kwh };
  },
});

/**
 * Reject one AI proposal. With no `manualValue` no reading is created. With
 * one, the operator's own typed reading is recorded as a manual reading in
 * place of the AI value (same validation as manual entry).
 */
export const rejectAiProposal = mutation({
  args: {
    uploadId: v.id("uploads"),
    switchId: v.id("switches"),
    manualValue: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const { user, tenantId, upload } = await getReviewContext(ctx, args.uploadId);
    const proposals = upload.proposals ?? [];
    const index = proposals.findIndex((p) => p.switchId === args.switchId);
    if (index < 0 || proposals[index].status !== "pending") {
      throw new Error("Proposal is no longer pending review");
    }
    const reviewedAt = Date.now();
    let readingId: Id<"readings"> | undefined;
    let clientId: Id<"clients"> | undefined;
    if (args.manualValue !== undefined) {
      if (!Number.isSafeInteger(args.manualValue) || args.manualValue < 0) {
        throw new Error("Manual reading must be a whole number of 0 or more");
      }
      const sw = await ctx.db.get(proposals[index].switchId);
      if (
        !sw ||
        sw.tenantId !== tenantId ||
        sw.cabinetId !== upload.cabinetId ||
        sw.status !== "active" ||
        sw.billingMode !== "consumption" ||
        !sw.clientId
      ) {
        throw new Error(
          "Switch is no longer an active consumption switch assigned to this cabinet and tenant",
        );
      }
      const client = await ctx.db.get(sw.clientId);
      if (!client || client.tenantId !== tenantId) {
        throw new Error("Client is no longer in this tenant");
      }
      clientId = sw.clientId;
      const saved = await writeReadingForReview(ctx, {
        tenantId,
        switchId: sw._id,
        clientId: sw.clientId,
        year: upload.year,
        month: upload.month,
        currValue: args.manualValue,
        recordedBy: user._id,
        via: "manual",
      });
      readingId = saved.id;
    }
    const updated = proposals.map((p, i) => i === index
      ? {
          ...p,
          status: "rejected" as const,
          reviewedBy: user._id,
          reviewedAt,
          ...(readingId ? { readingId } : {}),
        }
      : p);
    const allReviewed = updated.every((p) => p.status !== "pending");
    await ctx.db.patch(upload._id, {
      proposals: updated,
      ...(readingId ? { readingsCreated: (upload.readingsCreated ?? 0) + 1 } : {}),
      status: allReviewed ? "done" : "review",
      processedAt: allReviewed ? reviewedAt : upload.processedAt,
    });
    await audit(ctx, {
      tenantId,
      type: readingId ? "reading.ai_rejected_manual" : "reading.ai_rejected",
      entity: readingId ? "readings" : "uploads",
      entityId: readingId ?? upload._id,
      actorId: user._id,
      ...(clientId ? { clientId } : {}),
      summary: readingId
        ? `AI meter reading rejected for ${proposals[index].switchCode}, ${upload.month}/${upload.year}; manual reading ${args.manualValue} recorded`
        : `AI meter reading rejected for ${proposals[index].switchCode}, ${upload.month}/${upload.year}`,
    });
    return readingId ? { readingId } : null;
  },
});

/**
 * Worker: process ONE pending upload (claim → Gemini → insert readings → done).
 * The cron calls this every minute; pending uploads drain one-by-one.
 */
export const processOneUpload = internalAction({
  args: { tenantId: v.optional(v.id("tenants")) },
  handler: async (ctx, args): Promise<{ processed: boolean; proposed?: number }> => {
    const startedAt = Date.now();
    const uploadId = await ctx.runQuery(internal.aiReading.nextPendingUpload, {
      tenantId: args.tenantId,
    });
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
    const claimed = await ctx.runMutation(internal.aiReading.claimUpload, { uploadId });
    if (!claimed) return { processed: false };

    const contextData = await ctx.runQuery(internal.aiReading.uploadContext, {
      uploadId,
    });
    if (contextData && "skipped" in contextData) {
      return { processed: false };
    }
    if (!contextData) {
      await ctx.runMutation(internal.aiReading.markUpload, {
        uploadId,
        status: "failed",
        error: "Upload or cabinet missing",
      });
      await ctx.runMutation(internal.jobLogsInternal.appendLog, {
        job: JOB_ID,
        level: "error",
        message: "Upload or cabinet missing",
        uploadId,
      });
      return { processed: false };
    }
    if ("error" in contextData) {
      await ctx.runMutation(internal.aiReading.markUpload, {
        uploadId,
        status: "failed",
        error: contextData.error,
      });
      await ctx.runMutation(internal.jobLogsInternal.appendLog, {
        job: JOB_ID,
        level: "error",
        message: "AI reading context exceeded the safe cabinet-switch limit",
        detail: contextData.error,
        uploadId,
      });
      return { processed: false };
    }

    const {
      upload,
      switchCodes,
      aiModel,
      aiPromptExtra,
      aiProvider,
      tenantGeminiKey,
      tenantOpenaiKey,
      tenantOpenaiBaseUrl,
    } = contextData;
    const log = async (
      level: "info" | "success" | "warn" | "error",
      message: string,
      extra?: { detail?: string; readingsCreated?: number },
    ) => {
      try {
        await ctx.runMutation(internal.jobLogsInternal.appendLog, {
          job: JOB_ID,
          level,
          message,
          detail: extra?.detail,
          uploadId,
          tenantId: upload.tenantId,
          durationMs: Date.now() - startedAt,
        });
      } catch {
        // Logging is best effort and must not change the upload's state.
      }
    };
    const canContinueProcessing = async () => await ctx.runQuery(
      internal.aiReading.canProcessUpload,
      { uploadId },
    );
    if (!(await canContinueProcessing())) return { processed: false };

    // Tenant-customized model (free-text in Settings). Empty/whitespace
    // falls back to the provider default; anything else is used as-is.
    const provider = normalizeProvider(aiProvider);
    const model: string = resolveModel(provider, aiModel);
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
      await ctx.runMutation(internal.aiReading.markUpload, {
        uploadId,
        status: "failed",
        error: msg,
      });
      await log("error", provider === "openai" ? "OpenAI API key not configured" : "Gemini API key not configured", {
        detail: msg,
      });
      return { processed: false };
    }

    try {
      if (!(await canContinueProcessing())) return { processed: false };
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

      // The archive state may change while the image is being read/encoded.
      // Recheck at the external boundary so the provider never receives an
      // image after the tenant has been archived or deletion has begun.
      if (!(await canContinueProcessing())) return { processed: false };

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
      if (!(await canContinueProcessing())) return { processed: false };
      const meters = parseAiMeters(turn.text);

      const proposals: {
        switchId: Id<"switches">;
        switchCode: string;
        meterValue: number;
        confidence?: number;
      }[] = [];
      const errors: string[] = [];
      const seenSwitches = new Set<string>();
      for (const m of meters) {
        const sw = await ctx.runQuery(internal.aiReading.switchByCode, {
          cabinetId: upload.cabinetId,
          code: m.switchCode,
        });
        if (!sw) {
          errors.push(`Unknown switch "${m.switchCode}"`);
          continue;
        }
        if (seenSwitches.has(sw._id)) continue;
        seenSwitches.add(sw._id);
        if (typeof m.meterValue !== "number" || !isFinite(m.meterValue)) {
          errors.push(`Invalid value for "${m.switchCode}"`);
          continue;
        }
        proposals.push({
          switchId: sw._id,
          switchCode: sw.code,
          meterValue: m.meterValue,
          ...(m.confidence !== undefined ? { confidence: m.confidence } : {}),
        });
      }

      const proposed = await ctx.runMutation(internal.aiReading.saveAiProposals, {
        uploadId,
        proposals,
      });
      if (proposed === null) return { processed: false };
      if (errors.length) {
        await ctx.runMutation(internal.aiReading.markUpload, {
          uploadId,
          status: proposed ? "review" : "done",
          error: errors.join("; ").slice(0, 500),
        });
      }
      await log(
        errors.length ? "warn" : "success",
        `Prepared ${proposed} meter reading proposal${proposed === 1 ? "" : "s"} for ${upload.year}/${upload.month} photo`,
        errors.length ? { detail: errors.join("; ").slice(0, 500) } : undefined,
      );
      return { processed: true, proposed };
    } catch (e) {
      if (!(await canContinueProcessing())) return { processed: false };
      const msg = (e instanceof Error ? e.message : "Unknown error").slice(0, 500);
      await ctx.runMutation(internal.aiReading.markUpload, {
        uploadId,
        status: "failed",
        error: msg,
      });
      await log("error", "Processing failed", { detail: msg });
      return { processed: false };
    }
  },
});

// keep type import referenced
export type UploadId = Id<"uploads">;

/** Surface reading validation failures to the client (prod hides plain Error text). */
async function writeReadingForReview(
  ctx: Parameters<typeof writeReadingWithChain>[0],
  input: Parameters<typeof writeReadingWithChain>[1],
) {
  try {
    return await writeReadingWithChain(ctx, input);
  } catch (e) {
    if (e instanceof ConvexError) throw e;
    throw new ConvexError(e instanceof Error ? e.message : "Could not save reading");
  }
}
