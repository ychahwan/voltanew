import { v } from "convex/values";
import { action, httpAction, internalMutation, internalQuery, mutation } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import {
  assertAllowedUpload,
  MAX_EXPENSE_ATTACHMENT_BYTES,
  MAX_IMAGE_UPLOAD_BYTES,
} from "../lib/security";
import { getAuthUserId } from "@convex-dev/auth/server";
import { internal } from "./_generated/api";
import {
  assertTenantActive,
  canManageExpenses,
  requireRole,
  requireUser,
} from "./roles";
import { ROLES } from "./schema";
import {
  deleteStorageIfUnreferenced,
  hasApplicationStorageReference,
} from "./storageReferences";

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
async function requireUploadIntentOwner(
  ctx: QueryCtx | MutationCtx,
  intentId: Id<"uploadIntents">,
  userId: Id<"users">,
) {
  const user = await ctx.db.get(userId);
  const intent = await ctx.db.get(intentId);
  if (!user || !intent || !user.tenantId) {
    throw new Error("Upload authorization not found");
  }
  await assertTenantActive(ctx, user);
  if (intent.userId !== user._id || intent.tenantId !== user.tenantId) {
    throw new Error("Upload authorization does not match this account");
  }
  if (
    intent.state !== "pending" ||
    intent.consumedAt !== undefined ||
    Date.now() > intent.expiresAt
  ) {
    throw new Error("Upload authorization expired or already used");
  }

  switch (intent.kind) {
    case "meterPhoto":
    case "cabinetPhoto":
      requireRole(user, [
        ROLES.FIELD_OPERATOR,
        ROLES.TENANT_ADMIN,
        ROLES.OFFICE_OPERATOR,
        ROLES.PLATFORM_ADMIN,
      ]);
      break;
    case "expenseAttachment":
      canManageExpenses(user);
      break;
    case "taskImage": {
      if (intent.taskId) {
        const task = await ctx.db.get(intent.taskId);
        if (!task || task.tenantId !== intent.tenantId || task.status === "done") {
          throw new Error("Task not found or no longer accepts an image");
        }
        const isAdmin =
          user.role === ROLES.TENANT_ADMIN ||
          user.role === ROLES.PLATFORM_ADMIN;
        if (!isAdmin && task.assigneeId !== user._id && task.creatorId !== user._id) {
          throw new Error("Forbidden: you cannot upload to this task");
        }
      } else {
        requireRole(user, [
          ROLES.TENANT_ADMIN,
          ROLES.PLATFORM_ADMIN,
          ROLES.OFFICE_OPERATOR,
        ]);
      }
      break;
    }
  }
  return { user, intent };
}

export const verificationTarget = internalQuery({
  args: { intentId: v.id("uploadIntents"), userId: v.id("users") },
  handler: async (ctx, args) => {
    const { intent } = await requireUploadIntentOwner(ctx, args.intentId, args.userId);
    return {
      intentId: intent._id,
      tenantId: intent.tenantId,
      kind: intent.kind,
    };
  },
});

/** Bind only storage objects created by the authenticated HTTP action below. */
export const bindAuthenticatedUpload = internalMutation({
  args: {
    intentId: v.id("uploadIntents"),
    storageId: v.id("_storage"),
    userId: v.id("users"),
    tenantId: v.id("tenants"),
    contentType: v.string(),
    size: v.number(),
  },
  handler: async (ctx, args) => {
    const { user, intent } = await requireUploadIntentOwner(
      ctx,
      args.intentId,
      args.userId,
    );
    const now = Date.now();
    if (
      user.tenantId !== args.tenantId || intent.tenantId !== args.tenantId
    ) {
      throw new Error("Upload authorization expired or does not match this account");
    }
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
    if (intent.storageId && intent.storageId !== args.storageId) {
      throw new Error("Upload intent is already bound to a different file");
    }
    await ctx.db.patch(intent._id, {
      storageId: args.storageId,
      ownershipVerifiedAt: now,
    });
  },
});

/**
 * Deprecated native-upload verifier. Native upload URLs return a caller
 * supplied storage ID without proving that it came from the minted URL. Keep
 * the endpoint during client rollout, but refuse the unsafe claim operation.
 */
export const verifyContent = action({
  args: { intentId: v.id("uploadIntents"), storageId: v.string() },
  handler: async () => {
    throw new Error("Update the app to use authenticated file uploads");
  },
});

export const normalizeStorageId = internalQuery({
  args: { storageId: v.string() },
  handler: async (ctx, args) => ctx.db.system.normalizeId("_storage", args.storageId),
});

export const normalizeIntentId = internalQuery({
  args: { intentId: v.string() },
  handler: async (ctx, args) =>
    ctx.db.normalizeId("uploadIntents", args.intentId),
});

const UPLOAD_CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type",
  "Access-Control-Max-Age": "86400",
  Vary: "Origin",
};

function uploadResponse(
  body: unknown,
  status: number,
  additionalHeaders: Record<string, string> = {},
) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...UPLOAD_CORS_HEADERS,
      "Content-Type": "application/json",
      ...additionalHeaders,
    },
  });
}

/** Read a request body without ever buffering more than its purpose allows. */
export async function readBoundedUploadBody(
  request: Request,
  maxBytes: number,
): Promise<Uint8Array> {
  const contentLength = request.headers.get("Content-Length");
  if (contentLength !== null) {
    const declaredLength = Number(contentLength);
    if (!Number.isSafeInteger(declaredLength) || declaredLength < 0) {
      throw new Error("Invalid upload content length");
    }
    if (declaredLength > maxBytes) throw new Error("Upload exceeds the size limit");
  }

  const reader = request.body?.getReader();
  if (!reader) throw new Error("Upload body is missing");
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    totalBytes += value.byteLength;
    if (totalBytes > maxBytes) {
      await reader.cancel();
      throw new Error("Upload exceeds the size limit");
    }
    chunks.push(value);
  }

  const body = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

/** Authenticated upload endpoint; the server creates and binds the storage ID. */
export const uploadFile = httpAction(async (ctx, request) => {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: UPLOAD_CORS_HEADERS });
  }
  if (request.method !== "POST") {
    return uploadResponse({ error: "Method not allowed" }, 405, { Allow: "POST, OPTIONS" });
  }

  const userId = await getAuthUserId(ctx);
  if (!userId) return uploadResponse({ error: "Not authenticated" }, 401);

  let storedId: Id<"_storage"> | undefined;
  try {
    const url = new URL(request.url);
    const rawIntentId = url.searchParams.get("intentId");
    if (!rawIntentId) return uploadResponse({ error: "Upload intent is required" }, 400);
    const intentId = await ctx.runQuery(internal.storageUploads.normalizeIntentId, {
      intentId: rawIntentId,
    });
    if (!intentId) return uploadResponse({ error: "Upload intent is invalid" }, 400);

    const target = await ctx.runQuery(internal.storageUploads.verificationTarget, {
      intentId,
      userId,
    });
    const kind = target.kind === "expenseAttachment" ? "expense" : "image";
    const maxBytes = kind === "expense"
      ? MAX_EXPENSE_ATTACHMENT_BYTES
      : MAX_IMAGE_UPLOAD_BYTES;
    const bytes = await readBoundedUploadBody(request, maxBytes);
    const declaredType = request.headers.get("Content-Type")
      ?.split(";", 1)[0]
      ?.trim()
      .toLowerCase();
    const actualType = sniffUploadContentType(bytes);
    if (!actualType || declaredType !== actualType) {
      return uploadResponse({ error: "File contents do not match the declared type" }, 415);
    }
    assertAllowedUpload(actualType, bytes.byteLength, { kind });

    const fileBuffer = new ArrayBuffer(bytes.byteLength);
    new Uint8Array(fileBuffer).set(bytes);
    const file = new Blob([fileBuffer], { type: actualType });
    storedId = await ctx.storage.store(file);
    await ctx.runMutation(internal.storageUploads.bindAuthenticatedUpload, {
      intentId,
      storageId: storedId,
      userId,
      tenantId: target.tenantId,
      contentType: actualType,
      size: bytes.byteLength,
    });
    return uploadResponse({ storageId: storedId }, 200);
  } catch (error) {
    if (storedId) {
      try {
        // This object was created inside this authenticated request, so its
        // ownership is established even if the intent bind failed.
        await ctx.storage.delete(storedId);
      } catch {
        // Do not replace the original failure with best-effort cleanup errors.
      }
    }
    const message = error instanceof Error ? error.message : "Upload failed";
    const status = message === "Not authenticated"
      ? 401
      : message.includes("size limit")
        ? 413
        : 400;
    return uploadResponse({ error: message }, status);
  }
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
    storageId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const intent = await ctx.db.get(args.intentId);
    if (!intent || intent.userId !== user._id || intent.tenantId !== user.tenantId) {
      throw new Error("Upload intent not found");
    }
    if (intent.consumedAt !== undefined || intent.state === "consumed") {
      throw new Error("Attached uploads cannot be abandoned");
    }
    const storageId = args.storageId
      ? ctx.db.system.normalizeId("_storage", args.storageId)
      : undefined;
    if (args.storageId && !storageId) {
      throw new Error("Invalid upload file reference");
    }
    if (intent.storageId && storageId && intent.storageId !== storageId) {
      throw new Error("Upload file does not match this intent");
    }
    let deleted = false;
    if (intent.ownershipVerifiedAt !== undefined && intent.storageId) {
      deleted = await deleteStorageIfUnreferenced(ctx, intent.storageId);
      if (!deleted) {
        throw new Error("Upload is already attached or cannot be safely removed");
      }
    } else {
      await ctx.db.delete(intent._id);
    }
    return { deleted, intentRevoked: true };
  },
});

/** Create a short-lived, tenant/user/use-bound capability alongside the URL. */
export async function createUploadIntent(
  ctx: MutationCtx,
  input: {
    tenantId: Id<"tenants">;
    userId: Id<"users">;
    kind: UploadIntentKind;
    taskId?: Id<"tasks">;
  },
) {
  const now = Date.now();
  const expired = await ctx.db
    .query("uploadIntents")
    .withIndex("by_state_expires_at", (q) =>
      q.eq("state", "pending").lt("expiresAt", now),
    )
    .take(EXPIRED_CLEANUP_BATCH);
  for (const intent of expired) {
    if (intent.ownershipVerifiedAt !== undefined && intent.storageId) {
      await deleteStorageIfUnreferenced(ctx, intent.storageId);
    } else {
      await ctx.db.delete(intent._id);
    }
  }

  const intentId = await ctx.db.insert("uploadIntents", {
    ...input,
    createdAt: now,
    expiresAt: now + INTENT_TTL_MS,
    state: "pending",
  });
  return { intentId };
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
    taskId?: Id<"tasks">;
    requireTaskBinding?: boolean;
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

  if (
    input.kind === "taskImage" &&
    ((intent.taskId !== undefined && intent.taskId !== input.taskId) ||
      (input.requireTaskBinding === true && intent.taskId !== input.taskId))
  ) {
    throw new Error("Task image upload authorization does not match this task");
  }

  if (
    intent.storageId !== input.storageId ||
    intent.ownershipVerifiedAt === undefined
  ) {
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
