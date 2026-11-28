import { useAction, usePaginatedQuery, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import type { Id } from "@/convex/_generated/dataModel";
import { api } from "@/convex/_generated/api";
import { useState } from "react";
import { toast } from "sonner";
import { friendlyError } from "@/lib/auth-error";
import { useAuth } from "@/hooks/use-auth";
import { useLanguage } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Check, ChevronsUpDown, Building2, Globe } from "lucide-react";

type TenantRow = FunctionReturnType<
  typeof api.tenants.listPage
>["page"][number];

/**
 * Platform-admin global workspace switcher (Stripe-style): the active tenant
 * is stored on the admin's user row, so every page — Overview, Cabinets,
 * Clients, Bills, Settings, Tasks… — re-scopes to that tenant instantly.
 * "Platform overview" exits the tenant context entirely.
 */
export function WorkspaceSwitcher() {
  const { user } = useAuth();
  const { t } = useLanguage();
  const isPlatformAdmin = user?.role === "platform_admin";
  const activeTenantId = user?.tenantId ?? null;

  const tenantPages = usePaginatedQuery(
    api.tenants.listPage,
    isPlatformAdmin ? {} : "skip",
    { initialNumItems: 50 },
  );
  const tenants: TenantRow[] = tenantPages.results;
  const selectedTenant = useQuery(
    api.tenants.getForPlatform,
    isPlatformAdmin && activeTenantId ? { tenantId: activeTenantId } : "skip",
  );
  const setActiveTenant = useAction(api.users.setActiveTenant);

  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  if (!isPlatformAdmin) return null;

  const activeTenant =
    tenants.find((t) => t._id === activeTenantId) ?? selectedTenant;

  const pick = async (tenantId: Id<"tenants"> | null) => {
    setBusy(true);
    try {
      await setActiveTenant({ tenantId });
      toast.success(
        tenantId === null
          ? "Switched to platform overview"
          : `Now operating as ${tenants.find((t) => t._id === tenantId)?.name ?? selectedTenant?.name ?? "tenant"}`,
      );
      setOpen(false);
    } catch (e) {
      toast.error(friendlyError(e, "Switch failed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex items-center gap-2">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            variant="outline"
            size="sm"
            role="combobox"
            aria-expanded={open}
            disabled={busy}
            className="h-9 min-w-0 max-w-20 gap-1.5 px-2 font-normal min-[420px]:max-w-28 sm:max-w-40 lg:max-w-36 xl:max-w-56"
            data-testid="workspace-switcher"
          >
            {activeTenant ? (
              <Building2 className="size-3.5 shrink-0 text-primary" />
            ) : (
              <Globe className="size-3.5 shrink-0 text-muted-foreground" />
            )}
            <span className="truncate">
              {activeTenant ? activeTenant.name : "Platform overview"}
            </span>
            <ChevronsUpDown className="size-3.5 shrink-0 opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-72 p-0" align="start">
          <Command>
            <CommandInput placeholder="Search tenants…" />
            <CommandList>
              <CommandEmpty>No tenants found.</CommandEmpty>
              <CommandGroup>
                <CommandItem
                  value="Platform overview"
                  onSelect={() => void pick(null)}
                  className="gap-2"
                  data-testid="workspace-option-platform"
                >
                  <Globe className="size-4 shrink-0 text-muted-foreground" />
                  <span className="flex-1">Platform overview</span>
                  {activeTenantId === null && (
                    <Check className="size-4 opacity-100" />
                  )}
                </CommandItem>
                {tenants.map((t) => (
                  <CommandItem
                    key={t._id}
                    value={t.name}
                    onSelect={() => void pick(t._id)}
                    className="gap-2"
                    data-testid={`workspace-option-${t.name}`}
                  >
                    <Building2 className="size-4 shrink-0 text-muted-foreground" />
                    <span className="flex-1 truncate">{t.name}</span>
                    {activeTenantId === t._id && (
                      <Check className="size-4 opacity-100" />
                    )}
                  </CommandItem>
                ))}
              </CommandGroup>
            </CommandList>
          </Command>
          {tenantPages.status !== "Exhausted" && (
            <div className="border-t p-2">
              <Button
                variant="ghost"
                size="sm"
                className="w-full"
                disabled={tenantPages.status !== "CanLoadMore"}
                onClick={() => tenantPages.loadMore(50)}
              >
                {tenantPages.status === "LoadingMore"
                  ? t("Loading…")
                  : t("Load more tenants")}
              </Button>
            </div>
          )}
        </PopoverContent>
      </Popover>

      {activeTenant && (
        <Badge
          variant="secondary"
          title={t("Operating as tenant")}
          aria-label={t("Operating as tenant")}
          className={cn(
            "h-8 max-w-28 shrink-0 truncate border-amber-200 bg-amber-50 px-2 text-xs text-amber-900 min-[480px]:max-w-none",
            "dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-200",
          )}
          data-testid="operating-as-badge"
        >
          <span className="hidden min-[480px]:inline">
            {t("Operating as tenant")}
          </span>
          <span className="hidden min-[420px]:inline min-[480px]:hidden">
            {t("Tenant mode")}
          </span>
          <Building2
            className="size-3.5 min-[420px]:hidden"
            aria-hidden="true"
          />
        </Badge>
      )}
    </div>
  );
}
