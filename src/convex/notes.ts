import { paginationOptsValidator, paginationResultValidator } from "convex/server";
import { v } from "convex/values";
import { mutation, query, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { audit } from "./events";
import { canManageClients, canViewNetwork, requireTenantId } from "./roles";
import { ROLES } from "./schema";

const NOTE_MAX_LENGTH = 4_000;
const NOTE_PAGE_SIZE = 25;
const noteView = v.object({
  _id: v.id("internalNotes"),
  _creationTime: v.number(),
  tenantId: v.id("tenants"),
  clientId: v.optional(v.id("clients")),
  cabinetId: v.optional(v.id("cabinets")),
  body: v.string(),
  createdAt: v.number(),
  createdBy: v.id("users"),
  updatedAt: v.optional(v.number()),
  updatedBy: v.optional(v.id("users")),
  authorName: v.union(v.string(), v.null()),
  editorName: v.union(v.string(), v.null()),
});

function validateBody(body: string): string {
  const value = body.trim();
  if (!value) throw new Error("Note cannot be empty");
  if (value.length > NOTE_MAX_LENGTH) {
    throw new Error(`Note must be ${NOTE_MAX_LENGTH} characters or fewer`);
  }
  return value;
}

function pageSize(requested: number): number {
  return Math.max(1, Math.min(requested, NOTE_PAGE_SIZE));
}

async function authorNames(ctx: QueryCtx, rows: Doc<"internalNotes">[], tenantId: Id<"tenants">) {
  return await Promise.all(rows.map(async (row) => {
    const [author, editor] = await Promise.all([
      ctx.db.get(row.createdBy),
      row.updatedBy ? ctx.db.get(row.updatedBy) : null,
    ]);
    return {
      ...row,
      authorName: author?.tenantId === tenantId ? author.name ?? author.phone ?? null : null,
      editorName: editor?.tenantId === tenantId ? editor.name ?? editor.phone ?? null : null,
    };
  }));
}

export const clientPage = query({
  args: { clientId: v.id("clients"), paginationOpts: paginationOptsValidator },
  returns: paginationResultValidator(noteView),
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (!tenantId || user.role === ROLES.CUSTOMER) return { page: [], isDone: true, continueCursor: "" };
    canManageClients(user);
    const client = await ctx.db.get(args.clientId);
    if (!client || client.tenantId !== tenantId) return { page: [], isDone: true, continueCursor: "" };
    const result = await ctx.db.query("internalNotes")
      .withIndex("by_tenant_client_created", (q) => q.eq("tenantId", tenantId).eq("clientId", client._id))
      .order("desc")
      .paginate({ ...args.paginationOpts, numItems: pageSize(args.paginationOpts.numItems) });
    return { ...result, page: await authorNames(ctx, result.page, tenantId) };
  },
});

export const cabinetPage = query({
  args: { cabinetId: v.id("cabinets"), paginationOpts: paginationOptsValidator },
  returns: paginationResultValidator(noteView),
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (!tenantId || user.role === ROLES.CUSTOMER) return { page: [], isDone: true, continueCursor: "" };
    canViewNetwork(user);
    const cabinet = await ctx.db.get(args.cabinetId);
    if (!cabinet || cabinet.tenantId !== tenantId) return { page: [], isDone: true, continueCursor: "" };
    const result = await ctx.db.query("internalNotes")
      .withIndex("by_tenant_cabinet_created", (q) => q.eq("tenantId", tenantId).eq("cabinetId", cabinet._id))
      .order("desc")
      .paginate({ ...args.paginationOpts, numItems: pageSize(args.paginationOpts.numItems) });
    return { ...result, page: await authorNames(ctx, result.page, tenantId) };
  },
});

export const addClient = mutation({
  args: { clientId: v.id("clients"), body: v.string() },
  returns: v.id("internalNotes"),
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (!tenantId || user.role === ROLES.CUSTOMER) throw new Error("Forbidden");
    canManageClients(user);
    const client = await ctx.db.get(args.clientId);
    if (!client || client.tenantId !== tenantId) throw new Error("Client not found");
    const body = validateBody(args.body);
    const now = Date.now();
    const noteId = await ctx.db.insert("internalNotes", {
      tenantId, clientId: client._id, body, createdAt: now, createdBy: user._id,
    });
    await audit(ctx, {
      tenantId, type: "client.note_added", entity: "clients", entityId: client._id,
      actorId: user._id, clientId: client._id, summary: `Internal note added to client ${client.code}`,
    });
    return noteId;
  },
});

export const addCabinet = mutation({
  args: { cabinetId: v.id("cabinets"), body: v.string() },
  returns: v.id("internalNotes"),
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (!tenantId || user.role === ROLES.CUSTOMER) throw new Error("Forbidden");
    canViewNetwork(user);
    const cabinet = await ctx.db.get(args.cabinetId);
    if (!cabinet || cabinet.tenantId !== tenantId) throw new Error("Cabinet not found");
    const body = validateBody(args.body);
    const now = Date.now();
    const noteId = await ctx.db.insert("internalNotes", {
      tenantId, cabinetId: cabinet._id, body, createdAt: now, createdBy: user._id,
    });
    await audit(ctx, {
      tenantId, type: "cabinet.note_added", entity: "cabinets", entityId: cabinet._id,
      actorId: user._id, summary: `Internal note added to cabinet ${cabinet.code}`,
    });
    return noteId;
  },
});

export const updateClient = mutation({
  args: { clientId: v.id("clients"), noteId: v.id("internalNotes"), body: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (!tenantId || user.role === ROLES.CUSTOMER) throw new Error("Forbidden");
    canManageClients(user);
    const [client, note] = await Promise.all([ctx.db.get(args.clientId), ctx.db.get(args.noteId)]);
    if (!client || client.tenantId !== tenantId || !note || note.tenantId !== tenantId || note.clientId !== client._id) {
      throw new Error("Note not found");
    }
    await ctx.db.patch(note._id, { body: validateBody(args.body), updatedAt: Date.now(), updatedBy: user._id });
    await audit(ctx, {
      tenantId, type: "client.note_updated", entity: "clients", entityId: client._id,
      actorId: user._id, clientId: client._id, summary: `Internal note updated on client ${client.code}`,
    });
    return null;
  },
});

export const updateCabinet = mutation({
  args: { cabinetId: v.id("cabinets"), noteId: v.id("internalNotes"), body: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (!tenantId || user.role === ROLES.CUSTOMER) throw new Error("Forbidden");
    canViewNetwork(user);
    const [cabinet, note] = await Promise.all([ctx.db.get(args.cabinetId), ctx.db.get(args.noteId)]);
    if (!cabinet || cabinet.tenantId !== tenantId || !note || note.tenantId !== tenantId || note.cabinetId !== cabinet._id) {
      throw new Error("Note not found");
    }
    await ctx.db.patch(note._id, { body: validateBody(args.body), updatedAt: Date.now(), updatedBy: user._id });
    await audit(ctx, {
      tenantId, type: "cabinet.note_updated", entity: "cabinets", entityId: cabinet._id,
      actorId: user._id, summary: `Internal note updated on cabinet ${cabinet.code}`,
    });
    return null;
  },
});

export const deleteClient = mutation({
  args: { clientId: v.id("clients"), noteId: v.id("internalNotes") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (!tenantId || user.role === ROLES.CUSTOMER) throw new Error("Forbidden");
    canManageClients(user);
    const [client, note] = await Promise.all([ctx.db.get(args.clientId), ctx.db.get(args.noteId)]);
    if (!client || client.tenantId !== tenantId || !note || note.tenantId !== tenantId || note.clientId !== client._id) {
      throw new Error("Note not found");
    }
    await ctx.db.delete(note._id);
    await audit(ctx, {
      tenantId, type: "client.note_deleted", entity: "clients", entityId: client._id,
      actorId: user._id, clientId: client._id, summary: `Internal note deleted from client ${client.code}`,
    });
    return null;
  },
});

export const deleteCabinet = mutation({
  args: { cabinetId: v.id("cabinets"), noteId: v.id("internalNotes") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (!tenantId || user.role === ROLES.CUSTOMER) throw new Error("Forbidden");
    canViewNetwork(user);
    const [cabinet, note] = await Promise.all([ctx.db.get(args.cabinetId), ctx.db.get(args.noteId)]);
    if (!cabinet || cabinet.tenantId !== tenantId || !note || note.tenantId !== tenantId || note.cabinetId !== cabinet._id) {
      throw new Error("Note not found");
    }
    await ctx.db.delete(note._id);
    await audit(ctx, {
      tenantId, type: "cabinet.note_deleted", entity: "cabinets", entityId: cabinet._id,
      actorId: user._id, summary: `Internal note deleted from cabinet ${cabinet.code}`,
    });
    return null;
  },
});
