import { test, expect } from "@playwright/test";
import {
  CREDENTIALS,
  gotoApp,
  pickRadix,
  signIn,
  signOutIfNeeded,
} from "./utils";

const admin = CREDENTIALS.tenantAdmin;
const fieldOp = CREDENTIALS.fieldOperator;
const officeOp = CREDENTIALS.officeOperator;

/** Same name for every trigger status so the prompt assertion works for any status. */
const TEMPLATE_NAME = "E2E Auto task";
const TEMPLATE_TITLE = "E2E inspect offline cabinet";
const ALL_STATUSES = [
  "operational",
  "maintenance",
  "offline",
  "active",
  "suspended",
  "archived",
];

/** Trigger badge text per status as rendered in the manager list. */
const TRIGGER_BADGE: Record<string, string> = {
  operational: "Cabinets · Operational",
  maintenance: "Cabinets · Maintenance",
  offline: "Cabinets · Offline",
  active: "TV cables & switches · Active",
  suspended: "TV cables & switches · Suspended",
  archived: "TV cables & switches · Archived",
};

/** In multi-match prompts a template Select appears — pick ours. */
async function choosePromptTemplate(page: import("@playwright/test").Page) {
  const prompt = page.getByTestId("status-task-prompt");
  const sel = prompt.getByTestId("prompt-template-select");
  if (await sel.isVisible().catch(() => false)) {
    await sel.click();
    await page
      .getByRole("option", { name: /^E2E Auto task/ })
      .first()
      .click();
  }
}

test.describe("task templates & status→task automation", () => {
  test.describe.configure({ mode: "serial" });

  test("tenant admin can add status-triggered templates (idempotent)", async ({ page }) => {
    await signIn(page, admin.phone, admin.password);
    await gotoApp(page, "/app/tasks", /tasks/i);

    await page.getByRole("button", { name: "Templates" }).click();
    const manager = page.getByTestId("template-manager");
    await expect(manager).toBeVisible();

    // Clean slate: remove ALL earlier E2E templates per trigger status
    // (the trigger badge reads like "Cabinets · Operational", so match on
    // the badge text + the name prefix instead of exact strings).
    const row = (status: string) =>
      manager
        .locator("div.rounded-lg.border.px-3.py-2")
        .filter({ hasText: TRIGGER_BADGE[status] })
        .filter({ hasText: TEMPLATE_NAME });
    for (const status of ALL_STATUSES) {
      while (await row(status).count()) {
        const before = await row(status).count();
        await row(status).first().getByTitle("Delete template").click();
        await expect(row(status)).toHaveCount(before - 1);
      }
    }
    for (const status of ALL_STATUSES) {
      // Combobox order inside the form: 0 = trigger status, 1 = priority.
      await pickRadix(page, page.getByTestId("template-form"), 0, status);
      await page.locator("#tpl-title").fill(TEMPLATE_TITLE);
      await page
        .locator("#tpl-desc")
        .fill("Check why the device changed status and report back.");
      await pickRadix(page, page.getByTestId("template-form"), 1, "High");
      // Fill the name LAST: after each create the app resets the form
      // asynchronously, which can wipe an earlier name fill.
      await page.locator("#tpl-name").fill(`${TEMPLATE_NAME} ${status}`);
      await page.getByTestId("template-save").click();
      // The created row appears in the manager list (toast assertions are
      // flaky because sonner stacks identical toasts).
      await expect(row(status)).toHaveCount(1);
    }

    // Every trigger status is listed in the manager.
    for (const status of ALL_STATUSES) {
      await expect(
        manager.getByTestId("template-trigger").filter({ hasText: status }).first(),
      ).toBeVisible();
    }
    await page.keyboard.press("Escape");
    await expect(manager).toBeHidden();
  });

  test("task creation can start from a template and pre-fills fields", async ({ page }) => {
    await signIn(page, admin.phone, admin.password);
    await gotoApp(page, "/app/tasks", /tasks/i);

    await page.getByRole("button", { name: "New task" }).click();
    const select = page.getByTestId("task-template-select");
    await expect(select).toBeVisible();
    await select.click();
    await page
      .getByRole("option", { name: new RegExp(`^${TEMPLATE_NAME}`) })
      .first()
      .click();

    // Title, description and priority come from the template.
    await expect(page.locator("#task-title")).toHaveValue(TEMPLATE_TITLE);
    await expect(page.locator("#task-desc")).toHaveValue(
      "Check why the device changed status and report back.",
    );
    await page.getByRole("button", { name: "Create task" }).click();
    await expect(page.getByText(/Task created/)).toBeVisible();
  });

  test("task image: upload on create, replace and remove on edit", async ({ page }) => {
    await signIn(page, admin.phone, admin.password);
    await gotoApp(page, "/app/tasks", /tasks/i);

    // Create with an image attached (uploads through Convex storage).
    await page.getByRole("button", { name: "New task" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.locator("#task-title").fill(`IMG task ${Date.now() % 100000}`);
    await dialog.getByTestId("task-image-input").setInputFiles({
      name: "pole.png",
      mimeType: "image/png",
      buffer: Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
        "base64",
      ),
    });
    await expect(page.getByTestId("task-image-preview")).toBeVisible();
    await dialog.getByRole("button", { name: "Create task" }).click();
    await expect(page.getByText(/Task created/)).toBeVisible();

    // Open the detail view: the stored image renders and links out.
    // Task cards are the only draggable=true elements on the board.
    const card = page
      .locator('[draggable="true"]')
      .filter({ hasText: /IMG task/ })
      .first();
    await card.getByRole("button", { name: /view task details/i }).click();
    const view = page.getByTestId("task-view");
    await expect(view.getByRole("img")).toBeVisible();
    await view.getByRole("button", { name: "Edit" }).click();

    // Replace the image with a new one.
    const edit = page.getByRole("dialog");
    await edit.getByTestId("task-image-input").setInputFiles({
      name: "meter.png",
      mimeType: "image/png",
      buffer: Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
        "base64",
      ),
    });
    await edit.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText(/Task updated/)).toBeVisible();

    // Remove the image from the edit dialog; the preview disappears.
    await card.getByRole("button", { name: /view task details/i }).click();
    await view.getByRole("button", { name: "Edit" }).click();
    await expect(edit.getByTestId("task-image-preview")).toBeVisible();
    await edit.getByTestId("task-image-remove").click();
    await expect(edit.getByTestId("task-image-preview")).toHaveCount(0);
    await edit.getByRole("button", { name: "Save changes" }).click();
    // .first(): the replace-save toast above may still be stacked.
    await expect(page.getByText(/Task updated/).first()).toBeVisible();

    // The detail view no longer shows an image.
    await card.getByRole("button", { name: /view task details/i }).click();
    await expect(view.getByRole("img")).toHaveCount(0);
  });

  test("expense categories: create, edit and delete", async ({ page }) => {
    await signIn(page, admin.phone, admin.password);
    await gotoApp(page, "/app/expenses", /expenses/i);

    await page.getByRole("button", { name: "Categories", exact: true }).click();

    // Pre-clean leftovers from earlier runs (E2E Editing / E2E Edited).
    const catRow = page.locator("div.rounded-lg.border.px-3.py-2").filter({
      hasText: "E2E Edit",
    });
    while (await catRow.count()) {
      const before = await catRow.count();
      await catRow.first().getByTestId("cat-delete").click();
      await expect(catRow).toHaveCount(before - 1);
    }

    await page.getByPlaceholder("New category name…").fill("E2E Editing");
    await page.getByRole("button", { name: "Add" }).click();
    await expect(page.getByText('Category "E2E Editing" added')).toBeVisible();

    // Edit name/icon/color inline. (Row selector uses px-3 py-2 — the
    // rounded-lg/border classes alone also match the dialog shell ancestor.)
    const row = page
      .locator("div.rounded-lg.border.px-3.py-2")
      .filter({ hasText: "E2E Editing" })
      .first();
    await row.getByTestId("cat-edit").click();
    await page.getByTestId("cat-edit-name").fill("E2E Edited");
    await page.getByTestId("cat-edit-save").click();
    await expect(page.getByText('Category "E2E Edited" updated')).toBeVisible();

    // Delete the (unused) category.
    await page
      .locator("div.rounded-lg.border.px-3.py-2")
      .filter({ hasText: "E2E Edited" })
      .first()
      .getByTestId("cat-delete")
      .click();
    await expect(page.getByText('Category "E2E Edited" deleted')).toBeVisible();
    await page.keyboard.press("Escape");
  });

  test("deleting a predefined category disables the auto-seed; restore re-adds it", async ({ page }) => {
    await signIn(page, admin.phone, admin.password);
    await gotoApp(page, "/app/expenses", /expenses/i);
    // exact: the "Restore default categories" button also mentions it.
    await page.getByRole("button", { name: "Categories", exact: true }).click();

    // Pick a predefined category (fuel ships with the seed). The manager
    // also lists archived rows (badge, no buttons), so scope to ACTIVE fuel
    // rows via hasNotText — and to the dialog (page-wide class matches hit
    // elements behind it too).
    const dialog = page.getByRole("dialog");
    const activeFuel = dialog
      .locator("div.rounded-lg.border.px-3.py-2")
      .filter({ hasText: /fuel/i })
      .filter({ hasNotText: "archived" })
      .first();

    if (await activeFuel.isVisible().catch(() => false)) {
      // Archive it (seeded categories may hold expenses, which block
      // delete). Archiving a predefined category switches the auto-seed off.
      await activeFuel.getByTestId("cat-archive").click();
      await expect(activeFuel).toBeHidden();
    }

    // Reload: the auto-seed must NOT resurrect an active Fuel row.
    await page.reload();
    await page.getByRole("button", { name: "Categories", exact: true }).click();
    await expect(activeFuel).toBeHidden();

    // Restore re-adds/reactivates the defaults (button only shows while the
    // seed is off).
    await page.keyboard.press("Escape");
    await page.getByTestId("restore-template").click();
    await expect(
      page.getByText(/Restored \d+ default categories|already in place/),
    ).toBeVisible();
    await page.getByRole("button", { name: "Categories", exact: true }).click();
    await expect(activeFuel).toBeVisible();
    await page.keyboard.press("Escape");
  });

  test("cabinet status change offers the status template and zone operator (decline)", async ({ browser }) => {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await signIn(page, admin.phone, admin.password);
    await gotoApp(page, "/app/cabinets", /cabinets/i);
    // Search: leftover E2E rows from other specs can push EL-001 to a later
    // page of the paginated table.
    await page.getByPlaceholder("Search code, name, location…").fill("EL-001");
    const row = page.locator("tr").filter({ hasText: "EL-001" }).first();
    await expect(row).toBeVisible();
    await row.locator("button").filter({ hasText: /operational|maintenance|offline/ }).click();

    const prompt = page.getByTestId("status-task-prompt");
    await expect(prompt).toBeVisible();
    await choosePromptTemplate(page);
    await expect(prompt.getByTestId("prompt-template-name")).toContainText(TEMPLATE_NAME);
    await expect(prompt.getByRole("combobox")).toContainText("Demo Field Operator");
    await page.getByTestId("prompt-skip").click();
    await expect(prompt).toBeHidden();
    await ctx.close();
  });

  test("field operator changes status, reassigns the suggested task, and it appears on the board", async ({ browser }) => {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await signIn(page, fieldOp.phone, fieldOp.password);
    await gotoApp(page, "/app/cabinets", /cabinets/i);
    await page.getByPlaceholder("Search code, name, location…").fill("EL-001");
    const row2 = page.locator("tr").filter({ hasText: "EL-001" }).first();
    await row2.locator("button").filter({ hasText: /operational|maintenance|offline/ }).click();
    const prompt = page.getByTestId("status-task-prompt");
    await expect(prompt).toBeVisible();
    await choosePromptTemplate(page);
    // Default assignee is the zone's field operator…
    await expect(prompt.getByRole("combobox")).toContainText("Demo Field Operator");

    // …but the user can pick another team member instead.
    await prompt.getByRole("combobox").click();
    await page.getByPlaceholder("Search team members…").fill("Field Operator 2");
    await page.getByRole("option", { name: "Field Operator 2" }).first().click();
    await page.getByTestId("prompt-title").fill("fuse box smoke reported");
    await page.getByTestId("prompt-create").click();
    await expect(page.getByText(/Task created for/)).toBeVisible();
    await expect(prompt).toBeHidden();

    // The task exists, assigned to the picked operator. The Tasks page
    // defaults to the board (cards, no <tr>) — switch to List first.
    await gotoApp(page, "/app/tasks", /tasks/i);
    await page.getByRole("button", { name: "List" }).click();
    const created = page.locator("tr").filter({ hasText: "fuse box smoke reported" });
    await expect(created.first()).toBeVisible();
    await expect(created.first()).toContainText("Field Operator 2");
    await ctx.close();
  });

  test("switch status change offers a task from the assigned template", async ({ page }) => {
    await signIn(page, admin.phone, admin.password);
    await gotoApp(page, "/app/network", /tv cables/i);

    await page.getByRole("tab", { name: "Switches" }).click();
    const row = page.locator("tr").filter({ hasText: "SW-000001" }).first();
    await expect(row).toBeVisible();

    // Two-phase save guarantees a real status change. The switch may be
    // left Archived by a previous run, so first restore it to Active (skip
    // the prompt), then archive (skip), then suspend — the prompt must
    // appear for the suspended status.
    const dialog = page.getByRole("dialog");
    const openEdit = async () => {
      await row.getByTitle("Edit switch").click();
      await expect(dialog).toBeVisible();
    };
    const setSwitchStatus = async (status: string) => {
      await openEdit();
      await dialog.getByRole("combobox").last().click();
      await page.getByRole("option", { name: status }).click();
      await dialog.getByRole("button", { name: "Save changes" }).click();
      // The prompt mounts asynchronously after the save — poll for it
      // (a single isVisible() snapshot races the dialog swap).
      const prompt = page.getByTestId("status-task-prompt");
      const appeared = await prompt
        .waitFor({ state: "visible", timeout: 5000 })
        .then(() => true)
        .catch(() => false);
      if (appeared) {
        await choosePromptTemplate(page);
        await prompt.getByTestId("prompt-skip").click();
        await expect(prompt).toBeHidden();
      } else {
        await expect(dialog).toBeHidden();
      }
    };

    // Normalize from whatever state a previous run left behind.
    await setSwitchStatus("Active");
    const saveAndHandlePrompt = async () => {
      await dialog.getByRole("button", { name: "Save changes" }).click();
      const prompt = page.getByTestId("status-task-prompt");
      await expect(prompt).toBeVisible();
      return prompt;
    };

    await setSwitchStatus("Archived");

    await openEdit();
    await dialog.getByRole("combobox").last().click();
    await page.getByRole("option", { name: "Suspended" }).click();
    const p2 = await saveAndHandlePrompt();
    await choosePromptTemplate(page);
    await expect(p2.getByTestId("prompt-status")).toHaveText("Suspended");
    await p2.getByTestId("prompt-skip").click();
    await expect(p2).toBeHidden();
  });

  test("office operator sees categories read-only and cannot open the template manager", async ({ page }) => {
    await signIn(page, officeOp.phone, officeOp.password);
    await gotoApp(page, "/app/expenses", /expenses/i);
    await page.getByRole("button", { name: "Categories", exact: true }).click();
    // Backend category mutations require canManageSettings (admins only),
    // so the manage input must NOT render for an office operator — the
    // dialog is a read-only list ("configured by your admins").
    await expect(page.getByPlaceholder("New category name…")).toHaveCount(0);
    await expect(page.getByText("Categories configured by your admins.")).toBeVisible();
    await page.keyboard.press("Escape");

    await gotoApp(page, "/app/tasks", /tasks/i);
    await expect(page.getByRole("button", { name: "New task" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Templates" })).toBeHidden();
  });

  test("customer and collector see no Cabinets or Expenses in their navigation", async ({ browser }) => {
    // Fresh context per user — the sign-out dance flaked (sign-in button
    // detach) when reusing one page across sessions.
    for (const who of ["customer", "collector"] as const) {
      const ctx = await browser.newContext();
      const page = await ctx.newPage();
      await signIn(page, CREDENTIALS[who].phone, CREDENTIALS[who].password);
      await gotoApp(page, "/app", who === "customer" ? /my account/i : /overview/i);
      await expect(page.locator("aside").getByRole("link", { name: "Cabinets" })).toHaveCount(0);
      await expect(page.locator("aside").getByRole("link", { name: "Expenses" })).toHaveCount(0);
      await ctx.close();
    }
  });
});
