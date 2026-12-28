import { test, expect } from "@playwright/test";

test.describe("Authentication (all profiles)", () => {
  test("landing page renders with hero and CTAs", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Run your entire utility");
    await expect(page.getByRole("link", { name: /get started/i }).first()).toBeVisible();
    await expect(page.getByText("100k+")).toBeVisible();
    await expect(page.getByText("USD + LBP")).toBeVisible();
  });

  test("protected route preserves returnTo while the backend is unavailable", async ({ page }) => {
    await page.routeWebSocket(/\/api\/[^/]+\/sync$/, (socket) => socket.close());
    await page.goto("/app/clients?status=active");
    await expect(page).toHaveURL((url) =>
      url.pathname === "/auth" && url.searchParams.get("returnTo") === "/app/clients?status=active",
    );
  });

  test("sign-in rejects invalid credentials", async ({ page }) => {
    await page.goto("/auth");
    await page.getByPlaceholder("+961 3 123 456").fill("+9613000000");
    await page.getByPlaceholder("••••••••").fill("wrongpassword");
    await page.getByRole("button", { name: /sign in/i }).click();
    // Expect an error message and to stay on /auth
    await expect(page.locator("text=/invalid|incorrect|failed/i").first()).toBeVisible({ timeout: 15_000 });
    await expect(page).toHaveURL(/\/auth/);
  });

  test("sign-in validates phone format client-side (required fields)", async ({ page }) => {
    await page.goto("/auth");
    const submit = page.getByRole("button", { name: /sign in/i });
    await expect(submit).toBeDisabled();
    await page.getByPlaceholder("+961 3 123 456").fill("+9613123456");
    await expect(submit).toBeDisabled();
    await page.getByPlaceholder("••••••••").fill("somepassword");
    await expect(submit).toBeEnabled();
  });
});
