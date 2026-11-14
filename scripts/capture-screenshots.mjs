/**
 * Capture screenshots of every Volta screen for visual review.
 * Usage: BASE_URL=http://localhost:5199 node scripts/capture-screenshots.mjs
 */
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";

const BASE = process.env.BASE_URL ?? "http://localhost:5199";
const OUT = process.env.SCREENSHOT_DIR ?? "screenshots";
mkdirSync(OUT, { recursive: true });

const OWNER_PHONE = process.env.OWNER_PHONE ?? "+96176683661";
const OWNER_PASSWORD = process.env.OWNER_PASSWORD ?? "qqqq1111";

const PAGES = [
  { name: "01-landing", path: "/", auth: false },
  { name: "02-auth", path: "/auth", auth: false },
  { name: "03-overview", path: "/app" },
  { name: "04-cabinets", path: "/app/cabinets" },
  { name: "05-clients", path: "/app/clients" },
  { name: "06-network-cables", path: "/app/network" },
  { name: "07-map", path: "/app/map" },
  { name: "08-readings", path: "/app/readings" },
  { name: "09-ai-uploads", path: "/app/uploads" },
  { name: "10-bills", path: "/app/bills" },
  { name: "11-collections", path: "/app/collections" },
  { name: "12-users", path: "/app/users" },
  { name: "13-settings", path: "/app/settings" },
  { name: "14-expenses", path: "/app/expenses" },
  { name: "15-tasks", path: "/app/tasks" },
  { name: "16-ai-analyst", path: "/app/analyst" },
  { name: "17-history", path: "/app/history" },
  { name: "18-cron-jobs", path: "/app/jobs" },
  { name: "19-tenant-role-guard", path: "/app/tenants" },
];

const browser = await chromium.launch();
const page = await browser.newPage({
  viewport: { width: 1440, height: 900 },
  deviceScaleFactor: 1.5,
});

async function shot(name, path, needsAuth = true) {
  try {
    // Convex keeps a WebSocket open — networkidle never fires on app pages.
    await page.goto(`${BASE}${path}`, { waitUntil: "domcontentloaded", timeout: 20_000 });
    // let Convex subscriptions settle (data render) before capturing
    await page.waitForTimeout(2500);
    await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: false });
    console.log(`ok    ${name} -> ${path}`);
  } catch (e) {
    console.log(`FAIL  ${name} -> ${path}: ${e.message.split("\n")[0]}`);
  }
}

// Public pages first (fresh context)
await shot("01-landing", "/", false);
await shot("02-auth", "/auth", false);

// Sign in as tenant admin
try {
  await page.goto(`${BASE}/auth`, { waitUntil: "networkidle" });
  await page.getByLabel(/phone/i).fill(OWNER_PHONE);
  await page.getByLabel(/password/i).first().fill(OWNER_PASSWORD);
  await page.getByRole("button", { name: /sign in/i }).click();
  await page.waitForURL("**/app", { timeout: 15_000 });
  console.log("ok    signed in as tenant admin");
} catch (e) {
  console.log(`SIGNIN_FAIL: ${e.message.split("\n")[0]}`);
  await page.screenshot({ path: `${OUT}/00-signin-failure.png` }).catch(() => {});
}

// Authenticated pages (default is authenticated; only public pages set auth: false)
for (const p of PAGES) {
  if (p.auth === false) continue;
  await shot(p.name, p.path, true);
}

await browser.close();
console.log("done");
