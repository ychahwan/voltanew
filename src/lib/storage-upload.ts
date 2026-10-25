/** Narrow the untrusted JSON response returned by Convex's storage upload URL. */
export function isStorageIdResponse(value: unknown): value is { storageId: string } {
  return (
    typeof value === "object" &&
    value !== null &&
    "storageId" in value &&
    typeof value.storageId === "string" &&
    value.storageId.trim().length > 0
  );
}
