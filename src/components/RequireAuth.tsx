import { useAuth } from "@/hooks/use-auth";
import { ROLES } from "@/convex/schema";
import type { Role } from "@/convex/schema";
import { Loader2 } from "lucide-react";
import type { ReactNode } from "react";
import { Navigate, useLocation } from "react-router";

/**
 * Auth + role guard. Unauthenticated -> /auth?returnTo=...
 * Authenticated but wrong role -> /403
 */
export function RequireAuth({
  children,
  roles,
}: {
  children: ReactNode;
  roles?: Role[];
}) {
  const { isLoading, isAuthenticated, user } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-background">
        <Loader2 className="size-6 animate-spin text-muted-foreground" />
      </main>
    );
  }

  if (!isAuthenticated) {
    const returnTo = `${location.pathname}${location.search}`;
    return (
      <Navigate to={`/auth?returnTo=${encodeURIComponent(returnTo)}`} replace />
    );
  }

  // Temporary-password users must set a new password before entering the app.
  if (user?.mustChangePassword) {
    const returnTo = `${location.pathname}${location.search}`;
    return (
      <Navigate
        to={`/auth?changePassword=1&returnTo=${encodeURIComponent(returnTo)}`}
        replace
      />
    );
  }

  if (roles && roles.length > 0) {
    const role = user?.role as Role | undefined;
    const allowed =
      !!role &&
      (roles.includes(role) ||
        // platform admin can view everything
        role === ROLES.PLATFORM_ADMIN);
    if (!allowed) {
      return (
        <Navigate
          to={`/403?from=${encodeURIComponent(location.pathname)}`}
          replace
        />
      );
    }
  }

  return children;
}
