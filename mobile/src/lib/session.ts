import { router } from "expo-router";
import { convex } from "./convex";
import { secureKV } from "./secureStorage";

/**
 * Sign out and hard-reset every local session artifact:
 * 1. Clear app-level cached values we own (remembered phone).
 * 2. Delegate token revocation to the Convex auth provider (Clears the
 *    SecureStore JWT + refresh token under our namespace).
 * 3. Drop the client-side auth session so stale credentials can't be reused.
 * 4. Land the user on the login screen.
 */
export async function signOutAndReset(signOut?: () => Promise<void>): Promise<void> {
  try {
    await secureKV.del("volta.lastPhone");
  } catch {
    // best-effort cleanup
  }
  try {
    if (signOut) await signOut();
  } catch {
    // best-effort — provider may already be signed out
  }
  try {
    convex.clearAuth();
  } catch {
    // best-effort
  }
  router.replace("/(auth)/login");
}
