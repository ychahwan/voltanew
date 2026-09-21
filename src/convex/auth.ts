import { convexAuth } from "@convex-dev/auth/server";
import { PhonePassword } from "./auth/phonePassword";


export const { auth, signIn, signOut, store, isAuthenticated } = convexAuth({
  providers: [PhonePassword],
  callbacks: {
    /**
     * Full control over user creation/update: preserve role/tenant when
     * linking into an existing user; store profile fields (incl. our custom
     * role/tenantId/mustChangePassword) on create. Must return the user Id.
     */
    createOrUpdateUser: async (ctx, args) => {
      const profile = (args.profile ?? {}) as Record<string, unknown>;

      if (args.existingUserId) {
        const existing = await ctx.db.get(args.existingUserId);
        // Only update identity fields; never clobber role/tenant here.
        const patch: Record<string, unknown> = {};
        if (typeof profile.name === "string") patch.name = profile.name;
        if (typeof profile.phone === "string") patch.phone = profile.phone;
        if (typeof profile.phoneVerificationTime === "number") {
          patch.phoneVerificationTime = profile.phoneVerificationTime;
        }
        await ctx.db.patch(args.existingUserId, patch);
        void existing;
        return args.existingUserId;
      }

      return await ctx.db.insert("users", profile);
    },
  },
});
