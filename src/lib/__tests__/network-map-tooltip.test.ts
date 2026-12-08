// @vitest-environment node
import { build } from "vite";
import { chromium } from "@playwright/test";
import { expect, it } from "vitest";

// Real page and Leaflet, with only the remote Convex query boundary replaced.
// No app login, hosted backend, map tiles, or outbound payload requests.
it.each(["parent", "child"])("renders %s cabinet markup as literal tooltip text without executing it", async (side) => {
  const script = "document.documentElement.dataset.mapXss='executed'";
  const encoded = [...script].map((char) => `&#${char.charCodeAt(0)};`).join("");
  const payload = `<IMG SRC=X ONERROR=${encoded}>`.trim().toUpperCase();
  const parentCode = side === "parent" ? payload : "ROOT & <NORTH>";
  const childCode = side === "child" ? payload : "CHILD & <SOUTH>";
  const cabinets = [
    { _id: "parent", _creationTime: 1, code: parentCode, name: "Parent", location: "Test", kind: "electricity", status: "operational", gpsLat: 33.9, gpsLng: 35.5 },
    { _id: "child", _creationTime: 2, code: childCode, name: "Child", location: "Test", kind: "electricity", status: side === "child" ? "offline" : "operational", parentCabinetId: "parent", gpsLat: 33.91, gpsLng: 35.51 },
  ];
  const result = await build({
    configFile: false,
    envFile: false,
    logLevel: "silent",
    resolve: { alias: { "@": `${process.cwd()}/src` } },
    build: {
      write: false,
      minify: false,
      rollupOptions: {
        input: "local-map-entry",
        output: { format: "iife", inlineDynamicImports: true },
      },
    },
    esbuild: { jsx: "automatic" },
    plugins: [{
      name: "local-convex-results",
      enforce: "pre",
      resolveId(source) {
        if (source === "local-map-entry") return "\0local-map-entry.jsx";
        if (source === "convex/react") return "\0local-convex-results";
        if (source === "@convex-dev/auth/react") return "\0local-convex-auth";
      },
      load(id) {
        if (id === "\0local-map-entry.jsx") return `
        import React from 'react';
        import { createRoot } from 'react-dom/client';
        import { MemoryRouter } from 'react-router';
          import { LanguageProvider } from '/src/lib/LanguageProvider';
         import NetworkMap from '/src/pages/app/NetworkMap';
        createRoot(document.getElementById('root')).render(
          React.createElement(MemoryRouter, null,
            React.createElement(LanguageProvider, null, React.createElement(NetworkMap)))
         );`;
        if (id === "\0local-convex-results") return `
            import { getFunctionName } from 'convex/server';
            const cabinets = ${JSON.stringify(cabinets)};
            const empty = [];
            const settings = { zones: [] };
            const loadMore = () => {};
            export function useConvexAuth() { return { isLoading: false, isAuthenticated: false }; }
            export function useMutation() { return async () => undefined; }
            export function useQuery() { return settings; }
            export function usePaginatedQuery(ref) {
              return { results: getFunctionName(ref) === 'cabinets:topologyPage' ? cabinets : empty, status: 'Exhausted', loadMore };
             }`;
        if (id === "\0local-convex-auth") return `
            export function useAuthActions() {
              return { signIn: async () => undefined, signOut: async () => undefined };
            }`;
      },
    }],
  });
  if ("on" in result) throw new Error("Unexpected Vite watcher");
  const output = (Array.isArray(result) ? result[0] : result).output;
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    page.setDefaultTimeout(5_000);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.route("**/*", (route) => route.request().isNavigationRequest()
      ? route.fulfill({ contentType: "text/html", body: '<div id="root"></div>' })
      : route.abort());
    await page.goto("http://volta.test/");
    for (const file of output) {
      if (file.type === "asset" && file.fileName.endsWith(".css")) {
        await page.addStyleTag({ content: typeof file.source === "string" ? file.source : new TextDecoder().decode(file.source) });
      }
    }
    await page.addStyleTag({ content: "#cabinet-map { width: 700px; height: 400px; }" });
    const scriptChunk = output.find((file) => file.type === "chunk" && file.isEntry);
    if (!scriptChunk || scriptChunk.type !== "chunk") throw new Error("Missing page bundle");
    await page.addScriptTag({ content: scriptChunk.code });
    expect(errors).toEqual([]);
    // The geographic view is the map's default; hover its recorded feed edge.
    const line = page.locator(".cabinet-flow-line");
    await line.waitFor({ state: "attached" });
    // Dispatch at the Leaflet path so node-marker overlays and map zoom do
    // not make this security regression depend on a particular screen scale.
    await line.evaluate((element) => element.dispatchEvent(new MouseEvent("mouseover", { bubbles: true })));
    const tooltip = page.locator(".leaflet-tooltip");
    await tooltip.waitFor({ state: "visible" });
    // Allow pending image errors to fire, so the baseline proves execution too.
    await page.waitForFunction(() => [...document.images].every((image) => image.complete));
    expect(await page.locator("html").getAttribute("data-map-xss")).toBeNull();
    expect(await tooltip.locator("img, script, svg").count()).toBe(0);
    expect(await tooltip.textContent()).toBe(`${parentCode} → ${childCode}${side === "child" ? " (degraded feed)" : ""}`);
  } finally {
    await browser.close();
  }
}, 30_000);
