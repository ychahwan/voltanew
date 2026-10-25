import { v } from "convex/values";
import { action, internalMutation, internalQuery, mutation } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { assertAllowedUpload } from "../lib/security";
import { getAuthUserId } from "@convex-dev/auth/server";
import { internal } from "./_generated/api";
import { assertTenantActive, requireUser } from "./roles";
import { hasApplicationStorageReference } from "./storageReferences";

export type UploadIntentKind =
  | "meterPhoto"
  | "cabinetPhoto"
  | "expenseAttachment"
  | "taskImage";

const INTENT_TTL_MS = 15 * 60 * 1000;
const EXPIRED_CLEANUP_BATCH = 100;

/** Inspect file signatures instead of trusting the uploader's MIME header. */
export function sniffUploadContentType(bytes: Uint8Array): string | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
    bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a
  ) {
    return "image/png";
  }
  if (
    bytes.length >= 12 &&
    String.fromCharCode(...bytes.subarray(0, 4)) === "RIFF" &&
    String.fromCharCode(...bytes.subarray(8, 12)) === "WEBP"
  ) {
    return "image/webp";
  }
  if (bytes.length >= 5 && String.fromCharCode(...bytes.subarray(0, 5)) === "%PDF-") {
    return "application/pdf";
  }
  return null;
}

/** Internal owner check used before reading an object in the verification action. */
export const verificationTarget = internalQuery({
  args: { intentId: v.id("uploadIntents"), userId: v.id("users") },
  handler: async (ctx, args) => {
    const user = await ctx.db.get(args.userId);
    const intent = await ctx.db.get(args.intentId);
    if (!user || !intent || !user.tenantId) throw new Error("Upload authorization not found");
    await assertTenantActive(ctx, user);
    if (intent.userId !== user._id || intent.tenantId !== user.tenantId) {
      throw new Error("Upload authorization does not match this account");
    }
    if (intent.state !== "pending" || intent.consumedAt !== undefined || Date.now() > intent.expiresAt) {
      throw new Error("Upload authorization expired or already used");
    }
    return { intentId: intent._id, tenantId: intent.tenantId, kind: intent.kind };
  },
});

/** Finalize a content-verified, storage-ID-bound claim before any attach mutation. */
export const markVerified = internalMutation({
  args: {
    intentId: v.id("uploadIntents"),
    storageId: v.id("_storage"),
    userId: v.id("users"),
    tenantId: v.id("tenants"),
    contentType: v.string(),
    size: v.number(),
  },
  handler: async (ctx, args) => {
    const user = await ctx.db.get(args.userId);
    const intent = await ctx.db.get(args.intentId);
    const now = Date.now();
    if (
      !user || !intent || !user.tenantId || user.tenantId !== args.tenantId ||
      intent.userId !== user._id || intent.tenantId !== args.tenantId ||
      intent.state !== "pending" || intent.consumedAt !== undefined || now > intent.expiresAt
    ) {
      throw new Error("Upload authorization expired or does not match this account");
    }
    await assertTenantActive(ctx, user);
    if (intent.storageId && intent.storageId !== args.storageId) {
      throw new Error("Upload intent is already bound to a different file");
    }
    const file = await ctx.db.system.get("_storage", args.storageId);
    if (
      !file || file._creationTime < intent.createdAt || file._creationTime > intent.expiresAt ||
      file.size !== args.size
    ) {
      throw new Error("Uploaded file changed during verification");
    }
    assertAllowedUpload(args.contentType, file.size, {
      kind: intent.kind === "expenseAttachment" ? "expense" : "image",
    });
    if (await hasApplicationStorageReference(ctx, args.storageId)) {
      throw new Error("This file is already attached to a record");
    }
    const claims = await ctx.db.query("uploadIntents")
      .withIndex("by_storage", (q) => q.eq("storageId", args.storageId))
      .take(2);
    if (claims.some((claim) => claim._id !== intent._id)) {
      throw new Error("This file has already been claimed by another upload");
    }
    if (intent.storageId !== args.storageId) {
      await ctx.db.patch(intent._id, { storageId: args.storageId });
    }
  },
});

/** Verify object bytes under the authenticated owner's short-lived intent. */
export const verifyContent = action({
  args: { intentId: v.id("uploadIntents"), storageId: v.string() },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Not authenticated");
    const storageId = await ctx.runQuery(internal.storageUploads.normalizeStorageId, {
      storageId: args.storageId,
    });
    if (!storageId) throw new Error("Invalid uploaded file reference");
    const target = await ctx.runQuery(internal.storageUploads.verificationTarget, {
      intentId: args.intentId,
      userId,
    });
    const blob = await ctx.storage.get(storageId);
    if (!blob) throw new Error("Uploaded file not found");
    const contentType = sniffUploadContentType(new Uint8Array(await blob.arrayBuffer()));
    if (!contentType || contentType !== blob.type.toLowerCase()) {
      throw new Error("File contents do not match the uploaded content type");
    }
    assertAllowedUpload(contentType, blob.size, {
      kind: target.kind === "expenseAttachment" ? "expense" : "image",
    });
    await ctx.runMutation(internal.storageUploads.markVerified, {
      intentId: args.intentId,
      storageId,
      userId,
      tenantId: target.tenantId,
      contentType,
      size: blob.size,
    });
    return { verified: true };
  },
});

export const normalizeStorageId = internalQuery({
  args: { storageId: v.string() },
  handler: async (ctx, args) => ctx.db.system.normalizeId("_storage", args.storageId),
});

/** Resolve a download URL only for one consumed claim matching the owning row. */
export async function getVerifiedStorageUrl(
  ctx: QueryCtx,
  input: {
    storageId: Id<"_storage">;
    tenantId: Id<"tenants">;
    kind: UploadIntentKind;
  },
): Promise<string | null> {
  const claims = await ctx.db.query("uploadIntents")
    .withIndex("by_storage", (q) => q.eq("storageId", input.storageId))
    .take(2);
  if (claims.length !== 1) return null;
  const claim = claims[0];
  if (
    claim?.tenantId !== input.tenantId ||
    claim.kind !== input.kind ||
    claim.consumedAt === undefined
  ) return null;
  return await ctx.storage.getUrl(input.storageId);
}

/**
 * Revoke the caller's pending upload intent after an attach failure.
 *
 * Convex's native upload response gives the client a storage ID but does not
 * expose a server-verifiable link between that ID and the upload URL that
 * produced it. A pending intent plus a recent `_creationTime` is therefore
 * not sufficient proof that a blob belongs to this user. Revoke the intent,
 * but leave the blob untouched until the upload flow can bind ownership.
 */
export const abandon = mutation({
  args: {
    intentId: v.id("uploadIntents"),
    storageId: v.string(),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const intent = await ctx.db.get(args.intentId);
    if (!intent || intent.userId !== user._id) {
      throw new Error("Upload intent not found");
    }
    if (intent.consumedAt !== undefined || intent.state === "consumed") {
      throw new Error("Attached uploads cannot be abandoned");
    }
    const storageId = ctx.db.system.normalizeId("_storage", args.storageId);
    if (!storageId) {
      throw new Error("Invalid upload file reference");
    }
    if (intent.storageId && intent.storageId !== storageId) {
      throw new Error("Upload file does not match this intent");
    }
    await ctx.db.delete(intent._id);
    return { deleted: false, intentRevoked: true };
  },
});

/** Create a short-lived, tenant/user/use-bound capability alongside the URL. */
export async function createUploadIntent(
  ctx: MutationCtx,
  input: { tenantId: Id<"tenants">; userId: Id<"users">; kind: UploadIntentKind },
) {
  const now = Date.now();
  const expired = await ctx.db
    .query("uploadIntents")
    .withIndex("by_state_expires_at", (q) =>
      q.eq("state", "pending").lt("expiresAt", now),
    )
    .take(EXPIRED_CLEANUP_BATCH);
  for (const intent of expired) await ctx.db.delete(intent._id);

  const intentId = await ctx.db.insert("uploadIntents", {
    ...input,
    createdAt: now,
    expiresAt: now + INTENT_TTL_MS,
    state: "pending",
  });
  const uploadUrl = await ctx.storage.generateUploadUrl();
  return { uploadUrl, intentId };
}

/** Validate and consume an intent before associating its storage object. */
export async function consumeUploadIntent(
  ctx: MutationCtx,
  input: {
    intentId: Id<"uploadIntents">;
    storageId: Id<"_storage">;
    tenantId: Id<"tenants">;
    userId: Id<"users">;
    kind: UploadIntentKind;
    mimeType?: string;
  },
): Promise<void> {
  const intent = await ctx.db.get(input.intentId);
  const now = Date.now();
  if (
    !intent ||
    intent.userId !== input.userId ||
    intent.tenantId !== input.tenantId ||
    intent.kind !== input.kind ||
    intent.consumedAt !== undefined ||
    now > intent.expiresAt
  ) {
    throw new Error("Upload authorization expired or does not match this file");
  }

  if (intent.storageId !== input.storageId) {
    throw new Error("File content verification is required before attachment");
  }

  const file = await ctx.db.system.get("_storage", input.storageId);
  if (!file || file._creationTime < intent.createdAt || file._creationTime > intent.expiresAt) {
    throw new Error("File was not uploaded during this authorized upload window");
  }
  const fileKind = input.kind === "expenseAttachment" ? "expense" : "image";
  assertAllowedUpload(file.contentType, file.size, { kind: fileKind });
  if (input.mimeType && file.contentType?.toLowerCase() !== input.mimeType.toLowerCase()) {
    throw new Error("Upload content type does not match the selected file type");
  }

  // Legacy attachments may predate upload-intent claims. Do not let a known
  // existing storage ID be attached to a second record or tenant merely
  // because that historic row has no uploadIntents entry.
  if (await hasApplicationStorageReference(ctx, input.storageId)) {
    throw new Error("This file is already attached to a record");
  }

  const priorClaim = await ctx.db
    .query("uploadIntents")
    .withIndex("by_storage", (q) => q.eq("storageId", input.storageId))
    .first();
  if (priorClaim && priorClaim._id !== intent._id) {
    throw new Error("This file has already been attached");
  }

  await ctx.db.patch(intent._id, {
    storageId: input.storageId,
    consumedAt: now,
    state: "consumed",
  });
}
