import { v } from "convex/values";
import {
  action,
  internalAction,
  internalMutation,
  internalQuery,
  mutation,
  query,
} from "./_generated/server";
import { api, internal } from "./_generated/api";
import type { ActionCtx, MutationCtx, QueryCtx } from "./_generated/server";
import { requireUser, requireTenantId, canManageClients } from "./roles";
import {
  renderTemplate,
  assertValidTemplateBody,
  planBulkSend,
  REMINDER_BULK_CAP,
  placeholdersIn,
  reminderBalanceFields,
} from "../lib/messages";
import type { Doc, Id } from "./_generated/dataModel";
import { getAuthoritativeClientBalanceBreakdown } from "./clientBalance";

const DISPATCH_LEASE_MS = 120_000;
const PROVIDER_REQUEST_TIMEOUT_MS = 30_000;
const MAX_MESSAGE_TEMPLATES = 500;

async function listTenantMessageTemplates(
  ctx: QueryCtx | MutationCtx,
  tenantId: Id<"tenants">,
) {
  const templates = await ctx.db
    .query("messageTemplates")
    .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
    .take(MAX_MESSAGE_TEMPLATES + 1);
  if (templates.length > MAX_MESSAGE_TEMPLATES) {
    throw new Error("Message template directory exceeds the safe limit of 500; remove unused templates or contact support.");
  }
  return templates;
}

// ── Templates CRUD ──────────────────────────────────────────────────────────

/** List the tenant's WhatsApp message templates. */
export const listTemplates = query({
  args: {},
  handler: async (ctx) => {
    const { tenantId, user } = await requireTenantId(ctx);
    canManageClients(user);
    if (!tenantId) return [];
    return await listTenantMessageTemplates(ctx, tenantId);
  },
});

/** Create a message template (staff who can manage clients). */
export const createTemplate = mutation({
  args: { name: v.string(), body: v.string() },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    canManageClients(user);
    const { tenantId } = await requireTenantId(ctx);
    if (!tenantId) throw new Error("No tenant assigned to this account");

    const name = args.name.trim();
    if (!name) throw new Error("Template name is required");
    if (name.length > 80) throw new Error("Template name is too long");
    assertValidTemplateBody(args.body);

    const existing = await ctx.db
      .query("messageTemplates")
      .withIndex("by_tenant_name", (q) => q.eq("tenantId", tenantId).eq("name", name))
      .take(2);
    if (existing.length) {
      throw new Error(`Template "${name}" already exists`);
    }

    return await ctx.db.insert("messageTemplates", {
      tenantId,
      name,
      body: args.body.trim(),
      createdAt: Date.now(),
    });
  },
});

/** Update a template's name and/or body. */
export const updateTemplate = mutation({
  args: {
    id: v.id("messageTemplates"),
    name: v.optional(v.string()),
    body: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    canManageClients(user);
    const tpl = await ctx.db.get(args.id);
    if (!tpl) throw new Error("Template not found");
    // Real tenant guard: the caller's effective tenant must own the template.
    const { tenantId } = await requireTenantId(ctx);
    if (!tenantId || tpl.tenantId !== tenantId) {
      throw new Error("Forbidden: template belongs to another tenant");
    }

    const patch: { name?: string; body?: string; updatedAt: number } = {
      updatedAt: Date.now(),
    };
    if (args.name !== undefined) {
      const name = args.name.trim();
      if (!name) throw new Error("Template name is required");
      // Renaming into an existing template's name would make the picker
      // ambiguous — same rule as createTemplate.
      const clash = await ctx.db
        .query("messageTemplates")
        .withIndex("by_tenant_name", (q) => q.eq("tenantId", tenantId).eq("name", name))
        .take(2);
      if (clash.some((t) => t.name === name && t._id !== args.id)) {
        throw new Error(`Template "${name}" already exists`);
      }
      patch.name = name;
    }
    if (args.body !== undefined) {
      assertValidTemplateBody(args.body);
      patch.body = args.body.trim();
    }
    await ctx.db.patch(args.id, patch);
  },
});

/** Delete a template. */
export const removeTemplate = mutation({
  args: { id: v.id("messageTemplates") },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    canManageClients(user);
    const tpl = await ctx.db.get(args.id);
    if (!tpl) return;
    // Real tenant guard (was a no-op before).
    const { tenantId } = await requireTenantId(ctx);
    if (!tenantId || tpl.tenantId !== tenantId) {
      throw new Error("Forbidden: template belongs to another tenant");
    }
    await ctx.db.delete(args.id);
  },
});

// ── Sending ─────────────────────────────────────────────────────────────────

/**
 * Render the template per recipient and insert one messageLog row each.
 * Returns the ids of rows that have a phone number and still need provider
 * dispatch (done by sendRemindersAction, which runs in an action context).
 */
export const sendReminders = mutation({
  args: {
    templateId: v.id("messageTemplates"),
    audience: v.union(
      v.literal("all"),
      v.literal("filtered"),
      v.literal("individual"),
    ),
    /** Required for "filtered"/"individual": the exact client ids to message. */
    clientIds: v.optional(v.array(v.id("clients"))),
  },
  handler: async (
    ctx,
    args,
  ): Promise<{ logIds: string[]; skipped: number; overCap: number }> => {
    const user = await requireUser(ctx);
    canManageClients(user);
    const { tenantId } = await requireTenantId(ctx);
    if (!tenantId) throw new Error("No tenant assigned to this account");

    const tpl = await ctx.db.get(args.templateId);
    if (!tpl || tpl.tenantId !== tenantId) throw new Error("Template not found");

    const clientIds = args.clientIds ?? [];
    if (clientIds.length > REMINDER_BULK_CAP) {
      throw new Error(`Select no more than ${REMINDER_BULK_CAP} clients per reminder run`);
    }
    if (new Set(clientIds).size !== clientIds.length) {
      throw new Error("Duplicate clients are not allowed in a reminder audience");
    }

    let targets: Doc<"clients">[] = [];
    if (args.audience === "individual") {
      if (clientIds.length !== 1) {
        throw new Error("Pick exactly one client");
      }
      const c = await ctx.db.get(clientIds[0]);
      if (c && c.tenantId === tenantId) targets = [c];
    } else if (args.audience === "filtered") {
      if (clientIds.length === 0) throw new Error("Pick at least one client");
      const selected = await Promise.all(clientIds.map((id) => ctx.db.get(id)));
      if (selected.some((client) => !client || client.tenantId !== tenantId)) {
        throw new Error("One or more selected clients are unavailable");
      }
      targets = selected.filter((client): client is Doc<"clients"> => client !== null);
      // Bulk reminders only go to active clients. Preserve the selected order.
      targets = targets.filter((client) => client.status === "active");
    } else {
      const active = await ctx.db
        .query("clients")
        .withIndex("by_tenant_status", (q) =>
          q.eq("tenantId", tenantId).eq("status", "active"),
        )
        .take(REMINDER_BULK_CAP + 1);
      if (active.length > REMINDER_BULK_CAP) {
        throw new Error(
          `This workspace has more than ${REMINDER_BULK_CAP} active clients. Use the filtered audience and send smaller groups.`,
        );
      }
      targets = active;
    }

    // Resolve placeholders against the tenant's billing currency.
    const settings = await ctx.db
      .query("settings")
      .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
      .unique();
    const currency = settings?.currency ?? "USD";

    // Audit-log every recipient; only phones are queued for dispatch, and
    // the hard cap counts dispatched sends (not skipped rows).
    const plan = planBulkSend(
      targets.map((c) => ({ canMessage: !!c.phone && c.phone.trim().length >= 6 })),
    );
    const queued = new Set(plan.queueIndices);
    const logIds: string[] = [];
    let skipped = 0;
    let overCap = 0;
    for (let i = 0; i < targets.length; i++) {
      const c = targets[i];
      const hasPhone = !!c.phone && c.phone.trim().length >= 6;
      const canMessage = queued.has(i);
      const body = renderTemplate(tpl.body, {
        name: c.name,
        family: c.family,
        code: c.code,
        // A queued reminder renders its financial value at dispatch time from
        // bills/payments. Never persist the potentially stale client cache as
        // a message that might later be sent.
        balance: canMessage ? "…" : "—",
        currency,
      });
      // Queued rows are "pending" until the action actually dispatches
      // them — a crash mid-run then leaves retryable rows instead of
      // phantom "sent" entries in the audit log.
      const logId = await ctx.db.insert("messageLog", {
        tenantId,
        clientId: c._id,
        to: c.phone ?? "",
        body,
        templateBody: canMessage ? tpl.body : undefined,
        templateName: tpl.name,
        status: canMessage ? "pending" : "skipped",
        provider: "none",
        error: canMessage
          ? undefined
          : hasPhone
            ? "Over the per-run send cap"
            : "No phone number on file",
        sentBy: user._id,
        createdAt: Date.now(),
      });
      if (canMessage) logIds.push(logId);
      else if (hasPhone) overCap++;
      else skipped++;
    }
    return { logIds, skipped, overCap };
  },
});

/** Fetch a queued log row for dispatch (internal — used by the action). */
export const getLogForDispatch = internalQuery({
  args: { logId: v.id("messageLog"), claimToken: v.string() },
  handler: async (ctx, args) => {
    const m = await ctx.db.get(args.logId);
    if (!m || m.status !== "pending" || m.dispatchClaimToken !== args.claimToken) return null;
    const tenant = await ctx.db.get(m.tenantId);
    if (!tenant || tenant.archived || tenant.deletionStartedAt !== undefined) return null;
    if (!m.templateBody) return { to: m.to, body: m.body, tenantId: m.tenantId };
    if (!m.clientId) throw new Error("Cannot send a balance reminder without a client");
    const client = await ctx.db.get(m.clientId);
    if (!client || client.tenantId !== m.tenantId) {
      throw new Error("Cannot send a reminder for a client outside its tenant");
    }
    const tokens = placeholdersIn(m.templateBody);
    const byCurrency = tokens.includes("balance")
      ? await getAuthoritativeClientBalanceBreakdown(ctx, m.tenantId, client._id)
      : null;
    const settings = tokens.includes("currency")
      ? await ctx.db
          .query("settings")
          .withIndex("by_tenant", (q) => q.eq("tenantId", m.tenantId))
          .unique()
      : null;
    const fallbackCurrency = settings?.currency ?? "USD";
    const reminderFields = byCurrency
      ? reminderBalanceFields(byCurrency, fallbackCurrency)
      : { balance: "—", currency: fallbackCurrency };
    const body = renderTemplate(m.templateBody, {
      name: client.name,
      family: client.family,
      code: client.code,
      ...reminderFields,
    });
    return { to: m.to, body, tenantId: m.tenantId };
  },
});

/** Recheck workspace lifecycle immediately before resolving and sending a queued message. */
export const canDispatchClaim = internalQuery({
  args: { logId: v.id("messageLog"), claimToken: v.string() },
  handler: async (ctx, args) => {
    const message = await ctx.db.get(args.logId);
    if (
      !message || message.status !== "pending" ||
      message.dispatchClaimToken !== args.claimToken
    ) return false;
    const tenant = await ctx.db.get(message.tenantId);
    return Boolean(tenant && !tenant.archived && tenant.deletionStartedAt === undefined);
  },
});

/** Atomically acquire a short lease before any external provider request. */
export const claimForDispatch = internalMutation({
  args: { logId: v.id("messageLog"), claimToken: v.string() },
  handler: async (ctx, args) => {
    const row = await ctx.db.get(args.logId);
    if (!row || row.status !== "pending") return false;
    const tenant = await ctx.db.get(row.tenantId);
    if (!tenant || tenant.archived || tenant.deletionStartedAt !== undefined) return false;
    const now = Date.now();
    if (row.dispatchLeaseUntil !== undefined && row.dispatchLeaseUntil > now) return false;
    await ctx.db.patch(row._id, {
      dispatchClaimToken: args.claimToken,
      dispatchLeaseUntil: now + DISPATCH_LEASE_MS,
    });
    return true;
  },
});

/**
 * Resolve the WhatsApp Cloud API credentials for a tenant: the tenant's own
 * settings (saved by the admin) win, otherwise the platform env is used.
 * Returns null in simulated mode (no credentials anywhere).
 */
export const resolveWhatsappCreds = internalQuery({
  args: { tenantId: v.id("tenants") },
  handler: async (ctx, args) => {
    const s = await ctx.db
      .query("settings")
      .withIndex("by_tenant", (q) => q.eq("tenantId", args.tenantId))
      .unique();
    if (s?.whatsappPhoneNumberId && s?.whatsappAccessToken && s?.whatsappFromNumber) {
      return {
        phoneNumberId: s.whatsappPhoneNumberId,
        token: s.whatsappAccessToken,
        from: s.whatsappFromNumber,
      };
    }
    const phoneNumberId =
      process.env.WHATSAPP_PHONE_NUMBER_ID ?? process.env.WA_PHONE_NUMBER_ID;
    const token =
      process.env.WHATSAPP_ACCESS_TOKEN ?? process.env.WA_ACCESS_TOKEN;
    const from =
      process.env.WHATSAPP_FROM_NUMBER ?? process.env.WA_FROM_NUMBER;
    if (!phoneNumberId || !token || !from) return null;
    return { phoneNumberId, token, from };
  },
});

/** Record the provider result on a log row. */
export const markDispatched = internalMutation({
  args: {
    logId: v.id("messageLog"),
    claimToken: v.string(),
    ok: v.boolean(),
    simulated: v.boolean(),
    error: v.optional(v.string()),
    body: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const row = await ctx.db.get(args.logId);
    if (!row || row.status !== "pending" || row.dispatchClaimToken !== args.claimToken) {
      throw new Error("Message dispatch claim is no longer active");
    }
    await ctx.db.patch(args.logId, {
      status: args.ok ? "sent" : "failed",
      provider: args.simulated ? "simulated" : "whatsapp",
      error: args.error,
      dispatchClaimToken: undefined,
      dispatchLeaseUntil: undefined,
      ...(args.body === undefined ? {} : { body: args.body }),
      templateBody: undefined,
    });
  },
});

/** Dispatch result shared by the send action and the retry sweep. */
function effectiveCreds(
  creds: { phoneNumberId: string; token: string; from: string } | null | undefined,
): { phoneNumberId: string; token: string; from: string } | null {
  return creds ?? null;
}

/**
 * Send one WhatsApp message via the Meta WhatsApp Cloud API
 * (graph.facebook.com). Free-form sends are allowed inside the 24-hour
 * customer service window; outside it Meta requires a pre-approved
 * template — the API error is surfaced verbatim when that applies.
 * When no credentials are configured (tenant settings and platform env)
 * the send is acknowledged in "simulated" mode so the whole flow (logging,
 * UI, tests) works without external credentials.
 */
export const dispatchOutbound = internalAction({
  args: {
    to: v.string(),
    body: v.string(),
    /** Resolved credentials; null/absent = simulated mode. */
    creds: v.optional(
      v.object({
        phoneNumberId: v.string(),
        token: v.string(),
        from: v.string(),
      }),
    ),
  },
  handler: async (
    ctx: ActionCtx,
    args: {
      to: string;
      body: string;
      creds?: {
        phoneNumberId: string;
        token: string;
        from: string;
      } | null;
    },
  ) => {
    void ctx;
    const creds = effectiveCreds(args.creds);
    if (!creds) {
      return { delivered: true as boolean, simulated: true, error: undefined };
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), PROVIDER_REQUEST_TIMEOUT_MS);
    try {
      const res = await fetch(
        `https://graph.facebook.com/v21.0/${creds.phoneNumberId}/messages`,
        {
          signal: controller.signal,
          method: "POST",
          headers: {
            Authorization: `Bearer ${creds.token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            messaging_product: "whatsapp",
            recipient_type: "individual",
            to: args.to.replace(/^\+/, ""),
            type: "text",
            text: { preview_url: false, body: args.body },
          }),
        },
      );
      const data = (await res.json()) as {
        error?: { message?: string; error_user_msg?: string };
      };
      if (!res.ok) {
        throw new Error(
          data.error?.error_user_msg ??
            data.error?.message ??
            `WhatsApp Cloud API HTTP ${res.status}`,
        );
      }
      return { delivered: true as boolean, simulated: false, error: undefined };
    } catch (e) {
      return {
        delivered: false as boolean,
        simulated: false,
        error: e instanceof Error ? e.message : String(e),
      };
    } finally {
      clearTimeout(timeout);
    }
  },
});

/**
 * Dispatch pending messageLog rows for one tenant. Shared by the send
 * action (fresh rows) and the retry sweep (previously interrupted runs).
 * Returns provider outcome counts; rows already dispatched are skipped by
 * getLogForDispatch (it only returns status=pending rows).
 */
async function dispatchPending(
  ctx: ActionCtx,
  logIds: (string | Id<"messageLog">)[],
): Promise<{ delivered: number; failed: number; simulated: boolean; attempted: number }> {
  let delivered = 0;
  let failed = 0;
  let simulated = false;
  let attempted = 0;
  for (const logId of logIds) {
    const claimToken = crypto.randomUUID();
    const claimed = await ctx.runMutation(internal.whatsapp.claimForDispatch, {
      logId: logId as Id<"messageLog">,
      claimToken,
    });
    if (!claimed) continue;
    attempted++;
    let row;
    try {
      row = await ctx.runQuery(internal.whatsapp.getLogForDispatch, {
        logId: logId as Id<"messageLog">,
        claimToken,
      });
    } catch {
      // Missing/invalid/too-large authoritative history must never fall back
      // to a cached amount. Mark the queued item failed without contacting
      // the provider; the audit row retains the non-financial placeholder.
      await ctx.runMutation(internal.whatsapp.markDispatched, {
        logId: logId as Id<"messageLog">,
        claimToken,
        ok: false,
        simulated: false,
        error: "Could not verify the current balance; reminder was not sent",
      });
      failed++;
      continue;
    }
    if (!row) continue; // already dispatched or row vanished
    const canDispatch = await ctx.runQuery(internal.whatsapp.canDispatchClaim, {
      logId: logId as Id<"messageLog">,
      claimToken,
    });
    if (!canDispatch) continue;
    const creds = await ctx.runQuery(internal.whatsapp.resolveWhatsappCreds, {
      tenantId: row.tenantId,
    });
    const stillCanDispatch = await ctx.runQuery(internal.whatsapp.canDispatchClaim, {
      logId: logId as Id<"messageLog">,
      claimToken,
    });
    if (!stillCanDispatch) continue;
    const out = await ctx.runAction(internal.whatsapp.dispatchOutbound, {
      to: row.to,
      body: row.body,
      creds: creds ?? undefined,
    });
    if (out.simulated) simulated = true;
    await ctx.runMutation(internal.whatsapp.markDispatched, {
      logId: logId as Id<"messageLog">,
      claimToken,
      ok: out.delivered,
      simulated: out.simulated,
      error: out.error,
      body: row.body,
    });
    if (out.delivered) delivered++;
    else failed++;
  }
  return { delivered, failed, simulated, attempted };
}

/**
 * Public entry point for sending reminders: renders + logs in a mutation,
 * then dispatches each queued message through the provider and updates the
 * log with the delivery result. Credentials come from the tenant's saved
 * WhatsApp Cloud API settings when configured, otherwise the platform env
 * (or simulated).
 */
export const sendRemindersAction = action({
  args: {
    templateId: v.id("messageTemplates"),
    audience: v.union(
      v.literal("all"),
      v.literal("filtered"),
      v.literal("individual"),
    ),
    clientIds: v.optional(v.array(v.id("clients"))),
  },
  handler: async (
    ctx,
    args,
  ): Promise<{
    queued: number;
    delivered: number;
    failed: number;
    skipped: number;
    overCap: number;
    simulated: boolean;
  }> => {
    const { logIds, skipped, overCap } = await ctx.runMutation(
      api.whatsapp.sendReminders,
      args,
    );

    const { delivered, failed, simulated } = await dispatchPending(ctx, logIds);

    return {
      queued: logIds.length,
      delivered,
      failed,
      skipped,
      overCap,
      simulated,
    };
  },
});

/** Internal: pending log rows older than the grace window (retry sweep). */
export const pendingLogIds = internalQuery({
  args: { olderThan: v.number(), limit: v.number() },
  handler: async (ctx, args): Promise<string[]> => {
    const rows = await ctx.db
      .query("messageLog")
      .withIndex("by_status", (q) => q.eq("status", "pending"))
      .take(args.limit);
    return rows
      .filter((r) => r.createdAt < args.olderThan)
      .map((r) => r._id);
  },
});

/**
 * Retry sweep: finds messageLog rows stuck in "pending" (e.g. a bulk run
 * crashed mid-loop) older than a grace window and re-dispatches them.
 * Cron-driven; safe to run repeatedly (getLogForDispatch skips rows that
 * are no longer pending, and failures are marked, not retried forever).
 */
export const retryPendingSweep = internalAction({
  args: {},
  handler: async (
    ctx,
  ): Promise<{ retried: number; delivered: number; failed: number }> => {
    const GRACE_MS = 60_000; // rows younger than 1min may still be mid-send
    const cutoff = Date.now() - GRACE_MS;
    const stuck: string[] = await ctx.runQuery(internal.whatsapp.pendingLogIds, {
      olderThan: cutoff,
      limit: 50,
    });
    if (stuck.length === 0) return { retried: 0, delivered: 0, failed: 0 };
    const out = await dispatchPending(ctx, stuck);
    return { retried: out.attempted, delivered: out.delivered, failed: out.failed };
  },
});
