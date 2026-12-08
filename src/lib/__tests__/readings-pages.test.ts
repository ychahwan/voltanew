import { build } from "vite";
import tailwindcss from "@tailwindcss/vite";
import { chromium } from "@playwright/test";
import { expect, it } from "vitest";

// Render the actual pages with a local Convex boundary. No hosted data writes.
it("keeps reading permissions, failed edits, and narrow layouts usable", async () => {
  const result = await build({
    configFile: false, envFile: false, logLevel: "silent",
    resolve: { alias: { "@": `${process.cwd()}/src` } },
    build: { write: false, minify: false, rollupOptions: {
      input: "reading-test", output: { format: "iife", inlineDynamicImports: true },
    } },
    esbuild: { jsx: "automatic" },
    plugins: [tailwindcss(), {
      name: "reading-fixtures", enforce: "pre",
      resolveId(source) {
        if (source === "reading-test") return "\0reading-test.jsx";
        if (source === "convex/react") return "\0reading-convex";
        if (source === "@convex-dev/auth/react") return "\0reading-auth";
      },
      load(id) {
        if (id === "\0reading-test.jsx") return `
          import React from 'react';
          import { createRoot } from 'react-dom/client';
          import { MemoryRouter } from 'react-router';
          import { LanguageProvider } from '/src/lib/LanguageProvider';
          import Readings from '/src/pages/app/Readings';
          import Worksheet from '/src/pages/app/ReadingsWorksheet';
          import '/src/index.css';
          const Page = location.pathname === '/worksheet' ? Worksheet : Readings;
          createRoot(document.getElementById('root')).render(
            React.createElement(MemoryRouter, null, React.createElement(LanguageProvider, null, React.createElement(Page))));`;
        if (id === "\0reading-auth") return `export const useAuthActions = () => ({});`;
        if (id === "\0reading-convex") return `
          import { getFunctionName } from 'convex/server';
          const row = { _id: 'reading-1', switchId: 'switch-1', switchCode: 'SW-001',
            clientId: 'client-1', clientName: 'Test client', clientCode: 'C001',
            cabinetId: 'cabinet-1', status: 'active', switchType: '5A', collectors: [],
            zone: 'North', prevValue: 100, hasPrior: true, currValue: 120, kwh: 20 };
          const rows = [row];
          window.writes = [];
          export const useConvexAuth = () => ({ isLoading: false, isAuthenticated: true });
          export function useQuery(ref) {
            const name = getFunctionName(ref);
            if (name === 'users:me') return { role: new URLSearchParams(location.search).get('role') };
            if (name === 'settings:get') return { zones: [] };
            if (name === 'readings:directoryCountByPeriod') return { totalRecordCount: 1 };
            return [];
          }
          export function usePaginatedQuery(ref, args) {
            return { results: args === 'skip' ? [] : rows, status: 'Exhausted', loadMore() {} };
          }
          export const useMutation = () => async (args) => {
            window.writes.push(args);
            throw new Error('Fixture save failure');
          };`;
      },
    }],
  });
  if ("on" in result) throw new Error("Unexpected watcher");
  const output = (Array.isArray(result) ? result[0] : result).output;
  const bundle = output.find((file) => file.type === "chunk" && file.isEntry);
  if (!bundle || bundle.type !== "chunk") throw new Error("Missing bundle");
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.route("**/*", (route) => route.fulfill({ contentType: "text/html", body: '<div id="root" style="padding:16px"></div>' }));
    async function render(path: string, role: string) {
      await page.goto(`http://volta.test/${path}?role=${role}`);
      for (const file of output) {
        if (file.type === "asset" && file.fileName.endsWith(".css")) {
          await page.addStyleTag({ content: typeof file.source === "string" ? file.source : new TextDecoder().decode(file.source) });
        }
      }
      await page.addScriptTag({ content: bundle!.type === "chunk" ? bundle!.code : "" });
      await page.getByText("SW-001", { exact: true }).waitFor();
    }
    for (const role of ["office_operator", "field_operator", "tenant_admin", "platform_admin"]) {
      await render("", role);
      const canEnter = role !== "office_operator";
      expect(await page.getByRole("button", { name: "Record reading", exact: true }).count()).toBe(canEnter ? 1 : 0);
      expect(await page.getByRole("button", { name: "Edit reading", exact: true }).count()).toBe(canEnter ? 1 : 0);
      expect(await page.locator('a[href="/app/clients/client-1"]').count()).toBe(role === "field_operator" ? 0 : 1);
    }
    await render("worksheet", "office_operator");
    expect(await page.getByRole("button", { name: "Import", exact: true }).count()).toBe(0);
    expect(await page.getByRole("button", { name: /Save all/ }).count()).toBe(0);
    expect(await page.locator('a[href="/app/network/switches/switch-1"]').count()).toBe(1);
    await render("worksheet", "field_operator");
    const cell = page.getByRole("textbox", { name: "Current — SW-001", exact: true });
    await cell.fill("150");
    await cell.press("ControlOrMeta+s");
    await page.waitForFunction(() => (window as unknown as { writes: unknown[] }).writes.length > 0);
    await page.waitForTimeout(50);
    expect(await cell.inputValue()).toBe("150");
    expect(await page.getByRole("button", { name: "Save all (1)", exact: true }).count()).toBe(1);
    for (const width of [320, 375, 768, 1024, 1280, 1440, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      if (width === 320 || width === 1280) await page.screenshot({ path: `/tmp/volta-worksheet-${width}.png` });
    }
    expect(errors).toEqual([]);
  } finally {
    await browser.close();
  }
}, 60_000);
