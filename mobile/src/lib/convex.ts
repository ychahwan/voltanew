import { ConvexReactClient } from "convex/react";
import { CONVEX_URL } from "./config";

/**
 * Single Convex client for the app. Uses the SAME deployment as the web
 * dashboard — same data, same auth, same realtime semantics.
 *
 * `unsavedChangesWarning` is a web-only concern; explicitly disabled.
 */
export const convex = new ConvexReactClient(CONVEX_URL, {
  unsavedChangesWarning: false,
});
