import { test, expect } from "@playwright/test";
import { CREDENTIALS, signIn } from "./utils";

const admin = CREDENTIALS.tenantAdmin;

test.describe("bills admin: void all, print, collect gating", () => {
  test("status filter lists the six states; delete works; void all + generate restores", async ({
    page,
  }) => {
    test.setTimeout(300_000);
    // Deterministic setup: a fresh client gets exactly one fresh bill.
    const clientName = `Del${Date.now() % 10000}`;
    await signIn(page, admin.phone, admin.password);
    await page.getByRole("link", { name: "Clients", exact: true }).click();
    await page.getByRole("button", { name: /new client/i }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("textbox").nth(0).fill(clientName);
    await dialog.getByPlaceholder("Bldg 12, 3rd floor").fill("Bldg 1, test");
    await dialog.getByRole("button", { name: /create client/i }).click();
    await expect(page.getByText("Client created")).toBeVisible();

    // The client needs a billable service (a TV cable) to get a bill.
    const cableCode = `E2ED-${Date.now() % 100000}`;
    await page.getByRole("link", { name: "TV Cables & Switches", exact: true }).click();
    await page.getByRole("button", { name: /new tv cable/i }).click();
    const cableDialog = page.getByRole("dialog");
    await cableDialog.getByRole("combobox").filter({ hasText: /select client/i }).click();
    await cableDialog.locator("[cmdk-input]").fill(clientName);
    await page.getByRole("option").filter({ hasText: clientName }).first().click();
    await cableDialog.getByRole("combobox").filter({ hasText: /select cabinet/i }).click();
    await page.getByRole("option").first().click();
    await cableDialog.getByPlaceholder("TVC-010").fill(cableCode);
    await cableDialog.getByRole("button", { name: /save|create/i }).click();
    await expect(
      page.getByText(/cable .* (created|added)|TV cable created/i).first(),
    ).toBeVisible();

    await page.getByRole("link", { name: "Bills", exact: true }).click();
    await page.getByRole("button", { name: /generate bills/i }).click();
    await expect(
      page.getByText(/Generated [1-9]\d* bill/i).first(),
    ).toBeVisible();

    // Six-state status filter; "draft" was never a real state.
    const statusSelect = page.locator('select[aria-label="Status"]');
    await expect(statusSelect.locator('option[value="due"]')).toHaveCount(1);
    await expect(statusSelect.locator('option[value="partially_paid"]')).toHaveCount(1);
    await expect(statusSelect.locator('option[value="payment_pending"]')).toHaveCount(1);
    await expect(statusSelect.locator('option[value="paid"]')).toHaveCount(1);
    await expect(statusSelect.locator('option[value="overdue"]')).toHaveCount(1);
    await expect(statusSelect.locator('option[value="cancelled"]')).toHaveCount(1);
    await expect(statusSelect.locator('option[value="draft"]')).toHaveCount(0);
    await expect(statusSelect.locator('option[value="settling"]')).toHaveCount(0);

    // Delete the fresh (payment-free) bill via the detail dialog.
    await page.getByPlaceholder("Search client…").fill(clientName);
    const row = page.locator("tbody tr").filter({ hasText: clientName }).first();
    await expect(row).toBeVisible();
    await row.getByTitle("View bill").click();
    const detail = page.getByRole("dialog");
    await detail.getByTestId("delete-bill").click();
    await page.getByTestId("delete-bill-confirm").click();
    await expect(page.getByText("Bill deleted").first()).toBeVisible();
    await expect(page.locator("tbody tr").filter({ hasText: clientName })).toHaveCount(
      0,
    );

    // Void all (replaces the removed Regenerate month): the tenant's
    // payment-free bills of the period are voided…
    await page.getByTestId("void-all").click();
    await page.getByTestId("void-all-confirm").click();
    await expect(
      page.getByText(/Voided bills for|Nothing to void for/).first(),
    ).toBeVisible({ timeout: 120_000 });

    // …and Generate bills recreates them, so the deleted bill comes back.
    await page.getByRole("button", { name: /generate bills/i }).click();
    await expect(page.getByText(/Generated [1-9]\d* bill/i).first()).toBeVisible({
      timeout: 120_000,
    });
    await page.getByPlaceholder("Search client…").fill(clientName);
    await expect(
      page.locator("tbody tr").filter({ hasText: clientName }).first(),
    ).toBeVisible();
  });

  test("full collection hides Collect, shows Print, and badges Payment pending; void all keeps paid bills", async ({
    page,
  }) => {
    test.setTimeout(300_000);
    // Setup: fresh client + cable + bill.
    const clientName = `Paid${Date.now() % 10000}`;
    await signIn(page, admin.phone, admin.password);
    await page.getByRole("link", { name: "Clients", exact: true }).click();
    await page.getByRole("button", { name: /new client/i }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("textbox").nth(0).fill(clientName);
    await dialog.getByPlaceholder("Bldg 12, 3rd floor").fill("Bldg 2, test");
    await dialog.getByRole("button", { name: /create client/i }).click();
    await expect(page.getByText("Client created")).toBeVisible();

    await page.getByRole("link", { name: "TV Cables & Switches", exact: true }).click();
    await page.getByRole("button", { name: /new tv cable/i }).click();
    const cableDialog = page.getByRole("dialog");
    await cableDialog.getByRole("combobox").filter({ hasText: /select client/i }).click();
    await cableDialog.locator("[cmdk-input]").fill(clientName);
    await page.getByRole("option").filter({ hasText: clientName }).first().click();
    await cableDialog.getByRole("combobox").filter({ hasText: /select cabinet/i }).click();
    await page.getByRole("option").first().click();
    await cableDialog.getByPlaceholder("TVC-010").fill(`E2EP-${Date.now() % 100000}`);
    await cableDialog.getByRole("button", { name: /save|create/i }).click();
    await expect(
      page.getByText(/cable .* (created|added)|TV cable created/i).first(),
    ).toBeVisible();

    await page.getByRole("link", { name: "Bills", exact: true }).click();
    await page.getByRole("button", { name: /generate bills/i }).click();
    await expect(page.getByText(/Generated [1-9]\d* bill/i).first()).toBeVisible();

    // Collect the FULL amount (dialog prefills the collectable due).
    await page.getByPlaceholder("Search client…").fill(clientName);
    const row = page.locator("tbody tr").filter({ hasText: clientName }).first();
    await row.getByRole("button", { name: "Collect", exact: true }).click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: /record collection/i })
      .click();
    await expect(
      page.getByText(/collection recorded|pending admin approval/i).first(),
    ).toBeVisible();

    // The pending collection reserves the full total: the bill shows
    // "Payment pending" (the old "Settling…" label is gone), Collect is
    // hidden — approval, not another collection, is what it waits on —
    // and a Print action appears for the fully-collected bill.
    const paidRow = page.locator("tbody tr").filter({ hasText: clientName }).first();
    await expect(paidRow.getByTestId("bill-status-badge")).toHaveText(
      "Payment pending",
      { timeout: 15_000 },
    );
    await expect(
      paidRow.getByRole("button", { name: "Collect", exact: true }),
    ).toHaveCount(0);
    await expect(paidRow.getByTestId("bill-print")).toBeVisible();

    // Void all must KEEP the bill — its collection moved money (pending
    // reservations are rejected, but the bill itself stays and the admin
    // can re-collect or override it).
    await page.getByTestId("void-all").click();
    await page.getByTestId("void-all-confirm").click();
    await expect(
      page.getByText(/Voided bills for|Nothing to void for/).first(),
    ).toBeVisible({ timeout: 120_000 });
    await page.getByPlaceholder("Search client…").fill(clientName);
    const keptRow = page
      .locator("tbody tr")
      .filter({ hasText: clientName })
      .filter({ hasText: "Payment pending" })
      .first();
    await expect(keptRow).toBeVisible();

    // Delete must be refused: the bill has a payment record.
    await keptRow.getByTitle("View bill").click();
    const detail2 = page.getByRole("dialog");
    await detail2.getByTestId("delete-bill").click();
    await page.getByTestId("delete-bill-confirm").click();
    await expect(
      page.getByText(/has payments recorded|Failed to delete bill/i).first(),
    ).toBeVisible({ timeout: 15_000 });
    await expect(
      page.locator("tbody tr").filter({ hasText: clientName }).first(),
    ).toBeVisible();
  });
});
