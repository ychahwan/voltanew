import { ConvexAuthProvider } from "@convex-dev/auth/react";
import type { ReactNode } from "react";
import { CONVEX_URL } from "./config";
import { convex } from "./convex";
import { secureTokenStorage } from "./secureStorage";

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
