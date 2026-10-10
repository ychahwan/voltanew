import { internalAction } from "./_generated/server";
import { v } from "convex/values";
import { anyApi } from "convex/server";
import { modifyAccountCredentials } from "@convex-dev/auth/server";

/** Untyped api reference — avoids circular type inference between backend modules. */
const api = anyApi;

/**
 * Maintenance/CLI only: set a user's password to a temporary value and flag
 * the account so the next sign-in is forced through the change-password flow.
 * Internal — never callable by end users.
 *
 * Run: `npx convex run adminSetTempPassword:set '{"phone":"+9613111103","tempPassword":"qqqq1111"}'`
 */
export const set = internalAction({
  args: {
    phone: v.string(),
    tempPassword: v.string(),
  },
  handler: async (ctx: any, args): Promise<{ userId: string; phone: string; status: string }> => {
    if (args.tempPassword.length < 8) {
      throw new Error("Temporary password must be at least 8 characters");
    }
    const existing = await ctx.runQuery(api.users.byPhone, { phone: args.phone });
    if (!existing) {
      throw new Error(`No user found for phone ${args.phone}`);
    }
    await modifyAccountCredentials(ctx, {
      provider: "phonepassword",
      account: { id: args.phone, secret: args.tempPassword },
    });
    await ctx.runMutation(api.users.markMustChangePassword, {
      userId: existing._id as string,
      value: true,
    });
    return {
      userId: existing._id as string,
      phone: args.phone,
      status: "temp-password-set",
    };
  },
});
