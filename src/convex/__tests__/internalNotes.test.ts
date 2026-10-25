// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "../_generated/api";
import schema from "../schema";
import { modules } from "../test.setup";

async function fixture() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const tenantId = await ctx.db.insert("tenants", { name: "Notes Tenant", createdAt: 1 });
    const foreignTenantId = await ctx.db.insert("tenants", { name: "Other Tenant", createdAt: 2 });
    const officeId = await ctx.db.insert("users", { role: "office_operator", tenantId, name: "Office" });
    const fieldId = await ctx.db.insert("users", { role: "field_operator", tenantId, name: "Field" });
    const collectorId = await ctx.db.insert("users", { role: "collector", tenantId });
    const customerId = await ctx.db.insert("users", { role: "customer", tenantId });
    const foreignAdminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId: foreignTenantId });
    const clientId = await ctx.db.insert("clients", {
      tenantId, name: "Notes Client", address: "Site", code: "CL-NOTES",
      status: "active", balanceDue: 0, createdAt: 1,
    });
    const foreignClientId = await ctx.db.insert("clients", {
      tenantId: foreignTenantId, name: "Foreign Client", address: "Other", code: "CL-OTHER",
      status: "active", balanceDue: 0, createdAt: 2,
    });
    const cabinetId = await ctx.db.insert("cabinets", {
      tenantId, kind: "electricity", name: "Notes Cabinet", code: "CAB-NOTES",
      location: "Site", status: "operational",
    });
    const foreignCabinetId = await ctx.db.insert("cabinets", {
      tenantId: foreignTenantId, kind: "electricity", name: "Foreign Cabinet", code: "CAB-OTHER",
      location: "Other", status: "operational",
    });
    return { tenantId, officeId, fieldId, collectorId, customerId, foreignAdminId, clientId, foreignClientId, cabinetId, foreignCabinetId };
  });
  return { t, ...ids };
}

describe("internal client and cabinet notes", () => {
  it("adds and edits notes with actor history while keeping note text out of audit summaries", async () => {
    const { t, officeId, clientId, cabinetId } = await fixture();
    const office = t.withIdentity({ subject: officeId });
    const noteId = await office.mutation(api.notes.addClient, { clientId, body: "  Meter access instructions  " });
    await office.mutation(api.notes.updateClient, { clientId, noteId, body: "Updated access instructions" });
    const page = await office.query(api.notes.clientPage, {
      clientId, paginationOpts: { numItems: 100, cursor: null },
    });
    expect(page.page).toMatchObject([{ _id: noteId, body: "Updated access instructions", authorName: "Office", editorName: "Office" }]);
    await office.mutation(api.notes.addCabinet, { cabinetId, body: "Breaker 4 requires inspection" });
    const cabinetNotePage = await office.query(api.notes.cabinetPage, {
      cabinetId, paginationOpts: { numItems: 25, cursor: null },
    });
    const cabinetNoteId = cabinetNotePage.page[0]._id;
    await office.mutation(api.notes.deleteCabinet, { cabinetId, noteId: cabinetNoteId });
    const clientNotePage = await office.query(api.notes.clientPage, {
      clientId, paginationOpts: { numItems: 25, cursor: null },
    });
    await office.mutation(api.notes.deleteClient, { clientId, noteId: clientNotePage.page[0]._id });
    const events = await t.run((ctx) => ctx.db.query("events").collect());
    expect(events.map((event) => event.type)).toEqual([
      "client.note_added", "client.note_updated", "cabinet.note_added",
      "cabinet.note_deleted", "client.note_deleted",
    ]);
    expect(events.every((event) => !event.summary?.includes("instructions"))).toBe(true);
  });

  it("denies unauthenticated, customer, collector, and wrong-tenant note access", async () => {
    const { t, clientId, foreignClientId, cabinetId, foreignCabinetId, collectorId, customerId, foreignAdminId } = await fixture();
    await expect(t.query(api.notes.clientPage, { clientId, paginationOpts: { numItems: 25, cursor: null } })).rejects.toThrow();
    for (const id of [collectorId, customerId]) {
      const asUser = t.withIdentity({ subject: id });
      await expect(asUser.mutation(api.notes.addClient, { clientId, body: "Denied" })).rejects.toThrow(/Forbidden/);
      await expect(asUser.mutation(api.notes.addCabinet, { cabinetId, body: "Denied" })).rejects.toThrow(/Forbidden/);
    }
    const foreign = t.withIdentity({ subject: foreignAdminId });
    await expect(foreign.mutation(api.notes.addClient, { clientId, body: "Cross tenant" })).rejects.toThrow(/not found/i);
    await expect(foreign.mutation(api.notes.addCabinet, { cabinetId, body: "Cross tenant" })).rejects.toThrow(/not found/i);
    expect((await foreign.query(api.notes.clientPage, { clientId, paginationOpts: { numItems: 25, cursor: null } })).page).toEqual([]);
    expect((await foreign.query(api.notes.clientPage, { clientId: foreignClientId, paginationOpts: { numItems: 25, cursor: null } })).page).toEqual([]);
    expect((await foreign.query(api.notes.cabinetPage, { cabinetId: foreignCabinetId, paginationOpts: { numItems: 25, cursor: null } })).page).toEqual([]);
  });

  it("allows field operators to manage cabinet notes, but not client notes", async () => {
    const { t, fieldId, clientId, cabinetId } = await fixture();
    const field = t.withIdentity({ subject: fieldId });
    await expect(field.mutation(api.notes.addClient, { clientId, body: "Private client note" })).rejects.toThrow(/Forbidden/);
    const noteId = await field.mutation(api.notes.addCabinet, { cabinetId, body: "Field observation" });
    await field.mutation(api.notes.updateCabinet, { cabinetId, noteId, body: "Revised field observation" });
    await expect(field.query(api.notes.cabinetPage, { cabinetId, paginationOpts: { numItems: 25, cursor: null } }))
      .resolves.toMatchObject({ page: [{ _id: noteId, body: "Revised field observation" }] });
    await field.mutation(api.notes.deleteCabinet, { cabinetId, noteId });
    await expect(field.query(api.notes.cabinetPage, { cabinetId, paginationOpts: { numItems: 25, cursor: null } }))
      .resolves.toMatchObject({ page: [] });
  });

  it("rejects blank and oversized notes and prevents using a note under another parent", async () => {
    const { t, officeId, clientId, foreignClientId, cabinetId } = await fixture();
    const office = t.withIdentity({ subject: officeId });
    await expect(office.mutation(api.notes.addClient, { clientId, body: "  " })).rejects.toThrow(/empty/);
    await expect(office.mutation(api.notes.addClient, { clientId, body: "x".repeat(4_001) })).rejects.toThrow(/4000/);
    const noteId = await office.mutation(api.notes.addClient, { clientId, body: "Correct parent" });
    await expect(office.mutation(api.notes.updateClient, { clientId: foreignClientId, noteId, body: "Wrong parent" })).rejects.toThrow(/not found/i);
    const clientPage = await office.query(api.notes.clientPage, { clientId, paginationOpts: { numItems: 25, cursor: null } });
    expect(clientPage.page).toHaveLength(1);
    await expect(office.mutation(api.notes.updateCabinet, { cabinetId, noteId, body: "Wrong kind" })).rejects.toThrow(/not found/i);
  });

  it("prevents deleting notes from another parent and denies unauthorized deletion", async () => {
    const { t, officeId, collectorId, clientId, foreignClientId, cabinetId } = await fixture();
    const office = t.withIdentity({ subject: officeId });
    const noteId = await office.mutation(api.notes.addClient, { clientId, body: "Retained" });
    await expect(office.mutation(api.notes.deleteClient, { clientId: foreignClientId, noteId })).rejects.toThrow(/not found/i);
    await expect(t.withIdentity({ subject: collectorId }).mutation(api.notes.deleteClient, { clientId, noteId })).rejects.toThrow(/Forbidden/);
    await expect(office.mutation(api.notes.deleteCabinet, { cabinetId, noteId })).rejects.toThrow(/not found/i);
    await expect(office.query(api.notes.clientPage, { clientId, paginationOpts: { numItems: 25, cursor: null } }))
      .resolves.toMatchObject({ page: [{ _id: noteId, body: "Retained" }] });
  });
});
