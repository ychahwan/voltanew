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
import { desktopSidebarWidthClass } from "@/lib/app-shell-layout";
import { LanguageToggle } from "@/components/LanguageToggle";
import { ROLES, type Role } from "@/convex/schema";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { NotificationBell } from "@/components/NotificationBell";
import { LogoDropdown } from "@/components/LogoDropdown";
import { WorkspaceSwitcher } from "@/components/WorkspaceSwitcher";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Bot,
  Boxes,
  Cable,
  Menu,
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
import { Link, NavLink, useLocation, useNavigate } from "react-router";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";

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
  const location = useLocation();
  const role = user?.role as Role | undefined;
  const items = navItemsForRole(role);
  const sections = navSectionsForRole(role);
  const { t, dir } = useLanguage();
  const [sidebarPreference, setSidebarPreference] = useState(() => {
    try {
      return localStorage.getItem("Volta.sidebar.collapsed") === "true";
    } catch {
      return false;
    }
  });
  /**
   * A manual toggle only applies to the page it was made on, so the canvas
   * pages can keep their own default without overriding the user's choice
   * everywhere else (or pinning the sidebar open on later visits).
   */
  const [sidebarOverride, setSidebarOverride] = useState<{
    path: string;
    collapsed: boolean;
  } | null>(null);
  // Canvas pages open with the sidebar collapsed to give the canvas more room.
  const isNetworkCanvas = location.pathname === "/app/map" || location.pathname === "/app/map/diagram";
  const sidebarCollapsed =
    sidebarOverride?.path === location.pathname
      ? sidebarOverride.collapsed
      : isNetworkCanvas || sidebarPreference;
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({});
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const toggleSidebar = () => {
    const next = !sidebarCollapsed;
    setSidebarOverride({ path: location.pathname, collapsed: next });
    setSidebarPreference(next);
    try {
      localStorage.setItem("Volta.sidebar.collapsed", String(next));
    } catch {
      // The sidebar remains usable when storage is unavailable.
    }
  };

  // Tenant appearance theme (Settings → Appearance) → <html data-theme>.
  // The default and compact themes use the graphite workspace palette.
  const settings = useQuery(api.settings.get, {});
  const themeId = normalizeTheme(settings?.theme);
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = themeId;
    root.classList.toggle("dark", themeId === "perpetuity" || themeId === "compact");
    return () => {
      delete root.dataset.theme;
      root.classList.remove("dark");
    };
  }, [themeId]);

  const handleSignOut = async () => {
    await signOut();
    navigate("/");
  };

  const isPlatformAdmin = role === ROLES.PLATFORM_ADMIN;
  const identityLabel = user?.name?.trim() || user?.phone || t("Signed in");
  const activeNavItem = items.find(
    (item) =>
      location.pathname === item.to ||
      (item.to !== "/app" && location.pathname.startsWith(`${item.to}/`)),
  );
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
    <div className="workspace-shell flex min-h-dvh bg-background">
      {/* Sidebar */}
      <aside
        className={cn(
          "sticky top-0 z-40 hidden h-dvh min-h-0 shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground transition-[width] duration-200 lg:flex",
          desktopSidebarWidthClass(sidebarCollapsed),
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
                <p className="text-xs text-sidebar-foreground/60">
                  Utility Manager
                </p>
              </div>
            )}
          </Link>
        </div>

        <Button
          variant="ghost"
          size="icon"
          className="absolute end-0 top-14 z-40 size-7 translate-x-1/2 rounded-full border border-sidebar-border bg-background p-0 text-muted-foreground shadow-sm hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring rtl:-translate-x-1/2"
          onClick={toggleSidebar}
          aria-label={t(sidebarCollapsed ? "Expand menu" : "Collapse menu")}
          aria-expanded={!sidebarCollapsed}
          aria-controls="primary-navigation"
          title={t(sidebarCollapsed ? "Expand menu" : "Collapse menu")}
          data-testid="sidebar-collapse-toggle"
        >
          {sidebarCollapsed ? (
            <PanelLeftOpen className="size-4" aria-hidden="true" />
          ) : (
            <PanelLeftClose className="size-4" aria-hidden="true" />
          )}
        </Button>

        <nav
          id="primary-navigation"
          className={cn(
            "volta-sidebar-scrollbar min-h-0 flex-1 overscroll-contain overflow-y-auto py-3",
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
                  className="flex min-h-9 w-full items-center justify-between rounded-md px-3 py-1.5 text-left text-xs font-semibold uppercase tracking-wide text-sidebar-foreground/60 hover:text-sidebar-foreground/90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sidebar-ring"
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
                    "space-y-0.5",
                    sidebarCollapsed ? "mt-2" : "pl-1",
                  )}
                >
                  {section.items.map((item) => {
                    const Icon = ICONS[item.icon] ?? LayoutDashboard;
                    return (
                      <NavLink
                        key={item.to}
                        to={item.to}
                        end={item.to === "/app"}
                        title={sidebarCollapsed ? t(item.label) : undefined}
                        aria-label={t(item.label)}
                        className={({ isActive }) =>
                          cn(
                            "flex h-11 items-center rounded-md border-s-2 border-transparent text-sm font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sidebar-ring",
                            sidebarCollapsed
                              ? "justify-center px-2"
                              : "gap-3 px-3",
                            isActive
                              ? "border-s-sidebar-primary bg-sidebar-accent/90 text-sidebar-accent-foreground"
                              : "text-sidebar-foreground/75 hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground",
                          )
                        }
                      >
                        <Icon className="size-4 shrink-0" />
                        {!sidebarCollapsed && (
                          <span className="min-w-0 truncate">{t(item.label)}</span>
                        )}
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
        {/* Padding matches <main> (px-4/sm:px-6/lg:px-8) so the topbar edge
            items — right-aligned via ms-auto, which keeps working when the
            mobile-only logo item is hidden at desktop — line up with the
            content edge. The workspace (location) selector and notification
            bell sit on the left; the profile chip sits on the far right. */}
        <header
          className="sticky top-0 z-30 flex h-16 min-w-0 items-center gap-1 border-b border-border/70 bg-background/95 px-2 backdrop-blur supports-[backdrop-filter]:bg-background/80 min-[375px]:gap-2 min-[375px]:px-4 sm:px-6 lg:px-8"
        >
          <div className="flex shrink-0 items-center gap-2 lg:hidden">
            <LogoDropdown />
          </div>
          {/* Left: workspace (location) selector + notifications. */}
          <div className="flex shrink-0 items-center gap-1 sm:gap-2">
            <WorkspaceSwitcher />
            <NotificationBell />
          </div>
          {/* Right: tenant badge + account chip, pushed to the far edge. */}
          <div className="ms-auto flex min-w-0 max-w-full items-center justify-end gap-1 sm:gap-2">
            {!isPlatformAdmin && myTenant?.name && (
              <Badge
                variant="secondary"
                title={myTenant.name}
                className="hidden h-9 max-w-40 items-center px-3 font-medium md:inline-flex"
                data-testid="tenant-name-badge"
              >
                <span className="truncate">{myTenant.name}</span>
              </Badge>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-9 min-w-9 max-w-full shrink gap-1.5 px-1.5 sm:px-2"
                  aria-label={`${t("Account")}: ${identityLabel}`}
                  title={identityLabel}
                  data-testid="header-account-menu"
                >
                  <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold">
                    {identityLabel.slice(0, 1).toUpperCase()}
                  </span>
                  <span className="hidden max-w-32 truncate text-sm font-medium md:inline xl:max-w-44">
                    {identityLabel}
                  </span>
                  <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="end"
                side="bottom"
                sideOffset={8}
                collisionPadding={12}
                className="w-64"
                data-testid="header-account-content"
              >
                <DropdownMenuLabel className="flex flex-col gap-0.5">
                  <span className="truncate">{identityLabel}</span>
                  {showRoleLabel && (
                    <span
                      className="truncate text-xs font-normal text-muted-foreground"
                      data-testid="header-role-label"
                    >
                      {roleLabel}
                    </span>
                  )}
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <div className="px-1 py-1">
                  <LanguageToggle className="h-9 w-full justify-start rounded-md border-0 px-2 text-sm" />
                </div>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onSelect={() => void handleSignOut()}
                  className="min-h-9 cursor-pointer"
                  data-testid="header-sign-out"
                >
                  <LogOut className="size-4" />
                  {t("Sign out")}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>

        {/* Compact grouped navigation for touch layouts. */}
        <div className="border-b border-border/70 bg-background px-4 py-2 lg:hidden">
          <Sheet open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
            <SheetTrigger asChild>
              <Button
                variant="outline"
                className="h-10 w-full justify-start gap-2 px-3"
                aria-label={t("Open navigation menu")}
                data-testid="mobile-navigation-trigger"
              >
                <Menu className="size-4 shrink-0" aria-hidden="true" />
                <span className="truncate text-sm font-medium">
                  {activeNavItem ? t(activeNavItem.label) : t("Main menu")}
                </span>
                <ChevronDown
                  className="ms-auto size-4 shrink-0 text-muted-foreground"
                  aria-hidden="true"
                />
              </Button>
            </SheetTrigger>
            <SheetContent
              side={dir === "rtl" ? "right" : "left"}
              className="w-[min(20rem,calc(100vw-2rem))] gap-0 overflow-hidden border-sidebar-border bg-sidebar p-0 text-sidebar-foreground"
              data-testid="mobile-navigation-panel"
            >
              <SheetHeader className="border-b border-sidebar-border px-5 py-5 text-start">
                <SheetTitle className="flex items-center gap-2.5 text-sidebar-foreground">
                  <span className="flex size-8 items-center justify-center rounded-lg bg-sidebar-primary font-bold text-sidebar-primary-foreground">
                    G
                  </span>
                  Volta
                </SheetTitle>
                <SheetDescription className="text-sidebar-foreground/65">
                  {t("Utility Manager")}
                </SheetDescription>
              </SheetHeader>
              <nav
                className="volta-sidebar-scrollbar min-h-0 flex-1 overflow-y-auto px-3 py-3"
                aria-label={t("Main menu")}
              >
                {sections.map((section) => (
                  <section key={section.key} className="mb-3">
                    <h2 className="px-3 py-2 text-xs font-semibold uppercase tracking-wide text-sidebar-foreground/60">
                      {t(section.label)}
                    </h2>
                    <div className="space-y-0.5">
                      {section.items.map((item) => {
                        const Icon = ICONS[item.icon] ?? LayoutDashboard;
                        return (
                          <NavLink
                            key={item.to}
                            to={item.to}
                            end={item.to === "/app"}
                            aria-label={t(item.label)}
                            onClick={() => setMobileMenuOpen(false)}
                            className={({ isActive }) =>
                              cn(
                                "flex min-h-11 items-center gap-3 rounded-md border-s-2 border-transparent px-3 text-sm font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sidebar-ring",
                                isActive
                                  ? "border-s-sidebar-primary bg-sidebar-accent/90 text-sidebar-accent-foreground"
                                  : "text-sidebar-foreground/75 hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground",
                              )
                            }
                          >
                            <Icon
                              className="size-4 shrink-0"
                              aria-hidden="true"
                            />
                            {t(item.label)}
                          </NavLink>
                        );
                      })}
                    </div>
                  </section>
                ))}
              </nav>
            </SheetContent>
          </Sheet>
        </div>

        {/* Reset page-local state whenever identity or workspace context changes.
            Backend guards remain the authorization boundary. */}
        <main
          key={tenantScopeKey(user?._id, user?.tenantId)}
          className="flex-1 px-4 py-6 sm:px-6 lg:px-8"
        >
          {children}
        </main>
      </div>
    </div>
  );
}
