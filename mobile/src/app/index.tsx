import { useEffect } from "react";
import { router } from "expo-router";
import { Screen, Loading } from "@/components/ui";
import { useCurrentUser } from "@/lib/useCurrentUser";
import { homeRouteForRole } from "@/lib/roles";

/**
 * Entry screen: silently routes to the right place.
 * - Not signed in → login
 * - Signed in → role home
 */
export default function Index() {
  const { isLoading, isAuthenticated, user } = useCurrentUser();

  useEffect(() => {
    if (isLoading) return;
    if (!isAuthenticated) {
      router.replace("/(auth)/login");
      return;
    }
    if (user?.mustChangePassword) {
      router.replace("/(auth)/change-password");
      return;
    }
    router.replace(homeRouteForRole(user?.role));
  }, [isLoading, isAuthenticated, user?.role, user?.mustChangePassword]);

  return (
    <Screen scroll={false}>
      <Loading label={isLoading ? "Checking session…" : "Redirecting…"} />
    </Screen>
  );
}
