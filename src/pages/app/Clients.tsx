import { useQuery, useMutation, useAction } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { ROLES } from "@/convex/schema";
import { useAuth } from "@/hooks/use-auth";
import { useState, useMemo, useEffect, useCallback } from "react";
import { toast } from "sonner";
import { Link } from "react-router";
import { friendlyError } from "@/lib/auth-error";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { DataTable, type Column } from "@/components/DataTable";
import { SearchCombobox } from "@/components/SearchCombobox";
import { NotifyClientsDialog } from "@/components/NotifyClientsDialog";
import { BalanceReconciliationCard } from "@/components/BalanceReconciliationCard";
import { DirectoryMetrics } from "@/components/DirectoryMetrics";
import { fmtMoney } from "@/lib/format";
import { selectVisibleRows } from "@/lib/client-table";
import {
  exactTotalForUnfilteredQuery,
  getCursorPageState,
  getNextCursorPageState,
  getPreviousCursorPageState,
  type CursorPageState,
} from "@/lib/data-table-pagination";
import { isExactClientIdentifierSearch } from "@/lib/directory-search";
import { sumAmountsInCurrency } from "@/lib/billing";
import { LIMITS } from "@/lib/limits";
import { useLanguage } from "@/lib/i18n";
import {
  Archive,
  BadgePercent,
  CircleCheck,
  CircleOff,
  MessageSquareText,
  Eye,
  Pencil,
  Plus,
  ShieldCheck,
  UserCircle,
  UserRound,
  UserPlus,
  Users,
} from "lucide-react";

import {
  CLIENT_STATUSES,
  STATUS_STYLE,
  type Client,
} from "./clients/client-types";

export default function Clients() {
  const { t, lang } = useLanguage();
  const { user } = useAuth();
  const canArchiveClients =
    user?.role === ROLES.TENANT_ADMIN || user?.role === ROLES.PLATFORM_ADMIN;
  const canReviewClientBalances = canArchiveClients;
  const [directorySearch, setDirectorySearch] = useState("");
  const [debouncedDirectorySearch, setDebouncedDirectorySearch] = useState("");
  const [zoneFilter, setZoneFilter] = useState("");
  const [cabinetFilter, setCabinetFilter] = useState<Id<"cabinets"> | "">("");
  const [tableFilters, setTableFilters] = useState<Record<string, string>>({});
  const [directoryPageSize, setDirectoryPageSize] = useState(25);
  const [directorySort, setDirectorySort] = useState<{
    key:
      | "code"
      | "name"
      | "phone"
      | "cabinet"
      | "zone"
      | "status"
      | "balanceDue";
    direction: "asc" | "desc";
  }>({ key: "code", direction: "asc" });
  const [directoryCursorState, setDirectoryCursorState] =
    useState<CursorPageState>({ queryKey: "", cursors: [null], pageIndex: 0 });
  useEffect(() => {
    const timer = window.setTimeout(
      () => setDebouncedDirectorySearch(directorySearch.trim()),
      250,
    );
    return () => window.clearTimeout(timer);
  }, [directorySearch]);
  const handleTableFilters = useCallback((filters: Record<string, string>) => {
    setTableFilters((current) =>
      current.status === filters.status ? current : filters,
    );
  }, []);
  const clientStatusFilter = CLIENT_STATUSES.find(
    (status) => status === tableFilters.status,
  );
  const settings = useQuery(api.settings.get, {});
  const directoryQueryKey = JSON.stringify([
    debouncedDirectorySearch,
    clientStatusFilter ?? "",
    zoneFilter,
    cabinetFilter,
    directorySort.key,
    directorySort.direction,
    directoryPageSize,
    directorySort.key === "balanceDue" ? (settings?.currency ?? "USD") : "",
    directorySort.key === "balanceDue" ? (settings?.usdToLbpRate ?? 89_000) : 0,
  ]);
  const activeDirectoryCursor = getCursorPageState(
    directoryCursorState,
    directoryQueryKey,
  );
  const clientPage = useQuery(api.clients.directoryPage, {
    paginationOpts: {
      cursor:
        activeDirectoryCursor.cursors[activeDirectoryCursor.pageIndex] ?? null,
      numItems: directoryPageSize,
    },
    ...(debouncedDirectorySearch ? { search: debouncedDirectorySearch } : {}),
    ...(clientStatusFilter ? { status: clientStatusFilter } : {}),
    ...(zoneFilter ? { zone: zoneFilter } : {}),
    ...(cabinetFilter ? { cabinetId: cabinetFilter } : {}),
    sortBy: directorySort.key,
    sortDirection: directorySort.direction,
  });
  const overviewCounts = useQuery(api.overview.summary, {});
  const totalClients = overviewCounts?.available
    ? overviewCounts.clientCount
    : null;
  const activeClients = overviewCounts?.available
    ? overviewCounts.activeClients
    : null;
  const clients = clientPage?.page ?? [];
  const directoryIsLoading = clientPage === undefined;
  const createClient = useMutation(api.clients.create);
  const updateClient = useMutation(api.clients.update);
  const linkUser = useMutation(api.clients.linkUser);
  const createUser = useAction(api.users.createUser);

  const [open, setOpen] = useState(false);
  const [edit, setEdit] = useState<Client | null>(null);
  const [linkTarget, setLinkTarget] = useState<Client | null>(null);
  const [linkPhone, setLinkPhone] = useState("");
  // WhatsApp reminder dialog (bulk via header, individual via a row action).
  const [notifyOpen, setNotifyOpen] = useState(false);
  const [notifyTarget, setNotifyTarget] = useState<Client | null>(null);
  const [form, setForm] = useState({
    name: "",
    family: "",
    address: "",
    building: "",
    street: "",
    phone: "",
    createPortal: false,
    portalPassword: "",
  });

  const EMPTY_FORM = {
    name: "",
    family: "",
    address: "",
    building: "",
    street: "",
    phone: "",
    createPortal: false,
    portalPassword: "",
  };

  const openEdit = (c: Client) => {
    setEdit(c);
    setForm({
      name: c.name,
      family: c.family ?? "",
      address: c.address,
      building: c.building ?? "",
      street: c.street ?? "",
      phone: c.phone ?? "",
      createPortal: false,
      portalPassword: "",
    });
    setOpen(true);
  };

  const submit = async () => {
    let clientCreated = false;
    try {
      if (edit) {
        await updateClient({
          id: edit._id,
          name: form.name,
          family: form.family || undefined,
          address: form.address,
          building: form.building || undefined,
          street: form.street || undefined,
          phone: form.phone || undefined,
        });
        toast.success(t("Client updated"));
      } else {
        // Validate portal-only fields before inserting the durable client row.
        if (form.createPortal && !form.phone) {
          throw new Error(
            t("Phone number is required to create the portal account"),
          );
        }
        if (form.createPortal && form.portalPassword.length < 8) {
          throw new Error(
            t("Temporary password must be at least 8 characters"),
          );
        }
        const clientId = await createClient({
          name: form.name,
          family: form.family || undefined,
          address: form.address,
          building: form.building || undefined,
          street: form.street || undefined,
          phone: form.phone || undefined,
        });
        clientCreated = true;
        // Optionally provision the customer portal account in one flow
        if (form.createPortal) {
          const portal = await createUser({
            name: `${form.name} ${form.family}`.trim(),
            phone: form.phone,
            role: "customer",
            tempPassword: form.portalPassword,
          });
          await linkUser({ id: clientId, phone: form.phone });
          if (portal.auditRecorded) {
            toast.success(
              t(
                "Client created — portal account ready, share the password now (it must be changed at first sign-in)",
              ),
            );
          } else {
            toast.warning(
              t(
                "Portal account was created, but its audit event could not be saved. Do not retry account creation; contact an administrator.",
              ),
            );
          }
        } else {
          toast.success(t("Client created"));
        }
      }
      setOpen(false);
      setEdit(null);
      setForm(EMPTY_FORM);
    } catch (e) {
      if (clientCreated) {
        // Auth actions span separate Convex transactions. A lost response can
        // leave a portal user created but unlinked; close/reset the form so a
        // retry cannot create a duplicate client or account.
        toast.warning(
          t(
            "Client was saved, but portal setup may have partially completed. Check Users and the client link before retrying.",
          ),
        );
        setOpen(false);
        setEdit(null);
        setForm(EMPTY_FORM);
      } else {
        toast.error(friendlyError(e, t("Failed to save client")));
      }
    }
  };

  const setStatus = async (c: Client, status: Client["status"]) => {
    try {
      await updateClient({ id: c._id, status });
      toast.success(t("Client {status}", { status: t(status) }));
    } catch (e) {
      toast.error(friendlyError(e, t("Update failed")));
    }
  };

  const setWaived = async (c: Client, waived: boolean) => {
    if (c.status === "archived") {
      toast.error(t("Billing waivers are unavailable for archived clients"));
      return;
    }
    try {
      await updateClient({ id: c._id, waived });
      toast.success(
        waived
          ? t("{name} is now waived — no bills will be generated for them", {
              name: c.name,
            })
          : t("{name} is back on normal billing", { name: c.name }),
      );
    } catch (e) {
      toast.error(friendlyError(e, t("Update failed")));
    }
  };

  const [cabinetSearch, setCabinetSearch] = useState("");
  const cabinetSearchResults = useQuery(api.cabinets.searchOptions, {
    q: cabinetSearch,
    selectedId: cabinetFilter || undefined,
  });
  const [visibleTableClientIds, setVisibleTableClientIds] = useState<
    string[] | null
  >(null);
  const [pageBalanceClientIds, setPageBalanceClientIds] = useState<
    Id<"clients">[]
  >([]);
  const pageBalances = useQuery(
    api.clients.balancesForPage,
    pageBalanceClientIds.length > 0
      ? { clientIds: pageBalanceClientIds }
      : "skip",
  );
  const balanceByClientId = useMemo(
    () =>
      new Map(
        (pageBalances ?? []).map(({ clientId, byCurrency }) => [
          clientId,
          byCurrency,
        ]),
      ),
    [pageBalances],
  );
  const displayCurrency = settings?.currency ?? "USD";
  const displayRate = settings?.usdToLbpRate ?? 89_000;
  const zoneOptions = (settings?.zones ?? []).map((z) => ({
    value: z,
    label: z,
  }));
  const cabinetOptions = (cabinetSearchResults ?? []).map((cb) => ({
    value: cb._id,
    label: `${cb.code} — ${cb.name}`,
  }));

  const visibleClients = clients;
  const filteredVisibleClients = useMemo(
    () => selectVisibleRows(visibleClients, visibleTableClientIds),
    [visibleClients, visibleTableClientIds],
  );

  const columns: Column<Client>[] = [
    {
      key: "code",
      header: t("Code"),
      value: (c) => c.code,
      render: (c) => (
        <Link
          to={`/app/clients/${c._id}`}
          className="inline-flex items-center gap-1.5 font-mono text-xs text-primary hover:underline"
        >
          <UserRound className="size-3.5" /> {c.code}
        </Link>
      ),
    },
    {
      key: "name",
      header: t("Name"),
      value: (c) => `${c.name} ${c.family ?? ""}`,
      render: (c) => (
        <span className="font-medium">
          {c.name}
          {c.family && (
            <span className="text-muted-foreground"> {c.family}</span>
          )}
        </span>
      ),
    },
    {
      key: "phone",
      header: t("Phone"),
      value: (c) => c.phone ?? "",
      render: (c) =>
        c.phone ? (
          <a
            href={`tel:${c.phone}`}
            className="font-mono text-xs text-muted-foreground hover:text-primary hover:underline"
          >
            {c.phone}
          </a>
        ) : (
          <span className="text-muted-foreground">—</span>
        ),
    },
    {
      key: "cabinet",
      header: t("Cabinets"),
      sortable: false,
      value: (c) => (c.cabinetCodes ?? []).join(", "),
      render: (c) =>
        !c.networkMetadataAvailable ? (
          <span className="text-muted-foreground">
            {t("Network metadata unavailable")}
          </span>
        ) : (c.cabinetCodes ?? []).length > 0 ? (
          <span className="flex flex-wrap gap-1">
            {c.cabinetCodes!.slice(0, 2).map((code) => (
              <Badge
                key={code}
                variant="outline"
                className="rounded-md font-mono text-xs"
                title={`Cabinet ${code}`}
              >
                {code}
              </Badge>
            ))}
            {c.cabinetCodes!.length > 2 && (
              <Badge
                variant="outline"
                className="rounded-md text-xs text-muted-foreground"
                title={(c.cabinetCodes ?? []).join(", ")}
              >
                +{c.cabinetCodes!.length - 2}
              </Badge>
            )}
          </span>
        ) : (
          <span className="text-muted-foreground">—</span>
        ),
    },
    {
      key: "zone",
      header: t("Zone"),
      sortable: false,
      value: (c) => c.zone ?? "",
      render: (c) =>
        !c.networkMetadataAvailable ? (
          <span className="text-muted-foreground">
            {t("Network metadata unavailable")}
          </span>
        ) : c.zone ? (
          <Badge variant="secondary" className="rounded-full">
            {c.zone}
          </Badge>
        ) : (
          <span className="text-muted-foreground">—</span>
        ),
    },
    {
      key: "status",
      header: t("Status"),
      sortable: false,
      value: (c) => c.status,
      render: (c) => (
        <span className="inline-flex items-center gap-1.5">
          <Badge className={`border-0 ${STATUS_STYLE[c.status]}`}>
            {t(c.status)}
          </Badge>
          {c.waived && (
            <Badge className="border-0 bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-300">
              <BadgePercent className="size-3" /> {t("waived")}
            </Badge>
          )}
        </span>
      ),
    },
    {
      key: "balanceDue",
      header: t("Balance due"),
      sortable: totalClients !== null && totalClients <= 1_000,
      align: "right",
      value: (c) => {
        const breakdown = balanceByClientId.get(c._id);
        return breakdown == null || settings === undefined
          ? null
          : sumAmountsInCurrency(breakdown, displayCurrency, displayRate);
      },
      render: (c) => {
        if (
          settings === undefined ||
          !pageBalanceClientIds.includes(c._id) ||
          pageBalances === undefined
        ) {
          return <span className="text-muted-foreground">{t("Loading…")}</span>;
        }
        const balances = balanceByClientId.get(c._id);
        if (balances == null) {
          return (
            <span className="text-muted-foreground">
              {t("Balance unavailable")}
            </span>
          );
        }
        const total = sumAmountsInCurrency(
          balances,
          displayCurrency,
          displayRate,
        );
        if (total === 0)
          return (
            <span className="text-muted-foreground">
              {fmtMoney(0, displayCurrency)}
            </span>
          );
        return (
          <span className="font-semibold text-rose-600 dark:text-rose-300">
            {fmtMoney(total, displayCurrency)}
          </span>
        );
      },
    },
    {
      key: "actions",
      header: t("Actions"),
      sortable: false,
      render: (c) => (
        <div className="flex items-center gap-1">
          <Button
            asChild
            variant="ghost"
            size="icon"
            className="size-8 text-muted-foreground hover:text-foreground"
          >
            <Link
              to={`/app/clients/${c._id}`}
              title={t("View client details")}
              aria-label={t("View client details")}
            >
              <Eye className="size-4" />
            </Link>
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="size-8 text-emerald-600 hover:text-emerald-700 dark:text-emerald-300"
            onClick={() => {
              setNotifyTarget(c);
              setNotifyOpen(true);
            }}
            title={t("Send WhatsApp reminder")}
            aria-label={t("Send WhatsApp reminder")}
            data-testid="client-notify"
          >
            <MessageSquareText className="size-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="size-8 text-primary hover:text-primary/80"
            onClick={() => openEdit(c)}
            title={t("Edit client")}
            aria-label={t("Edit client")}
          >
            <Pencil className="size-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="size-8 text-muted-foreground hover:text-foreground"
            onClick={() => {
              setLinkTarget(c);
              setLinkPhone("");
            }}
            title={t("Link portal user")}
            aria-label={t("Link portal user")}
          >
            <UserPlus className="size-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className={
              c.waived
                ? "size-8 text-violet-600 dark:text-violet-300"
                : "size-8 text-muted-foreground hover:text-foreground"
            }
            disabled={c.status === "archived"}
            onClick={() => setWaived(c, !c.waived)}
            title={
              c.status === "archived"
                ? t("Billing waivers are unavailable for archived clients")
                : c.waived
                  ? t("Remove payment waiver (resume billing)")
                  : t("Waive from payment (no bills generated)")
            }
            aria-label={
              c.status === "archived"
                ? t("Billing waivers are unavailable for archived clients")
                : t("Toggle payment waiver")
            }
          >
            <BadgePercent className="size-3.5" />
          </Button>
          {canArchiveClients && c.status !== "archived" ? (
            <Button
              variant="ghost"
              size="icon"
              className="size-8 text-destructive hover:text-destructive"
              onClick={() => setStatus(c, "archived")}
              title={t("Archive client (keeps billing history)")}
              aria-label={t("Archive client")}
            >
              <Archive className="size-3.5" />
            </Button>
          ) : canArchiveClients ? (
            <Button
              variant="ghost"
              size="icon"
              className="size-8 text-muted-foreground hover:text-foreground"
              onClick={() => setStatus(c, "active")}
              title={t("Reactivate client")}
              aria-label={t("Reactivate client")}
            >
              <ShieldCheck className="size-3.5" />
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight lg:text-[30px] lg:leading-9">
            <UserRound className="size-6 text-primary" /> {t("Clients")}
          </h1>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {t(
              "Manage customer accounts — name, family, address, building, street. Click a code for the full detail view.",
            )}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            {t(
              "Loaded {count} clients. Use Next to load more while searching.",
              { count: clients.length },
            )}
          </p>
        </div>
        <div className="flex gap-2">
          <Button
            variant="outline"
            onClick={() => {
              setNotifyTarget(null);
              setNotifyOpen(true);
            }}
            data-testid="notify-open"
          >
            <MessageSquareText className="size-4" /> {t("Notify clients")}
          </Button>
          <Dialog
            open={open}
            onOpenChange={(o) => {
              setOpen(o);
              if (!o) setEdit(null);
            }}
          >
            <DialogTrigger asChild>
              <Button>
                <Plus className="size-4" /> {t("New client")}
              </Button>
            </DialogTrigger>
            <DialogContent className="sm:max-w-md">
              <DialogHeader>
                <DialogTitle>
                  {edit ? t("Edit client") : t("New client")}
                </DialogTitle>
                <DialogDescription>
                  {edit
                    ? t("Update the client's account details.")
                    : t("The account code is generated automatically.")}
                </DialogDescription>
              </DialogHeader>
              <div className="grid gap-3">
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="client-name">{t("First name")}</Label>
                    <Input
                      id="client-name"
                      maxLength={LIMITS.name}
                      value={form.name}
                      onChange={(e) =>
                        setForm({ ...form, name: e.target.value })
                      }
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="client-family">{t("Family")}</Label>
                    <Input
                      id="client-family"
                      maxLength={LIMITS.family}
                      value={form.family}
                      onChange={(e) =>
                        setForm({ ...form, family: e.target.value })
                      }
                    />
                  </div>
                </div>
                <div className="space-y-1.5">
                  {" "}
                  <Label htmlFor="client-address">{t("Address")}</Label>
                  <Input
                    id="client-address"
                    maxLength={LIMITS.address}
                    value={form.address}
                    onChange={(e) =>
                      setForm({ ...form, address: e.target.value })
                    }
                    placeholder="Bldg 12, 3rd floor"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="client-building">{t("Building")}</Label>
                    <Input
                      id="client-building"
                      maxLength={LIMITS.address}
                      value={form.building}
                      onChange={(e) =>
                        setForm({ ...form, building: e.target.value })
                      }
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="client-street">{t("Street")}</Label>
                    <Input
                      id="client-street"
                      maxLength={LIMITS.address}
                      value={form.street}
                      onChange={(e) =>
                        setForm({ ...form, street: e.target.value })
                      }
                    />
                  </div>
                </div>
                <div className="space-y-1.5">
                  {" "}
                  <Label htmlFor="client-phone">{t("Phone")}</Label>
                  <Input
                    id="client-phone"
                    maxLength={LIMITS.phone}
                    value={form.phone}
                    onChange={(e) =>
                      setForm({ ...form, phone: e.target.value })
                    }
                    placeholder="+961 3 123 456"
                  />
                </div>
                {!edit && (
                  <div className="space-y-3 rounded-lg border bg-muted/30 p-3">
                    <label className="flex items-start gap-2.5">
                      <input
                        type="checkbox"
                        className="mt-0.5 size-4 accent-primary"
                        checked={form.createPortal}
                        onChange={(e) =>
                          setForm({ ...form, createPortal: e.target.checked })
                        }
                      />
                      <span className="text-sm">
                        <span className="font-medium">
                          {t("Create customer portal account")}
                        </span>
                        <span className="block text-xs text-muted-foreground">
                          {t(
                            "The client signs in with this phone number to view their bills.",
                          )}
                        </span>
                      </span>
                    </label>
                    {form.createPortal && (
                      <div className="space-y-1.5">
                        <Label htmlFor="client-portal-pw">
                          {t("Temporary password")}
                        </Label>
                        <Input
                          id="client-portal-pw"
                          type="text"
                          maxLength={LIMITS.password}
                          value={form.portalPassword}
                          onChange={(e) =>
                            setForm({ ...form, portalPassword: e.target.value })
                          }
                          placeholder={t(
                            "min. 8 characters — share with the client",
                          )}
                        />
                        <p className="text-xs text-muted-foreground">
                          {t(
                            "They will be asked to change it at first sign-in.",
                          )}
                        </p>
                      </div>
                    )}
                  </div>
                )}
              </div>
              <DialogFooter>
                <Button
                  onClick={submit}
                  disabled={
                    !form.name ||
                    !form.address ||
                    (form.createPortal &&
                      (!form.phone || form.portalPassword.length < 8))
                  }
                >
                  {edit ? t("Save changes") : t("Create client")}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </div>
      </div>

      {/* Link-user dialog */}
      <Dialog
        open={!!linkTarget}
        onOpenChange={(o) => {
          if (!o) {
            setLinkTarget(null);
            setLinkPhone("");
          }
        }}
      >
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <UserPlus className="size-4 text-primary" />{" "}
              {t("Link portal user")}
            </DialogTitle>
            <DialogDescription>
              {t(
                "Enter the phone number of a user created on the Users page. They will see this client's bills in their portal.",
              )}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="link-phone">{t("User phone number")}</Label>
            <Input
              id="link-phone"
              type="tel"
              maxLength={LIMITS.phone}
              value={linkPhone}
              onChange={(e) => setLinkPhone(e.target.value)}
              placeholder="+961 3 123 456"
            />
          </div>
          <DialogFooter>
            <Button
              disabled={linkPhone.trim().length < 6}
              onClick={async () => {
                if (!linkTarget) return;
                try {
                  await linkUser({ id: linkTarget._id, phone: linkPhone });
                  toast.success(t("Customer linked"));
                  setLinkTarget(null);
                  setLinkPhone("");
                } catch (e) {
                  toast.error(friendlyError(e, t("Link failed")));
                }
              }}
            >
              {t("Link user")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <DirectoryMetrics
        locale={lang}
        total={totalClients}
        metrics={[
          { label: t("Total clients"), count: totalClients, icon: Users },
          {
            label: t("Active clients"),
            count: activeClients,
            icon: CircleCheck,
            tone: STATUS_STYLE.active,
            share: true,
          },
          {
            label: t("Suspended or archived"),
            count:
              totalClients == null || activeClients == null
                ? null
                : totalClients - activeClients,
            icon: CircleOff,
            tone: STATUS_STYLE.suspended,
            share: true,
          },
        ]}
      />

      {canReviewClientBalances && settings?.tenantId && (
        <BalanceReconciliationCard
          key={settings._id ?? settings.tenantId}
          tenantId={settings.tenantId}
          currency={settings.currency ?? "USD"}
        />
      )}

      <div className="rounded-2xl border bg-card p-4 shadow-sm">
        {totalClients !== null && totalClients > 1_000 && (
          <p className="mb-3 text-sm text-muted-foreground">
            {t("Balance sorting is unavailable for directories over 1,000 clients.")}
          </p>
        )}
        <DataTable
          columns={columns}
          rows={visibleClients}
          rowKey={(c) => c._id}
          onVisibleRowsChange={setVisibleTableClientIds}
          onPageRowsChange={(rows) =>
            setPageBalanceClientIds(rows.map((row) => row._id))
          }
          pageSize={25}
          pageSizeChoices={[25, 50, 100]}
          maxPageSize={100}
          totalRecordCount={exactTotalForUnfilteredQuery(
            overviewCounts?.clientCount,
            overviewCounts?.available,
            Boolean(
              directorySearch.trim() ||
              clientStatusFilter ||
              zoneFilter ||
              cabinetFilter,
            ),
          )}
          isLoading={directoryIsLoading}
          cursorNavigation={{
            pageNumber: activeDirectoryCursor.pageIndex + 1,
            canPrevious: activeDirectoryCursor.pageIndex > 0,
            canNext: Boolean(clientPage && !clientPage.isDone),
            onPrevious: () =>
              setDirectoryCursorState((state) =>
                getPreviousCursorPageState(state, directoryQueryKey),
              ),
            onNext: () => {
              if (!clientPage || clientPage.isDone) return;
              setDirectoryCursorState((state) =>
                getNextCursorPageState(
                  state,
                  directoryQueryKey,
                  clientPage.continueCursor,
                ),
              );
            },
            onPageSizeChange: setDirectoryPageSize,
          }}
          serverSearch={Boolean(directorySearch.trim())}
          serverFilters
          serverSort
          onServerSortChange={(key, direction) => {
            if (
              key === "code" ||
              key === "name" ||
              key === "phone" ||
              (key === "balanceDue" && totalClients !== null && totalClients <= 1_000)
            ) {
              setDirectorySort({ key, direction });
            } else {
              setDirectorySort({ key: "code", direction: "asc" });
            }
          }}
          onSearchChange={setDirectorySearch}
          onFilteredChange={handleTableFilters}
          searchPlaceholder={t("Search client name, code or phone…")}
          filters={[
            {
              key: "status",
              label: t("Status"),
              options: CLIENT_STATUSES.map((s) => ({ value: s, label: t(s) })),
              match: (c, v) => c.status === v,
            },
          ]}
          /* Zone, cabinet (writable combobox) and the reset live in the
               same toolbar row as the built-in filters via toolbarExtra. */
          toolbarExtra={
            <>
              <select
                aria-label={t("Filter by zone")}
                value={zoneFilter}
                onChange={(e) => {
                  setZoneFilter(e.target.value);
                }}
                data-testid="client-zone-filter"
                className="h-9 rounded-md border border-input bg-background px-3 text-sm shadow-xs outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
              >
                <option value="">{t("Zone: all")}</option>
                {zoneOptions.map((z) => (
                  <option key={z.value} value={z.value}>
                    {z.label}
                  </option>
                ))}
              </select>
              {/* Writable (type-to-filter) cabinet filter — a plain select
                    does not scale to the tenant's cabinet list. */}
              <SearchCombobox
                className="w-56"
                value={cabinetFilter}
                onValueChange={(value) =>
                  setCabinetFilter(
                    cabinetSearchResults?.find(
                      (cabinet) => cabinet._id === value,
                    )?._id ?? "",
                  )
                }
                options={cabinetOptions}
                placeholder={t("Cabinet: all")}
                searchPlaceholder={t("Search cabinet…")}
                searchValue={cabinetSearch}
                onSearchValueChange={setCabinetSearch}
                triggerButtonProps={{
                  "data-testid": "client-cabinet-filter",
                  "aria-label": t("Filter by cabinet"),
                }}
              />
              {(zoneFilter || cabinetFilter) && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setZoneFilter("");
                    setCabinetFilter("");
                  }}
                >
                  {t("Clear network filters")}
                </Button>
              )}
            </>
          }
          emptyState={
            <span className="flex flex-col items-center gap-2 py-6 text-sm text-muted-foreground">
              <UserCircle className="size-6" />
              {t("No clients yet. Create your first client account.")}
            </span>
          }
        />
      </div>

      {/* Bulk audience counts and selection are resolved server-side so lazy
          table pagination never truncates a filtered reminder run. */}
      <NotifyClientsDialog
        open={notifyOpen}
        onOpenChange={setNotifyOpen}
        clients={clients}
        filteredClients={filteredVisibleClients}
        filteredSearch={debouncedDirectorySearch}
        filteredStatus={clientStatusFilter}
        filteredAudienceUnavailable={Boolean(
          zoneFilter ||
          cabinetFilter ||
          (directorySearch.trim().length > 0 &&
            directorySearch.trim().length < 2 &&
            !isExactClientIdentifierSearch(directorySearch.trim())),
        )}
        initialClientId={notifyTarget?._id ?? null}
      />
    </div>
  );
}
