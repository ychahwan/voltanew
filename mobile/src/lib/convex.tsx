import { ConvexAuthProvider } from "@convex-dev/auth/react";
import { ConvexReactClient } from "convex/react";
import type { ReactNode } from "react";
import { CONVEX_URL } from "./config";
import { secureTokenStorage } from "./secureStorage";

/**
 * Single Convex client for the app. Uses the SAME deployment as the web
 * dashboard — same data, same auth, same realtime semantics.
 *
 * `unsavedChangesWarning` is a web-only concern; explicitly disabled.
 */
export const convex = new ConvexReactClient(CONVEX_URL, {
  unsavedChangesWarning: false,
});

/**
 * App root auth provider. Tokens are persisted in SecureStore (Keychain /
 * Keystore) — see secureStorage.ts for the rationale.
 */
export function ConvexRoot({ children }: { children: ReactNode }) {
  return (
    <ConvexAuthProvider
      client={convex}
      storage={secureTokenStorage}
      // Namespace isolates our tokens in the secure store so other
      // Convex-based apps on the same device never collide.
      storageNamespace={"volta:" + CONVEX_URL}
    >
      {children}
    </ConvexAuthProvider>
  );
}
