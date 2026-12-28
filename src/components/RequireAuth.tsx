import { useAuth } from "@/hooks/use-auth";
import { ROLES } from "@/convex/schema";
import type { Role } from "@/convex/schema";
import { Loader2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Navigate, useLocation, useNavigate } from "react-router";
import { useAction } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import { Button } from "@/components/ui/button";
import { friendlyError } from "@/lib/auth-error";
import { useLanguage } from "@/lib/i18n";

function WorkspaceRecovery() {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const setActiveTenant = useAction(api.users.setActiveTenant);
  const [returning, setReturning] = useState(false);

  async function returnToPlatform() {
    setReturning(true);
    try {
      await setActiveTenant({ tenantId: null });
      navigate("/app", { replace: true });
    } catch (error) {
      toast.error(friendlyError(error, t("Could not exit the workspace")));
    } finally {
      setReturning(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-lg flex-col items-center justify-center gap-4 px-4 text-center">
      <h1 className="text-xl font-semibold">{t("This workspace is no longer available")}</h1>
      <Button disabled={returning} onClick={() => void returnToPlatform()}>
        {t("Exit to platform overview")}
      </Button>
    </main>
  );
}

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

  if (user?.role === ROLES.PLATFORM_ADMIN && user.activeWorkspaceUnavailable) {
    return <WorkspaceRecovery />;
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
