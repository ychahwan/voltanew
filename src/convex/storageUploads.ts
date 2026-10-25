import { v } from "convex/values";
import { mutation } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { assertAllowedUpload } from "../lib/security";
import { requireUser } from "./roles";
import { hasApplicationStorageReference } from "./storageReferences";

export type UploadIntentKind =
  | "meterPhoto"
  | "cabinetPhoto"
  | "expenseAttachment"
  | "taskImage";

const INTENT_TTL_MS = 15 * 60 * 1000;
const EXPIRED_CLEANUP_BATCH = 100;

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
    if (!ctx.db.system.normalizeId("_storage", args.storageId)) {
      throw new Error("Invalid upload file reference");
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
  if (priorClaim) throw new Error("This file has already been attached");

  await ctx.db.patch(intent._id, {
    storageId: input.storageId,
    consumedAt: now,
    state: "consumed",
  });
}
