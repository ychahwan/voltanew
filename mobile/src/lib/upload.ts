import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import * as FileSystem from "expo-file-system";
import { convex } from "./convex";
import { api, type Id } from "./api";
import { convexSiteUrl } from "./config";

/**
 * Meter photo upload pipeline (mobile edition of the web Uploads flow).
 *
 * Security/privacy notes:
 * - The upload URL is a short-lived, single-use Convex storage URL obtained
 *   through an AUTHENTICATED mutation — the image never transits other servers.
 * - Images are downscaled + recompressed before upload (meter digits stay
 *   legible; typical size drops from ~4MB to ~300KB: faster on weak field
 *   signal and less data stored).
 * - The binary PUT is performed by the native filesystem layer (no JS blob
 *   buffering), then the storage id is registered via `aiReading.createUpload`
 *   which re-checks auth + role + tenant server-side.
 */

/** Max long-edge pixels before upload. */
const MAX_EDGE = 1600;
/** JPEG quality 0–1. 0.75 keeps meter digits crisp. */
const JPEG_QUALITY = 0.75;
/** Client-side hard cap — server is the authority, this is UX. */
export const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;

export interface UploadTarget {
  cabinetId: string;
  year: number;
  month: number;
}

export interface PreparedImage {
  uri: string;
  bytes: number;
  mimeType: string;
}

/**
 * Resize + compress the captured image and return a local file URI.
 * Works for both camera captures and library picks.
 */
export async function prepareMeterImage(uri: string): Promise<PreparedImage> {
  const rendered = await ImageManipulator.manipulate(uri)
    .resize({ width: MAX_EDGE })
    .renderAsync();
  const saved = await rendered.saveAsync({
    compress: JPEG_QUALITY,
    format: SaveFormat.JPEG,
  });

  // `saveAsync` writes into the app cache directory.
  const file = new FileSystem.File(saved.uri);
  const bytes = file.size ?? 0;
  if (bytes <= 0) {
    throw new Error("Processed image could not be written to cache");
  }
  if (bytes > MAX_UPLOAD_BYTES) {
    throw new Error(
      `Image too large after compression (${(bytes / 1024 / 1024).toFixed(1)} MB). Please retake it.`,
    );
  }
  return { uri: saved.uri, bytes, mimeType: "image/jpeg" };
}

/**
 * Full upload flow. Throws Error with a user-presentable message on failure.
 */
export async function uploadMeterPhoto(
  uri: string,
  mimeType: string,
  target: UploadTarget,
  accessToken: string | null,
): Promise<{ uploadId: string }> {
  if (!accessToken) throw new Error("Your session expired. Sign in and retry.");
  // 1. Create an authenticated short-lived upload intent before reading bytes.
  const upload = await convex.mutation(api.aiReading.generateUploadUrl, {
    kind: "meterPhoto",
  });

  let storageId: string | undefined;
  let uploadId: string;
  try {
    const endpoint = new URL("/storage-upload", convexSiteUrl());
    endpoint.searchParams.set("intentId", upload.intentId);
    const file = new FileSystem.File(uri);
    const result = await file.upload(endpoint.toString(), {
      httpMethod: "POST",
      uploadType: FileSystem.UploadType.BINARY_CONTENT,
      mimeType,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": mimeType,
      },
    });
    if (result.status < 200 || result.status >= 300) {
      throw new Error(`Upload failed (HTTP ${result.status}). Try again.`);
    }
    storageId = parseStorageId(result.body);
    uploadId = await convex.mutation(api.aiReading.createUpload, {
      storageId,
      uploadIntentId: upload.intentId,
      mimeType,
      cabinetId: target.cabinetId,
      year: target.year,
      month: target.month,
    });
  } catch (error) {
    try {
      await convex.mutation(api.storageUploads.abandon, {
        intentId: upload.intentId,
        storageId,
      });
    } catch {
      // Preserve the registration error; the upload intent is short-lived.
    }
    throw error;
  }

  return { uploadId };
}

/**
 * Upload a prepared image for a TASK; the storage ID is attached through
 * `tasks.create` / `tasks.updateDetails` after this server-bound upload.
 */
export async function uploadTaskImage(
  uri: string,
  mimeType: string,
  accessToken: string | null,
  taskId?: Id<"tasks">,
): Promise<{ storageId: string; uploadIntentId: Id<"uploadIntents"> }> {
  if (!accessToken) throw new Error("Your session expired. Sign in and retry.");
  // 1. Create an authenticated short-lived upload intent.
  const upload = await convex.mutation(api.tasks.generateUploadUrl, { taskId });

  let storageId: string | undefined;
  try {
    const endpoint = new URL("/storage-upload", convexSiteUrl());
    endpoint.searchParams.set("intentId", upload.intentId);
    const file = new FileSystem.File(uri);
    const result = await file.upload(endpoint.toString(), {
      httpMethod: "POST",
      uploadType: FileSystem.UploadType.BINARY_CONTENT,
      mimeType,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": mimeType,
      },
    });
    if (result.status < 200 || result.status >= 300) {
      throw new Error(`Upload failed (HTTP ${result.status}). Try again.`);
    }
    storageId = parseStorageId(result.body);
    return { storageId, uploadIntentId: upload.intentId };
  } catch (error) {
    try {
      await convex.mutation(api.storageUploads.abandon, {
        intentId: upload.intentId,
        storageId,
      });
    } catch {
      // Keep the verification error; abandoned intents expire automatically.
    }
    throw error;
  }
}

function parseStorageId(responseBody: string): string {
  try {
    const parsed: unknown = JSON.parse(responseBody);
    if (
      typeof parsed === "object" &&
      parsed !== null &&
      "storageId" in parsed &&
      typeof parsed.storageId === "string"
    ) {
      return parsed.storageId;
    }
  } catch {
    // Normalize all malformed responses to the same actionable error.
  }
  throw new Error("Upload response was invalid. Try again.");
}
