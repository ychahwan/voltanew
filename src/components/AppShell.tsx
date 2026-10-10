import { useQuery } from "convex/react";
import { useEffect } from "react";
import { api } from "@/convex/_generated/api";
import { useAuth } from "@/hooks/use-auth";
import { navItemsForRole, ROLE_LABELS } from "@/lib/nav";
import { normalizeTheme } from "@/lib/themes";
import { useLanguage } from "@/lib/i18n";
import { LanguageToggle } from "@/components/LanguageToggle";
import { ROLES, type Role } from "@/convex/schema";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { NotificationBell } from "@/components/NotificationBell";
import { LogoDropdown } from "@/components/LogoDropdown";
import { WorkspaceSwitcher } from "@/components/WorkspaceSwitcher";
import {
  Bot,
  Boxes,
  Cable,
  Gauge,
  HandCoins,
  History,
  KanbanSquare,
  LayoutDashboard,
  LogOut,
  Map,
  ReceiptText,
  Settings,
  Sparkles,
  Timer,
  UserCog,
  Users,
  Wallet,
  Building,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Link, NavLink, useNavigate } from "react-router";

export const ICONS: Record<string, LucideIcon> = {
  LayoutDashboard,
  Boxes,
  Building,
  Users,
  UserCog,
  Cable,
  Map,
  Gauge,
  Sparkles,
  ReceiptText,
  HandCoins,
  History,
  Wallet,
  KanbanSquare,
  Settings,
  Bot,
  Timer,
};

export function AppShell({ children }: { children: React.ReactNode }) {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const role = user?.role as Role | undefined;
  const items = navItemsForRole(role);
  const { t } = useLanguage();

  // Tenant appearance theme (Settings → Appearance) → <html data-theme>.
  // CSS variable overrides live in src/index.css; "perpetuity" (default)
  // has no override block, so removing the attribute is never needed.
  const settings = useQuery(api.settings.get, {}) as
    | { theme?: string }
    | null
    | undefined;
  const themeId = normalizeTheme(settings?.theme);
  useEffect(() => {
    document.documentElement.dataset.theme = themeId;
  }, [themeId]);

  const handleSignOut = async () => {
    await signOut();
    navigate("/");
  };

  return (
    <div className="flex min-h-screen bg-background">
      {/* Sidebar */}
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground lg:flex">
        <div className="flex h-16 items-center gap-2 border-b border-sidebar-border px-5">
          <Link to="/app" className="flex items-center gap-2.5">
            <div className="flex size-8 items-center justify-center rounded-lg bg-sidebar-primary font-bold text-sidebar-primary-foreground">
              G
            </div>
            <div className="leading-tight">
              <p className="text-sm font-semibold">Volta</p>
              <p className="text-[11px] text-sidebar-foreground/60">
                Utility Manager
              </p>
            </div>
          </Link>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
          {items.map((item) => {
            const Icon = ICONS[item.icon] ?? LayoutDashboard;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  cn(
                    "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                    isActive
                      ? "bg-sidebar-accent text-sidebar-accent-foreground"
                      : "text-sidebar-foreground/70 hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground",
                  )
                }
              >
                <Icon className="size-4 shrink-0" />
                {t(item.label)}
              </NavLink>
            );
          })}
        </nav>

        <div className="border-t border-sidebar-border p-4">
          <div className="flex items-center gap-3">
            <div className="flex size-9 items-center justify-center rounded-full bg-sidebar-accent text-sm font-semibold">
              {(user?.name ?? user?.phone ?? "?").slice(0, 1).toUpperCase()}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">
                {user?.name ?? user?.phone ?? "Signed in"}
              </p>
              <p className="text-[11px] text-sidebar-foreground/60">
                {role ? t(ROLE_LABELS[role]) : t("No role")}
              </p>
            </div>
            <Button
              variant="ghost"
              size="icon"
              onClick={handleSignOut}
              className="text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
              title={t("Sign out")}
              aria-label={t("Sign out")}
            >
              <LogOut className="size-4" />
            </Button>
          </div>
        </div>
      </aside>

      {/* Main */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex min-h-16 items-center justify-between gap-3 border-b border-border/70 bg-background/95 px-4 py-2 backdrop-blur supports-[backdrop-filter]:bg-background/80 sm:px-6">
          <div className="flex items-center gap-3 lg:hidden">
            <LogoDropdown />
          </div>
          <div className="hidden items-center gap-2 lg:flex">
            <Badge variant="secondary" className="font-medium">
              {role ? t(ROLE_LABELS[role]) : t("Unassigned")}
            </Badge>
            {role === ROLES.PLATFORM_ADMIN && (
              <Badge className="bg-primary/10 text-primary">{t("Full access")}</Badge>
            )}
          </div>
          <div className="flex min-w-0 items-center justify-end gap-1.5 sm:gap-2">
            <WorkspaceSwitcher />
            <NotificationBell />
            <LanguageToggle />
            <Button
              variant="outline"
              size="sm"
              onClick={handleSignOut}
              className="lg:hidden"
            >
              <LogOut className="size-4" />
              {t("Sign out")}
            </Button>
          </div>
        </header>

        {/* Mobile nav */}
        <div className="border-b border-border/70 bg-background px-4 py-2 lg:hidden">
          <div className="flex gap-1 overflow-x-auto">
            {items.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  cn(
                    "whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-medium transition-colors",
                    isActive
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:bg-muted",
                  )
                }
              >
                {t(item.label)}
              </NavLink>
            ))}
          </div>
        </div>

        <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8">{children}</main>
      </div>
    </div>
  );
}
