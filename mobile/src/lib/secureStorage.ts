import * as SecureStore from "expo-secure-store";
import type { TokenStorage } from "@convex-dev/auth/react";

/**
 * Auth token storage backed by the device Keychain / Keystore.
 *
 * Why not AsyncStorage: auth JWTs must not live in plain storage (readable on
 * rooted devices / unencrypted backups). SecureStore is hardware-backed on
 * Android (Keystore) and Keychain on iOS.
 *
 * Keys are segmented by keychainAccessible class so the same value can be
 * readable while the device is locked (ConvexClient refreshes tokens in the
 * background) without exposing it to unencrypted backups.
 */
const OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

export const secureTokenStorage: TokenStorage = {
  getItem: (key) => SecureStore.getItemAsync(key, OPTIONS),
  setItem: (key, value) => SecureStore.setItemAsync(key, value, OPTIONS),
  removeItem: (key) => SecureStore.deleteItemAsync(key, OPTIONS),
};

/**
 * Simple typed wrapper for non-auth secure values (e.g. cached last-used
 * phone for the login screen). Never store passwords here.
 */
export const secureKV = {
  get: (key: string) => SecureStore.getItemAsync(key, OPTIONS),
  set: (key: string, value: string) => SecureStore.setItemAsync(key, value, OPTIONS),
  del: (key: string) => SecureStore.deleteItemAsync(key, OPTIONS),
};

/** Remember the phone number for a friendlier login (no secrets involved). */
const LAST_PHONE_KEY = "volta.lastPhone";

export async function rememberPhone(phone: string): Promise<void> {
  try {
    await secureKV.set(LAST_PHONE_KEY, phone);
  } catch {
    // Non-critical convenience — ignore storage failures.
  }
}

export async function getRememberedPhone(): Promise<string | null> {
  try {
    return await secureKV.get(LAST_PHONE_KEY);
  } catch {
    return null;
  }
}
