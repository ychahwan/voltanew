import { Page, expect, type Locator } from "@playwright/test";

/** Fixed demo credentials (seeded by `bun run demo:create`). */
export const CREDENTIALS = {
  tenantAdmin: { phone: "+9613111101", password: "temp-1101-demo" },
  officeOperator: { phone: "+9613111102", password: "temp-1102-demo" },
  fieldOperator: { phone: "+9613111103", password: "temp-1103-demo" },
  collector: { phone: "+9613111104", password: "temp-1104-demo" },
  customer: { phone: "+9613111105", password: "temp-1105-demo" },
} as const;

let counter = 0;

/** Unique valid E.164 phone per call (safe against a shared dev backend). */
export function uniquePhone(prefix = "+96131"): string {
  counter += 1;
  const n = (Date.now() % 100000) * 10 + counter;
  return `${prefix}${String(n).padStart(7, "0").slice(-7)}`;
}

/** Sign in from the /auth page and wait for the app shell. */
export async function signIn(page: Page, phone: string, password: string) {
  await page.goto("/auth");
  // If a stale session auto-redirected to the app, sign out first.
  if (!page.url().includes("/auth")) {
    await signOutIfNeeded(page);
    await page.goto("/auth");
  }
  await page.getByPlaceholder("+961 3 123 456").fill(phone);
  await page.getByPlaceholder("••••••••").fill(password);
  await page.getByRole("button", { name: /sign in/i }).click();
  await page
    .waitForURL(/\/app|changePassword/, { timeout: 20_000 })
    .catch(() => {});
}

export async function signOutIfNeeded(page: Page) {
  await page.goto("/");
  const signOut = page.getByTitle("Sign out").first();
  if (await signOut.isVisible().catch(() => false)) {
    await signOut.click();
  } else {
    const mobile = page.getByRole("button", { name: /^sign out$/i }).first();
    if (await mobile.isVisible().catch(() => false)) await mobile.click();
  }
  await page.waitForTimeout(500);
}

/** Navigate to an /app route via the desktop sidebar and wait for the page heading. */
export async function gotoApp(page: Page, path: string, heading: string | RegExp) {
  await page.goto(path);
  await expect(
    page.getByRole("heading", { name: heading, level: 1 }),
  ).toBeVisible();
}

/**
 * Open the nth Radix Select inside `scope` and pick an option by visible
 * text. Radix renders options in a portal, so lookup is page-wide.
 */
export async function pickRadix(page: Page, scope: Locator, nth: number, option: string) {
  await scope.getByRole("combobox").nth(nth).click();
  await page.getByRole("option", { name: option }).first().click();
}
