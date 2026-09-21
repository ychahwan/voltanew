import { test, expect } from "@playwright/test";
import { signIn } from "./utils";

const TENANT_ADMIN = { phone: "+9613111101", password: "temp-1101-demo" };

test("attaching a cable to a cabinet shows up in the cabinet history", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await signIn(page, TENANT_ADMIN.phone, TENANT_ADMIN.password);
  await expect(page).toHaveURL(/\/app/);

  const ts = Date.now() % 100000;
  const cabCode = `HC-${ts}`;
  const cableCode = `HCC-${ts}`;

  // Create a TV cabinet.
  await page.getByRole("link", { name: "Cabinets", exact: true }).click();
  await page.getByRole("button", { name: /new cabinet/i }).click();
  await page.getByPlaceholder("TV-A").fill(cabCode);
  await page.getByPlaceholder("TV Cabinet A").fill("History Test Cabinet");
  await page.getByPlaceholder("Main street, bldg 12").fill("History zone");
  await page.getByRole("button", { name: /create cabinet/i }).click();
  await expect(page.getByText("Cabinet created")).toBeVisible();

  // Filter the table, then open the detail page via the code link.
  await page.getByPlaceholder("Search code, name, location…").fill(cabCode);
  await page.getByRole("link", { name: new RegExp(cabCode) }).click();
  await expect(page.getByRole("heading", { name: /history test cabinet/i })).toBeVisible();

  // History should already contain the creation event.
  await expect(page.getByText(/cabinet history/i)).toBeVisible();
  await expect(page.getByText("Created").first()).toBeVisible();

  // Attach a new TV cable via the New cable dialog.
  await page.getByRole("button", { name: /new cable/i }).click();
  const dialog = page.getByRole("dialog");
  // SearchCombobox: trigger is [role=combobox], options are CommandItems.
  await dialog.getByRole("combobox").first().click();
  await dialog.locator("[cmdk-input]").fill("Mar");
  // Scope to the popover listbox — the dialog also has a native <select>.
  await page.getByRole("listbox").getByRole("option").first().click();
  await dialog.getByPlaceholder("e.g. TV-014").fill(cableCode);
  await dialog.getByRole("button", { name: /add cable/i }).click();
  await expect(page.getByText(new RegExp(`Cable ${cableCode} added`))).toBeVisible();

  // The cabinet history must now include the attach event — the regression.
  await expect(
    page.getByText("Cable attached").first(),
  ).toBeVisible({ timeout: 15_000 });

  // And the item's code appears in the cabinet's cable table + history rows.
  await expect(page.getByText(cableCode).first()).toBeVisible();
});

test("client history shows cable and switch events for owned items", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await signIn(page, TENANT_ADMIN.phone, TENANT_ADMIN.password);
  await expect(page).toHaveURL(/\/app/);

  // Open any client detail that owns services (seeded data guarantees some).
  await page.getByRole("link", { name: "Clients", exact: true }).click();
  // Filter to a client that owns services, then open via its code link.
  await page.getByPlaceholder("Search name, code, phone or address…").fill("Maria");
  await page.getByRole("link", { name: /CL-/i }).first().click();
  await expect(page.getByText(/client history/i)).toBeVisible();

  // With services attached, the merged history must show at least one
  // cable/switch event badge — not just the client's own "Created" row.
  await expect(
    page.getByText(/^(Added|Updated|Status)$/).first(),
  ).toBeVisible({ timeout: 15_000 });
});
