import { ConvexReactClient } from "convex/react";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "@fontsource-variable/inter";
import "@fontsource/ibm-plex-sans-arabic/arabic-400.css";
import "@fontsource/ibm-plex-sans-arabic/arabic-500.css";
import "@fontsource/ibm-plex-sans-arabic/arabic-600.css";
import "./index.css";

// ── ResizeObserver loop suppression ──────────────────────────────────────
// Recharts (Overview/Analyst charts) and Radix portals resize continuously,
// which makes the browser throw the benign "ResizeObserver loop completed
// with undelivered notifications" error — the preview surfaces it as a
// Build Error. Two guards, before anything mounts:
// 1. Debounce every ResizeObserver callback to the next animation frame so
//    the synchronous resize loop that produces the error cannot happen.
// 2. Swallow the exact error message from the window error event as a
//    fallback (e.g. observers created before this patch).
if (typeof window !== "undefined" && typeof window.ResizeObserver === "function") {
  const Original = window.ResizeObserver;
  const DebouncedResizeObserver = class extends Original {
    constructor(cb: ResizeObserverCallback) {
      let frame = 0;
      super((entries, observer) => {
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => cb(entries, observer));
      });
    }
  };
  (window as unknown as { ResizeObserver: typeof ResizeObserver }).ResizeObserver =
    DebouncedResizeObserver;
}
window.addEventListener("error", (e) => {
  if (
    e.message ===
      "ResizeObserver loop completed with undelivered notifications." ||
    e.message === "ResizeObserver loop limit exceeded"
  ) {
    e.stopImmediatePropagation();
  }
});

const convex = new ConvexReactClient(import.meta.env.VITE_CONVEX_URL as string);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App convex={convex} />
  </StrictMode>,
);
