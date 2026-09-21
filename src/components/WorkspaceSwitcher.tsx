import { useAction, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { useState } from "react";
import { toast } from "sonner";
import { friendlyError } from "@/lib/auth-error";
import { useAuth } from "@/hooks/use-auth";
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

type TenantRow = {
  _id: string;
  name: string;
};

/**
 * Platform-admin global workspace switcher (Stripe-style): the active tenant
 * is stored on the admin's user row, so every page — Overview, Cabinets,
 * Clients, Bills, Settings, Tasks… — re-scopes to that tenant instantly.
 * "Platform overview" exits the tenant context entirely.
 */
export function WorkspaceSwitcher() {
  const { user } = useAuth();
  const isPlatformAdmin = user?.role === "platform_admin";
  const activeTenantId = (user?.tenantId as string | undefined) ?? "";

  const tenants = useQuery(
    api.tenants.list,
    isPlatformAdmin ? {} : "skip",
  ) as TenantRow[] | undefined;
  const setActiveTenant = useAction(api.users.setActiveTenant);

  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  if (!isPlatformAdmin) return null;

  const activeTenant = (tenants ?? []).find((t) => t._id === activeTenantId);

  const pick = async (tenantId: string) => {
    setBusy(true);
    try {
      await setActiveTenant({ tenantId: tenantId === "" ? null : (tenantId as any) });
      toast.success(
        tenantId === ""
          ? "Switched to platform overview"
          : `Now operating as ${(tenants ?? []).find((t) => t._id === tenantId)?.name ?? "tenant"}`,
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
            className="h-8 max-w-56 gap-1.5 font-normal"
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
                  onSelect={() => void pick("")}
                  className="gap-2"
                  data-testid="workspace-option-platform"
                >
                  <Globe className="size-4 shrink-0 text-muted-foreground" />
                  <span className="flex-1">Platform overview</span>
                  {activeTenantId === "" && (
                    <Check className="size-4 opacity-100" />
                  )}
                </CommandItem>
                {(tenants ?? []).map((t) => (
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
        </PopoverContent>
      </Popover>

      {activeTenant && (
        <Badge
          variant="secondary"
          className={cn(
            "hidden border-amber-200 bg-amber-100 text-[11px] text-amber-800",
            "dark:border-amber-900 dark:bg-amber-950 dark:text-amber-300 xl:inline-flex",
          )}
          data-testid="operating-as-badge"
        >
          Operating as tenant
        </Badge>
      )}
    </div>
  );
}
