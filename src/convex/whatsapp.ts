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
  placeholdersIn,
  reminderBalanceFields,
} from "../lib/messages";
import type { Doc, Id } from "./_generated/dataModel";
import { getAuthoritativeClientBalanceBreakdown } from "./clientBalance";
import { countTenantClientStatuses } from "./overviewAggregates";
import { overviewRollupsReady } from "./overviewRollups";

const DISPATCH_LEASE_MS = 120_000;
const PROVIDER_REQUEST_TIMEOUT_MS = 30_000;
const MAX_MESSAGE_TEMPLATES = 500;
const REMINDER_AUDIENCE_PREVIEW_LIMIT = 201;
const REMINDER_BATCH_SIZE = 10;

function reminderFilterKind(search: string): "code" | "phone" | "text" {
  const normalized = search.trim();
  if (/^CL-[A-Z0-9-]*$/i.test(normalized)) return "code";
  if (/^\d{3,6}$/.test(normalized)) return "code";
  if (/^[+]?\d[\d ().-]{6,20}$/.test(normalized)) {
    return "phone";
  }
  return "text";
}

function normalizedPhonePrefix(search: string): string {
  const phoneChars = search.replace(/[ ().-]/g, "");
  return phoneChars.startsWith("+")
    ? phoneChars
    : phoneChars.startsWith("961")
      ? `+${phoneChars}`
      : `+961${phoneChars.replace(/^0+/, "")}`;
}

type ReminderAudienceFilter = {
  search?: string;
  status?: "active" | "suspended" | "archived";
};

async function filteredReminderClients(
  ctx: QueryCtx | MutationCtx,
  tenantId: Id<"tenants">,
  filter: ReminderAudienceFilter,
): Promise<Doc<"clients">[]> {
  const search = filter.search?.trim();
  // Reminder sends only include active clients. A conflicting table status
  // filter must produce an empty audience instead of silently widening it.
  if (filter.status && filter.status !== "active") return [];
  if (!search) {
    return await ctx.db
      .query("clients")
      .withIndex("by_tenant_status", (q) =>
        q.eq("tenantId", tenantId).eq("status", "active"),
      )
      .take(REMINDER_AUDIENCE_PREVIEW_LIMIT);
  }

  const status = "active" as const;
  const codePrefix = search.toUpperCase();
  if (/^CL-[A-Z0-9-]*$/.test(codePrefix)) {
    return await ctx.db
      .query("clients")
      .withIndex("by_tenant_status_code", (q) =>
        q
          .eq("tenantId", tenantId)
          .eq("status", status)
          .gte("code", codePrefix)
          .lt("code", `${codePrefix}${String.fromCharCode(0xffff)}`),
      )
      .take(REMINDER_AUDIENCE_PREVIEW_LIMIT);
  }

  if (/^\d{3,6}$/.test(search)) {
    return await ctx.db
      .query("clients")
      .withSearchIndex("search_code", (q) =>
        q.search("code", search).eq("tenantId", tenantId).eq("status", status),
      )
      .take(REMINDER_AUDIENCE_PREVIEW_LIMIT);
  }

  const phoneChars = search.replace(/[ ().-]/g, "");
  if (/^[+]?\d{2,15}$/.test(phoneChars)) {
    const phonePrefix = phoneChars.startsWith("+")
      ? phoneChars
      : phoneChars.startsWith("961")
        ? `+${phoneChars}`
        : `+961${phoneChars.replace(/^0+/, "")}`;
    return await ctx.db
      .query("clients")
      .withIndex("by_tenant_status_phone", (q) =>
        q
          .eq("tenantId", tenantId)
          .eq("status", status)
          .gte("phone", phonePrefix)
          .lt("phone", `${phonePrefix}${String.fromCharCode(0xffff)}`),
      )
      .take(REMINDER_AUDIENCE_PREVIEW_LIMIT);
  }

  const [nameMatches, familyMatches] = await Promise.all([
    ctx.db
      .query("clients")
      .withSearchIndex("search_name", (q) =>
        q.search("name", search).eq("tenantId", tenantId).eq("status", status),
      )
      .take(REMINDER_AUDIENCE_PREVIEW_LIMIT),
    ctx.db
      .query("clients")
      .withSearchIndex("search_family", (q) =>
        q.search("family", search).eq("tenantId", tenantId).eq("status", status),
      )
      .take(REMINDER_AUDIENCE_PREVIEW_LIMIT),
  ]);
  return [...new Map([...nameMatches, ...familyMatches].map((client) => [client._id, client])).values()]
    .slice(0, REMINDER_AUDIENCE_PREVIEW_LIMIT);
}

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

/** Counts reminder audiences independently of the Clients grid's loaded pages. */
export const reminderAudiencePreview = query({
  args: {
    audience: v.union(v.literal("all"), v.literal("filtered")),
    search: v.optional(v.string()),
    status: v.optional(v.union(v.literal("active"), v.literal("suspended"), v.literal("archived"))),
  },
  returns: v.object({
    count: v.number(),
    exact: v.boolean(),
    messageable: v.optional(v.number()),
  }),
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx);
    canManageClients(user);
    if (!tenantId) return { count: 0, exact: true, messageable: 0 };

    if (args.audience === "all") {
      let count: number;
      let exact = true;
      if (await overviewRollupsReady(ctx)) {
        [count] = await countTenantClientStatuses(ctx, tenantId);
      } else {
        const rows = await ctx.db
          .query("clients")
          .withIndex("by_tenant_status", (q) =>
            q.eq("tenantId", tenantId).eq("status", "active"),
          )
          .take(1_001);
        count = rows.length;
        exact = rows.length <= 1_000;
      }
      return { count, exact };
    }

    const rows = await filteredReminderClients(ctx, tenantId, args);
    const exact = rows.length < REMINDER_AUDIENCE_PREVIEW_LIMIT;
    return {
      count: rows.length,
      exact,
    };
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

/** Validate and enqueue a durable audience run; page processing is scheduled. */
export const startReminderRun = mutation({
  args: {
    templateId: v.id("messageTemplates"),
    audience: v.union(
      v.literal("all"),
      v.literal("filtered"),
      v.literal("individual"),
    ),
    /** Individual mode accepts exactly one client. Bulk audiences are server-resolved. */
    clientIds: v.optional(v.array(v.id("clients"))),
    /** Server-resolved directory filters; never trust the currently loaded UI page. */
    filteredSearch: v.optional(v.string()),
    filteredStatus: v.optional(v.union(v.literal("active"), v.literal("suspended"), v.literal("archived"))),
    resolveFiltered: v.optional(v.boolean()),
  },
  returns: v.id("reminderRuns"),
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    canManageClients(user);
    const { tenantId } = await requireTenantId(ctx);
    if (!tenantId) throw new Error("No tenant assigned to this account");

    const tpl = await ctx.db.get(args.templateId);
    if (!tpl || tpl.tenantId !== tenantId) throw new Error("Template not found");

    const clientIds = args.clientIds ?? [];
    if (args.audience === "individual" && clientIds.length !== 1) {
      throw new Error("Pick exactly one client");
    }
    if (args.audience !== "individual" && clientIds.length > 0) {
      throw new Error("Bulk audiences must be resolved by the server");
    }

    let clientId: Id<"clients"> | undefined;
    let stream: "primary" | "family" | "complete" = "primary";
    let filterKind: "code" | "phone" | "text" | undefined;
    const search = args.filteredSearch?.trim() || undefined;
    if (args.audience === "individual") {
      const c = await ctx.db.get(clientIds[0]!);
      if (!c || c.tenantId !== tenantId) {
        throw new Error("Selected client is unavailable in this workspace");
      }
      clientId = c._id;
      stream = "complete";
    } else if (args.audience === "filtered") {
      if (args.filteredStatus && args.filteredStatus !== "active") stream = "complete";
      else if (search) filterKind = reminderFilterKind(search);
    }

    const now = Date.now();
    const runId = await ctx.db.insert("reminderRuns", {
      tenantId,
      startedBy: user._id,
      templateId: tpl._id,
      audience: args.audience,
      clientId,
      search,
      statusFilter: args.audience === "filtered" ? args.filteredStatus : "active",
      filterKind,
      stream,
      cursor: null,
      familyCursor: null,
      status: stream === "complete" && args.audience !== "individual" ? "completed" : "queued",
      scanned: 0,
      queued: 0,
      skipped: 0,
      delivered: 0,
      failed: 0,
      createdAt: now,
      updatedAt: now,
    });
    if (stream !== "complete" || args.audience === "individual") {
      await ctx.scheduler.runAfter(0, internal.whatsapp.processReminderRun, { runId });
    }
    return runId;
  },
});

/** Progress is only visible to authorized client managers in the owning tenant. */
export const reminderRunStatus = query({
  args: { runId: v.id("reminderRuns") },
  returns: v.object({
    status: v.union(v.literal("queued"), v.literal("processing"), v.literal("completed"), v.literal("failed")),
    scanned: v.number(),
    queued: v.number(),
    skipped: v.number(),
    delivered: v.number(),
    failed: v.number(),
    error: v.optional(v.string()),
  }),
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx);
    canManageClients(user);
    const run = await ctx.db.get(args.runId);
    if (!run || !tenantId || run.tenantId !== tenantId) throw new Error("Reminder run not found");
    return {
      status: run.status,
      scanned: run.scanned,
      queued: run.queued,
      skipped: run.skipped,
      delivered: run.delivered,
      failed: run.failed,
      error: run.error,
    };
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
  logIds: Id<"messageLog">[],
): Promise<{ delivered: number; failed: number; simulated: boolean; attempted: number }> {
  let delivered = 0;
  let failed = 0;
  let simulated = false;
  let attempted = 0;
  for (const logId of logIds) {
    const claimToken = crypto.randomUUID();
    const claimed = await ctx.runMutation(internal.whatsapp.claimForDispatch, {
      logId,
      claimToken,
    });
    if (!claimed) continue;
    attempted++;
    let row;
    try {
      row = await ctx.runQuery(internal.whatsapp.getLogForDispatch, {
        logId,
        claimToken,
      });
    } catch {
      // Missing/invalid/too-large authoritative history must never fall back
      // to a cached amount. Mark the queued item failed without contacting
      // the provider; the audit row retains the non-financial placeholder.
      await ctx.runMutation(internal.whatsapp.markDispatched, {
        logId,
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
      logId,
      claimToken,
    });
    if (!canDispatch) continue;
    const creds = await ctx.runQuery(internal.whatsapp.resolveWhatsappCreds, {
      tenantId: row.tenantId,
    });
    const stillCanDispatch = await ctx.runQuery(internal.whatsapp.canDispatchClaim, {
      logId,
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
      logId,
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

/** Read one bounded page and atomically persist its log rows/cursor. */
export const prepareReminderBatch = internalMutation({
  args: { runId: v.id("reminderRuns") },
  returns: v.union(v.null(), v.object({ sequence: v.number(), logIds: v.array(v.id("messageLog")) })),
  handler: async (ctx, { runId }) => {
    const run = await ctx.db.get(runId);
    if (!run || run.status === "completed" || run.status === "failed") return null;
    const tenant = await ctx.db.get(run.tenantId);
    if (!tenant || tenant.archived || tenant.deletionStartedAt !== undefined) {
      const activeSequence = run.batchSequence;
      let newlyFailed = 0;
      let deliveredInBatch = 0;
      let failedInBatch = 0;
      if (activeSequence !== undefined && activeSequence > (run.finishedBatchSequence ?? 0)) {
        const pending = await ctx.db.query("messageLog")
          .withIndex("by_reminder_run_batch", (q) =>
            q.eq("reminderRunId", runId).eq("runBatchSequence", activeSequence),
          )
          .take(REMINDER_BATCH_SIZE);
        for (const row of pending) {
          if (row.status === "pending") {
            await ctx.db.patch(row._id, {
              status: "failed",
              error: "Workspace is no longer available; reminder was not sent",
              templateBody: undefined,
            });
            newlyFailed++;
          }
        }
        deliveredInBatch = pending.filter((row) => row.status === "sent").length;
        failedInBatch = pending.filter((row) => row.status === "failed").length + newlyFailed;
      }
      await ctx.db.patch(runId, {
        status: "failed",
        delivered: run.delivered + deliveredInBatch,
        failed: run.failed + failedInBatch,
        error: "Workspace is no longer available; reminder run stopped",
        updatedAt: Date.now(),
      });
      return null;
    }

    const previousSequence = run.batchSequence ?? 0;
    const finishedSequence = run.finishedBatchSequence ?? 0;
    if (previousSequence > finishedSequence) {
      const pendingBatch = await ctx.db
        .query("messageLog")
        .withIndex("by_reminder_run_batch", (q) =>
          q.eq("reminderRunId", runId).eq("runBatchSequence", previousSequence),
        )
        .take(REMINDER_BATCH_SIZE);
      return { sequence: previousSequence, logIds: pendingBatch.map((row) => row._id) };
    }
    if (run.stream === "complete" && run.audience !== "individual") {
      await ctx.db.patch(runId, { status: "completed", updatedAt: Date.now() });
      return null;
    }

    let clients: Doc<"clients">[] = [];
    let continueCursor: string | null = null;
    let isDone = false;
    if (run.audience === "individual") {
      const client = run.clientId ? await ctx.db.get(run.clientId) : null;
      clients = client?.tenantId === run.tenantId ? [client] : [];
      isDone = true;
    } else if (run.stream === "family") {
      if (!run.search) {
        isDone = true;
      } else {
        const page = await ctx.db.query("clients")
          .withSearchIndex("search_family", (q) =>
            q.search("family", run.search!).eq("tenantId", run.tenantId).eq("status", "active"),
          )
          .paginate({ numItems: REMINDER_BATCH_SIZE, cursor: run.familyCursor ?? null });
        clients = page.page;
        continueCursor = page.continueCursor;
        isDone = page.isDone;
      }
    } else if (!run.search || !run.filterKind) {
      const page = await ctx.db.query("clients")
        .withIndex("by_tenant_status", (q) => q.eq("tenantId", run.tenantId).eq("status", "active"))
        .paginate({ numItems: REMINDER_BATCH_SIZE, cursor: run.cursor ?? null });
      clients = page.page;
      continueCursor = page.continueCursor;
      isDone = page.isDone;
    } else if (run.filterKind === "code" && /^CL-/i.test(run.search)) {
      const prefix = run.search.toUpperCase();
      const page = await ctx.db.query("clients")
        .withIndex("by_tenant_status_code", (q) => q
          .eq("tenantId", run.tenantId).eq("status", "active")
          .gte("code", prefix).lt("code", `${prefix}${String.fromCharCode(0xffff)}`))
        .paginate({ numItems: REMINDER_BATCH_SIZE, cursor: run.cursor ?? null });
      clients = page.page;
      continueCursor = page.continueCursor;
      isDone = page.isDone;
    } else if (run.filterKind === "code") {
      const page = await ctx.db.query("clients")
        .withSearchIndex("search_code", (q) =>
          q.search("code", run.search!).eq("tenantId", run.tenantId).eq("status", "active"),
        )
        .paginate({ numItems: REMINDER_BATCH_SIZE, cursor: run.cursor ?? null });
      clients = page.page;
      continueCursor = page.continueCursor;
      isDone = page.isDone;
    } else if (run.filterKind === "phone") {
      const prefix = normalizedPhonePrefix(run.search);
      const page = await ctx.db.query("clients")
        .withIndex("by_tenant_status_phone", (q) => q
          .eq("tenantId", run.tenantId).eq("status", "active")
          .gte("phone", prefix).lt("phone", `${prefix}${String.fromCharCode(0xffff)}`))
        .paginate({ numItems: REMINDER_BATCH_SIZE, cursor: run.cursor ?? null });
      clients = page.page;
      continueCursor = page.continueCursor;
      isDone = page.isDone;
    } else {
      const page = await ctx.db.query("clients")
        .withSearchIndex("search_name", (q) =>
          q.search("name", run.search!).eq("tenantId", run.tenantId).eq("status", "active"),
        )
        .paginate({ numItems: REMINDER_BATCH_SIZE, cursor: run.cursor ?? null });
      clients = page.page;
      continueCursor = page.continueCursor;
      isDone = page.isDone;
    }

    const sequence = previousSequence + 1;
    const template = await ctx.db.get(run.templateId);
    if (!template || template.tenantId !== run.tenantId) {
      await ctx.db.patch(runId, { status: "failed", error: "Reminder template is unavailable", updatedAt: Date.now() });
      return null;
    }
    const settings = await ctx.db.query("settings")
      .withIndex("by_tenant", (q) => q.eq("tenantId", run.tenantId))
      .unique();
    const currency = settings?.currency ?? "USD";
    let queued = 0;
    let skipped = 0;
    for (const client of clients) {
      if (client.tenantId !== run.tenantId || client.status !== "active") continue;
      const duplicate = await ctx.db.query("messageLog")
        .withIndex("by_reminder_run_client", (q) => q.eq("reminderRunId", runId).eq("clientId", client._id))
        .first();
      if (duplicate) continue;
      const hasPhone = !!client.phone && client.phone.trim().length >= 6;
      await ctx.db.insert("messageLog", {
        tenantId: run.tenantId,
        clientId: client._id,
        reminderRunId: runId,
        runBatchSequence: sequence,
        to: client.phone ?? "",
        body: hasPhone
          ? "Reminder queued"
          : renderTemplate(template.body, {
              name: client.name,
              family: client.family,
              code: client.code,
              balance: "—",
              currency,
            }),
        templateBody: hasPhone ? template.body : undefined,
        templateName: template.name,
        status: hasPhone ? "pending" : "skipped",
        provider: "none",
        error: hasPhone ? undefined : "No valid phone number on file",
        sentBy: run.startedBy,
        createdAt: Date.now(),
      });
      if (hasPhone) queued++;
      else skipped++;
    }

    let stream = run.stream;
    let cursor = continueCursor;
    let familyCursor = run.familyCursor;
    if (run.audience === "individual" || isDone) {
      if (run.audience === "filtered" && run.filterKind === "text" && run.stream === "primary") {
        stream = "family";
        cursor = null;
        familyCursor = null;
      } else {
        stream = "complete";
      }
    }
    if (stream === "family" && run.stream === "family") familyCursor = continueCursor;
    const runPatch: {
      stream: typeof stream;
      cursor: string | null;
      familyCursor: string | null;
      status: "processing";
      scanned: number;
      queued: number;
      skipped: number;
      batchSequence: number;
      updatedAt: number;
    } = {
      stream,
      cursor,
      familyCursor: familyCursor ?? null,
      status: "processing",
      scanned: run.scanned + clients.length,
      queued: run.queued + queued,
      skipped: run.skipped + skipped,
      batchSequence: sequence,
      updatedAt: Date.now(),
    };
    await ctx.db.patch(runId, runPatch);
    return {
      sequence,
      logIds: await ctx.db.query("messageLog")
        .withIndex("by_reminder_run_batch", (q) => q.eq("reminderRunId", runId).eq("runBatchSequence", sequence))
        .take(REMINDER_BATCH_SIZE)
        .then((rows) => rows.map((row) => row._id)),
    };
  },
});

export const finishReminderBatch = internalMutation({
  args: { runId: v.id("reminderRuns"), sequence: v.number() },
  returns: v.null(),
  handler: async (ctx, { runId, sequence }) => {
    const run = await ctx.db.get(runId);
    if (!run || (run.finishedBatchSequence ?? 0) >= sequence) return null;
    const rows = await ctx.db.query("messageLog")
      .withIndex("by_reminder_run_batch", (q) => q.eq("reminderRunId", runId).eq("runBatchSequence", sequence))
      .take(REMINDER_BATCH_SIZE);
    const tenant = await ctx.db.get(run.tenantId);
    if (!tenant || tenant.archived || tenant.deletionStartedAt !== undefined) {
      let newlyFailed = 0;
      for (const row of rows) {
        if (row.status === "pending") {
          await ctx.db.patch(row._id, {
            status: "failed",
            error: "Workspace is no longer available; reminder was not sent",
            templateBody: undefined,
          });
          newlyFailed++;
        }
      }
      await ctx.db.patch(runId, {
        finishedBatchSequence: sequence,
        failed: run.failed + rows.filter((row) => row.status === "failed").length + newlyFailed,
        status: "failed",
        error: "Workspace is no longer available; reminder run stopped",
        updatedAt: Date.now(),
      });
      return null;
    }
    if (rows.some((row) => row.status === "pending")) {
      await ctx.scheduler.runAfter(DISPATCH_LEASE_MS + 1_000, internal.whatsapp.processReminderRun, { runId });
      return null;
    }
    const delivered = rows.filter((row) => row.status === "sent").length;
    const failed = rows.filter((row) => row.status === "failed").length;
    const isComplete = run.stream === "complete";
    await ctx.db.patch(runId, {
      finishedBatchSequence: sequence,
      delivered: run.delivered + delivered,
      failed: run.failed + failed,
      status: isComplete ? "completed" : "queued",
      updatedAt: Date.now(),
    });
    if (!isComplete) {
      await ctx.scheduler.runAfter(0, internal.whatsapp.processReminderRun, { runId });
    }
    return null;
  },
});

export const processReminderRun = internalAction({
  args: { runId: v.id("reminderRuns") },
  returns: v.null(),
  handler: async (ctx, { runId }) => {
    const batch = await ctx.runMutation(internal.whatsapp.prepareReminderBatch, { runId });
    if (!batch) return null;
    await dispatchPending(ctx, batch.logIds);
    await ctx.runMutation(internal.whatsapp.finishReminderBatch, { runId, sequence: batch.sequence });
    return null;
  },
});

/** Public action starts a durable run; provider sends happen in bounded scheduled batches. */
export const sendRemindersAction = action({
  args: {
    templateId: v.id("messageTemplates"),
    audience: v.union(
      v.literal("all"),
      v.literal("filtered"),
      v.literal("individual"),
    ),
    clientIds: v.optional(v.array(v.id("clients"))),
    filteredSearch: v.optional(v.string()),
    filteredStatus: v.optional(v.union(v.literal("active"), v.literal("suspended"), v.literal("archived"))),
    resolveFiltered: v.optional(v.boolean()),
  },
  returns: v.id("reminderRuns"),
  handler: async (ctx, args): Promise<Id<"reminderRuns">> => {
    return await ctx.runMutation(api.whatsapp.startReminderRun, args);
  },
});

/** Internal: pending log rows older than the grace window (retry sweep). */
export const pendingLogIds = internalQuery({
  args: { olderThan: v.number(), limit: v.number() },
  returns: v.array(v.id("messageLog")),
  handler: async (ctx, args): Promise<Id<"messageLog">[]> => {
    const rows = await ctx.db
      .query("messageLog")
      .withIndex("by_status_createdAt", (q) =>
        q.eq("status", "pending").lt("createdAt", args.olderThan),
      )
      .take(args.limit);
    return rows.map((r) => r._id);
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
  returns: v.object({
    retried: v.number(),
    delivered: v.number(),
    failed: v.number(),
  }),
  handler: async (
    ctx,
  ): Promise<{ retried: number; delivered: number; failed: number }> => {
    const GRACE_MS = 60_000; // rows younger than 1min may still be mid-send
    const cutoff = Date.now() - GRACE_MS;
    const stuck = await ctx.runQuery(internal.whatsapp.pendingLogIds, {
      olderThan: cutoff,
      limit: 50,
    });
    if (stuck.length === 0) return { retried: 0, delivered: 0, failed: 0 };
    const out = await dispatchPending(ctx, stuck);
    return { retried: out.attempted, delivered: out.delivered, failed: out.failed };
  },
});
