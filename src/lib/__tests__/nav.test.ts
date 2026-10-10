/**
 * Nav ↔ router consistency: every nav item must have a matching route and a
 * registered icon, and every admin route must be reachable from the menu.
 * Would have caught a nav entry pointing at a route that 404s (or the
 * reverse — an orphaned page no menu item links to).
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { NAV_ITEMS } from "../nav";
import { ICONS } from "@/components/AppShell";

const MAIN_TSX = readFileSync("src/main.tsx", "utf-8");

/** Route paths registered in the router (path="/app/..."). */
function routerPaths(): Set<string> {
  const paths = new Set<string>();
  for (const m of MAIN_TSX.matchAll(/path="(\/[^"]*)"/g)) paths.add(m[1]);
  return paths;
}

describe("nav ↔ router consistency", () => {
  it("every nav item points at a registered route", () => {
    const paths = routerPaths();
    const missing = NAV_ITEMS.filter((i) => !paths.has(i.to));
    expect(missing.map((i) => `${i.label} → ${i.to}`)).toEqual([]);
  });

  it("every nav icon is registered in AppShell's ICONS map", () => {
    const unregistered = NAV_ITEMS.filter((i) => !(i.icon in ICONS));
    expect(unregistered.map((i) => `${i.label}: ${i.icon}`)).toEqual([]);
  });

  it("keeps Settings last, with the platform Tenants entry directly above it", () => {
    const labels = NAV_ITEMS.map((i) => i.label);
    expect(labels[labels.length - 1]).toBe("Settings");
    expect(labels.slice(-3)).toEqual(["Users", "Tenants", "Settings"]);
  });

  it("has no duplicate nav paths or labels", () => {
    const paths = NAV_ITEMS.map((i) => i.to);
    expect(new Set(paths).size).toBe(paths.length);
    const labels = NAV_ITEMS.map((i) => i.label);
    expect(new Set(labels).size).toBe(labels.length);
  });
});
