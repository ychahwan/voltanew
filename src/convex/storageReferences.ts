import type { MutationCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";

/**
 * Delete a stored object only after its owning row has been deleted/patched
 * and no cabinet, upload, task, or expense still references it.
 *
 * The indexed lookups intentionally span tenants: storage IDs are global, so
 * tenant-local cleanup must not remove a blob still used by another tenant.
 */
export async function deleteStorageIfUnreferenced(
  ctx: MutationCtx,
  storageId: Id<"_storage">,
): Promise<boolean> {
  const [cabinet, upload, task, completionPhoto, expense] = await Promise.all([
    ctx.db.query("cabinets")
      .withIndex("by_storage", (q) => q.eq("photoStorageId", storageId))
      .first(),
    ctx.db.query("uploads")
      .withIndex("by_storage", (q) => q.eq("storageId", storageId))
      .first(),
    ctx.db.query("tasks")
      .withIndex("by_storage", (q) => q.eq("imageStorageId", storageId))
      .first(),
    ctx.db.query("taskCompletionPhotos")
      .withIndex("by_storage", (q) => q.eq("storageId", storageId))
      .first(),
    ctx.db.query("expenses")
      .withIndex("by_storage", (q) => q.eq("attachmentId", storageId))
      .first(),
  ]);
  if (cabinet || upload || task || completionPhoto || expense) return false;

  try {
    await ctx.storage.delete(storageId);
  } catch {
    // The record can outlive an already-removed storage object.
  }
  return true;
}
