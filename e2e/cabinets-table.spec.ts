import { test, expect } from "@playwright/test";
import { CREDENTIALS, gotoApp, signIn } from "./utils";

const admin = CREDENTIALS.tenantAdmin;

test.describe("cabinets table", () => {
  test("opens the edit dialog with the pencil action and shows per-cabinet device counts", async ({
    page,
  }) => {
    await signIn(page, admin.phone, admin.password);
    await gotoApp(page, "/app/cabinets", /cabinets/i);

    // The row action opens the EDIT dialog (pencil), not a read-only view.
    const row = page.locator("tr").filter({ hasText: "EL-001" }).first();
    await expect(row).toBeVisible();
    const editBtn = row.getByTitle("View & edit cabinet");
    await expect(editBtn.locator("svg.lucide-pencil")).toBeVisible();
    await editBtn.click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("heading", { name: "Edit cabinet" })).toBeVisible();
    // "Edit cabinet" has no read-only sibling — one dialog only.
    await expect(page.getByRole("heading", { name: "Cabinet" })).toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();

    // Devices column: count must match the cabinet detail page's tabs.
    // (Pick a cabinet deterministically via its detail view; the demo seed
    // guarantees switch-rich electricity cabinets like EL-003.)
    // Search first: leftover e2e cabinets from other specs sort ahead of the
    // seeded rows, pushing EL-003 past page 1 of the paginated table.
    const search = page.getByPlaceholder("Search code, name, location…");
    await search.fill("EL-003");
    const codeLink = page.locator("tr").filter({ hasText: "EL-003" }).locator("a").first();
    await expect(codeLink).toBeVisible();
    // Remote cursor refreshes must leave the table mounted so typing does not
    // lose focus or make the page jump back to its initial state.
    await expect(search).toBeFocused();
    await codeLink.click();
    const switchesTab = page.getByRole("tab", { name: /Switches/ });
    await expect(switchesTab).toBeVisible();
    const detailCount = Number((await switchesTab.textContent())!.match(/\d+/)![0]);
    await gotoApp(page, "/app/cabinets", /cabinets/i);
    await page.getByPlaceholder("Search code, name, location…").fill("EL-003");
    const row3 = page.locator("tr").filter({ hasText: "EL-003" }).first();
    await expect(row3).toBeVisible();
    const cellText = await row3
      .locator("td")
      .nth(5) // code, name, kind, location, gps, devices
      .textContent();
    expect(Number(cellText!.trim())).toBe(detailCount);
  });

  test("mirrors the table in Arabic: code on the right, actions on the left", async ({
    page,
  }) => {
    await signIn(page, admin.phone, admin.password);
    await gotoApp(page, "/app/cabinets", /cabinets/i);

    // Flip to Arabic — the provider sets dir=rtl on <html>.
    await page.getByRole("button", { name: "Switch to Arabic" }).click();
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");

    // With the table mirrored, the actions cell must sit on the LEFT edge
    // (small x) while the code column header sits on the RIGHT edge (large x).
    const row = page.locator("tbody tr").first();
    await expect(row).toBeVisible();
    const actionsCell = row.locator("td").last();
    const actionsBox = await actionsCell.boundingBox();
    const firstHeader = page.locator("thead th").first();
    const headerBox = await firstHeader.boundingBox();
    expect(actionsBox).not.toBeNull();
    expect(headerBox).not.toBeNull();
    expect(actionsBox!.x + actionsBox!.width / 2).toBeLessThan(
      headerBox!.x + headerBox!.width / 2,
    );
    // A right-aligned header's text is start-aligned in RTL (no text-right).
    const headerAlign = await firstHeader.evaluate((el) => getComputedStyle(el).textAlign);
    expect(["start", "right"]).toContain(headerAlign);

    // Same mirroring on the Clients table (heading is localized in Arabic,
    // so navigate by URL and wait for the table body instead).
    await page.goto("/app/clients");
    const clientRow = page.locator("tbody tr").first();
    await expect(clientRow).toBeVisible();
    const clientActions = await clientRow.locator("td").last().boundingBox();
    const clientHeader = await page.locator("thead th").first().boundingBox();
    expect(clientActions).not.toBeNull();
    expect(clientHeader).not.toBeNull();
    expect(clientActions!.x + clientActions!.width / 2).toBeLessThan(
      clientHeader!.x + clientHeader!.width / 2,
    );
  });
});
