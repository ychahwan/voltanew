import { test, expect, Page } from "@playwright/test";
import { signIn, uniquePhone } from "./utils";

// Deterministic demo credentials (created by `convex run demo:createDummyData`)
const TENANT_ADMIN = { phone: "+9613111101", password: "temp-1101-demo" };
const OFFICE_OP = { phone: "+9613111102", password: "temp-1102-demo" };
const FIELD_OP = { phone: "+9613111103", password: "temp-1103-demo" };
const COLLECTOR = { phone: "+9613111104", password: "temp-1104-demo" };
const CUSTOMER = { phone: "+9613111105", password: "temp-1105-demo" };

const ALL_NAV = [
  "Overview",
  "Cabinets",
  "Clients",
  "Users",
  "TV Cables & Switches",
  "Readings",
  "Bills",
  "Collections",
  "Expenses",
  "Tasks",
  "Settings",
];

async function expectNav(page: Page, items: string[]) {
  for (const item of items) {
    await expect(
      page.getByRole("link", { name: item, exact: true }).first(),
    ).toBeVisible();
  }
}

test.beforeEach(async ({ page }) => {
  await page.context().clearCookies();
});

test.describe("Tenant Admin profile", () => {
  test("signs in, sees full navigation, lands on overview", async ({ page }) => {
    await signIn(page, TENANT_ADMIN.phone, TENANT_ADMIN.password);
    await expect(page).toHaveURL(/\/app/);
    await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
    await expectNav(page, ALL_NAV);
    await expect(page.getByText("Tenant Admin").first()).toBeVisible();
  });

  test("creates a cabinet end-to-end", async ({ page }) => {
    await signIn(page, TENANT_ADMIN.phone, TENANT_ADMIN.password);
    await page.getByRole("link", { name: "Cabinets", exact: true }).click();
    await page.getByRole("button", { name: /new cabinet/i }).click();
    const cabinetCode = `E2E-${Date.now() % 100000}`;
    await page.getByPlaceholder("TV-A").fill(cabinetCode);
    await page.getByPlaceholder("TV Cabinet A").fill("E2E Cabinet");
    await page.getByPlaceholder("Main street, bldg 12").fill("E2E location");
    await page.getByRole("button", { name: /create cabinet/i }).click();
    await expect(page.getByText("Cabinet created")).toBeVisible();
    await expect(page.getByText("E2E Cabinet").first()).toBeVisible();

    // The suite uses a shared demo tenant. Remove this isolated test fixture
    // so every run does not leave another E2E-* cabinet in the real directory.
    await page.getByPlaceholder("Search cabinet code or name…").fill(cabinetCode);
    const createdRow = page.getByRole("row").filter({ hasText: cabinetCode });
    await expect(createdRow).toHaveCount(1);
    await createdRow.getByRole("button", { name: "Delete cabinet" }).click();
    await page.getByTestId("delete-cabinet-confirm").click();
    await expect(createdRow).toHaveCount(0);
  });

  test("creates a client and sees it in the list", async ({ page }) => {
    await signIn(page, TENANT_ADMIN.phone, TENANT_ADMIN.password);
    await page.getByRole("link", { name: "Clients", exact: true }).click();
    await page.getByRole("button", { name: /new client/i }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("textbox").nth(0).fill("E2E"); // first name
    await dialog.getByRole("textbox").nth(1).fill("Tester"); // family
    await dialog.getByPlaceholder("Bldg 12, 3rd floor").fill("Bldg 99, test floor");
    await dialog.getByRole("button", { name: /create client/i }).click();
    await expect(page.getByText("Client created")).toBeVisible();
    // Thousands of seeded clients are paginated client-side — the new row
    // sits on a later page, so search to bring it into view.
    await page.getByPlaceholder("Search name, code, phone or address…").fill("E2E Tester");
    await expect(page.getByText("E2E Tester").first()).toBeVisible();

    // Balance filter: a fresh client owes nothing, so "Due > 0" excludes
    // them from the table.
    await page.getByRole("combobox", { name: "Balance" }).selectOption("due");
    await expect(page.getByText("E2E Tester")).toHaveCount(0);
  });

  test("filters clients with the writable cabinet combobox", async ({ page }) => {
    await signIn(page, TENANT_ADMIN.phone, TENANT_ADMIN.password);
    await page.getByRole("link", { name: "Clients", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Clients", level: 1 })).toBeVisible();

    // The cabinet filter is a writable combobox (SearchCombobox): trigger
    // shows the "all" placeholder, the popover exposes a search input.
    const combo = page.getByTestId("client-cabinet-filter");
    await expect(combo).toContainText("Cabinet: all");
    await combo.click();
    const search = page.locator("[cmdk-input]");
    await search.waitFor({ state: "visible", timeout: 5_000 });
    await search.fill("EL-");
    await page.getByRole("option").filter({ hasText: "EL-" }).first().click();

    // Selecting a cabinet filters the table to that cabinet's clients.
    await expect(combo).not.toContainText("Cabinet: all");
    await expect(page.getByRole("table")).toBeVisible();
    // Clear via the × action and confirm the placeholder returns.
    await combo.getByRole("button", { name: /clear selection/i }).click();
    await expect(combo).toContainText("Cabinet: all");
  });

  test("views the seeded bills with status and totals", async ({ page }) => {
    await signIn(page, TENANT_ADMIN.phone, TENANT_ADMIN.password);
    await page.getByRole("link", { name: "Bills", exact: true }).click();
    await expect(page.getByRole("columnheader", { name: "Total" })).toBeVisible();
    // Bills show a derived payment state (paid / partial / due / overdue) or the
    // "No payments yet" fallback — both prove the Paid/Due column is live-derived,
    // not raw DB status text. (Scoped to tbody: hidden <option> elements also match.)
    await expect(
      page
        .locator("tbody")
        .getByText(/paid|partial|due|overdue|settling|no payments yet/i)
        .first(),
    ).toBeVisible();

    // "Due > 0" filter narrows to bills with an outstanding balance and
    // still shows the period's open bills (the seeded dataset has many).
    // exact: "Overdue" also contains "Due".
    await page.getByRole("combobox", { name: "Due", exact: true }).selectOption("due");
    await expect(page.locator("tbody tr").first()).toBeVisible();
  });

  test("accesses settings: currency, fees, station status, AI agent", async ({ page }) => {
    await signIn(page, TENANT_ADMIN.phone, TENANT_ADMIN.password);
    await page.getByRole("link", { name: "Settings", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
    await expect(page.getByText("Default TV cable fee")).toBeVisible();
    await expect(page.getByText("Price per kWh")).toBeVisible();
    await expect(page.getByText("Station status", { exact: true })).toBeVisible();
    await expect(page.getByText("USD ($)")).toBeVisible();
    // AI agent customization (Gemini) — model is free text, default shown.
    await expect(page.getByText(/AI agent \(meter photo reading/i)).toBeVisible();
    await expect(page.getByTestId("ai-model")).toBeVisible();
    // WhatsApp (Meta Cloud API) credentials card exists and starts unsaved.
    await expect(page.getByText("WhatsApp messages (Meta Cloud API)")).toBeVisible();
    await expect(page.getByTestId("wa-status")).toContainText(
      /No credentials saved/i,
    );
  });

  test("saves and clears WhatsApp (Meta Cloud API) credentials in settings", async ({ page }) => {
    await signIn(page, TENANT_ADMIN.phone, TENANT_ADMIN.password);
    await page.getByRole("link", { name: "Settings", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();

    // Invalid phone-number ID is rejected by the backend.
    await page.getByTestId("wa-phone-id").fill("BOGUS");
    await page.getByTestId("wa-token").fill("abc");
    await page.getByTestId("wa-from").fill("+14155238886");
    await page.getByRole("button", { name: /save settings/i }).click();
    await expect(
      page.getByText(/phone number ID must be the numeric ID|tokens from Meta start with/i).first(),
    ).toBeVisible({ timeout: 10_000 });

    // Valid credentials save and the saved hint appears; fields reset.
    const phoneId = String(100000000000000 + Math.floor(Math.random() * 899999999999999));
    const token = "EAA" + Math.random().toString(16).slice(2).padEnd(24, "0").slice(0, 24);
    await page.getByTestId("wa-phone-id").fill(phoneId);
    await page.getByTestId("wa-token").fill(token);
    await page.getByTestId("wa-from").fill("+14155238886");
    await page.getByRole("button", { name: /save settings/i }).click();
    await expect(page.getByText(/Settings saved/).first()).toBeVisible();
    await expect(page.getByTestId("wa-status")).toContainText(
      /Credentials are saved/i,
    );
    await expect(page.getByTestId("wa-clear")).toBeVisible();

    // Clearing removes them after a save.
    await page.getByTestId("wa-clear").click();
    await page.getByRole("button", { name: /save settings/i }).click();
    await expect(page.getByText(/Settings saved/).first()).toBeVisible();
    await expect(page.getByTestId("wa-status")).toContainText(
      /No credentials saved/i,
    );
  });

  test("selects an appearance theme and it applies app-wide", async ({ page }) => {
    await signIn(page, TENANT_ADMIN.phone, TENANT_ADMIN.password);
    await page.getByRole("link", { name: "Settings", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
    await expect(page.getByTestId("theme-hint")).toBeVisible();

    // Pick Ocean Breeze from the picker and save.
    await page.getByTestId("theme-trigger").click();
    await page.getByRole("option", { name: /Ocean Breeze/i }).click();
    await page.getByRole("button", { name: /save settings/i }).click();
    await expect(page.getByText(/Settings saved/).first()).toBeVisible();
    // AppShell mirrors the saved theme onto <html data-theme>.
    await expect(page.locator("html")).toHaveAttribute("data-theme", "ocean", {
      timeout: 10_000,
    });

    // Restore the default so other tests keep the default look.
    await page.getByTestId("theme-trigger").click();
    await page.getByRole("option", { name: /^Perpetuity$/ }).click();
    await page.getByRole("button", { name: /save settings/i }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "perpetuity", {
      timeout: 10_000,
    });
  });

  test("sees pending collections awaiting review", async ({ page }) => {
    await signIn(page, TENANT_ADMIN.phone, TENANT_ADMIN.password);
    await page.getByRole("link", { name: "Collections", exact: true }).click();
    await expect(page.getByText(/review collected payments/i)).toBeVisible();
    await expect(page.getByText("pending").first()).toBeVisible();
  });

  // Tenancy is platform-managed: a tenant admin never sees other workspaces
  // (no header switcher, no New tenant button, no tenant picker in dialogs).
  test("cannot see tenants or create one (platform-managed)", async ({ page }) => {
    await signIn(page, TENANT_ADMIN.phone, TENANT_ADMIN.password);
    await page.getByRole("link", { name: "Users", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Users", level: 1 })).toBeVisible();
    await expect(page.getByTestId("workspace-switcher")).toHaveCount(0);
    await expect(page.getByRole("button", { name: /new tenant/i })).toHaveCount(0);
    await expect(page.getByTestId("new-user-tenant")).toHaveCount(0);
  });

  test("creates a user with a temp password; that user is forced to change it", async ({
    page,
  }) => {
    const phone = uniquePhone();
    const tempPassword = "temp-e2e-1234";

    await signIn(page, TENANT_ADMIN.phone, TENANT_ADMIN.password);
    await page.getByRole("link", { name: "Users", exact: true }).click();
    await page.getByRole("button", { name: /new user/i }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("textbox").nth(0).fill("E2E New User");
    await dialog.getByPlaceholder("+961 3 123 456").fill(phone);
    await dialog.getByPlaceholder("min 8 chars").fill(tempPassword);
    await dialog.getByRole("button", { name: /create user/i }).click();
    // Assert on the success toast: the paginated table reorders/races the
    // reactive query, and the sign-in below already proves the credentials
    // actually work.
    await expect(page.getByText(/User created/).first()).toBeVisible();

    // The new user signs in with the temp password and is forced to change it.
    await page.evaluate(() => localStorage.clear());
    await page.context().clearCookies();
    await signIn(page, phone, tempPassword);
    await expect(page.getByText("Set a new password")).toBeVisible();
    await page.getByLabel("Current (temporary) password").fill(tempPassword);
    await page.getByLabel("New password", { exact: true }).fill("my-new-secure-pass");
    await page.getByLabel("Confirm new password").fill("my-new-secure-pass");
    await page.getByRole("button", { name: /save & continue/i }).click();
    await expect(page).toHaveURL(/\/app/);
    await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  });
});

test.describe("Office Operator profile", () => {
  test("sees operator-scoped navigation (no Settings/Collections/Readings)", async ({ page }) => {
    await signIn(page, OFFICE_OP.phone, OFFICE_OP.password);
    await expect(page).toHaveURL(/\/app/);
    await expectNav(page, ["Overview", "Cabinets", "Clients", "TV Cables & Switches", "Bills"]);
    await expect(page.getByRole("link", { name: "Settings", exact: true })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Collections", exact: true })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Readings", exact: true })).toHaveCount(0);
  });

  test("sees Expenses (operators manage expenses) but not Readings", async ({ page }) => {
    await signIn(page, OFFICE_OP.phone, OFFICE_OP.password);
    await expectNav(page, ["Expenses"]);
    await expect(page.getByRole("link", { name: "Readings", exact: true })).toHaveCount(0);
  });

  test("can add a client (core operator duty)", async ({ page }) => {
    await signIn(page, OFFICE_OP.phone, OFFICE_OP.password);
    await page.getByRole("link", { name: "Clients", exact: true }).click();
    const name = `Op${Date.now() % 10000}`;
    await page.getByRole("button", { name: /new client/i }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("textbox").nth(0).fill(name);
    await dialog.getByPlaceholder("Bldg 12, 3rd floor").fill("Bldg 5, office floor");
    await dialog.getByRole("button", { name: /create client/i }).click();
    await expect(page.getByText("Client created")).toBeVisible();
  });

  test("is redirected away from admin-only routes (403)", async ({ page }) => {
    await signIn(page, OFFICE_OP.phone, OFFICE_OP.password);
    await expect(page).toHaveURL(/\/app/);
    await page.goto("/app/settings");
    await expect(page).toHaveURL(/\/403/);
    await expect(page.getByText("Access denied")).toBeVisible();
  });
});

test.describe("Field Operator profile", () => {
  test("sees readings + network but no clients/settings/collections", async ({ page }) => {
    await signIn(page, FIELD_OP.phone, FIELD_OP.password);
    await expect(page).toHaveURL(/\/app/);
    await expectNav(page, ["Overview", "Cabinets", "TV Cables & Switches", "Readings", "Bills"]);
    await expect(page.getByRole("link", { name: "Clients", exact: true })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Settings", exact: true })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Collections", exact: true })).toHaveCount(0);
  });

  test("sees Tasks in nav but not Expenses", async ({ page }) => {
    await signIn(page, FIELD_OP.phone, FIELD_OP.password);
    await expectNav(page, ["Tasks"]);
    await expect(page.getByRole("link", { name: "Expenses", exact: true })).toHaveCount(0);
  });

  test("records a kWh reading for the consumption switch", async ({ page }) => {
    await signIn(page, FIELD_OP.phone, FIELD_OP.password);
    await page.getByRole("link", { name: "Readings", exact: true }).click();
    await page.getByRole("button", { name: /record reading/i }).click();
    const dialog = page.getByRole("dialog");

    // The dialog has a Month select and a Switch combobox (SearchCombobox:
    // trigger [role=combobox] "Select switch…", popover input "Search switch
    // or client…"). Open the popover, then pick the consumption switch (SW-002).
    await dialog
      .locator('[role="combobox"]')
      .filter({ hasText: "Select switch" })
      .click();
    // Scope to the popover's cmdk input: the page behind the dialog also has
    // a "Search switch or client…" combobox in its toolbar.
    const searchInput = page.locator('[cmdk-input]');
    await searchInput.waitFor({ state: "visible", timeout: 5_000 });
    await searchInput.fill("SW-");
    const option = page.getByRole("option").filter({ hasText: /SW-/ }).first();
    await option.click();
    const switchCode = (await option.textContent())?.split(" — ")[0]?.trim() ?? "SW";

    await dialog.getByPlaceholder("10370").fill("10500");
    await dialog.getByRole("button", { name: /save reading/i }).click();

    // Duplicate periods are rejected server-side; accept either the success
    // toast or the duplicate error so the test stays re-runnable.
    await expect(
      page.getByText(/reading recorded|already exists/i).first(),
    ).toBeVisible({ timeout: 10_000 });

    // The reading appears in the current period table when it succeeded.
    if (await page.getByText("Reading recorded").isVisible().catch(() => false)) {
      await expect(page.getByText(switchCode).first()).toBeVisible();
    }
  });

  test("cannot access collections (403)", async ({ page }) => {
    await signIn(page, FIELD_OP.phone, FIELD_OP.password);
    await expect(page).toHaveURL(/\/app/);
    await page.goto("/app/collections");
    await expect(page).toHaveURL(/\/403/);
  });
});

test.describe("Collector profile", () => {
  test("sees collections + bills but no admin pages", async ({ page }) => {
    await signIn(page, COLLECTOR.phone, COLLECTOR.password);
    await expect(page).toHaveURL(/\/app/);
    await expectNav(page, ["Overview", "Bills", "Collections"]);
    await expect(page.getByRole("link", { name: "Settings", exact: true })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Clients", exact: true })).toHaveCount(0);
  });

  test("records a collection on an open bill", async ({ page }) => {
    test.setTimeout(90_000);
    // Deterministic setup: create a fresh client + TV cable (as admin), then
    // generate bills for the current month. The new client has no bill yet,
    // so generation always creates one — the test stays re-runnable.
    const cableCode = `E2EC-${Date.now() % 100000}`;
    const clientName = `Col${Date.now() % 10000}`;
    await signIn(page, TENANT_ADMIN.phone, TENANT_ADMIN.password);

    await page.getByRole("link", { name: "Clients", exact: true }).click();
    await page.getByRole("button", { name: /new client/i }).click();
    const clientDialog = page.getByRole("dialog");
    await clientDialog.getByRole("textbox").nth(0).fill(clientName);
    await clientDialog.getByPlaceholder("Bldg 12, 3rd floor").fill("Bldg 1, test");
    await clientDialog.getByRole("button", { name: /create client/i }).click();
    await expect(page.getByText("Client created")).toBeVisible();

    await page.getByRole("link", { name: "TV Cables & Switches", exact: true }).click();
    await page.getByRole("button", { name: /new tv cable/i }).click();
    const cableDialog = page.getByRole("dialog");
    await cableDialog.getByRole("combobox").filter({ hasText: /select client/i }).click();
    // Exact name: a loose "Col" search matches older Col* clients from
    // previous runs, the cable attaches to one of them, and generation then
    // creates no bill for this fresh client (toast says "Generated 0").
    await cableDialog.locator("[cmdk-input]").fill(clientName);
    await page.getByRole("option").filter({ hasText: clientName }).first().click();
    await cableDialog.getByRole("combobox").filter({ hasText: /select cabinet/i }).click();
    await page.getByRole("option").first().click();
    await cableDialog.getByPlaceholder("TVC-010").fill(cableCode);
    await cableDialog.getByRole("button", { name: /save|create/i }).click();
    await expect(page.getByText(/cable .* (created|added)|TV cable created/i).first()).toBeVisible();

    await page.getByRole("link", { name: "Bills", exact: true }).click();
    await page.getByRole("button", { name: /generate bills/i }).click();
    // The page subscribes to a multi-thousand-row bills query; under load the
    // toast can land past the default 10s (measured 5s best case).
    await expect(page.getByText(/Generated [1-9]\d* bill/i).first()).toBeVisible({
      timeout: 30_000,
    });

    // Collect from the new client's fresh open bill. Search for the client
    // created earlier — the first "open" bill may belong to a seeded client
    // whose bill already has a pending collection (collectable = 0, button
    // disabled forever).
    await page.evaluate(() => localStorage.clear());
    await page.context().clearCookies();
    await signIn(page, COLLECTOR.phone, COLLECTOR.password);
    await page.getByRole("link", { name: "Bills", exact: true }).click();
    await page.getByRole("combobox", { name: "Status" }).selectOption("due");
    await page.getByPlaceholder("Search client…").fill(clientName);
    await page.getByRole("button", { name: "Collect", exact: true }).first().click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: /record collection/i })
      .click();
    await expect(
      page.getByText(/collection recorded|pending admin approval/i).first(),
    ).toBeVisible();
  });

  test("has no approve buttons on the collections page", async ({ page }) => {
    await signIn(page, COLLECTOR.phone, COLLECTOR.password);
    await page.getByRole("link", { name: "Collections", exact: true }).click();
    await expect(page.getByRole("button", { name: /approve/i })).toHaveCount(0);
  });
});

test.describe("Customer profile", () => {
  test("sees customer portal without staff pages", async ({ page }) => {
    await signIn(page, CUSTOMER.phone, CUSTOMER.password);
    await expect(page).toHaveURL(/\/app/);
    await expect(page.getByRole("heading", { name: "My account" })).toBeVisible();
    await expect(page.getByText("Balance due")).toBeVisible();
    await expectNav(page, ["Overview", "Bills"]);
    await expect(page.getByRole("link", { name: "Cabinets", exact: true })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Settings", exact: true })).toHaveCount(0);
  });

  test("views own bills without admin/collector actions", async ({ page }) => {
    await signIn(page, CUSTOMER.phone, CUSTOMER.password);
    await page.getByRole("link", { name: "Bills", exact: true }).click();
    await expect(page.getByRole("button", { name: /generate bills/i })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Collect", exact: true })).toHaveCount(0);
  });

  test("cannot access admin routes (403)", async ({ page }) => {
    await signIn(page, CUSTOMER.phone, CUSTOMER.password);
    await expect(page).toHaveURL(/\/app/);
    await page.goto("/app/clients");
    await expect(page).toHaveURL(/\/403/);
    await page.goto("/app/settings");
    await expect(page).toHaveURL(/\/403/);
  });
});
