// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "../_generated/api";
import schema from "../schema";
import { modules } from "../test.setup";

async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const tenantA = await ctx.db.insert("tenants", {
      name: "Tenant A",
      createdAt: 1,
    });
    const tenantB = await ctx.db.insert("tenants", {
      name: "Tenant B",
      createdAt: 2,
    });
    const adminA = await ctx.db.insert("users", {
      role: "tenant_admin",
      tenantId: tenantA,
    });
    const officeA = await ctx.db.insert("users", {
      role: "office_operator",
      tenantId: tenantA,
    });
    const fieldA = await ctx.db.insert("users", {
      role: "field_operator",
      tenantId: tenantA,
    });
    const adminB = await ctx.db.insert("users", {
      role: "tenant_admin",
      tenantId: tenantB,
    });
    const categoryA = await ctx.db.insert("expenseCategories", {
      tenantId: tenantA,
      name: "Local",
      icon: "Tag",
      color: "slate",
      isTemplate: false,
      status: "active",
    });
    const categoryB = await ctx.db.insert("expenseCategories", {
      tenantId: tenantB,
      name: "Foreign",
      icon: "Tag",
      color: "slate",
      isTemplate: false,
      status: "active",
    });
    const localExpense = await ctx.db.insert("expenses", {
      tenantId: tenantA,
      categoryId: categoryA,
      amount: 1_250,
      currency: "USD",
      date: "2026-10-10",
      recordedBy: officeA,
      createdAt: 1,
    });
    const foreignExpense = await ctx.db.insert("expenses", {
      tenantId: tenantB,
      categoryId: categoryB,
      amount: 9_999,
      currency: "LBP",
      date: "2026-10-11",
      recordedBy: adminB,
      createdAt: 2,
    });
    return {
      tenantA,
      tenantB,
      adminA,
      adminB,
      officeA,
      fieldA,
      categoryA,
      categoryB,
      localExpense,
      foreignExpense,
    };
  });
  return { t, ...ids };
}

const paginationOpts = { numItems: 25, cursor: null };

describe("expense authorization through public Convex endpoints", () => {
  it("rejects unauthenticated and read-only roles before returning expense data", async () => {
    const { t, fieldA } = await setup();
    const anonymous = t;
    const fieldOperator = t.withIdentity({ subject: fieldA });

    await expect(
      anonymous.query(api.expenses.listPage, { paginationOpts }),
    ).rejects.toThrow(/Not authenticated/);
    await expect(
      anonymous.mutation(api.expenses.generateUploadUrl, {}),
    ).rejects.toThrow(/Not authenticated/);
    await expect(
      fieldOperator.query(api.expenses.listPage, { paginationOpts }),
    ).rejects.toThrow(/Forbidden/);
    await expect(
      fieldOperator.mutation(api.expenses.generateUploadUrl, {}),
    ).rejects.toThrow(/Forbidden/);
  });

  it("returns only the caller tenant's expense rows to authorized users", async () => {
    const { t, adminA, officeA, localExpense } = await setup();

    for (const userId of [adminA, officeA]) {
      await expect(
        t
          .withIdentity({ subject: userId })
          .query(api.expenses.listPage, { paginationOpts }),
      ).resolves.toMatchObject({
        page: [
          expect.objectContaining({
            _id: localExpense,
            amount: 1_250,
            currency: "USD",
          }),
        ],
        isDone: true,
      });
    }
  });

  it("denies field operators from creating, editing, or deleting expenses through registered mutations", async () => {
    const { t, fieldA, categoryA, localExpense } = await setup();
    const fieldOperator = t.withIdentity({ subject: fieldA });

    await expect(
      fieldOperator.mutation(api.expenses.create, {
        categoryId: categoryA,
        amount: 500,
        currency: "USD",
        date: "2026-10-12",
      }),
    ).rejects.toThrow(/Forbidden/);
    await expect(
      fieldOperator.mutation(api.expenses.update, {
        id: localExpense,
        amount: 2_000,
      }),
    ).rejects.toThrow(/Forbidden/);
    await expect(
      fieldOperator.mutation(api.expenses.remove, { id: localExpense }),
    ).rejects.toThrow(/Forbidden/);

    await expect(
      t.run(async (ctx) => ctx.db.query("expenses").collect()),
    ).resolves.toHaveLength(2);
    await expect(
      t.run(async (ctx) => ctx.db.get(localExpense)),
    ).resolves.toMatchObject({ amount: 1_250, currency: "USD" });
  });

  it("creates an expense upload intent bound to the authenticated tenant and user", async () => {
    const { t, tenantA, adminA } = await setup();
    const admin = t.withIdentity({ subject: adminA });

    const result = await admin.mutation(api.expenses.generateUploadUrl, {});
    const intent = await t.run(async (ctx) => ctx.db.get(result.intentId));

    expect(result).toHaveProperty("intentId");
    expect(result).not.toHaveProperty("uploadUrl");
    expect(intent).toMatchObject({
      userId: adminA,
      tenantId: tenantA,
      kind: "expenseAttachment",
      state: "pending",
    });
  });

  it("rejects expense attachments claimed by another tenant or user without consuming the intent", async () => {
    const { t, tenantA, tenantB, adminA, adminB, officeA, categoryA } = await setup();
    const now = Date.now();
    const claims = await t.run(async (ctx) => {
      const foreignFile = await ctx.storage.store(
        new Blob(["%PDF-1.4 foreign tenant receipt"], { type: "application/pdf" }),
      );
      const otherUserFile = await ctx.storage.store(
        new Blob(["%PDF-1.4 other user receipt"], { type: "application/pdf" }),
      );
      const foreignIntent = await ctx.db.insert("uploadIntents", {
        tenantId: tenantB,
        userId: adminB,
        kind: "expenseAttachment",
        createdAt: now - 1_000,
        expiresAt: now + 60_000,
        storageId: foreignFile,
        ownershipVerifiedAt: now - 500,
        state: "pending",
      });
      const otherUserIntent = await ctx.db.insert("uploadIntents", {
        tenantId: tenantA,
        userId: officeA,
        kind: "expenseAttachment",
        createdAt: now - 1_000,
        expiresAt: now + 60_000,
        storageId: otherUserFile,
        ownershipVerifiedAt: now - 500,
        state: "pending",
      });
      return { foreignFile, foreignIntent, otherUserFile, otherUserIntent };
    });
    const admin = t.withIdentity({ subject: adminA });

    await expect(admin.mutation(api.expenses.create, {
      categoryId: categoryA,
      amount: 500,
      currency: "USD",
      date: "2026-10-12",
      attachmentId: claims.foreignFile,
      attachmentIntentId: claims.foreignIntent,
    })).rejects.toThrow(/Upload authorization expired or does not match this file/);
    await expect(admin.mutation(api.expenses.create, {
      categoryId: categoryA,
      amount: 500,
      currency: "USD",
      date: "2026-10-12",
      attachmentId: claims.otherUserFile,
      attachmentIntentId: claims.otherUserIntent,
    })).rejects.toThrow(/Upload authorization expired or does not match this file/);

    await t.run(async (ctx) => {
      expect(await ctx.db.get(claims.foreignIntent)).toMatchObject({
        tenantId: tenantB,
        state: "pending",
      });
      expect((await ctx.db.get(claims.foreignIntent))?.consumedAt).toBeUndefined();
      expect(await ctx.db.get(claims.otherUserIntent)).toMatchObject({
        tenantId: tenantA,
        userId: officeA,
        state: "pending",
      });
      expect((await ctx.db.get(claims.otherUserIntent))?.consumedAt).toBeUndefined();
      expect(await ctx.db.query("expenses").collect()).toHaveLength(2);
      expect(await ctx.db.query("events").collect()).toEqual([]);
    });
  });

  it("serves page attachment URLs only when the consumed claim matches the expense tenant and purpose", async () => {
    const { t, tenantA, tenantB, adminA, adminB, categoryA } = await setup();
    const attachmentIds = await t.run(async (ctx) => {
      const authorizedStorageId = await ctx.storage.store(
        new Blob(["receipt"], { type: "application/pdf" }),
      );
      const foreignClaimStorageId = await ctx.storage.store(
        new Blob(["other receipt"], { type: "application/pdf" }),
      );
      const now = Date.now();
      await ctx.db.insert("uploadIntents", {
        tenantId: tenantA,
        userId: adminA,
        kind: "expenseAttachment",
        createdAt: now - 1_000,
        expiresAt: now + 60_000,
        storageId: authorizedStorageId,
        consumedAt: now,
        state: "consumed",
      });
      await ctx.db.insert("uploadIntents", {
        tenantId: tenantB,
        userId: adminB,
        kind: "taskImage",
        createdAt: now - 1_000,
        expiresAt: now + 60_000,
        storageId: foreignClaimStorageId,
        consumedAt: now,
        state: "consumed",
      });
      const validExpenseId = await ctx.db.insert("expenses", {
        tenantId: tenantA,
        categoryId: categoryA,
        amount: 800,
        currency: "USD",
        date: "2026-10-12",
        recordedBy: adminA,
        attachmentId: authorizedStorageId,
        createdAt: now,
      });
      const unverifiableExpenseId = await ctx.db.insert("expenses", {
        tenantId: tenantA,
        categoryId: categoryA,
        amount: 900,
        currency: "USD",
        date: "2026-10-13",
        recordedBy: adminA,
        attachmentId: foreignClaimStorageId,
        createdAt: now + 1,
      });
      return { validExpenseId, unverifiableExpenseId };
    });

    const result = await t
      .withIdentity({ subject: adminA })
      .query(api.expenses.listPage, {
        paginationOpts,
      });
    const valid = result.page.find(
      (expense) => expense._id === attachmentIds.validExpenseId,
    );
    const unverifiable = result.page.find(
      (expense) => expense._id === attachmentIds.unverifiableExpenseId,
    );

    expect(valid).toMatchObject({
      attachmentAvailable: true,
      attachmentPresent: true,
    });
    expect(valid?.attachmentUrl).toEqual(expect.any(String));
    expect(unverifiable).toMatchObject({
      attachmentAvailable: false,
      attachmentPresent: true,
    });
    expect(unverifiable?.attachmentUrl).toBeUndefined();
  });

  it("rejects cross-tenant expense writes and category assignment without changing records", async () => {
    const { t, adminA, localExpense, foreignExpense, categoryB } =
      await setup();
    const admin = t.withIdentity({ subject: adminA });

    await expect(
      admin.mutation(api.expenses.update, {
        id: foreignExpense,
        amount: 20_000,
      }),
    ).rejects.toThrow(/wrong tenant/);
    await expect(
      admin.mutation(api.expenses.remove, { id: foreignExpense }),
    ).rejects.toThrow(/wrong tenant/);
    await expect(
      admin.mutation(api.expenses.create, {
        categoryId: categoryB,
        amount: 500,
        currency: "USD",
        date: "2026-10-12",
      }),
    ).rejects.toThrow(/Category not found in your tenant/);

    await expect(
      t.run(async (ctx) => ctx.db.get(foreignExpense)),
    ).resolves.toMatchObject({ amount: 9_999, currency: "LBP" });
    await expect(
      t.run(async (ctx) => ctx.db.get(localExpense)),
    ).resolves.toMatchObject({ amount: 1_250, tenantId: expect.any(String) });
  });

  it("rejects cross-tenant category management through registered public mutations", async () => {
    const { t, adminA, categoryB } = await setup();
    const tenantAdmin = t.withIdentity({ subject: adminA });

    await expect(
      tenantAdmin.mutation(api.expenses.updateCategory, {
        id: categoryB,
        name: "Renamed by another tenant",
      }),
    ).rejects.toThrow(/wrong tenant|different tenant|Forbidden/i);
    await expect(
      tenantAdmin.mutation(api.expenses.archiveCategory, { id: categoryB }),
    ).rejects.toThrow(/wrong tenant|different tenant|Forbidden/i);
    await expect(
      tenantAdmin.mutation(api.expenses.deleteCategory, { id: categoryB }),
    ).rejects.toThrow(/wrong tenant|different tenant|Forbidden/i);

    await expect(t.run(async (ctx) => ctx.db.get(categoryB))).resolves.toMatchObject({
      name: "Foreign",
      status: "active",
    });
  });

  it("denies office operators settings-level category changes without writes", async () => {
    const { t, officeA, categoryA } = await setup();
    const office = t.withIdentity({ subject: officeA });

    await expect(office.mutation(api.expenses.createCategory, { name: "New category" }))
      .rejects.toThrow(/Forbidden/);
    await expect(office.mutation(api.expenses.updateCategory, {
      id: categoryA,
      name: "Renamed category",
    })).rejects.toThrow(/Forbidden/);
    await expect(office.mutation(api.expenses.archiveCategory, { id: categoryA }))
      .rejects.toThrow(/Forbidden/);
    await expect(office.mutation(api.expenses.deleteCategory, { id: categoryA }))
      .rejects.toThrow(/Forbidden/);
    await expect(office.mutation(api.expenses.restoreTemplate, {}))
      .rejects.toThrow(/Forbidden/);

    await t.run(async (ctx) => {
      expect(await ctx.db.get(categoryA)).toMatchObject({
        name: "Local",
        status: "active",
      });
      expect(await ctx.db.query("expenseCategories").collect()).toHaveLength(2);
      expect(await ctx.db.query("expenses").collect()).toHaveLength(2);
      expect(await ctx.db.query("events").collect()).toEqual([]);
    });
  });
});
