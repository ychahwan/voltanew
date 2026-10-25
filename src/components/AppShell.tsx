import { useQuery } from "convex/react";
import { useEffect, useState } from "react";
import { api } from "@/convex/_generated/api";
import { useAuth } from "@/hooks/use-auth";
import {
  navItemsForRole,
  navSectionsForRole,
  ROLE_LABELS,
  shouldShowRoleBadge,
} from "@/lib/nav";
import { normalizeTheme } from "@/lib/themes";
import { useLanguage } from "@/lib/i18n";
import { tenantScopeKey } from "@/lib/tenant-scope-key";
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
  ChevronDown,
  PanelLeftClose,
  PanelLeftOpen,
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
  const sections = navSectionsForRole(role);
  const { t } = useLanguage();
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try {
      return localStorage.getItem("Volta.sidebar.collapsed") === "true";
    } catch {
      return false;
    }
  });
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({});

  const toggleSidebar = () => {
    setSidebarCollapsed((collapsed) => {
      const next = !collapsed;
      try {
        localStorage.setItem("Volta.sidebar.collapsed", String(next));
      } catch {
        // The sidebar remains usable when storage is unavailable.
      }
      return next;
    });
  };

  // Tenant appearance theme (Settings → Appearance) → <html data-theme>.
  // CSS variable overrides live in src/index.css; "perpetuity" (default)
  // has no override block, so removing the attribute is never needed.
  const settings = useQuery(api.settings.get, {});
  const themeId = normalizeTheme(settings?.theme);
  useEffect(() => {
    document.documentElement.dataset.theme = themeId;
  }, [themeId]);

  const handleSignOut = async () => {
    await signOut();
    navigate("/");
  };

  const isPlatformAdmin = role === ROLES.PLATFORM_ADMIN;
  const identityLabel = user?.name?.trim() || user?.phone || t("Signed in");
  const roleLabel = role ? t(ROLE_LABELS[role]) : t("Unassigned");
  const showRoleLabel = shouldShowRoleBadge(
    role,
    identityLabel,
    roleLabel,
    role ? ROLE_LABELS[role] : t("Unassigned"),
  );
  // Non-platform members get a workspace-name badge read here; platform
  // admins already show the tenant via the workspace switcher, so they skip
  // the query entirely (and myTenant returns null for them anyway).
  const myTenant = useQuery(
    api.tenants.myTenant,
    isPlatformAdmin ? "skip" : {},
  );

  return (
    <div className="flex min-h-screen bg-background">
      {/* Sidebar */}
      <aside
        className={cn(
          "sticky top-0 hidden h-screen shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground transition-[width] duration-200 lg:flex",
          sidebarCollapsed ? "w-16" : "w-64",
        )}
      >
        <div
          className={cn(
            "flex h-16 items-center border-b border-sidebar-border",
            sidebarCollapsed ? "justify-center px-2" : "gap-2 px-5",
          )}
        >
          <Link
            to="/app"
            className="flex min-w-0 items-center gap-2.5"
            aria-label={t("Volta home")}
          >
            <div className="flex size-8 items-center justify-center rounded-lg bg-sidebar-primary font-bold text-sidebar-primary-foreground">
              G
            </div>
            {!sidebarCollapsed && (
              <div className="leading-tight">
                <p className="text-sm font-semibold">Volta</p>
                <p className="text-[11px] text-sidebar-foreground/60">
                  Utility Manager
                </p>
              </div>
            )}
          </Link>
          {!sidebarCollapsed && (
            <Button
              variant="ghost"
              size="icon"
              className="ml-auto text-sidebar-foreground/70 hover:bg-sidebar-accent"
              onClick={toggleSidebar}
              aria-label={t("Collapse menu")}
              title={t("Collapse menu")}
            >
              <PanelLeftClose className="size-4" />
            </Button>
          )}
          {sidebarCollapsed && (
            <Button
              variant="ghost"
              size="icon"
              className="absolute left-1/2 top-[4.5rem] -translate-x-1/2 text-sidebar-foreground/70 hover:bg-sidebar-accent"
              onClick={toggleSidebar}
              aria-label={t("Expand menu")}
              title={t("Expand menu")}
            >
              <PanelLeftOpen className="size-4" />
            </Button>
          )}
        </div>

        <nav
          className={cn(
            "flex-1 overflow-y-auto py-4",
            sidebarCollapsed ? "px-2 pt-10" : "px-3",
          )}
          aria-label={t("Main menu")}
        >
          {sections.map((section) => (
            <div key={section.key} className="mb-1">
              {!sidebarCollapsed && (
                <button
                  type="button"
                  aria-expanded={openSections[section.key] ?? true}
                  onClick={() =>
                    setOpenSections((current) => ({
                      ...current,
                      [section.key]: !(current[section.key] ?? true),
                    }))
                  }
                  className="flex w-full items-center justify-between rounded-md px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-wide text-sidebar-foreground/50 hover:text-sidebar-foreground/80"
                >
                  {t(section.label)}
                  <ChevronDown
                    className={cn(
                      "size-3.5 transition-transform",
                      (openSections[section.key] ?? true) && "rotate-180",
                    )}
                  />
                </button>
              )}
              {(sidebarCollapsed || (openSections[section.key] ?? true)) && (
                <div
                  className={cn(
                    "space-y-1",
                    sidebarCollapsed ? "mt-2" : "pl-1",
                  )}
                >
                  {section.items.map((item) => {
                    const Icon = ICONS[item.icon] ?? LayoutDashboard;
                    return (
                      <NavLink
                        key={item.to}
                        to={item.to}
                        title={sidebarCollapsed ? t(item.label) : undefined}
                        aria-label={t(item.label)}
                        className={({ isActive }) =>
                          cn(
                            "flex items-center rounded-lg py-2 text-sm font-medium transition-colors",
                            sidebarCollapsed
                              ? "justify-center px-2"
                              : "gap-3 px-3",
                            isActive
                              ? "bg-sidebar-accent text-sidebar-accent-foreground"
                              : "text-sidebar-foreground/70 hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground",
                          )
                        }
                      >
                        <Icon className="size-4 shrink-0" />
                        {!sidebarCollapsed && t(item.label)}
                      </NavLink>
                    );
                  })}
                </div>
              )}
            </div>
          ))}
        </nav>
      </aside>

      {/* Main */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex min-h-16 min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1 border-b border-border/70 bg-background/95 px-3 py-2 backdrop-blur supports-[backdrop-filter]:bg-background/80 sm:gap-3 sm:px-6">
          <div className="flex shrink-0 items-center gap-3 lg:hidden">
            <LogoDropdown />
          </div>
          <div className="flex w-full min-w-0 flex-nowrap items-center justify-end gap-1 sm:w-auto sm:flex-1 sm:gap-2">
            {!isPlatformAdmin && myTenant?.name && (
              <Badge
                variant="secondary"
                title={myTenant.name}
                className="max-w-40 hidden items-center font-medium sm:inline-flex"
                data-testid="tenant-name-badge"
              >
                <span className="truncate">{myTenant.name}</span>
              </Badge>
            )}
            <WorkspaceSwitcher />
            <NotificationBell />
            <LanguageToggle />
            <div className="flex shrink-0 items-center gap-1 border-s border-border/70 ps-1 sm:gap-2 sm:ps-2">
              <div
                className="hidden min-w-0 max-w-32 items-center gap-2 sm:flex lg:max-w-28 xl:max-w-48"
                data-testid="header-user-identity"
                title={identityLabel}
              >
                <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold">
                  {identityLabel.slice(0, 1).toUpperCase()}
                </div>
                <span className="truncate whitespace-nowrap text-sm font-medium">
                  {identityLabel}
                </span>
              </div>
              {showRoleLabel && (
                <Badge
                  variant="secondary"
                  className="hidden max-w-28 truncate font-medium 2xl:inline-flex"
                  title={roleLabel}
                  data-testid="header-role-label"
                >
                  {roleLabel}
                </Badge>
              )}
              <Button
                variant="ghost"
                size="sm"
                onClick={handleSignOut}
                title={t("Sign out")}
                aria-label={t("Sign out")}
                className="shrink-0 whitespace-nowrap px-2 sm:px-2.5"
              >
                <LogOut className="size-4" />
                <span className="hidden sm:inline">{t("Sign out")}</span>
              </Button>
            </div>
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

        {/* Reset page-local cursors, selections, dialogs, and form state whenever
            a platform admin changes tenant context. Backend guards remain the
            authorization boundary; this prevents stale UI state crossing workspaces. */}
        <main
          key={tenantScopeKey(user?.tenantId)}
          className="flex-1 px-4 py-6 sm:px-6 lg:px-8"
        >
          {children}
        </main>
      </div>
    </div>
  );
}
