import { test, expect } from "@playwright/test";
import { gotoApp, pickRadix, signIn, uniquePhone } from "./utils";

const PLATFORM = {
  phone: "+96176683661",
  password: "qqqq1111",
};

test.describe("platform admin workspace switching", () => {
  test.describe.configure({ mode: "serial" });

  test("header switcher re-scopes every page to the picked tenant", async ({ page }) => {
    await signIn(page, PLATFORM.phone, PLATFORM.password);
    await gotoApp(page, "/app", /overview/i);

    const switcher = page.getByTestId("workspace-switcher");
    await expect(switcher).toBeVisible();

    // The active workspace persists across sessions — reset to overview
    // first so this test is independent of how the last run ended.
    if (!(await switcher.textContent())?.includes("Platform overview")) {
      await switcher.click();
      await page.getByTestId("workspace-option-platform").click();
      await expect(switcher).toContainText("Platform overview");
    }

    // Operating as Dora… (.first() — a legacy dataset can hold more than one
    // row with the same name; both render the same testid and either works).
    await switcher.click();
    await page.getByTestId("workspace-option-Dora, Lebanon").first().click();
    await expect(
      page.getByTestId("operating-as-badge"),
    ).toBeVisible();

    // …Settings loads that tenant's configuration (no per-page picker needed).
    await gotoApp(page, "/app/settings", /settings/i);
    await expect(page.getByText("Default TV cable fee")).toBeVisible();

    // …Cabinets lists that tenant's network. Search: leftover E2E rows can
    // push EL-001 to a later page of the paginated table.
    await gotoApp(page, "/app/cabinets", /cabinets/i);
    await page.getByPlaceholder("Search code, name, location…").fill("EL-001");
    await expect(page.locator("tr").filter({ hasText: "EL-001" }).first()).toBeVisible();

    // Back to platform overview: settings shows the no-workspace guidance.
    await switcher.click();
    await page.getByTestId("workspace-option-platform").click();
    await gotoApp(page, "/app/settings", /settings/i);
    await expect(
      page.getByText(/No workspace selected/),
    ).toBeVisible();
  });

  test("creating a tenant auto-enters it and it appears in the switcher", async ({ page }) => {
    await signIn(page, PLATFORM.phone, PLATFORM.password);
    // Tenant creation lives on the Tenants console page.
    await gotoApp(page, "/app/tenants", /tenants/i);

    const tenantName = `E2E WS ${Date.now() % 100000}`;
    await page.getByRole("button", { name: "New tenant" }).click();
    await page.getByPlaceholder("Beirut Cable Co.").fill(tenantName);
    await page.getByLabel("Admin name").fill("WS Admin");
    await page.getByPlaceholder("+961 3 123 456").fill(uniquePhone("+96139"));
    await page.getByPlaceholder("min 8 chars").fill("min 8 chars pass");
    await page.getByRole("button", { name: "Create tenant" }).click();
    await expect(page.getByText("Tenant created")).toBeVisible();

    // The admin is now operating inside the new tenant.
    await expect(page.getByTestId("workspace-switcher")).toContainText(tenantName);

    // The new tenant is selectable from the switcher later on.
    await page.getByTestId("workspace-switcher").click();
    await expect(
      page.getByTestId(`workspace-option-${tenantName}`),
    ).toBeVisible();
    await page.keyboard.press("Escape");

    // Exit to platform overview so later runs start in a known state.
    await page.getByTestId("workspace-switcher").click();
    await page.getByTestId("workspace-option-platform").click();
    await expect(page.getByTestId("workspace-switcher")).toContainText(
      "Platform overview",
    );
  });
});
