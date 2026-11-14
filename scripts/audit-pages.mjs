/**
 * Page audit: visits every screen, collects console errors / failed requests /
 * near-empty renders. Complements the screenshot capture for visual review.
 */
import { chromium } from "@playwright/test";

const BASE = process.env.BASE_URL ?? "http://localhost:5173";
const OWNER_PHONE = process.env.OWNER_PHONE ?? "+96176683661";
const OWNER_PASSWORD = process.env.OWNER_PASSWORD ?? "qqqq1111";

const PAGES = [
  ["overview", "/app"],
  ["cabinets", "/app/cabinets"],
  ["clients", "/app/clients"],
  ["network-cables", "/app/network"],
  ["map", "/app/map"],
  ["readings", "/app/readings"],
  ["ai-uploads", "/app/uploads"],
  ["bills", "/app/bills"],
  ["collections", "/app/collections"],
  ["users", "/app/users"],
  ["settings", "/app/settings"],
  ["expenses", "/app/expenses"],
  ["tasks", "/app/tasks"],
  ["ai-analyst", "/app/analyst"],
  ["history", "/app/history"],
  ["cron-jobs", "/app/jobs"],
  ["tenant-role-guard", "/app/tenants"],
];

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

const issues = [];
page.on("console", (msg) => {
  if (msg.type() === "error") issues.push(`[console.error] ${page.url()}: ${msg.text().slice(0, 200)}`);
});
page.on("pageerror", (err) => issues.push(`[pageerror] ${page.url()}: ${String(err).slice(0, 200)}`));
page.on("requestfailed", (req) => {
  if (!req.url().includes("convex.cloud")) issues.push(`[requestfailed] ${req.url().slice(0, 120)}`);
});

// sign in
await page.goto(`${BASE}/auth`, { waitUntil: "domcontentloaded" });
await page.getByLabel(/phone/i).fill(OWNER_PHONE);
await page.getByLabel(/password/i).first().fill(OWNER_PASSWORD);
await page.getByRole("button", { name: /sign in/i }).click();
await page.waitForURL("**/app", { timeout: 15_000 });
console.log("signed in");

for (const [name, path] of PAGES) {
  const before = issues.length;
  await page.goto(`${BASE}${path}`, { waitUntil: "domcontentloaded", timeout: 20_000 });
  await page.waitForTimeout(2200);
  const bodyText = await page.locator("body").innerText().catch(() => "");
  const bodyLen = bodyText.length;
  const newIssues = issues.slice(before);
  const expectedTenantGuard = path === "/app/tenants" && /access denied|not authorized/i.test(bodyText);
  const status = newIssues.length === 0 && (bodyLen > 300 || expectedTenantGuard) ? "ok  " : "WARN";
  console.log(`${status} ${name.padEnd(15)} text=${bodyLen}${newIssues.length ? ` issues=${newIssues.length}` : ""}`);
  for (const i of newIssues.slice(0, 3)) console.log(`      ${i}`);
}

await browser.close();
