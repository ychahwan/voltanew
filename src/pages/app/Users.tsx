import { useAction, useMutation, usePaginatedQuery, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import type { Id } from "@/convex/_generated/dataModel";
import { api } from "@/convex/_generated/api";
import { useRef, useState, useEffect, useCallback } from "react";
import { toast } from "sonner";
import { friendlyError } from "@/lib/auth-error";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { DataTable, type Column } from "@/components/DataTable";
import { useAuth } from "@/hooks/use-auth";
import { ROLES, type Role } from "@/convex/schema";
import { ROLE_LABELS } from "@/lib/nav";
import { KeyRound, Pencil, Phone, Plus, Trash2, UserCog, Users as UsersIcon } from "lucide-react";
import { LIMITS } from "@/lib/limits";
import { generateTemporaryPassword } from "@/lib/temporary-password";
import { useLanguage } from "@/lib/i18n";
import {
  getCursorPageState,
  getNextCursorPageState,
  getPreviousCursorPageState,
  type CursorPageState,
} from "@/lib/data-table-pagination";

type AppUser = FunctionReturnType<typeof api.users.listPage>["page"][number];
const ASSIGNABLE_ROLES = [
  ROLES.TENANT_ADMIN,
  ROLES.OFFICE_OPERATOR,
  ROLES.FIELD_OPERATOR,
  ROLES.COLLECTOR,
  ROLES.CUSTOMER,
] as const;
const DIRECTORY_FILTER_ROLES = ASSIGNABLE_ROLES satisfies readonly Role[];
type AssignableRole = (typeof ASSIGNABLE_ROLES)[number];

export default function Users() {
  const { user: me } = useAuth();
  const { t } = useLanguage();
  const isPlatformAdmin = me?.role === ROLES.PLATFORM_ADMIN;
  const isAdmin =
    me?.role === ROLES.TENANT_ADMIN || isPlatformAdmin;
  const [directorySearchInput, setDirectorySearchInput] = useState("");
  const [directorySearch, setDirectorySearch] = useState("");
  const [directoryFilters, setDirectoryFilters] = useState<Record<string, string>>({});
  useEffect(() => {
    const timer = window.setTimeout(() => setDirectorySearch(directorySearchInput.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [directorySearchInput]);
  const selectedRole = DIRECTORY_FILTER_ROLES.find((role) => role === directoryFilters.role);
  const [userPageSize, setUserPageSize] = useState(50);
  const [userCursorState, setUserCursorState] = useState<CursorPageState>({
    queryKey: "",
    cursors: [null],
    pageIndex: 0,
  });
  const handleDirectoryFilters = useCallback((filters: Record<string, string>) => {
    setDirectoryFilters((current) => current.role === filters.role ? current : filters);
  }, []);

  const tenantPages = usePaginatedQuery(
    api.tenants.listPage,
    isPlatformAdmin && !me?.tenantId ? {} : "skip",
    { initialNumItems: 50 },
  );
  const tenants = tenantPages.results;
  // The backend follows the ACTIVE WORKSPACE: operating as a tenant lists
  // that tenant's users; platform-overview mode lists everyone.
  const inOverviewMode = isPlatformAdmin && !me?.tenantId;
  const directoryQueryKey = JSON.stringify([
    directorySearch.length >= 2 ? directorySearch : "",
    selectedRole ?? "",
    me?.tenantId ?? "",
    inOverviewMode,
    userPageSize,
  ]);
  const activeUserCursorState = getCursorPageState(userCursorState, directoryQueryKey);
  const userPage = useQuery(
    api.users.listPage,
    isAdmin
      ? {
          ...(directorySearch.length >= 2 ? { search: directorySearch } : {}),
          ...(selectedRole ? { role: selectedRole } : {}),
          paginationOpts: {
            cursor: activeUserCursorState.cursors[activeUserCursorState.pageIndex] ?? null,
            numItems: userPageSize,
          },
        }
      : "skip",
  );
  const userCount = useQuery(api.users.directoryCount, isAdmin ? {} : "skip");
  const users = userPage?.page ?? [];

  const createUser = useAction(api.users.createUser);
  const changeRole = useMutation(api.users.changeRole);
  const resetPassword = useAction(api.users.resetPassword);
  const deleteUser = useAction(api.users.deleteUser);

  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const creatingRef = useRef(false);
  const [resetting, setResetting] = useState(false);
  const resettingRef = useRef(false);
  const [deleting, setDeleting] = useState(false);
  const deletingRef = useRef(false);
  const [changingRole, setChangingRole] = useState(false);
  const changingRoleRef = useRef(false);
  const [deleteTarget, setDeleteTarget] = useState<AppUser | null>(null);
  const [roleTarget, setRoleTarget] = useState<AppUser | null>(null);
  const [roleValue, setRoleValue] = useState<AssignableRole>(ROLES.OFFICE_OPERATOR);
  const [archiveLinkedCustomer, setArchiveLinkedCustomer] = useState(false);
  const [form, setForm] = useState<{
    name: string;
    phone: string;
    role: AssignableRole;
    tempPassword: string;
    tenantId: Id<"tenants"> | "";
  }>({
    name: "",
    phone: "",
    role: ROLES.OFFICE_OPERATOR,
    tempPassword: "",
    tenantId: "",
  });
  const [resetTarget, setResetTarget] = useState<AppUser | null>(null);
  const [resetPasswordValue, setResetPasswordValue] = useState("");

  const tenantName = (user: AppUser) => user.tenantName ?? "—";

  // Platform-overview mode (no active workspace): users from all tenants are
  // listed, so a Tenant column helps — and "New user" needs an explicit
  // target. While operating as a tenant both are redundant.
  // While operating as a tenant, "New user" targets the active workspace
  // by default; in platform-overview mode the admin picks one explicitly.
  const effectiveTenantId =
    form.tenantId !== "" ? form.tenantId : me?.tenantId;

  if (!isAdmin) {
    return (
      <Card className="card-layered rounded-2xl">
        <CardContent className="p-10 text-center text-sm text-muted-foreground">
          {t("Only tenant admins can manage users.")}
        </CardContent>
      </Card>
    );
  }

  const columns: Column<AppUser>[] = [
    ...(inOverviewMode
      ? [
          {
            key: "tenant",
            header: t("Tenant"),
            value: (u: AppUser) => tenantName(u),
            render: (u: AppUser) => (
              <Badge variant="secondary" className="max-w-40 truncate">
                {tenantName(u)}
              </Badge>
            ),
          } satisfies Column<AppUser>,
        ]
      : []),
    {
      key: "name",
      header: t("Name"),
      value: (u) => u.name ?? "",
      render: (u) => (
        <span className="flex items-center gap-2 font-medium">
          <UserCog className="size-3.5 text-muted-foreground" /> {u.name ?? "—"}
        </span>
      ),
    },
    {
      key: "phone",
      header: t("Phone"),
      value: (u) => u.phone ?? u.email ?? "",
      render: (u) => (
        <span className="inline-flex items-center gap-1 font-mono text-xs">
          <Phone className="size-3 text-muted-foreground" />
          {u.phone ?? u.email ?? "—"}
        </span>
      ),
    },
    {
      key: "role",
      header: t("Role"),
      value: (u) => u.role ?? "",
      render: (u) =>
        u.role ? t(ROLE_LABELS[u.role]) : "—",
    },
    {
      key: "status",
      header: t("Status"),
      value: (u) => (u.mustChangePassword ? "temp" : "active"),
      render: (u) =>
        u.mustChangePassword ? (
          <Badge variant="secondary" className="border-0 bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300">
            {t("Temp password")}
          </Badge>
        ) : (
          <Badge variant="secondary">{t("Active")}</Badge>
        ),
    },
    {
      key: "actions",
      header: t("Actions"),
      sortable: false,
      align: "right",
      render: (u) => (
        <div className="flex justify-end gap-1">
          <Button
            variant="ghost"
            size="icon"
            className="size-8 text-amber-600 hover:text-amber-700 dark:text-amber-300"
            onClick={() => setResetTarget(u)}
            title={t("Reset password")}
            aria-label={t("Reset password")}
          >
            <KeyRound className="size-4" />
          </Button>
          {u._id !== me?._id && u.role !== ROLES.PLATFORM_ADMIN && (
            <Button
              variant="ghost"
              size="icon"
              className="size-8"
              onClick={() => {
                setRoleTarget(u);
                setRoleValue(ASSIGNABLE_ROLES.find((role) => role === u.role) ?? ROLES.OFFICE_OPERATOR);
              }}
              title={t("Change role")}
              aria-label={t("Change role for {name}", { name: u.name ?? u.phone ?? "" })}
            >
              <Pencil className="size-4" />
            </Button>
          )}
          {u._id !== me?._id && u.role !== ROLES.PLATFORM_ADMIN &&
            (u.role !== ROLES.TENANT_ADMIN || isPlatformAdmin) && (
              <Button
                variant="ghost"
                size="icon"
                className="size-8 text-destructive hover:text-destructive"
                onClick={() => {
                  setDeleteTarget(u);
                  setArchiveLinkedCustomer(false);
                }}
                title={t("Delete user")}
                aria-label={t("Delete user {name}", { name: u.name ?? u.phone ?? "" })}
              >
                <Trash2 className="size-4" />
              </Button>
            )}
        </div>
      ),
    },
  ];

  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight lg:text-[30px] lg:leading-9">{t("Users")}</h1>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {t("Create tenant users, including tenant admins, with a temporary password. Users change it at first login.")}
          </p>
        </div>
        <div className="flex gap-2">
          <Dialog open={open} onOpenChange={(next) => { if (!creatingRef.current) setOpen(next); }}>
            <DialogTrigger asChild>
              <Button>
                <Plus className="size-4" /> {t("New user")}
              </Button>
            </DialogTrigger>
            <DialogContent className="sm:max-w-md">
              <DialogHeader>
                <DialogTitle>{t("Create user")}</DialogTitle>
                <DialogDescription>
                  {t("They sign in with their phone number + the temporary password, then set a new one.")}
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label>{t("Name")}</Label>
                    <Input
                      maxLength={LIMITS.name}
                      value={form.name}
                      onChange={(e) => setForm({ ...form, name: e.target.value })}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>{t("Role")}</Label>
                    <Select
                      value={form.role}
                      onValueChange={(value) => {
                        const role = ASSIGNABLE_ROLES.find((candidate) => candidate === value);
                        if (role) setForm((current) => ({ ...current, role }));
                      }}
                    >
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {ASSIGNABLE_ROLES.map((r) => (
                          <SelectItem key={r} value={r}>
                            {t(ROLE_LABELS[r])}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>                  <div className="space-y-1.5">
                    <Label>{t("Phone number")}</Label>
                    <Input
                      type="tel"
                      maxLength={LIMITS.phone}
                      value={form.phone}
                      onChange={(e) => setForm({ ...form, phone: e.target.value })}
                      placeholder="+961 3 123 456"
                    />
                  </div>
                  {inOverviewMode && (
                    <div className="space-y-1.5">
                      <Label>{t("Tenant")}</Label>
                      <Select
                        value={effectiveTenantId}
                        onValueChange={(value) => {
                          if (value === "__load_more_tenants__") {
                            tenantPages.loadMore(50);
                            return;
                          }
                          const tenant = tenants.find((candidate) => candidate._id === value);
                          if (tenant) setForm((current) => ({ ...current, tenantId: tenant._id }));
                        }}
                      >
                        <SelectTrigger data-testid="new-user-tenant">
                          <SelectValue placeholder={t("Choose a tenant…")} />
                        </SelectTrigger>
                        <SelectContent>
                          {tenants.map((t) => (
                            <SelectItem key={t._id} value={t._id}>
                              {t.name}
                            </SelectItem>
                          ))}
                          {tenantPages.status !== "Exhausted" && (
                            <SelectItem
                              value="__load_more_tenants__"
                              disabled={tenantPages.status !== "CanLoadMore"}
                            >
                              {tenantPages.status === "LoadingMore" ? t("Loading…") : t("Load more tenants")}
                            </SelectItem>
                          )}
                        </SelectContent>
                      </Select>
                    </div>
                  )}
                <div className="space-y-1.5">
                  <Label>{t("Temporary password")}</Label>
                  <div className="flex gap-2">
                    <Input
                      maxLength={LIMITS.password}
                      value={form.tempPassword}
                      onChange={(e) => setForm({ ...form, tempPassword: e.target.value })}
                      placeholder={t("min 8 chars")}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setForm((current) => ({ ...current, tempPassword: generateTemporaryPassword() }))}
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
                    !form.name ||
                    !form.phone ||
                    form.tempPassword.length < 8 ||
                    (isPlatformAdmin && !effectiveTenantId)
                  }
                  onClick={async () => {
                    if (creatingRef.current) return;
                    creatingRef.current = true;
                    setCreating(true);
                    try {
                      if (isPlatformAdmin && !effectiveTenantId) return;
                      // Only platform admins pass a tenant target; an empty
                      // string would fail the v.id("tenants") validator.
                      const payload = {
                        name: form.name,
                        phone: form.phone,
                        role: form.role,
                        tempPassword: form.tempPassword,
                        ...(isPlatformAdmin && effectiveTenantId
                          ? { tenantId: effectiveTenantId }
                          : {}),
                      };
                      const created = await createUser(payload);
                      if (created.auditRecorded) {
                        toast.success(
                          t("User created — share {phone} / {password} securely", {
                            phone: form.phone,
                            password: form.tempPassword,
                          }),
                        );
                      } else {
                        toast.warning(t("User was created, but its audit event could not be saved. Do not retry account creation; contact an administrator."));
                      }
                      setOpen(false);
                      setForm({ name: "", phone: "", role: ROLES.OFFICE_OPERATOR, tempPassword: "", tenantId: "" });
                    } catch (e) {
                      toast.error(friendlyError(e, t("Failed")));
                    } finally {
                      creatingRef.current = false;
                      setCreating(false);
                    }
                  }}
                >
                  {t("Create user")}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </div>
      </div>

      {/* Reset password dialog */}
      <Dialog open={!!resetTarget} onOpenChange={(next) => { if (!next && !resettingRef.current) setResetTarget(null); }}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{t("Reset password")}</DialogTitle>
            <DialogDescription>
              {t("Sets a new temporary password for {name}. They must change it at next login.", { name: resetTarget?.name ?? "" })}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label>{t("New temporary password")}</Label>
            <div className="flex gap-2">
              <Input
                maxLength={LIMITS.password}
                value={resetPasswordValue}
                onChange={(e) => setResetPasswordValue(e.target.value)}
              />
              <Button
                variant="outline"
                size="sm"
                      onClick={() => setResetPasswordValue(generateTemporaryPassword())}
              >
                {t("Generate")}
              </Button>
            </div>
          </div>
          <DialogFooter>
            <Button
              disabled={resetting || resetPasswordValue.length < 8}
              onClick={async () => {
                if (!resetTarget || resettingRef.current) return;
                resettingRef.current = true;
                setResetting(true);
                try {
                  const result = await resetPassword({
                    userId: resetTarget._id,
                    tempPassword: resetPasswordValue,
                  });
                  if (result.auditRecorded) {
                    toast.success(t("Password reset"));
                  } else {
                    toast.warning(t("Password reset succeeded, but its audit event could not be saved. Do not retry; contact an administrator."));
                  }
                  setResetTarget(null);
                  setResetPasswordValue("");
                } catch (e) {
                  toast.error(friendlyError(e, t("Failed")));
                } finally {
                  resettingRef.current = false;
                  setResetting(false);
                }
              }}
            >
              {t("Reset password")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!roleTarget} onOpenChange={(next) => {
        if (!next && !changingRoleRef.current) setRoleTarget(null);
      }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("Change user role")}</DialogTitle>
            <DialogDescription>
              {t("Changes access for {name} immediately. The last tenant admin cannot be demoted.", {
                name: roleTarget?.name ?? roleTarget?.phone ?? "",
              })}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label>{t("Role")}</Label>
            <Select value={roleValue} onValueChange={(value) => {
              const role = ASSIGNABLE_ROLES.find((candidate) => candidate === value);
              if (role) setRoleValue(role);
            }}>
              <SelectTrigger aria-label={t("Role")}><SelectValue /></SelectTrigger>
              <SelectContent>
                {ASSIGNABLE_ROLES.map((role) => (
                  <SelectItem key={role} value={role}>{t(ROLE_LABELS[role])}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <DialogFooter>
            <Button variant="outline" disabled={changingRole} onClick={() => setRoleTarget(null)}>
              {t("Cancel")}
            </Button>
            <Button
              disabled={changingRole || !roleTarget || roleValue === roleTarget.role}
              onClick={async () => {
                if (!roleTarget || changingRoleRef.current) return;
                changingRoleRef.current = true;
                setChangingRole(true);
                try {
                  const result = await changeRole({ userId: roleTarget._id, role: roleValue });
                  toast.success(result.changed
                    ? t("Role updated to {role}", { role: t(ROLE_LABELS[result.role]) })
                    : t("Role unchanged"));
                  setRoleTarget(null);
                } catch (error) {
                  toast.error(friendlyError(error, t("Failed to update user role")));
                } finally {
                  changingRoleRef.current = false;
                  setChangingRole(false);
                }
              }}
            >
              {changingRole ? t("Saving…") : t("Save role")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!deleteTarget} onOpenChange={(next) => {
        if (!next && !deletingRef.current) setDeleteTarget(null);
      }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("Delete user account?")}</DialogTitle>
            <DialogDescription>
              {t("This permanently removes {name}'s sign-in account. Bills, payments, readings, tasks, and audit history are retained.", { name: deleteTarget?.name ?? deleteTarget?.phone ?? "" })}
            </DialogDescription>
          </DialogHeader>
          {deleteTarget?.role === ROLES.CUSTOMER && (
            <label className="flex items-start gap-2 rounded-lg border p-3 text-sm">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={archiveLinkedCustomer}
                onChange={(event) => setArchiveLinkedCustomer(event.target.checked)}
                disabled={deleting}
              />
              <span>{t("Also archive the linked customer record, if one exists. Existing bills and payment history remain available to staff.")}</span>
            </label>
          )}
          <DialogFooter>
            <Button variant="outline" disabled={deleting} onClick={() => setDeleteTarget(null)}>
              {t("Cancel")}
            </Button>
            <Button
              variant="destructive"
              disabled={deleting || !deleteTarget}
              onClick={async () => {
                if (!deleteTarget || deletingRef.current) return;
                deletingRef.current = true;
                setDeleting(true);
                try {
                  const result = await deleteUser({
                    userId: deleteTarget._id,
                    archiveCustomer: archiveLinkedCustomer,
                  });
                  toast.success(result.customerArchived
                    ? t("User deleted and linked customer archived; financial history was kept.")
                    : t("User deleted; related records were kept."));
                  setDeleteTarget(null);
                } catch (error) {
                  toast.error(friendlyError(error, t("Failed to delete user")));
                } finally {
                  deletingRef.current = false;
                  setDeleting(false);
                }
              }}
            >
              {deleting ? t("Deleting…") : t("Delete user")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

        <div className="rounded-2xl border bg-card p-4 shadow-sm">
          {(directorySearchInput.trim().length === 1 || directoryFilters.mustChangePassword) && (
            <p className="mb-3 text-xs text-muted-foreground" role="status">
              {directorySearchInput.trim().length === 1
                ? t("Enter at least 2 characters to search the full directory.")
                : t("Password status filtering applies to the current page only.")}
            </p>
          )}
          <DataTable
            columns={columns}
            rows={users}
            rowKey={(u) => u._id}
            pageSize={userPageSize}
            maxPageSize={50}
            totalRecordCount={
              userCount?.available && !directorySearch && !selectedRole && !directoryFilters.mustChangePassword
                ? userCount.totalRecordCount
                : undefined
            }
            isLoading={userPage === undefined}
            cursorNavigation={{
              pageNumber: activeUserCursorState.pageIndex + 1,
              canPrevious: activeUserCursorState.pageIndex > 0,
              canNext: Boolean(userPage && !userPage.isDone),
              onPrevious: () => setUserCursorState((state) =>
                getPreviousCursorPageState(state, directoryQueryKey)),
              onNext: () => {
                if (!userPage || userPage.isDone) return;
                setUserCursorState((state) =>
                  getNextCursorPageState(state, directoryQueryKey, userPage.continueCursor));
              },
              onPageSizeChange: setUserPageSize,
            }}
            serverSearch={directorySearch.length >= 2}
            onSearchChange={setDirectorySearchInput}
            searchPlaceholder={t("Search name, phone or email…")}
            onFilteredChange={handleDirectoryFilters}
            filters={[
              {
                key: "role",
                label: t("Role"),
                // Platform-admin accounts are platform-console-only: they never
                // appear in tenant workspaces (backend also filters the rows).
                options: Object.entries(ROLE_LABELS)
                  .filter(([value]) => value !== ROLES.PLATFORM_ADMIN)
                  .map(([value, label]) => ({ value, label: t(label) })),
                match: (u, v) => u.role === v,
              },
              {
                key: "mustChangePassword",
                label: t("Password"),
                options: [
                  { value: "temp", label: t("Temp password") },
                  { value: "set", label: t("Changed") },
                ],
                match: (u, v) =>
                  v === "temp" ? !!u.mustChangePassword : !u.mustChangePassword,
              },
            ]}
            emptyState={
              <span className="flex flex-col items-center gap-2 py-6 text-sm text-muted-foreground">
                <UsersIcon className="size-6" />
                {t("No users in your tenant yet.")}
              </span>
            }
          />
        </div>
    </div>
  );
}
