import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import {
  Cable,
  HandCoins,
  KanbanSquare,
  ReceiptText,
  Users,
  Wallet,
} from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { useLanguage } from "@/lib/i18n";
import { ROLES } from "@/convex/schema";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";

/** Cmd+K (macOS) / Ctrl+K (elsewhere) command palette with role-scoped actions. */
export function QuickActionsPalette() {
  const { user } = useAuth();
  const { t: tr } = useLanguage();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);

  const role = user?.role;
  const isAdmin = role === ROLES.TENANT_ADMIN || role === ROLES.PLATFORM_ADMIN;
  const canManageClients = isAdmin || role === ROLES.OFFICE_OPERATOR;
  const canViewExpenses = canManageClients;
  const isStaff = role !== undefined && role !== ROLES.CUSTOMER;

  useEffect(() => {
    if (!isStaff) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isStaff]);

  if (!isStaff) return null;

  const actions = [
    canManageClients && { to: "/app/clients", icon: Users, label: tr("Manage clients") },
    { to: "/app/network", icon: Cable, label: tr("Cables & switches") },
    isAdmin && { to: "/app/bills", icon: ReceiptText, label: tr("Generate bills") },
    isAdmin && { to: "/app/collections", icon: HandCoins, label: tr("Approve collections") },
    { to: "/app/tasks", icon: KanbanSquare, label: tr("Team tasks") },
    canViewExpenses && { to: "/app/expenses", icon: Wallet, label: tr("Expenses") },
  ].filter((a): a is { to: string; icon: typeof Users; label: string } => !!a);

  return (
    <CommandDialog open={open} onOpenChange={setOpen}>
      <CommandInput placeholder={tr("Search quick actions...")} />
      <CommandList>
        <CommandEmpty>{tr("No actions found.")}</CommandEmpty>
        <CommandGroup heading={tr("Quick actions")}>
          {actions.map(({ to, icon: Icon, label }) => (
            <CommandItem
              key={to}
              value={label}
              onSelect={() => {
                setOpen(false);
                navigate(to);
              }}
            >
              <Icon className="size-4" /> {label}
            </CommandItem>
          ))}
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  );
}
