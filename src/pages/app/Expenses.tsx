import { usePaginatedQuery, useQuery, useMutation } from "convex/react";
import { useAuthToken } from "@convex-dev/auth/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { friendlyError } from "@/lib/auth-error";
import { LIMITS } from "@/lib/limits";
import { uploadAuthenticatedFile } from "@/lib/storage-upload";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { DataTable, type Column } from "@/components/DataTable";
import { SearchCombobox } from "@/components/SearchCombobox";
import { fmtMoney, parseMoneyToCents } from "@/lib/format";
import { MONTH_NAMES } from "@/lib/format";
import {
  expenseTotalsByCurrency,
  expensesByCategory,
  EXPENSE_CATEGORY_ICONS,
  EXPENSE_CATEGORY_COLORS,
  type ExpenseCategoryIcon,
  type ExpenseCategoryColor,
} from "@/lib/expenses";
import { toCsv, downloadCsv } from "@/lib/csv";
import { useAuth } from "@/hooks/use-auth";
import { ROLES } from "@/convex/schema";
import { useLanguage } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { MAX_EXPENSE_ATTACHMENT_BYTES } from "@/lib/security";
import {
  Archive,
  Building2,
  Cable,
  CircleEllipsis,
  Download,
  Droplets,
  Fuel,
  Package,
  DollarSign,
  Paperclip,
  Pencil,
  Plus,
  Receipt,
  RotateCcw,
  Settings2,
  Tag,
  Trash2,
  TrendingDown,
  Truck,
  Users,
  Wallet,
  Wrench,
  Zap,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

const CATEGORY_ICONS: Record<ExpenseCategoryIcon, LucideIcon> = {
  Fuel,
  Droplets,
  Wrench,
  Package,
  Zap,
  Cable,
  Users,
  Building2,
  Truck,
  CircleEllipsis,
  Tag,
};

const CATEGORY_CHIP: Record<ExpenseCategoryColor, string> = {
  amber: "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300",
  orange: "bg-orange-100 text-orange-700 dark:bg-orange-950 dark:text-orange-300",
  sky: "bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300",
  violet: "bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300",
  yellow: "bg-yellow-100 text-yellow-700 dark:bg-yellow-950 dark:text-yellow-300",
  cyan: "bg-cyan-100 text-cyan-700 dark:bg-cyan-950 dark:text-cyan-300",
  emerald: "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300",
  rose: "bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300",
  indigo: "bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300",
  slate: "bg-slate-100 text-slate-700 dark:bg-slate-950 dark:text-slate-300",
};

type ExpenseRow = FunctionReturnType<typeof api.expenses.listPage>["page"][number];
type CategoryRow = FunctionReturnType<typeof api.expenses.listCategories>[number];
type Currency = "USD" | "LBP";
type CategoryEditForm = { name: string; icon: ExpenseCategoryIcon; color: ExpenseCategoryColor };

function localDateValue(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function isCurrency(value: string): value is Currency {
  return value === "USD" || value === "LBP";
}

function isExpenseStatus(value: string): value is ExpenseForm["status"] {
  return value === "pending" || value === "paid";
}

function isCategoryIcon(value: string): value is ExpenseCategoryIcon {
  return EXPENSE_CATEGORY_ICONS.some((icon) => icon === value);
}

function isCategoryColor(value: string): value is ExpenseCategoryColor {
  return EXPENSE_CATEGORY_COLORS.some((color) => color === value);
}

type ExpenseForm = {
  categoryId: Id<"expenseCategories"> | "";
  amount: string;
  currency: Currency;
  date: string;
  description: string;
  refCode: string;
  dueDate: string;
  status: "pending" | "paid";
};

function CategoryIcon({ icon, color }: { icon: string; color: string }) {
  const Icon = CATEGORY_ICONS[isCategoryIcon(icon) ? icon : "Tag"] ?? Tag;
  const chip = CATEGORY_CHIP[isCategoryColor(color) ? color : "slate"];
  return (
    <span
      className={`inline-flex size-7 shrink-0 items-center justify-center rounded-lg ${
        chip
      }`}
    >
      <Icon className="size-4" />
    </span>
  );
}

export default function Expenses() {
  const accessToken = useAuthToken();
  const { t } = useLanguage();
  const { user } = useAuth();
  // Office operators record expenses; only admins manage the category list —
  // the backend enforces canManageSettings here.
  const canManage =
    user?.role === ROLES.TENANT_ADMIN ||
    user?.role === ROLES.PLATFORM_ADMIN ||
    user?.role === ROLES.OFFICE_OPERATOR;
  const canManageCategories =
    user?.role === ROLES.TENANT_ADMIN || user?.role === ROLES.PLATFORM_ADMIN;
  const [expenseSearchInput, setExpenseSearchInput] = useState("");
  const [expenseSearch, setExpenseSearch] = useState("");
  useEffect(() => {
    const timer = window.setTimeout(() => setExpenseSearch(expenseSearchInput.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [expenseSearchInput]);

  const [year, setYear] = useState<string>(String(new Date().getFullYear()));
  const [month, setMonth] = useState<string>("all");
  const [currencyFilter, setCurrencyFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const pageCurrency = currencyFilter === "USD"
    ? "USD"
    : currencyFilter === "LBP"
      ? "LBP"
      : undefined;
  const expensePageArgs = useMemo((): {
    search?: string;
    year?: number;
    month?: number;
    currency?: "USD" | "LBP";
  } => ({
    ...(expenseSearch ? { search: expenseSearch } : {}),
    ...(year !== "all" && Number.isInteger(Number(year)) ? { year: Number(year) } : {}),
    ...(year !== "all" && month !== "all" && Number.isInteger(Number(month))
      ? { month: Number(month) }
      : {}),
    ...(pageCurrency
      ? { currency: pageCurrency }
      : {}),
  }), [expenseSearch, month, pageCurrency, year]);
  const expensePages = usePaginatedQuery(
    api.expenses.listPage,
    expensePageArgs,
    { initialNumItems: 50 },
  );
  const expenses = expensePages.results;
  const categories = useQuery(api.expenses.listCategories, {});
  const settings = useQuery(api.settings.get, {});
  const today = localDateValue();

  const ensureTemplate = useMutation(api.expenses.ensureTemplate);
  const createExpense = useMutation(api.expenses.create);
  const updateExpense = useMutation(api.expenses.update);
  const removeExpense = useMutation(api.expenses.remove);
  const createCategory = useMutation(api.expenses.createCategory);
  const archiveCategory = useMutation(api.expenses.archiveCategory);
  const deleteCategory = useMutation(api.expenses.deleteCategory);
  const updateCategory = useMutation(api.expenses.updateCategory);
  const restoreTemplate = useMutation(api.expenses.restoreTemplate);
  const [restoring, setRestoring] = useState(false);

  const restoreDefaults = async () => {
    setRestoring(true);
    try {
      const r = await restoreTemplate({});
      toast.success(
        r.inserted > 0
          ? t("Restored {count} default categories", { count: r.inserted })
          : t("Default categories are already in place"),
      );
      setRestoreConfirmOpen(false);
    } catch (e) {
      toast.error(friendlyError(e, t("Restore failed")));
    } finally {
      setRestoring(false);
    }
  };

  // Seed the predefined template once per tenant (idempotent, no-op after
  // first run). The in-flight guard stops React StrictMode's double effect
  // invocation from racing the backend seed (duplicate categories).
  const ensureInFlight = useRef(false);
  useEffect(() => {
    if (!user || expensePages.status === "LoadingFirstPage" || ensureInFlight.current) return;
    ensureInFlight.current = true;
    ensureTemplate({})
      .then((r) => {
        if (r.inserted > 0) toast.success(t("Added {count} expense categories from the template", { count: r.inserted }));
      })
      .catch(() => {})
      .finally(() => {
        ensureInFlight.current = false;
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?._id, expensePages.status === "LoadingFirstPage"]);

  const activeCategories = useMemo(
    () => (categories ?? []).filter((c) => c.status === "active"),
    [categories],
  );

  // ── Filters ────────────────────────────────────────────────────────────────
  const years = useMemo(() => {
    const set = new Set<number>();
    for (const x of expenses ?? []) set.add(Number(x.date.slice(0, 4)));
    set.add(new Date().getFullYear());
    return [...set].sort((a, b) => b - a);
  }, [expenses]);

  const expenseCountArgs = useMemo((): {
    year?: number;
    month?: number;
    currency?: "USD" | "LBP";
    status?: "pending" | "paid";
  } => {
    const parsedYear = Number(year);
    const parsedMonth = Number(month);
    return {
      ...(year !== "all" && Number.isInteger(parsedYear) ? { year: parsedYear } : {}),
      ...(month !== "all" && Number.isInteger(parsedMonth) ? { month: parsedMonth } : {}),
      ...(currencyFilter === "USD" || currencyFilter === "LBP"
        ? { currency: currencyFilter }
        : {}),
      ...(statusFilter === "pending" || statusFilter === "paid"
        ? { status: statusFilter }
        : {}),
    };
  }, [currencyFilter, month, statusFilter, year]);
  const expenseDirectoryCount = useQuery(
    api.expenses.directoryCount,
    expenseCountArgs,
  );

  const filtered = useMemo(() => {
    let rows = expenses ?? [];
    if (year !== "all") rows = rows.filter((x) => x.date.startsWith(`${year}-`));
    if (month !== "all") rows = rows.filter((x) => x.date.slice(5, 7) === month.padStart(2, "0"));
    if (currencyFilter !== "all") rows = rows.filter((x) => x.currency === currencyFilter);
    if (statusFilter !== "all") rows = rows.filter((x) => x.status === statusFilter);
    return rows;
  }, [expenses, year, month, currencyFilter, statusFilter]);

  const totals = expenseTotalsByCurrency(filtered);
  const categoryTotals = expensesByCategory(
    filtered.map((x) => ({
      id: x._id,
      categoryId: x.categoryName,
      amount: x.amount,
      currency: x.currency,
      date: x.date,
    })),
  );
  const seenCurrencies = new Set<string>();
  const topCategories = categoryTotals.filter((category) => {
    if (category.count === 0 || seenCurrencies.has(category.currency)) return false;
    seenCurrencies.add(category.currency);
    return true;
  });

  // ── Expense dialog state ───────────────────────────────────────────────────
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<ExpenseRow | null>(null);
  const [form, setForm] = useState<ExpenseForm>({
    categoryId: "",
    amount: "",
    currency: "USD",
    date: localDateValue(),
    description: "",
    refCode: "",
    dueDate: "",
    status: "pending",
  });
  const [attachment, setAttachment] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const generateUploadUrl = useMutation(api.expenses.generateUploadUrl);
  const abandonUpload = useMutation(api.storageUploads.abandon);
  const handleAttachmentChange = (file: File | null) => {
    if (!file) {
      setAttachment(null);
      return;
    }
    const allowedTypes = new Set(["image/jpeg", "image/png", "image/webp", "application/pdf"]);
    if (!allowedTypes.has(file.type.toLowerCase())) {
      toast.error(t("Only JPEG, PNG, WebP, and PDF attachments are allowed"));
      setAttachment(null);
      return;
    }
    if (file.size <= 0 || file.size > MAX_EXPENSE_ATTACHMENT_BYTES) {
      toast.error(t("Attachment must be smaller than 10 MB"));
      setAttachment(null);
      return;
    }
    setAttachment(file);
  };

  const openCreate = () => {
    setEditing(null);
    setForm({
      categoryId: activeCategories[0]?._id ?? "",
      amount: "",
      currency: settings?.currency ?? "USD",
      date: localDateValue(),
      description: "",
      refCode: "",
      dueDate: "",
      status: "pending",
    });
    setAttachment(null);
    setDialogOpen(true);
  };

  const [viewing, setViewing] = useState<ExpenseRow | null>(null);
  const [expenseDeleteTarget, setExpenseDeleteTarget] = useState<ExpenseRow | null>(null);
  const [deletingExpense, setDeletingExpense] = useState(false);

  const openEdit = (row: ExpenseRow) => {
    setEditing(row);
    setForm({
      categoryId: row.categoryId,
      amount: (row.amount / 100).toFixed(2),
      currency: row.currency,
      date: row.date,
      description: row.description ?? "",
      refCode: row.refCode ?? "",
      dueDate: row.dueDate ?? "",
      status: row.status,
    });
    setAttachment(null);
    setDialogOpen(true);
  };

  const submitExpense = async () => {
    let cents: number;
    try {
      cents = parseMoneyToCents(form.amount);
    } catch {
      toast.error(t("Enter a valid amount (e.g. 12.50)"));
      return;
    }
    if (cents <= 0) {
      toast.error(t("Amount must be greater than zero"));
      return;
    }
    if (!form.categoryId) {
      toast.error(t("Pick a category"));
      return;
    }
    setSaving(true);
    let orphanedUpload: { intentId: Id<"uploadIntents">; storageId?: string } | undefined;
    try {
      // Upload attachment first (if a new file was chosen)
      let attachmentId: string | undefined;
      let attachmentIntentId: Id<"uploadIntents"> | undefined;
      if (attachment) {
        const upload = await generateUploadUrl({});
        attachmentIntentId = upload.intentId;
        orphanedUpload = { intentId: upload.intentId };
        const stored = await uploadAuthenticatedFile(
          attachment,
          upload.intentId,
          accessToken,
        );
        attachmentId = stored.storageId;
        orphanedUpload.storageId = stored.storageId;
      }
      const payload = {
        categoryId: form.categoryId,
        amount: cents,
        currency: form.currency,
        date: form.date,
        description: form.description || undefined,
        refCode: form.refCode || undefined,
        dueDate: form.dueDate || undefined,
        status: form.status,
        ...(attachmentId ? { attachmentId } : {}),
        ...(attachmentIntentId ? { attachmentIntentId } : {}),
      };
      if (editing) {
        await updateExpense({ id: editing._id, ...payload });
        toast.success(t("Expense updated"));
      } else {
        await createExpense(payload);
        toast.success(t("Expense recorded"));
      }
      setDialogOpen(false);
    } catch (e) {
      if (orphanedUpload) {
        try {
          await abandonUpload(orphanedUpload);
        } catch {
          // Keep the original save error visible; the intent expires if cleanup fails.
        }
      }
      toast.error(friendlyError(e, t("Failed to save expense")));
    } finally {
      setSaving(false);
    }
  };

  const handleRemove = async (row: ExpenseRow) => {
    setDeletingExpense(true);
    try {
      await removeExpense({ id: row._id });
      toast.success(t("Expense deleted"));
      setExpenseDeleteTarget(null);
    } catch (e) {
      toast.error(friendlyError(e, t("Failed to delete")));
    } finally {
      setDeletingExpense(false);
    }
  };

  // ── Bulk delete (select-all in the table) ────────────────────────────────
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [selectionResetKey, setSelectionResetKey] = useState(0);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const deleteSelected = async () => {
    if (selectedIds.length === 0) return;
    setBulkDeleting(true);
    try {
      let ok = 0;
      for (const id of selectedIds) {
        const expenseId = (expenses ?? []).find((expense) => expense._id === id)?._id;
        if (!expenseId) continue;
        try {
          await removeExpense({ id: expenseId });
          ok++;
        } catch {
          // keep going — report the count at the end
        }
      }
      toast.success(
        t("Deleted {ok} expense(s){skipped}", {
          ok,
          skipped:
            ok < selectedIds.length
              ? t(" — {count} skipped (already removed or not permitted)", { count: selectedIds.length - ok })
              : "",
        }),
      );
      setSelectedIds([]);
      setSelectionResetKey((k) => k + 1);
    } finally {
      setBulkDeleting(false);
    }
  };

  // ── Category manager ───────────────────────────────────────────────────────
  const [catOpen, setCatOpen] = useState(false);
  const [newCat, setNewCat] = useState("");
  const [editCat, setEditCat] = useState<CategoryRow | null>(null);
  const [editCatForm, setEditCatForm] = useState<CategoryEditForm>({ name: "", icon: "Tag", color: "slate" });
  const [categoryConfirmation, setCategoryConfirmation] = useState<{
    category: CategoryRow;
    action: "archive" | "delete";
  } | null>(null);
  const [categoryBusy, setCategoryBusy] = useState(false);
  const [restoreConfirmOpen, setRestoreConfirmOpen] = useState(false);
  const [categorySaving, setCategorySaving] = useState(false);

  const openEditCategory = (cat: CategoryRow) => {
    setEditCat(cat);
    setEditCatForm({
      name: cat.name,
      icon: isCategoryIcon(cat.icon) ? cat.icon : "Tag",
      color: isCategoryColor(cat.color) ? cat.color : "slate",
    });
  };

  const submitEditCategory = async () => {
    if (!editCat || !editCatForm.name.trim()) return;
    setCategorySaving(true);
    try {
      await updateCategory({
        id: editCat._id,
        name: editCatForm.name,
        icon: editCatForm.icon,
        color: editCatForm.color,
      });
      toast.success(t("Category \"{name}\" updated", { name: editCatForm.name.trim() }));
      setEditCat(null);
    } catch (e) {
      toast.error(friendlyError(e, t("Failed to update category")));
    } finally {
      setCategorySaving(false);
    }
  };

  const handleCategoryAction = async () => {
    if (!categoryConfirmation) return;
    const { category, action } = categoryConfirmation;
    setCategoryBusy(true);
    try {
      if (action === "delete") {
        await deleteCategory({ id: category._id });
        toast.success(t("Category \"{name}\" deleted", { name: category.name }));
      } else {
        await archiveCategory({ id: category._id });
        toast.success(t("Category \"{name}\" archived — history kept", { name: category.name }));
      }
      setCategoryConfirmation(null);
    } catch (e) {
      toast.error(friendlyError(e, action === "delete" ? t("Cannot delete — archive it instead?") : t("Failed to archive category")));
    } finally {
      setCategoryBusy(false);
    }
  };

  const submitCategory = async () => {
    if (!newCat.trim()) return;
    setCategorySaving(true);
    try {
      await createCategory({ name: newCat });
      toast.success(t("Category \"{name}\" added", { name: newCat.trim() }));
      setNewCat("");
    } catch (e) {
      toast.error(friendlyError(e, t("Failed to add category")));
    } finally {
      setCategorySaving(false);
    }
  };

  // ── CSV export ─────────────────────────────────────────────────────────────
  const exportCsv = () => {
    if (filtered.length === 0) {
      toast.error(t("Nothing to export in the current view"));
      return;
    }
    const csv = toCsv(
      ["Date", "Category", "Description", "Reference", `Amount (${currencyFilter === "all" ? "original" : currencyFilter})`, "Currency", "Recorded by"],
      filtered.map((x) => [
        x.date,
        x.categoryName,
        x.description ?? "",
        x.refCode ?? "",
        (x.amount / 100).toFixed(2),
        x.currency,
        x.recorderName,
      ]),
    );
    const parts = [
      "expenses",
      year !== "all" ? year : null,
      month !== "all" ? MONTH_NAMES[Number(month) - 1] : null,
    ].filter(Boolean);
    downloadCsv(`${parts.join("-")}.csv`, csv);
    toast.success(t("Exported {count} expense(s)", { count: filtered.length }));
  };

  const expenseCategoryOptions = [
    ...activeCategories.map((category) => ({ value: category._id, label: category.name })),
    ...(editing && !activeCategories.some((category) => category._id === editing.categoryId)
      ? [{ value: editing.categoryId, label: `${editing.categoryName} (${t("archived")})` }]
      : []),
  ];

  // ── Table columns ──────────────────────────────────────────────────────────
  const columns: Column<ExpenseRow>[] = [
    {
      key: "id",
      header: t("ID"),
      value: (x) => x._id,
      render: (x) => (
        <button
          type="button"
          onClick={() => setViewing(x)}
          className="font-mono text-xs text-primary hover:underline"
          title={`${t("View details")} · ${x._id}`}
          aria-label={t("View details")}
        >
          {x._id.slice(0, 8)}
        </button>
      ),
    },
    {
      key: "date",
      header: t("Date"),
      value: (x) => x.date,
      render: (x) => (
        <span className="whitespace-nowrap font-medium">
          {new Date(`${x.date}T00:00:00`).toLocaleDateString(undefined, {
            day: "numeric",
            month: "short",
            year: "numeric",
          })}
        </span>
      ),
    },
    {
      key: "category",
      header: t("Category"),
      value: (x) => x.categoryName,
      render: (x) => (
        <span className="flex items-center gap-2">
          <CategoryIcon icon={x.categoryIcon} color={x.categoryColor} />
          <span className="font-medium">{x.categoryName}</span>
        </span>
      ),
    },
    {
      key: "description",
      header: t("Description"),
      value: (x) => x.description ?? "",
      render: (x) => (
        <button
          type="button"
          onClick={() => setViewing(x)}
          className="block max-w-64 truncate text-left text-muted-foreground hover:text-primary hover:underline"
          title={x.description || t("View details")}
          aria-label={t("View details")}
        >
          {x.description || "—"}
        </button>
      ),
    },
    {
      key: "refCode",
      header: t("Reference"),
      value: (x) => x.refCode ?? "",
      render: (x) => (
        <span className="text-muted-foreground">{x.refCode || "—"}</span>
      ),
    },
    {
      key: "dueDate",
      header: t("Due date"),
      value: (x) => x.dueDate ?? "",
      render: (x) =>
        x.dueDate ? (
          <span
            className={cn(
              "whitespace-nowrap text-sm",
              x.status === "pending" && x.dueDate < today ? "font-semibold text-rose-600 dark:text-rose-400" : "text-muted-foreground",
            )}
          >
            {new Date(`${x.dueDate}T00:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short" })}
          </span>
        ) : (
          <span className="text-muted-foreground">—</span>
        ),
    },
    {
      key: "status",
      header: t("Status"),
      value: (x) => x.status,
      render: (x) => (
        <Badge
          className={`border-0 ${
            x.status === "paid"
              ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"
              : "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300"
          }`}
        >
          {t(x.status)}
        </Badge>
      ),
    },
    {
      key: "attachment",
      header: "",
      sortable: false,
      render: (x) =>
        x.attachmentUrl ? (
          <a
            href={x.attachmentUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex text-muted-foreground hover:text-primary"
            title={t("View attachment")}
            aria-label={t("View attachment")}
          >
            <Paperclip className="size-4" />
          </a>
        ) : x.attachmentPresent ? (
          <span
            className="inline-flex text-muted-foreground/60"
            title={t("Attachment unavailable")}
            aria-label={t("Attachment unavailable")}
          >
            <Paperclip className="size-4" />
          </span>
        ) : null,
    },
    {
      key: "amount",
      header: t("Amount"),
      align: "right",
      value: (x) => x.amount,
      render: (x) => (
        <span className="whitespace-nowrap font-semibold text-rose-600 dark:text-rose-400">
          −{fmtMoney(x.amount, x.currency)}
        </span>
      ),
    },
    {
      key: "recorder",
      header: t("Recorded by"),
      value: (x) => x.recorderName,
      render: (x) => <span className="text-sm text-muted-foreground">{x.recorderName}</span>,
    },
    ...(canManage
      ? ([
          {
            key: "actions",
            header: "",
            sortable: false,
            align: "right" as const,
            render: (x: ExpenseRow) => (
              <div className="flex justify-end gap-1">
                <Button
                  size="icon"
                  variant="ghost"
                  className="size-8 text-primary hover:text-primary/80"
                  onClick={() => openEdit(x)}
                  title={t("Edit")}
                  aria-label={t("Edit")}
                >
                  <Pencil className="size-4" />
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  className="size-8 text-destructive hover:text-destructive"
                  onClick={() => setExpenseDeleteTarget(x)}
                  title={t("Delete")}
                  aria-label={t("Delete")}
                >
                  <Trash2 className="size-4" />
                </Button>
              </div>
            ),
          },
        ] satisfies Column<ExpenseRow>[])
      : []),
  ];

  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-6">
      <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-start">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight lg:text-[30px] lg:leading-9">
            <Wallet className="size-6 text-primary" /> {t("Expenses")}
          </h1>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {t("Operating costs of your distribution business — fuel, maintenance, replacements and more.")}
          </p>
        </div>
        {canManage && (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => setCatOpen(true)}>
              <Settings2 className="size-4" /> {t("Categories")}
            </Button>
            {settings && "expenseTemplateDisabled" in settings && settings.expenseTemplateDisabled && canManageCategories && (
              <Button
                variant="outline"
                onClick={() => setRestoreConfirmOpen(true)}
                title={t("Re-add the default categories removed earlier")}
                data-testid="restore-template"
              >
                <RotateCcw className="size-4" /> {t("Restore default categories")}
              </Button>
            )}
            <Button variant="outline" onClick={exportCsv}>
              <Download className="size-4" /> {t("Export CSV")}
            </Button>
            <Button onClick={openCreate}>
              <Plus className="size-4" /> {t("Add expense")}
            </Button>
          </div>
        )}
      </div>

      <>
          {expensePages.status !== "Exhausted" && (
            <p className="text-xs text-muted-foreground" role="status">
              {t("Loaded {count} expenses. Year and currency filters apply before pagination; status and all-years month filters cover loaded rows. Totals, selection, and CSV export cover loaded rows; use Next to load more.", { count: expenses.length })}
            </p>
          )}
          {/* KPI cards */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {totals.length > 0 ? (
              totals.map((tt) => (
                <Card key={tt.currency} className="border shadow-sm">
                  <CardContent className="flex min-w-0 items-center gap-2.5 p-3">
                    <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-rose-100 text-rose-600 dark:bg-rose-950 dark:text-rose-400">
                      <TrendingDown className="size-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-medium text-muted-foreground">
                        {t(expensePages.status === "Exhausted" ? "Total expenses" : "Loaded expenses")} · {tt.currency}
                      </p>
                      <p className="whitespace-nowrap text-lg font-semibold tracking-tight tabular-nums">
                        {fmtMoney(tt.total, tt.currency)}
                      </p>
                      <p className="truncate text-[11px] text-muted-foreground">
                        {t("{count} entry(ies) in view", { count: tt.count })}
                      </p>
                    </div>
                  </CardContent>
                </Card>
              ))
            ) : (
              <Card className="border shadow-sm sm:col-span-2 xl:col-span-4">
                <CardContent className="flex items-center gap-3 p-4 text-sm text-muted-foreground">
                  <Receipt className="size-4" />
                  {t("No expenses in the current view yet — adjust filters or add one.")}
                </CardContent>
              </Card>
            )}
            {topCategories.map((topCategory) => (
              <Card key={topCategory.currency} className="border shadow-sm">
                <CardContent className="flex min-w-0 items-center gap-2.5 p-3">
                  <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                    <Tag className="size-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-medium text-muted-foreground">{t("Top category")} · {topCategory.currency}</p>
                    <p className="truncate text-lg font-semibold tracking-tight" title={topCategory.categoryId}>{topCategory.categoryId}</p>
                    <p className="truncate text-[11px] text-muted-foreground">
                      {fmtMoney(topCategory.total, topCategory.currency)} · {t("{count} entry(ies)", { count: topCategory.count })}
                    </p>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>

          {/* Filters + table */}
          <div className="rounded-2xl border bg-card p-4 shadow-sm">
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <Select value={year} onValueChange={setYear}>
                <SelectTrigger className="w-28" aria-label={t("Filter by year")}><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t("All years")}</SelectItem>
                  {years.map((y) => (
                    <SelectItem key={y} value={String(y)}>{y}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={month} onValueChange={setMonth}>
                <SelectTrigger className="w-36" aria-label={t("Filter by month")}><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t("All months")}</SelectItem>
                  {MONTH_NAMES.map((m, i) => (
                    <SelectItem key={m} value={String(i + 1)}>{m}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={currencyFilter} onValueChange={setCurrencyFilter}>
                <SelectTrigger className="w-40" aria-label={t("Filter by currency")}><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t("All currencies")}</SelectItem>
                  <SelectItem value="USD">USD</SelectItem>
                  <SelectItem value="LBP">LBP</SelectItem>
                </SelectContent>
              </Select>
              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger className="w-32" aria-label={t("Filter by status")}><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t("All statuses")}</SelectItem>
                  <SelectItem value="pending">{t("Pending")}</SelectItem>
                  <SelectItem value="paid">{t("Paid")}</SelectItem>
                </SelectContent>
              </Select>
              {canManage && selectedIds.length > 0 && (
                <div className="ml-auto flex items-center gap-2">
                  <span className="text-sm text-muted-foreground">
                    {t("{count} selected", { count: selectedIds.length })}
                  </span>
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button variant="destructive" size="sm" disabled={bulkDeleting}>
                        <Trash2 className="size-4" /> {t("Delete selected ({count})", { count: selectedIds.length })}
                      </Button>
                    </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>
                        {t("Delete {count} expense(s)?", { count: selectedIds.length })}
                      </AlertDialogTitle>
                      <AlertDialogDescription>
                        {t("This permanently removes the selected expenses. It cannot be undone.")}
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>{t("Cancel")}</AlertDialogCancel>
                      <AlertDialogAction
                        className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                        onClick={deleteSelected}
                      >
                        {t("Delete")}
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </div>
            )}
            </div>
            <DataTable
              columns={columns}
              rows={filtered}
              rowKey={(x) => x._id}
              pageSize={50}
              maxPageSize={50}
              totalRecordCount={
                expenseDirectoryCount?.available && !expenseSearch &&
                  statusFilter === "all" && !(year === "all" && month !== "all")
                  ? expenseDirectoryCount.totalRecordCount
                  : undefined
              }
              hasMoreRows={expensePages.status === "CanLoadMore"}
              isLoadingMore={expensePages.status === "LoadingMore"}
              isLoading={expensePages.status === "LoadingFirstPage"}
              onLoadMore={(pageSize) => expensePages.loadMore(pageSize)}
              serverSearch={expenseSearch.length >= 2}
              onSearchChange={setExpenseSearchInput}
              searchPlaceholder={t("Search expense descriptions…")}
              selectable={canManage}
              onSelectionChange={setSelectedIds}
              selectionResetKey={selectionResetKey}
              emptyState={
                <span className="flex flex-col items-center gap-2 py-6 text-sm text-muted-foreground">
                  <Wallet className="size-6" />
                  {t("No expenses match this view.")}
                </span>
              }
            />
          </div>
      </>

      <AlertDialog open={!!expenseDeleteTarget} onOpenChange={(open) => !open && !deletingExpense && setExpenseDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Delete this expense?")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("This permanently removes the selected expense. It cannot be undone.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deletingExpense}>{t("Cancel")}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={deletingExpense || !expenseDeleteTarget}
              onClick={() => expenseDeleteTarget && void handleRemove(expenseDeleteTarget)}
            >
              {deletingExpense ? t("Deleting…") : t("Delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!categoryConfirmation} onOpenChange={(open) => !open && !categoryBusy && setCategoryConfirmation(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {categoryConfirmation?.action === "archive" ? t("Archive this category?") : t("Delete this category?")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {categoryConfirmation?.action === "archive"
                ? t("Archived categories keep their history and cannot be selected for new expenses.")
                : t("Only categories with no recorded expenses can be deleted. This cannot be undone.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={categoryBusy}>{t("Cancel")}</AlertDialogCancel>
            <AlertDialogAction
              className={categoryConfirmation?.action === "delete" ? "bg-destructive text-destructive-foreground hover:bg-destructive/90" : undefined}
              disabled={categoryBusy || !categoryConfirmation}
              onClick={() => void handleCategoryAction()}
            >
              {categoryBusy ? t("Saving…") : categoryConfirmation?.action === "archive" ? t("Archive") : t("Delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={restoreConfirmOpen} onOpenChange={(open) => !restoring && setRestoreConfirmOpen(open)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Restore default expense categories?")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("Missing defaults will be added and archived defaults will be restored. Existing expenses remain linked to their categories.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={restoring}>{t("Cancel")}</AlertDialogCancel>
            <AlertDialogAction disabled={restoring} onClick={() => void restoreDefaults()}>
              {restoring ? t("Restoring…") : t("Restore defaults")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Add / Edit expense dialog */}
      <Dialog open={dialogOpen} onOpenChange={(open) => { if (!saving || open) setDialogOpen(open); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{editing ? t("Edit expense") : t("Add expense")}</DialogTitle>
            <DialogDescription>
              {t("Record an operating cost. Amounts are stored per currency.")}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label>{t("Category")}</Label>
              <SearchCombobox
                value={form.categoryId}
                onValueChange={(value) => {
                  const categoryId = expenseCategoryOptions.find((category) => category.value === value)?.value ?? "";
                  setForm((f) => ({ ...f, categoryId }));
                }}
                options={expenseCategoryOptions}
                clearable={false}
                placeholder={t("Pick a category…")}
                searchPlaceholder={t("Search categories…")}
                triggerButtonProps={{ "aria-label": t("Category") }}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="exp-amount">{t("Amount")}</Label>
                <Input
                  id="exp-amount"
                  inputMode="decimal"
                  maxLength={LIMITS.numeric}
                  placeholder="12.50"
                  value={form.amount}
                  onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))}
                />
              </div>
              <div className="space-y-1.5">
                <Label>{t("Currency")}</Label>
                <Select
                  value={form.currency}
                  onValueChange={(v) => {
                    if (isCurrency(v)) setForm((f) => ({ ...f, currency: v }));
                  }}
                >
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="USD">USD</SelectItem>
                    <SelectItem value="LBP">LBP</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="exp-date">{t("Date")}</Label>
              <Input
                id="exp-date"
                type="date"
                value={form.date}
                onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="exp-desc">{t("Description")}</Label>
              <Textarea
                id="exp-desc"
                rows={2}
                maxLength={LIMITS.shortText}
                placeholder={t("e.g. Generator oil + filter change")}
                value={form.description}
                onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="exp-ref">{t("Reference (receipt/invoice)")}</Label>
              <Input
                id="exp-ref"
                maxLength={LIMITS.refCode}
                placeholder="e.g. INV-2044"
                value={form.refCode}
                onChange={(e) => setForm((f) => ({ ...f, refCode: e.target.value }))}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="exp-due">{t("Due date")}</Label>
                <Input
                  id="exp-due"
                  type="date"
                  value={form.dueDate}
                  onChange={(e) => setForm((f) => ({ ...f, dueDate: e.target.value }))}
                />
              </div>
              <div className="space-y-1.5">
                <Label>{t("Status")}</Label>
                <Select
                  value={form.status}
                  onValueChange={(v) => {
                    if (isExpenseStatus(v)) setForm((f) => ({ ...f, status: v }));
                  }}
                >
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="pending">{t("Pending")}</SelectItem>
                    <SelectItem value="paid">{t("Paid")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="exp-att">{t("Attachment (receipt/invoice file)")}</Label>
              <Input
                id="exp-att"
                type="file"
                accept="image/jpeg,image/png,image/webp,application/pdf"
                onChange={(e) => {
                  handleAttachmentChange(e.target.files?.[0] ?? null);
                  e.currentTarget.value = "";
                }}
              />
              {attachment && (
                <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span className="min-w-0 truncate" title={attachment.name}>{attachment.name}</span>
                  <Button type="button" variant="ghost" size="sm" onClick={() => setAttachment(null)}>
                    {t("Remove")}
                  </Button>
                </div>
              )}
              {editing?.attachmentUrl && !attachment && (
                <a
                  href={editing.attachmentUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs text-primary hover:underline"
                >
                  <Paperclip className="size-3.5" /> {t("View current attachment")}
                </a>
              )}
              {editing?.attachmentPresent && !editing.attachmentUrl && !attachment && (
                <p className="text-xs text-muted-foreground">{t("Attachment unavailable")}</p>
              )}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" disabled={saving} onClick={() => setDialogOpen(false)}>{t("Cancel")}</Button>
            <Button onClick={submitExpense} disabled={saving}>
              {saving ? t("Saving…") : editing ? t("Save changes") : t("Add expense")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Category manager */}
      <Dialog open={catOpen} onOpenChange={setCatOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{t("Expense categories")}</DialogTitle>
            <DialogDescription>
              {canManageCategories
                ? t("Add categories or archive unused ones. Names of categories with recorded expenses are locked to preserve history.")
                : t("Categories configured by your admins.")}
            </DialogDescription>
          </DialogHeader>
          {canManageCategories && (
            <div className="flex gap-2">
              <Input
                maxLength={LIMITS.name}
                placeholder={t("New category name…")}
                value={newCat}
                onChange={(e) => setNewCat(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && submitCategory()}
              />
              <Button onClick={submitCategory} disabled={!newCat.trim() || categorySaving}>
                <Plus className="size-4" /> {t("Add")}
              </Button>
            </div>
          )}
          {canManageCategories && (
            <div className="flex justify-end">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setRestoreConfirmOpen(true)}
                disabled={restoring}
                title={t("Put the default categories back")}
                data-testid="restore-defaults-dialog"
              >
                <RotateCcw className="size-3.5" />
                {restoring ? t("Restoring…") : t("Restore default categories")}
              </Button>
            </div>
          )}
          {editCat && (
            <div className="space-y-2 rounded-lg border bg-muted/30 p-3">
              <p className="text-xs font-medium text-muted-foreground">
                {t("Editing “{name}”", { name: editCat.name })}
              </p>
              <div className="grid grid-cols-2 gap-2">
                <Input
                  maxLength={LIMITS.name}
                  placeholder={t("Category name…")}
                  value={editCatForm.name}
                  onChange={(e) => setEditCatForm((f) => ({ ...f, name: e.target.value }))}
                  data-testid="cat-edit-name"
                />
                <div className="flex justify-end gap-2">
                  <Button variant="outline" size="sm" onClick={() => setEditCat(null)}>
                    {t("Cancel")}
                  </Button>
                  <Button
                    size="sm"
                    disabled={!editCatForm.name.trim() || categorySaving}
                    onClick={submitEditCategory}
                    data-testid="cat-edit-save"
                  >
                    {t("Save")}
                  </Button>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <Select
                  value={editCatForm.icon}
                  onValueChange={(v) => {
                    if (isCategoryIcon(v)) setEditCatForm((f) => ({ ...f, icon: v }));
                  }}
                >
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {EXPENSE_CATEGORY_ICONS.map((k) => (
                      <SelectItem key={k} value={k}>{k}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select
                  value={editCatForm.color}
                  onValueChange={(v) => {
                    if (isCategoryColor(v)) setEditCatForm((f) => ({ ...f, color: v }));
                  }}
                >
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {EXPENSE_CATEGORY_COLORS.map((k) => (
                      <SelectItem key={k} value={k}>{k}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          )}
          <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
            {categories === undefined ? (
              <p className="py-3 text-center text-sm text-muted-foreground">{t("Loading categories…")}</p>
            ) : categories.length === 0 ? (
              <p className="py-3 text-center text-sm text-muted-foreground">{t("No expense categories configured yet.")}</p>
            ) : categories
              .slice()
              .sort((a, b) => a.name.localeCompare(b.name))
              .map((c) => (
                <div
                  key={c._id}
                  className="flex items-center gap-3 rounded-lg border px-3 py-2"
                >
                  <CategoryIcon icon={c.icon} color={c.color} />
                  <span className="flex-1 truncate text-sm font-medium">
                    {c.name}
                    {c.status === "archived" && (
                      <Badge variant="secondary" className="ml-2">{t("archived")}</Badge>
                    )}
                  </span>
                  {canManageCategories && c.status === "active" && (
                    <>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="size-7 text-muted-foreground hover:text-foreground"
                        onClick={() => openEditCategory(c)}
                        title={t("Edit category")}
                        aria-label={t("Edit category")}
                        data-testid="cat-edit"
                      >
                        <Pencil className="size-3.5" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="size-7 text-muted-foreground hover:text-destructive"
                        onClick={() => setCategoryConfirmation({ category: c, action: "delete" })}
                        title={t("Delete category")}
                        aria-label={t("Delete category")}
                        data-testid="cat-delete"
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="size-7 text-muted-foreground hover:text-destructive"
                        onClick={() => setCategoryConfirmation({ category: c, action: "archive" })}
                        title={t("Archive (keeps history)")}
                        aria-label={t("Archive category")}
                        data-testid="cat-archive"
                      >
                        <Archive className="size-3.5" />
                      </Button>
                    </>
                  )}
                </div>
              ))}
          </div>
        </DialogContent>
      </Dialog>

      {/* View details dialog */}
      <Dialog open={!!viewing} onOpenChange={(o) => !o && setViewing(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <DollarSign className="size-5 text-primary" /> {t("Expense details")}
            </DialogTitle>
            <DialogDescription>{t("Full record of this expense entry.")}</DialogDescription>
          </DialogHeader>
          {viewing && (
            <div className="space-y-3 text-sm">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <p className="text-xs text-muted-foreground">{t("Amount")}</p>
                  <p className="text-lg font-semibold">
                    {fmtMoney(viewing.amount, viewing.currency)}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">{t("Status")}</p>
                  <Badge
                    className={cn(
                      "border-0",
                      viewing.status === "paid"
                        ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
                        : "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
                    )}
                  >
                    {t(viewing.status)}
                  </Badge>
                </div>
              </div>
              <Separator />
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <p className="text-xs text-muted-foreground">{t("Category")}</p>
                  <p className="font-medium">{viewing.categoryName}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">{t("Date")}</p>
                  <p>{viewing.date}</p>
                </div>
                {viewing.dueDate && (
                  <div>
                    <p className="text-xs text-muted-foreground">{t("Due date")}</p>
                    <p>{viewing.dueDate}</p>
                  </div>
                )}
                {viewing.refCode && (
                  <div>
                    <p className="text-xs text-muted-foreground">{t("Reference")}</p>
                    <p className="font-mono text-xs">{viewing.refCode}</p>
                  </div>
                )}
                <div>
                  <p className="text-xs text-muted-foreground">{t("Recorded by")}</p>
                  <p>{viewing.recorderName || "—"}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">{t("Recorded at")}</p>
                  <p>{new Date(viewing.createdAt).toLocaleString()}</p>
                </div>
                <div className="col-span-2">
                  <p className="text-xs text-muted-foreground">{t("ID")}</p>
                  <p className="break-all font-mono text-xs">{viewing._id}</p>
                </div>
              </div>
              {viewing.description && (
                <div>
                  <p className="text-xs text-muted-foreground">{t("Description")}</p>
                  <p className="rounded-md bg-muted/50 p-2.5">{viewing.description}</p>
                </div>
              )}
              {viewing.attachmentUrl && (
                <div>
                  <p className="mb-1 text-xs text-muted-foreground">{t("Attachment")}</p>
                  <a
                    href={viewing.attachmentUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 text-primary hover:underline"
                  >
                    <Paperclip className="size-3.5" /> {t("Open attached file")}
                  </a>
                </div>
              )}
              {viewing.attachmentPresent && !viewing.attachmentUrl && (
                <div>
                  <p className="mb-1 text-xs text-muted-foreground">{t("Attachment")}</p>
                  <p className="text-sm text-muted-foreground">{t("Attachment unavailable")}</p>
                </div>
              )}
            </div>
          )}
          <DialogFooter>
            {canManage && viewing && (
              <Button
                variant="outline"
                onClick={() => {
                  const row = viewing;
                  setViewing(null);
                  openEdit(row);
                }}
              >
                <Pencil className="mr-1.5 size-4" /> {t("Edit")}
              </Button>
            )}
            <Button variant="secondary" onClick={() => setViewing(null)}>
              {t("Close")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
