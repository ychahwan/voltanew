import { internalAction, type ActionCtx } from "./_generated/server";
import { v } from "convex/values";
import { anyApi, type FunctionReference } from "convex/server";
import { modifyAccountCredentials } from "@convex-dev/auth/server";
import type { Doc, Id } from "./_generated/dataModel";

/** Untyped api reference — avoids circular type inference between backend modules. */
const api = anyApi;
const usersApi = {
  byPhone: api.users.byPhone,
  markMustChangePassword: api.users.markMustChangePassword,
} as unknown as {
  byPhone: FunctionReference<"query", "internal", { phone: string }, Doc<"users"> | null>;
  markMustChangePassword: FunctionReference<
    "mutation",
    "internal",
    { userId: Id<"users">; value: boolean },
    null
  >;
};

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
  handler: async (ctx: ActionCtx, args): Promise<{ userId: string; phone: string; status: string }> => {
    if (args.tempPassword.length < 8) {
      throw new Error("Temporary password must be at least 8 characters");
    }
    const existing = await ctx.runQuery(usersApi.byPhone, { phone: args.phone });
    if (!existing) {
      throw new Error(`No user found for phone ${args.phone}`);
    }
    await ctx.runMutation(usersApi.markMustChangePassword, {
      userId: existing._id,
      value: true,
    });
    // Set the rotation gate first: even if the provider call fails or times
    // out after applying the credential, neither password can bypass rotation.
    await modifyAccountCredentials(ctx, {
      provider: "phonepassword",
      account: { id: args.phone, secret: args.tempPassword },
    });
    return {
      userId: existing._id,
      phone: args.phone,
      status: "temp-password-set",
    };
  },
});
