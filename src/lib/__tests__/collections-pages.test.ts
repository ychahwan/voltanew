import { build } from "vite";
import tailwindcss from "@tailwindcss/vite";
import { chromium } from "@playwright/test";
import { expect, it } from "vitest";

// Render the actual pages with a local Convex boundary. No hosted data writes.
it("reports partial collection approval and pages large statement batches", async () => {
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
          import { MemoryRouter, Route, Routes } from 'react-router';
          import { LanguageProvider } from '/src/lib/LanguageProvider';
          import Collections from '/src/pages/app/Collections';
          import { BillPopup } from '/src/components/BillPopup';
          import { RequireAuth } from '/src/components/RequireAuth';
          import { Toaster } from '/src/components/ui/sonner';
          import '/src/index.css';
          const Content = location.pathname === '/statements'
            ? React.createElement(BillPopup, { ids: Array.from({length: 45}, (_, i) => 'bill-' + i), open: true, onOpenChange() {} })
            : location.pathname === '/workspace-recovery'
              ? React.createElement(Routes, null,
                  React.createElement(Route, { path: '/', element: React.createElement(RequireAuth, null, 'Operational page') }),
                  React.createElement(Route, { path: '/app', element: React.createElement(RequireAuth, null, 'Platform page') }))
              : React.createElement(Collections);
          createRoot(document.getElementById('root')).render(
            React.createElement(MemoryRouter, null, React.createElement(LanguageProvider, null, Content, React.createElement(Toaster))));`;
        if (id === "\0reading-auth") return `export const useAuthActions = () => ({});`;
        if (id === "\0reading-convex") return `
          import { useSyncExternalStore } from 'react';
          import { getFunctionName } from 'convex/server';
          let workspaceUnavailable = location.pathname === '/workspace-recovery';
          function subscribeToWorkspace(listener) {
            window.addEventListener('workspace-changed', listener);
            return () => window.removeEventListener('workspace-changed', listener);
          }
          const rows = Array.from({length: 501}, (_, i) => ({
            _id: 'payment-' + i, billId: 'bill-' + i, clientId: 'client-' + i,
            clientName: 'Client ' + i, clientCode: 'CL-' + i, collectedBy: 'collector-1',
            collectorName: 'Collector', collectorRole: 'collector', amount: 100,
            currency: 'USD', method: 'cash', status: 'pending', createdAt: i,
            clientStatus: 'active', clientZoneAvailable: true, clientZone: 'North',
          }));
          const totals = {available: true, totalRecordCount: 501, totals: [{currency: 'USD', pending: 50100, approved: 0, total: 50100}]};
          window.writes = [];
          window.printQueries = [];
          export const useConvexAuth = () => ({ isLoading: false, isAuthenticated: true });
          function useWorkspaceUnavailable() {
            return useSyncExternalStore(subscribeToWorkspace, () => workspaceUnavailable);
          }
          export function useQuery(ref, args) {
            const name = getFunctionName(ref);
            const unavailable = useWorkspaceUnavailable();
            if (name === 'users:me') return {
              role: new URLSearchParams(location.search).get('role') || 'tenant_admin',
              activeWorkspaceUnavailable: unavailable,
            };
            if (name === 'payments:totalsByCurrency') return totals;
            if (name === 'payments:collectorOptions') return [];
            if (name === 'bills:listForPrint' && args !== 'skip') {
              window.printQueries.push(args.ids);
              if (args.ids.length > 20) throw new Error('Print batch exceeds endpoint limit');
            }
            return [];
          }
          export function usePaginatedQuery() {
            return { results: rows, status: 'Exhausted', loadMore() {} };
          }
          export const useAction = (ref) => async (args) => {
            window.writes.push({name: getFunctionName(ref), ...args});
            workspaceUnavailable = false;
            window.dispatchEvent(new Event('workspace-changed'));
          };
          export const useMutation = (ref) => async (args) => {
            window.writes.push({name: getFunctionName(ref), ...args});
            if (window.holdReview) await new Promise((resolve) => { window.releaseReview = resolve; });
            if (window.writes.length === 1) return {approved: 499, rejected: 1};
            throw new Error('Fixture second batch failure');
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
    }
    await render("", "tenant_admin");
    const bulk = page.getByRole("button", { name: "Approve all (501)", exact: true });
    await bulk.waitFor();
    await bulk.click();
    await page.getByRole("alertdialog").getByRole("button", {name: "Approve", exact: true}).click();
    await page.getByText(/Processed 499 approved and 1 rejected collection/).waitFor();
    const writes = await page.evaluate(() => (window as unknown as {writes: {ids: string[]}[]}).writes);
    expect(writes.map((write) => write.ids.length)).toEqual([500, 1]);
    await page.getByRole("alertdialog").waitFor({state: "hidden"});
    // Observe the debounce window within the input event, before time advances.
    const search = page.getByPlaceholder("Search client name, code or phone…");
    const wasBlocked = await search.evaluate((element) => {
      const input = element as HTMLInputElement;
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(input, "CL-123");
      input.dispatchEvent(new Event("input", {bubbles: true}));
      return new Promise<boolean>((resolve) => requestAnimationFrame(() => {
        const button = [...document.querySelectorAll("button")].find((node) => /Approve filtered/.test(node.textContent ?? ""));
        resolve(Boolean(button?.disabled));
      }));
    });
    expect(wasBlocked).toBe(true);
    for (const width of [320, 375, 768, 1024, 1280, 1440, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      if (width === 320 || width === 1280) await page.screenshot({path: `/tmp/volta-collections-${width}.png`});
    }
    await page.setViewportSize({width: 320, height: 900});
    await search.fill("C");
    const hint = page.getByText("Type at least 2 characters to search the full directory.");
    await hint.waitFor();
    const clearOfFilter = await hint.evaluate((element) => {
      const filter = element.closest("div.grid")?.querySelector("select");
      if (!filter) throw new Error("Expected a filter beside the search input");
      return element.getBoundingClientRect().bottom <= filter.getBoundingClientRect().top;
    });
    expect(clearOfFilter).toBe(true);
    await render("", "tenant_admin");
    await page.evaluate(() => { Reflect.set(window, "holdReview", true); });
    await page.getByRole("button", {name: "Approve", exact: true}).first().click();
    await page.waitForFunction(() => (window as unknown as {writes: unknown[]}).writes.length === 1);
    expect(await page.getByRole("button", {name: "Approve all (501)", exact: true}).isDisabled()).toBe(true);
    await page.evaluate(() => { Reflect.set(window, "holdReview", false); Reflect.get(window, "releaseReview")(); });
    await page.getByText("Collection approved", {exact: true}).waitFor();
    await render("", "collector");
    expect(await page.getByRole("button", {name: /Approve/}).count()).toBe(0);
    await render("statements", "tenant_admin");
    await page.getByText("Statement batch 1 of 3. Print each batch separately.").waitFor();
    await page.getByRole("button", {name: "Next", exact: true}).click();
    await page.getByText("Statement batch 2 of 3. Print each batch separately.").waitFor();
    await page.getByRole("button", {name: "Next", exact: true}).click();
    await page.getByText("Statement batch 3 of 3. Print each batch separately.").waitFor();
    expect(await page.getByRole("button", {name: "Next", exact: true}).isDisabled()).toBe(true);
    const queries = await page.evaluate(() => (window as unknown as {printQueries: string[][]}).printQueries);
    expect(Math.max(...queries.map((ids) => ids.length))).toBe(20);
    expect(new Set(queries.flat()).size).toBe(45);
    await render("workspace-recovery", "platform_admin");
    await page.getByRole("heading", {name: "This workspace is no longer available"}).waitFor();
    expect(await page.getByText("Operational page").count()).toBe(0);
    await page.getByRole("button", {name: "Exit to platform overview"}).click();
    await page.getByText("Platform page", {exact: true}).waitFor();
    expect(await page.evaluate(() => Reflect.get(window, "writes"))).toEqual([
      {name: "users:setActiveTenant", tenantId: null},
    ]);
    expect(errors).toEqual([]);
  } finally {
    await browser.close();
  }
}, 60_000);
