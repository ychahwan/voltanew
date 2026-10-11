import type { MutationCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { assertAllowedUpload } from "../lib/security";

export type UploadIntentKind =
  | "meterPhoto"
  | "cabinetPhoto"
  | "expenseAttachment"
  | "taskImage";

const INTENT_TTL_MS = 15 * 60 * 1000;
const EXPIRED_CLEANUP_BATCH = 100;

/** Create a short-lived, tenant/user/use-bound capability alongside the URL. */
export async function createUploadIntent(
  ctx: MutationCtx,
  input: { tenantId: Id<"tenants">; userId: Id<"users">; kind: UploadIntentKind },
) {
  const now = Date.now();
  const expired = await ctx.db
    .query("uploadIntents")
    .withIndex("by_expires_at", (q) => q.lt("expiresAt", now))
    .take(EXPIRED_CLEANUP_BATCH);
  for (const intent of expired) await ctx.db.delete(intent._id);

  const intentId = await ctx.db.insert("uploadIntents", {
    ...input,
    createdAt: now,
    expiresAt: now + INTENT_TTL_MS,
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

  const priorClaim = await ctx.db
    .query("uploadIntents")
    .withIndex("by_storage", (q) => q.eq("storageId", input.storageId))
    .first();
  if (priorClaim) throw new Error("This file has already been attached");

  await ctx.db.patch(intent._id, { storageId: input.storageId, consumedAt: now });
}
