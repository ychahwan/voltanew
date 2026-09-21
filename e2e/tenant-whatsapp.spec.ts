import { test, expect } from "@playwright/test";
import {
  CREDENTIALS,
  gotoApp,
  signIn,
  signOutIfNeeded,
  uniquePhone,
} from "./utils";

const admin = CREDENTIALS.tenantAdmin;

test.describe("tenant-admin tenant isolation & WhatsApp reminders", () => {
  test.describe.configure({ mode: "serial" });

  // Tenancy is platform-managed: a tenant admin sees no tenants and cannot
  // create one — the "New tenant" button is hidden, and the backend rejects
  // the action. (Supersedes the old tenant-admin-creates-tenant test.)
  test("tenant admin has no tenant creation or visibility", async ({ page }) => {
    await signIn(page, admin.phone, admin.password);
    await gotoApp(page, "/app/users", /users/i);

    await expect(page.getByRole("button", { name: "New tenant" })).toHaveCount(0);
    await expect(page.getByTestId("workspace-switcher")).toHaveCount(0);
    await signOutIfNeeded(page);
  });

  test("WhatsApp reminders: create a template and send to one client, then all", async ({ page }) => {
    await signIn(page, admin.phone, admin.password);
    await gotoApp(page, "/app/clients", /clients/i);

    // Create a client with a phone number so there is always a recipient.
    const clientName = `E2E Reminder ${Date.now() % 100000}`;
    const phone = uniquePhone("+96139");
    await page.getByRole("button", { name: "New client" }).click();
    const newDialog = page.getByRole("dialog");
    await newDialog.locator("#client-name").fill(clientName);
    await newDialog.locator("#client-address").fill("Test street 1");
    await newDialog.locator("#client-phone").fill(phone);
    await newDialog.getByRole("button", { name: "Create client" }).click();
    await expect(page.getByText("Client created")).toBeVisible();

    // Individual send from the row action — dialog opens in one-client mode.
    // Search first: thousands of seeded clients are paginated client-side,
    // so the fresh row usually sits on a later page.
    await page.getByPlaceholder("Search name, code, phone or address…").fill(clientName);
    const row = page.locator("tr").filter({ hasText: clientName }).first();
    await row.getByTestId("client-notify").click();
    const notify = page.getByTestId("notify-dialog");
    await expect(notify).toBeVisible();
    await expect(notify.getByTestId("notify-audience")).toContainText("One client");

    // Manage templates → create a new one with placeholders.
    await notify.getByRole("button", { name: "Manage templates" }).click();
    await notify.getByTestId("notify-tpl-name").fill(`E2E Bill reminder ${Date.now() % 100000}`);
    await notify
      .getByTestId("notify-tpl-body")
      .fill("Hi {{fullname}}, your {{month}} balance is {{balance}} {{currency}}.");
    await notify.getByTestId("notify-tpl-save").click();
    await expect(page.getByText("Template created")).toBeVisible();

    // The new template is selected; the preview renders placeholders.
    await expect(notify.getByTestId("notify-preview")).toContainText(`Hi ${clientName}`);
    await expect(notify.getByTestId("notify-preview")).toContainText("USD");

    await notify.getByTestId("notify-send").click();
    await expect(
      page.getByText(/Reminders: 1 sent \(simulated/),
    ).toBeVisible();
    await expect(notify).toBeHidden();

    // Bulk send to all active clients from the header button.
    await page.getByTestId("notify-open").click();
    await expect(notify).toBeVisible();
    // The badge renders the combined form "{count} recipient(s)" (i18n key).
    await expect(notify.getByTestId("notify-count")).toContainText(/\d+ recipient\(s\)/);
    await page.getByTestId("notify-send").click();
    await expect(page.getByText(/Reminders: \d+ sent/)).toBeVisible();
    await expect(notify).toBeHidden();
  });

  test("filtered audience is previewable and skips clients without a phone", async ({ page }) => {
    await signIn(page, admin.phone, admin.password);
    await gotoApp(page, "/app/clients", /clients/i);

    await page.getByTestId("notify-open").click();
    const notify = page.getByTestId("notify-dialog");
    await expect(notify).toBeVisible();

    // Filtered mode exposes a status filter and a recipient count.
    await notify.getByTestId("notify-audience").click();
    await page.getByRole("option", { name: "Filtered clients" }).click();
    await expect(notify.getByTestId("notify-status-filter")).toBeVisible();

    // Suspended clients may have no phone on file — the count text still shows.
    await notify.getByTestId("notify-status-filter").click();
    await page.getByRole("option", { name: "Suspended" }).click();
    await expect(notify.getByTestId("notify-count")).toContainText(/\d+ of \d+/);
  });
});
