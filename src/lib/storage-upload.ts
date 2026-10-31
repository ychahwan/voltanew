import type { Id } from "@/convex/_generated/dataModel";

type StorageIdResponse = { storageId: string };

export function isStorageIdResponse(value: unknown): value is StorageIdResponse {
  return (
    typeof value === "object" &&
    value !== null &&
    "storageId" in value &&
    typeof value.storageId === "string" &&
    value.storageId.trim().length > 0
  );
}

/** Upload bytes through the authenticated Convex HTTP action, which binds the
 * newly-created storage ID to the caller's short-lived intent. */
export async function uploadAuthenticatedFile(
  file: Blob,
  intentId: Id<"uploadIntents">,
  accessToken: string | null,
): Promise<StorageIdResponse> {
  if (!accessToken) throw new Error("Your session expired. Sign in and retry.");
  const siteUrl = import.meta.env.VITE_CONVEX_SITE_URL;
  if (!siteUrl) throw new Error("File upload service is not configured.");

  const endpoint = new URL("/storage-upload", siteUrl);
  endpoint.searchParams.set("intentId", intentId);
  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": file.type || "application/octet-stream",
    },
    body: file,
  });
  let result: unknown;
  try {
    result = await response.json();
  } catch {
    throw new Error("Upload service returned an invalid response.");
  }
  if (!response.ok) {
    const message =
      typeof result === "object" && result !== null && "error" in result &&
      typeof result.error === "string"
        ? result.error
        : "Upload failed. Please try again.";
    throw new Error(message);
  }
  if (!isStorageIdResponse(result)) {
    throw new Error("Upload service returned an invalid file reference.");
  }
  return result;
}
