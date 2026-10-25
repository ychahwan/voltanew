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

  it("creates an expense upload intent bound to the authenticated tenant and user", async () => {
    const { t, tenantA, adminA } = await setup();
    const admin = t.withIdentity({ subject: adminA });

    const result = await admin.mutation(api.expenses.generateUploadUrl, {});
    const intent = await t.run(async (ctx) => ctx.db.get(result.intentId));

    expect(result.uploadUrl).toEqual(expect.any(String));
    expect(intent).toMatchObject({
      userId: adminA,
      tenantId: tenantA,
      kind: "expenseAttachment",
      state: "pending",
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
});
