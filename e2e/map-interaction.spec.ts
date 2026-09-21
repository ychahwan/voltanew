import { test, expect } from "@playwright/test";
import { signIn } from "./utils";

const TENANT_ADMIN = { phone: "+9613111101", password: "temp-1101-demo" };

test("map pin click selects without navigating; open-details navigates", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await signIn(page, TENANT_ADMIN.phone, TENANT_ADMIN.password);
  await expect(page).toHaveURL(/\/app/);

  await page.getByRole("link", { name: /network map/i }).click();
  await expect(page.getByRole("heading", { name: /network map/i })).toBeVisible();

  // If no cabinets have GPS, seed the environment isn't testable here — skip.
  const hasMap = await page.locator("#cabinet-map").isVisible().catch(() => false);
  if (!hasMap) {
    test.skip(true, "No cabinets with GPS coordinates in this environment");
    return;
  }

  // Single click on a pin: selection bar appears, URL unchanged (no navigation).
  // Wait for the marker first — a forced click before tiles/overlays settle
  // lands on the map canvas and the selection bar never opens.
  const marker = page.locator(".leaflet-marker-icon").first();
  await marker.waitFor({ state: "visible", timeout: 15_000 });
  const before = page.url();
  await marker.click({ force: true });
  const openBtn = page.getByRole("button", { name: "Open details" });
  await expect(openBtn).toBeVisible();
  expect(page.url()).toBe(before);

  // The Open-details button navigates to the cabinet page.
  await openBtn.click();
  await expect(page).toHaveURL(/\/app\/cabinets\//);
});

test("double-clicking a list row opens the cabinet details page", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await signIn(page, TENANT_ADMIN.phone, TENANT_ADMIN.password);
  await expect(page).toHaveURL(/\/app/);

  await page.getByRole("link", { name: /network map/i }).click();
  await expect(page.getByRole("heading", { name: /network map/i })).toBeVisible();

  const rows = page.getByTitle(/Click to locate on map/);
  // count() never auto-waits — a zero snapshot just means the list hasn't
  // rendered yet, which wrongly skips the test. Wait for a row (or time out
  // into a genuine "no data" skip).
  const hasRows = await rows
    .first()
    .waitFor({ state: "visible", timeout: 10_000 })
    .then(() => true)
    .catch(() => false);
  if (!hasRows) {
    test.skip(true, "No cabinets to interact with");
    return;
  }
  await rows.first().dblclick();
  await expect(page).toHaveURL(/\/app\/cabinets\//);
});
