import { useQuery } from "convex/react";
import { useConvexAuth } from "convex/react";
import { api, type Doc } from "./api";

/**
 * Combined auth + profile hook.
 *
 * - `isLoading`: auth state or profile row not resolved yet.
 * - `isAuthenticated`: has valid Convex auth tokens.
 * - `user`: the users row (role, tenantId, mustChangePassword, …) or null.
 *
 * Note: `useQuery(api.users.me)` returns undefined while loading and null
 * when the row is missing — we collapse both to `null` for consumers.
 */
export function useCurrentUser(): {
  isLoading: boolean;
  isAuthenticated: boolean;
  user: Doc<"users"> | null;
} {
  const { isLoading: authLoading, isAuthenticated } = useConvexAuth();
  const me = useQuery(
    api.users.me,
    isAuthenticated ? {} : "skip",
  ) as Doc<"users"> | null | undefined;

  return {
    isLoading: authLoading || (isAuthenticated && me === undefined),
    isAuthenticated,
    user: isAuthenticated ? (me ?? null) : null,
  };
}
