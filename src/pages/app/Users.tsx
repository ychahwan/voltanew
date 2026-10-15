import { useQuery, useAction } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import type { Id } from "@/convex/_generated/dataModel";
import { api } from "@/convex/_generated/api";
import { useRef, useState } from "react";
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
import { ROLES } from "@/convex/schema";
import { ROLE_LABELS } from "@/lib/nav";
import { KeyRound, Phone, Plus, UserCog, Users as UsersIcon } from "lucide-react";
import { LIMITS } from "@/lib/limits";
import { generateTemporaryPassword } from "@/lib/temporary-password";
import { useLanguage } from "@/lib/i18n";

type AppUser = FunctionReturnType<typeof api.users.list>[number];
const ASSIGNABLE_ROLES = [
  ROLES.OFFICE_OPERATOR,
  ROLES.FIELD_OPERATOR,
  ROLES.COLLECTOR,
  ROLES.CUSTOMER,
] as const;
type AssignableRole = (typeof ASSIGNABLE_ROLES)[number];

export default function Users() {
  const { user: me } = useAuth();
  const { t } = useLanguage();
  const isPlatformAdmin = me?.role === ROLES.PLATFORM_ADMIN;
  const isAdmin =
    me?.role === ROLES.TENANT_ADMIN || isPlatformAdmin;

  const tenants = useQuery(api.tenants.list, {});
  // The backend follows the ACTIVE WORKSPACE: operating as a tenant lists
  // that tenant's users; platform-overview mode lists everyone.
  const users = useQuery(api.users.list, {});

  const createUser = useAction(api.users.createUser);
  const resetPassword = useAction(api.users.resetPassword);

  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const creatingRef = useRef(false);
  const [resetting, setResetting] = useState(false);
  const resettingRef = useRef(false);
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

  const tenantName = (id?: string | null) =>
    (tenants ?? []).find((t) => t._id === id)?.name ?? "—";

  // Platform-overview mode (no active workspace): users from all tenants are
  // listed, so a Tenant column helps — and "New user" needs an explicit
  // target. While operating as a tenant both are redundant.
  const inOverviewMode = isPlatformAdmin && !me?.tenantId;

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
            value: (u: AppUser) => tenantName(u.tenantId),
            render: (u: AppUser) => (
              <Badge variant="secondary" className="max-w-40 truncate">
                {tenantName(u.tenantId)}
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
      ),
    },
  ];

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{t("Users")}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {t("Create accounts with phone numbers and temporary passwords. Users change their password at first login.")}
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
                          const tenant = tenants?.find((candidate) => candidate._id === value);
                          if (tenant) setForm((current) => ({ ...current, tenantId: tenant._id }));
                        }}
                      >
                        <SelectTrigger data-testid="new-user-tenant">
                          <SelectValue placeholder={t("Choose a tenant…")} />
                        </SelectTrigger>
                        <SelectContent>
                          {(tenants ?? []).map((t) => (
                            <SelectItem key={t._id} value={t._id}>
                              {t.name}
                            </SelectItem>
                          ))}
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
                      await createUser(payload);
                      toast.success(
                        t("User created — share {phone} / {password} securely", {
                          phone: form.phone,
                          password: form.tempPassword,
                        }),
                      );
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
                  await resetPassword({
                    userId: resetTarget._id,
                    tempPassword: resetPasswordValue,
                  });
                  toast.success(t("Password reset"));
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

      {!users ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : (
        <div className="rounded-2xl border bg-card p-4 shadow-sm">
          <DataTable
            columns={columns}
            rows={users}
            rowKey={(u) => u._id}
            pageSize={10}
            searchPlaceholder={t("Search name or phone…")}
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
      )}
    </div>
  );
}
