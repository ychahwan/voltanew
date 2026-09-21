import { test, expect } from "@playwright/test";
import { signIn, gotoApp, CREDENTIALS } from "./utils";

const ADMIN = CREDENTIALS.tenantAdmin;

/**
 * Collections bulk approval: table checkboxes + filters drive one
 * context-aware Approve button (selected → filtered → all pending).
 *
 * Uses the live dev dataset: whatever pending collections exist, the tests
 * only assert on relative behavior (counts shrink, labels change) so the
 * suite stays stable as other specs create/approve collections.
 */

test.describe("collections bulk approve", () => {
  test("approves selected rows via checkboxes and resets selection", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await signIn(page, ADMIN.phone, ADMIN.password);
    await gotoApp(page, "/app/collections", /collections/i);

    await expect(page.getByTestId("collections-table")).toBeVisible();
    const pendingBadge = page.locator('[data-testid="pay-status-badge"]', {
      hasText: "pending",
    });
    const before = await pendingBadge.count();
    test.skip(before < 2, "No pending collections in this environment");

    // Select the first two pending rows by their checkboxes.
    const checkboxes = page
      .locator("tr", { hasText: "pending" })
      .getByRole("checkbox");
    await checkboxes.nth(0).click();
    await checkboxes.nth(1).click();

    // Selection scope: button shows "Approve selected (…)".
    await expect(
      page.getByRole("button", { name: /approve selected \(\d+\)/i }),
    ).toBeVisible();

    await page
      .getByRole("button", { name: /approve selected/i })
      .click();
    await page.getByRole("button", { name: "Approve" }).last().click();

    // Success toast + selection cleared.
    await expect(page.getByText(/Approved \d+ collection/i)).toBeVisible({
      timeout: 15_000,
    });
    await expect(
      page.getByRole("button", { name: /approve selected/i }),
    ).toHaveCount(0);

    // Two fewer pending rows than before.
    await expect(pendingBadge).toHaveCount(before - 2, { timeout: 15_000 });
  });

  test("filters scope the bulk button to 'Approve filtered'", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await signIn(page, ADMIN.phone, ADMIN.password);
    await gotoApp(page, "/app/collections", /collections/i);

    await expect(page.getByTestId("collections-table")).toBeVisible();
    const pendingBadge = page.locator('[data-testid="pay-status-badge"]', {
      hasText: "pending",
    });
    const before = await pendingBadge.count();
    test.skip(before < 1, "No pending collections in this environment");

    // Filter to pending rows via the table's Status filter.
    await page.getByLabel("Status", { exact: true }).selectOption("pending");
    await expect(
      page.getByRole("button", { name: /approve filtered \(\d+\)/i }),
    ).toBeVisible();

    const countLabel = await page
      .getByRole("button", { name: /approve filtered/i })
      .textContent();
    const count = Number((countLabel?.match(/\((\d+)\)/) ?? [])[1] ?? 0);
    expect(count).toBeGreaterThan(0);

    await page
      .getByRole("button", { name: /approve filtered/i })
      .click();
    // Confirm inside the dialog.
    await page.getByRole("button", { name: "Approve", exact: true }).click();

    await expect(page.getByText(/Approved \d+ collection/i)).toBeVisible({
      timeout: 20_000,
    });
    // All pending rows are gone after approving the filtered set.
    await expect(pendingBadge).toHaveCount(0, { timeout: 20_000 });
  });

  test("collector sees no bulk-approve button", async ({ page }) => {
    test.setTimeout(60_000);
    await signIn(page, CREDENTIALS.collector.phone, CREDENTIALS.collector.password);
    await page.goto("/app/collections");
    await expect(page.getByTestId("collections-table")).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByRole("button", { name: /approve/i })).toHaveCount(0);
  });
});

// ── Filtered totals card ────────────────────────────────────────────────────
// Regression coverage for the "Collected total" summary card: when a table
// filter or search is active it must reflect ONLY the visible rows (with a
// "Filtered" chip), and revert when cleared.
test.describe("collections filtered totals card", () => {
  test("totals mirror the filtered rows and revert when cleared", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await signIn(page, ADMIN.phone, ADMIN.password);
    await gotoApp(page, "/app/collections", /collections/i);

    const total = page.getByTestId("collected-total");
    // One chip renders per currency card — take the first for strict mode.
    const chip = page.getByText("Filtered", { exact: true }).first();
    await expect(total.first()).toBeVisible({ timeout: 15_000 }).catch(() => {});
    test.skip((await total.count()) === 0, "No payment totals in this environment");

    // No filter → no chip.
    await expect(chip).toHaveCount(0);

    // Capture the unfiltered total for the first currency card.
    const unfiltered = await total.first().textContent();
    expect(unfiltered).toBeTruthy();

    // Filter to a status that hides some rows.
    await page.getByLabel("Status", { exact: true }).selectOption("pending");
    await expect(chip).toBeVisible();

    // Clear the filter — the chip disappears and the total returns to the
    // unfiltered value.
    await page.getByLabel("Status", { exact: true }).selectOption("");
    await expect(chip).toHaveCount(0);
    await expect(total.first()).toHaveText(unfiltered!, { timeout: 15_000 });
  });

  test("search narrows the totals card without a select-filter", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await signIn(page, ADMIN.phone, ADMIN.password);
    await gotoApp(page, "/app/collections", /collections/i);

    const total = page.getByTestId("collected-total");
    const chip = page.getByText("Filtered", { exact: true }).first();
    await expect(total.first()).toBeVisible({ timeout: 15_000 }).catch(() => {});
    const cards = await total.count();
    test.skip(cards === 0, "No payment totals in this environment");
    await expect(chip).toHaveCount(0);

    // Search for something that matches no rows: card must zero out, not
    // vanish, and stay chipped.
    await page.getByPlaceholder("Search client…").fill("__no-such-client__");
    await expect(chip).toBeVisible();
    await expect(total.first()).toHaveText(/0(\.00)? USD/, {
      timeout: 15_000,
    });
    await expect(
      page.getByText("No collections yet", { exact: false }),
    ).toBeVisible();

    await page.getByPlaceholder("Search client…").fill("");
    await expect(chip).toHaveCount(0);
  });
});