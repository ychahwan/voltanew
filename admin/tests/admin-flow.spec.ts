/**
 * Repeatable admin smoke suite. Run against a live local stack:
 *
 *   vite dev server on :5174 (pnpm --filter admin dev)
 *   admin-api on :8100       (uvicorn app.main:app --port 8100)
 *   Supabase Postgres on :54322
 *
 * The suite creates its own ticket ("SMOKE <runid>") and replies inside it,
 * verifies persistence via the admin API (authority for persistence claims),
 * and cleans up what it created — safe to re-run at any time.
 *
 *   pnpm --filter admin test:e2e
 */
import { expect, test, type Page } from "@playwright/test";

const ADMIN_EMAIL = "admin@sanad.dev";
const ADMIN_PASSWORD = "sanad-admin";
const API = "http://localhost:8100";
const RUN = `SMOKE ${new Date().toISOString().slice(0, 16)}`;

let token: string;

/** REST helper against the admin-api (authority for persistence claims). */
async function api(
  method: string,
  path: string,
  body?: unknown,
): Promise<{ status: number; json: unknown }> {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json: unknown = await res.json().catch(() => null);
  return { status: res.status, json };
}

test.beforeAll(async () => {
  const res = await fetch(`${API}/admin/auth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
  });
  expect(res.status).toBe(200);
  token = ((await res.json()) as { access_token: string }).access_token;
});

async function login(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Password").fill(ADMIN_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/overview/);
}

test("login → overview KPIs with live data", async ({ page }) => {
  await login(page);
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  await expect(page.getByText("Requests (7d)")).toBeVisible();
  await expect(page.locator(".card .value").first()).toBeVisible();
});

test("requests page lists filters", async ({ page }) => {
  await login(page);
  await page.getByRole("link", { name: "Requests" }).click();
  await expect(page).toHaveURL(/\/requests/);
  await expect(page.getByRole("heading", { name: "Requests" })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Status" })).toBeVisible();
});

test("reports page renders summary", async ({ page }) => {
  await login(page);
  await page.getByRole("link", { name: "Reports" }).click();
  await expect(page).toHaveURL(/\/reports/);
  await expect(page.getByRole("heading", { name: "Reports" })).toBeVisible();
});

test("support ticket thread: create, reply, persist across reload", async ({ page }) => {
  await login(page);
  await page.getByRole("link", { name: "Support" }).click();
  await expect(page).toHaveURL(/\/support/);

  // Create the smoke ticket via the UI.
  await page.getByRole("button", { name: "New ticket" }).click();
  await page.getByLabel("Subject").fill(RUN);
  await page.getByLabel("Details").fill("End-to-end thread check");
  await page.getByRole("button", { name: "Create ticket" }).click();
  const row = page.getByRole("row", { name: /SMOKE/ });
  await expect(row).toBeVisible();

  // Open the thread drawer and send a reply.
  await row.getByRole("button", { name: "Thread" }).click();
  const drawer = page.getByRole("dialog", { name: "Ticket thread" });
  await expect(drawer).toBeVisible();
  await drawer.getByLabel("Reply").fill("Smoke reply — thread persistence check");
  await drawer.getByRole("button", { name: "Send reply" }).click();
  await expect(drawer.getByText("Smoke reply — thread persistence check")).toBeVisible();
  await drawer.getByRole("button", { name: "Close" }).click();

  // Persistence: straight from the API (single source of truth).
  const tickets = (await api("GET", "/admin/support/tickets")).json as Array<{
    id: string;
    subject: string;
  }>;
  const mine = tickets.find((t) => t.subject === RUN);
  expect(mine).toBeDefined();
  const { json: messages } = await api(
    "GET",
    `/admin/support/tickets/${mine!.id}/messages`,
  );
  const thread = messages as Array<{ body: string; author_admin: string }>;
  expect(thread).toHaveLength(1);
  expect(thread[0].body).toBe("Smoke reply — thread persistence check");
  expect(thread[0].author_admin).toBe(ADMIN_EMAIL);

  // And it survives a page reload.
  await page.reload();
  await expect(page.getByRole("row", { name: /SMOKE/ })).toBeVisible();
});

test.afterAll(async () => {
  // Self-cleanup: delete smoke tickets + messages from this and prior runs.
  const { execSync } = await import("node:child_process");
  try {
    execSync(
      `docker exec sanad-local-db-1 psql -U postgres -d postgres -c ` +
        `"DELETE FROM support_messages WHERE ticket_id IN (SELECT id FROM support_tickets WHERE subject LIKE 'SMOKE %'); ` +
        `DELETE FROM support_tickets WHERE subject LIKE 'SMOKE %';"`,
      { stdio: "ignore" },
    );
  } catch {
    // docker not available in some environments; leave data, don't fail the suite.
  }
});
