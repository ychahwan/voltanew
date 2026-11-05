import {
  useAction,
  useMutation,
  usePaginatedQuery,
  useQuery,
} from "convex/react";
import type { FunctionReturnType } from "convex/server";
import type { Id } from "@/convex/_generated/dataModel";
import { api } from "@/convex/_generated/api";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { friendlyError } from "@/lib/auth-error";
import { useAuth } from "@/hooks/use-auth";
import { ROLES } from "@/convex/schema";
import { useLanguage } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import {
  CursorNextButton,
  CursorPaginationSummary,
} from "@/components/CursorNextButton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LIMITS } from "@/lib/limits";
import { generateTemporaryPassword } from "@/lib/temporary-password";
import {
  Building2,
  Archive,
  ArchiveRestore,
  Plus,
  Trash2,
  Users as UsersIcon,
} from "lucide-react";
import { appPageContainerClass } from "@/lib/app-shell-layout";

type TenantRow = FunctionReturnType<
  typeof api.tenants.listPage
>["page"][number];
type TenantStatsResult = FunctionReturnType<typeof api.tenantAdmin.stats>;

const STAT_KEYS = [
  "users",
  "clients",
  "bills",
  "payments",
  "readings",
  "switches",
  "tvCables",
  "cabinets",
  "tasks",
  "expenses",
] as const;

export default function Tenants() {
  const { user } = useAuth();
  const { t } = useLanguage();
  const isPlatformAdmin = user?.role === ROLES.PLATFORM_ADMIN;

  const tenantPages = usePaginatedQuery(
    api.tenants.listPage,
    isPlatformAdmin ? {} : "skip",
    { initialNumItems: 50 },
  );
  const tenants = tenantPages.results;
  const setArchived = useMutation(api.tenantAdmin.setArchived);
  const deleteTenant = useAction(api.tenantAdmin.deleteTenant);
  // Tenant creation lives on THIS page (platform console): it spins up a
  // workspace + its tenant-admin account in one step.
  const createTenant = useAction(api.users.createTenant);

  const [busyId, setBusyId] = useState<string | null>(null);
  const [deleteProgress, setDeleteProgress] = useState<{
    tenantId: string;
    removed: number;
  } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<TenantRow | null>(null);
  const [statsTarget, setStatsTarget] = useState<TenantRow | null>(null);
  const [confirmText, setConfirmText] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const creatingRef = useRef(false);
  const [createForm, setCreateForm] = useState({
    name: "",
    adminName: "",
    adminPhone: "",
    adminPassword: "",
  });

  if (!isPlatformAdmin) {
    return (
      <Card className="card-layered rounded-2xl">
        <CardContent className="p-10 text-center text-sm text-muted-foreground">
          {t("Only platform admins can manage tenants.")}
        </CardContent>
      </Card>
    );
  }

  // The user types the tenant name to confirm deletion — same pattern as a
  // GitHub repo delete, so a mis-click can never wipe a workspace.
  const confirmMatches =
    !!deleteTarget && confirmText.trim() === deleteTarget.name;

  const handleDelete = async () => {
    if (!deleteTarget) return;
    const tenantId = deleteTarget._id;
    const tenantName = deleteTarget.name;
    setBusyId(tenantId);
    let removedTotal =
      deleteProgress?.tenantId === tenantId ? deleteProgress.removed : 0;
    let deletionStarted = false;
    if (deleteProgress?.tenantId !== tenantId) {
      setDeleteProgress({ tenantId, removed: 0 });
    }
    try {
      let complete = false;
      while (!complete) {
        deletionStarted = true;
        const res = await deleteTenant({ tenantId });
        removedTotal += res.deletedTotal;
        complete = res.complete;
        setDeleteProgress({ tenantId, removed: removedTotal });
      }
      toast.success(
        t("Tenant {name} deleted ({count} rows removed)", {
          name: tenantName,
          count: removedTotal,
        }),
      );
      setDeleteProgress(null);
      setDeleteTarget(null);
      setConfirmText("");
    } catch (e) {
      toast.error(
        deletionStarted
          ? t(
              "Tenant deletion did not finish. Some rows may already be removed; confirm again to resume. Removed data cannot be restored.",
            )
          : friendlyError(e, t("Failed")),
      );
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className={appPageContainerClass}>
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {t("Tenants")}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {t(
              "All workspaces on this platform. Deleting a tenant permanently removes every client, bill, payment, account and file — there is no undo.",
            )}
          </p>
        </div>
        <Dialog
          open={createOpen}
          onOpenChange={(next) => {
            if (!creatingRef.current) setCreateOpen(next);
          }}
        >
          <DialogTrigger asChild>
            <Button>
              <Plus className="size-4" /> {t("New tenant")}
            </Button>
          </DialogTrigger>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>{t("New tenant + admin")}</DialogTitle>
              <DialogDescription>
                {t(
                  "Creates the workspace and its tenant admin account. The admin signs in with this phone + temp password.",
                )}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label>{t("Tenant name")}</Label>
                <Input
                  maxLength={LIMITS.name}
                  value={createForm.name}
                  onChange={(e) =>
                    setCreateForm({ ...createForm, name: e.target.value })
                  }
                  placeholder="Beirut Cable Co."
                />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="new-admin-name">{t("Admin name")}</Label>
                  <Input
                    id="new-admin-name"
                    maxLength={LIMITS.name}
                    value={createForm.adminName}
                    onChange={(e) =>
                      setCreateForm({
                        ...createForm,
                        adminName: e.target.value,
                      })
                    }
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>{t("Admin phone")}</Label>
                  <Input
                    type="tel"
                    maxLength={LIMITS.phone}
                    value={createForm.adminPhone}
                    onChange={(e) =>
                      setCreateForm({
                        ...createForm,
                        adminPhone: e.target.value,
                      })
                    }
                    placeholder="+961 3 123 456"
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label>{t("Temporary password")}</Label>
                <div className="flex gap-2">
                  <Input
                    maxLength={LIMITS.password}
                    value={createForm.adminPassword}
                    onChange={(e) =>
                      setCreateForm({
                        ...createForm,
                        adminPassword: e.target.value,
                      })
                    }
                    placeholder={t("min 8 chars")}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      setCreateForm({
                        ...createForm,
                        adminPassword: generateTemporaryPassword(),
                      })
                    }
                  >
                    {t("Generate")}
                  </Button>
                </div>
              </div>
            </div>
            <DialogFooter>
              <Button
                disabled={
                  creating ||
                  !createForm.name ||
                  !createForm.adminName ||
                  !createForm.adminPhone ||
                  createForm.adminPassword.length < 8
                }
                onClick={async () => {
                  if (creatingRef.current) return;
                  creatingRef.current = true;
                  setCreating(true);
                  try {
                    const result = await createTenant(createForm);
                    if (result.status === "incomplete") {
                      const message =
                        result.stage === "admin_account"
                          ? t(
                              "Workspace {id} was created, but administrator creation was not confirmed. Check the user directory before retrying.",
                              { id: result.tenantId },
                            )
                          : t(
                              "Workspace {id} and its administrator were created, but final setup did not finish. Check settings and active workspace before retrying.",
                              { id: result.tenantId },
                            );
                      toast.error(message);
                      setCreateOpen(false);
                      setCreateForm({
                        name: "",
                        adminName: "",
                        adminPhone: "",
                        adminPassword: "",
                      });
                      return;
                    }
                    toast.success(t("Tenant created"));
                    setCreateOpen(false);
                    setCreateForm({
                      name: "",
                      adminName: "",
                      adminPhone: "",
                      adminPassword: "",
                    });
                  } catch (e) {
                    toast.error(friendlyError(e, t("Failed")));
                  } finally {
                    creatingRef.current = false;
                    setCreating(false);
                  }
                }}
              >
                {t("Create tenant")}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      {tenantPages.status === "LoadingFirstPage" ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : tenants.length === 0 ? (
        <div className="rounded-2xl border bg-card p-10 text-center shadow-sm">
          <Building2 className="mx-auto size-8 text-muted-foreground" />
          <p className="mt-3 text-sm text-muted-foreground">
            {t("No tenants yet. Create one from the Users page.")}
          </p>
        </div>
      ) : (
        <div className="grid gap-3">
          {tenants.map((tenant) => (
            <div
              key={tenant._id}
              className="flex flex-col gap-3 rounded-2xl border bg-card p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <Building2 className="size-4 shrink-0 text-muted-foreground" />
                  <p className="truncate font-medium">{tenant.name}</p>
                  {tenant.archived && (
                    <Badge
                      variant="secondary"
                      className="border-0 bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300"
                    >
                      {t("Archived")}
                    </Badge>
                  )}
                  {tenant.deletionStartedAt !== undefined && (
                    <Badge variant="destructive">
                      {t("Deletion in progress")}
                    </Badge>
                  )}
                </div>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {t("Created {date}", {
                    date: new Date(tenant.createdAt).toLocaleDateString(),
                  })}
                </p>
              </div>
              <div className="flex shrink-0 flex-wrap gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setStatsTarget(tenant)}
                >
                  <UsersIcon className="size-4" /> {t("Data")}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={
                    busyId === tenant._id ||
                    tenant.deletionStartedAt !== undefined
                  }
                  onClick={async () => {
                    setBusyId(tenant._id);
                    try {
                      await setArchived({
                        tenantId: tenant._id,
                        archived: !tenant.archived,
                      });
                    } catch (e) {
                      toast.error(friendlyError(e, t("Failed")));
                    } finally {
                      setBusyId(null);
                    }
                  }}
                >
                  {tenant.deletionStartedAt !== undefined ? (
                    <>
                      <Archive className="size-4" /> {t("Deletion locked")}
                    </>
                  ) : tenant.archived ? (
                    <>
                      <ArchiveRestore className="size-4" /> {t("Restore")}
                    </>
                  ) : (
                    <>
                      <Archive className="size-4" /> {t("Archive")}
                    </>
                  )}
                </Button>
                <Button
                  variant="destructive"
                  size="sm"
                  disabled={busyId === tenant._id}
                  onClick={() => {
                    setConfirmText("");
                    setDeleteTarget(tenant);
                  }}
                >
                  <Trash2 className="size-4" />{" "}
                  {tenant.deletionStartedAt !== undefined
                    ? t("Resume deletion")
                    : t("Delete")}
                </Button>
              </div>
            </div>
          ))}
          {tenantPages.status !== "Exhausted" && (
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <CursorPaginationSummary
                recordCount={tenants.length}
                pageSize={50}
                hasMore
                label={t("Tenants")}
              />
              <CursorNextButton
                onClick={() => tenantPages.loadMore(50)}
                loading={tenantPages.status === "LoadingMore"}
                disabled={
                  tenantPages.status !== "CanLoadMore" &&
                  tenantPages.status !== "LoadingMore"
                }
              />
            </div>
          )}
          {tenantPages.status === "Exhausted" && (
            <div className="flex justify-center pt-2">
              <CursorPaginationSummary
                recordCount={tenants.length}
                pageSize={50}
                hasMore={false}
                label={t("Tenants")}
              />
            </div>
          )}
        </div>
      )}

      {/* Data stats dialog */}
      <Dialog
        open={!!statsTarget}
        onOpenChange={(o) => !o && setStatsTarget(null)}
      >
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{statsTarget?.name}</DialogTitle>
            <DialogDescription>
              {t("Row counts across this tenant's data.")}
            </DialogDescription>
          </DialogHeader>
          {statsTarget && <TenantStats tenantId={statsTarget._id} />}
        </DialogContent>
      </Dialog>

      {/* Delete confirmation dialog */}
      <Dialog
        open={!!deleteTarget}
        onOpenChange={(o) => {
          if (!o && deleteTarget && busyId === deleteTarget._id) return;
          if (!o) {
            setDeleteTarget(null);
            setConfirmText("");
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-destructive">
              {t("Delete tenant {name}?", { name: deleteTarget?.name ?? "" })}
            </DialogTitle>
            <DialogDescription>
              {t(
                "This permanently deletes all clients, bills, payments, readings, switches, cables, cabinets, tasks, expenses, uploads, staff accounts and their sign-ins. Archived data is deleted too. This cannot be undone.",
              )}
            </DialogDescription>
          </DialogHeader>
          {deleteTarget && deleteProgress?.tenantId === deleteTarget._id && (
            <p role="status" className="text-sm text-muted-foreground">
              {busyId === deleteTarget._id
                ? t("Deleting tenant data; {count} rows removed so far…", {
                    count: deleteProgress.removed,
                  })
                : t(
                    "Deletion is incomplete. {count} rows have been removed; confirm again to resume.",
                    { count: deleteProgress.removed },
                  )}
            </p>
          )}
          <div className="space-y-1.5">
            <p className="text-sm text-muted-foreground">
              {t("Type the tenant name to confirm:")}
            </p>
            <Input
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              placeholder={deleteTarget?.name ?? ""}
              autoFocus
            />
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              disabled={busyId === deleteTarget?._id}
              onClick={() => setDeleteTarget(null)}
            >
              {t("Cancel")}
            </Button>
            <Button
              variant="destructive"
              disabled={!confirmMatches || busyId === deleteTarget?._id}
              onClick={handleDelete}
            >
              <Trash2 className="size-4" /> {t("Delete forever")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** Loads per-table counts for one tenant (backend enforces platform admin). */
function TenantStats({ tenantId }: { tenantId: Id<"tenants"> }) {
  const { t } = useLanguage();
  const stats: TenantStatsResult | undefined = useQuery(api.tenantAdmin.stats, {
    tenantId,
  });

  if (stats === undefined) {
    return <p className="py-4 text-sm text-muted-foreground">Loading…</p>;
  }
  if (stats === null) {
    return (
      <p className="py-4 text-sm text-muted-foreground">Tenant not found.</p>
    );
  }
  return (
    <div className="grid grid-cols-2 gap-2 py-1">
      {STAT_KEYS.map((key) => (
        <div
          key={key}
          className="flex items-center justify-between rounded-lg border bg-muted/40 px-3 py-1.5 text-sm"
        >
          <span className="text-muted-foreground">{key}</span>
          <span className="font-medium tabular-nums">
            {stats.counts[key] === "500+"
              ? t("500+")
              : stats.counts[key] === null
                ? t("Unavailable")
                : (stats.counts[key] ?? 0).toLocaleString()}
          </span>
        </div>
      ))}
    </div>
  );
}
