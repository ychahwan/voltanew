import { v } from "convex/values";
import { internalAction } from "./_generated/server";
import { anyApi } from "convex/server";

/** Untyped api reference — avoids circular type inference between backend modules. */
const api = anyApi;

/**
 * Legacy entry point — kept so existing docs/scripts keep working.
 *
 * The owner account is now the PLATFORM admin (role=platform_admin, no
 * tenantId), whose only capability is creating tenants. All logic lives in
 * platform.ensurePlatformAdmin; this action just delegates to it.
 *
 * SECURITY: internal-only — it mints/resets the platform admin account, so a
 * public wrapper would be an unauthenticated privilege-escalation path. The
 * CLI runs internal functions directly.
 *
 * Run: `bunx convex run bootstrap:ensureOwner '{}'`
 */
export const ensureOwner = internalAction({
  args: {},
  handler: async (ctx) => {
    return await ctx.runAction(api.platform.ensurePlatformAdmin, {});
  },
});
