import { httpAction, internalMutation, internalQuery } from "./_generated/server";
import { internal } from "./_generated/api";

const APK_CONTENT_TYPE = "application/vnd.android.package-archive";

/** CLI-only (internal): returns a one-time upload URL for the Android APK. */
export const generateApkUploadUrl = internalMutation({
  args: {},
  handler: async (ctx) => ctx.storage.generateUploadUrl(),
});

export const latestApkId = internalQuery({
  args: {},
  handler: async (ctx) => {
    const files = await ctx.db.system.query("_storage").order("desc").take(50);
    return files.find((f) => f.contentType === APK_CONTENT_TYPE)?._id ?? null;
  },
});

/** Public download: redirects to the most recently uploaded APK in this deployment. */
export const downloadApk = httpAction(async (ctx) => {
  const id = await ctx.runQuery(internal.apkHosting.latestApkId, {});
  const url = id ? await ctx.storage.getUrl(id) : null;
  if (!url) return new Response("APK not available", { status: 404 });
  return Response.redirect(url, 302);
});
