import { useQuery, useMutation, usePaginatedQuery, useAction } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useMemo, useRef, useState, useEffect } from "react";
import { toast } from "sonner";
import { friendlyError } from "@/lib/auth-error";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Separator } from "@/components/ui/separator";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { DataTable, type Column } from "@/components/DataTable";
import {
  CursorNextButton,
  CursorPaginationSummary,
} from "@/components/CursorNextButton";
import { SearchCombobox } from "@/components/SearchCombobox";
import { TRIGGER_GROUPS, triggerMeta, triggerSummary } from "@/lib/triggers";
import { LIMITS } from "@/lib/limits";
import { isStorageIdResponse } from "@/lib/storage-upload";
import { useAuth } from "@/hooks/use-auth";
import { useLanguage } from "@/lib/i18n";
import { exactTotalForUnfilteredQuery } from "@/lib/data-table-pagination";
import {
  TASK_STATUSES,
  TASK_PRIORITIES,
  STATUS_LABELS,
  PRIORITY_LABELS,
  PRIORITY_STYLE,
  canCreateTasks,
  canEditTask,
  canManageTask,
  groupBoard,
  isOverdue,
  shouldClearTaskAssignee,
  type TaskStatus,
  type TaskPriority,
} from "@/lib/tasks";
import {
  CalendarClock,
  CheckCircle2,
  CircleDot,
  KanbanSquare,
  ListTodo,
  Pencil,
  Plus,
  Redo2,
  Trash2,
  UserRound,
  LayoutTemplate,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

type TaskRow = FunctionReturnType<typeof api.tasks.listPage>["page"][number];
type TemplateRow = FunctionReturnType<
  typeof api.tasks.templateDirectory
>[number];

const STATUS_ICON: Record<TaskStatus, LucideIcon> = {
  todo: ListTodo,
  in_progress: CircleDot,
  done: CheckCircle2,
};

const STATUS_CHIP: Record<TaskStatus, string> = {
  todo: "bg-slate-100 text-slate-700 dark:bg-slate-900 dark:text-slate-300",
  in_progress: "bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300",
  done: "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300",
};

function Avatar({ name }: { name: string | null }) {
  const { t } = useLanguage();
  if (!name) {
    return (
      <span
        className="inline-flex size-6 items-center justify-center rounded-full border border-dashed text-muted-foreground"
        title={t("Unassigned")}
      >
        <UserRound className="size-3.5" />
      </span>
    );
  }
  return (
    <span
      title={name}
      className="inline-flex size-6 items-center justify-center rounded-full bg-primary/10 text-[10px] font-semibold text-primary"
    >
      {name.slice(0, 1).toUpperCase()}
    </span>
  );
}

function DueChip({ due, status }: { due?: string; status: TaskStatus }) {
  if (!due) return null;
  const overdue = isOverdue({ dueDate: due, status });
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 text-[11px]",
        overdue
          ? "font-semibold text-rose-600 dark:text-rose-400"
          : "text-muted-foreground",
      )}
    >
      <CalendarClock className="size-3" />
      {new Date(`${due}T00:00:00`).toLocaleDateString(undefined, {
        day: "numeric",
        month: "short",
      })}
    </span>
  );
}

export default function Tasks() {
  const { user } = useAuth();
  const { t: tr } = useLanguage();
  const role = user?.role;
  const uid = user?._id;

  const mayCreate = canCreateTasks(role);
  const isAdmin = role === "tenant_admin" || role === "platform_admin";
  const [taskSearchInput, setTaskSearchInput] = useState("");
  const [taskSearch, setTaskSearch] = useState("");
  const [assigneeFilter, setAssigneeFilter] = useState("all");
  const [priorityFilter, setPriorityFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [dueFilter, setDueFilter] = useState("");
  const staff = useQuery(api.tasks.staffDirectory, {});
  const taskStatus = TASK_STATUSES.find((status) => status === statusFilter);
  const taskPriority = TASK_PRIORITIES.find((priority) => priority === priorityFilter);
  const taskAssigneeId = assigneeFilter === "me"
    ? uid
    : assigneeFilter === "all" || assigneeFilter === "unassigned"
      ? undefined
      : staff?.find((member) => member._id === assigneeFilter)?._id;
  const taskUnassigned = assigneeFilter === "unassigned";
  const taskFeedFilters = {
    ...(taskStatus ? { status: taskStatus } : {}),
    ...(taskPriority ? { priority: taskPriority } : {}),
    ...(dueFilter ? { dueDate: dueFilter } : {}),
    ...(taskAssigneeId ? { assigneeId: taskAssigneeId } : {}),
    ...(taskUnassigned ? { unassigned: true } : {}),
  };
  useEffect(() => {
    const timer = window.setTimeout(
      () => setTaskSearch(taskSearchInput.trim()),
      250,
    );
    return () => window.clearTimeout(timer);
  }, [taskSearchInput]);
  const tenantTaskPage = usePaginatedQuery(
    api.tasks.listPage,
    isAdmin
      ? {
          kind: "tenant",
          ...(taskSearch ? { search: taskSearch } : {}),
          ...taskFeedFilters,
        }
      : "skip",
    { initialNumItems: 50 },
  );
  const assignedTaskPage = usePaginatedQuery(
    api.tasks.listPage,
    isAdmin
      ? "skip"
      : {
          kind: "assigned",
          ...(taskSearch ? { search: taskSearch } : {}),
          ...taskFeedFilters,
        },
    { initialNumItems: 25 },
  );
  const createdTaskPage = usePaginatedQuery(
    api.tasks.listPage,
    isAdmin
      ? "skip"
      : {
          kind: "created",
          ...(taskSearch ? { search: taskSearch } : {}),
          ...taskFeedFilters,
        },
    { initialNumItems: 25 },
  );
  const taskDirectoryCount = useQuery(
    api.tasks.directoryCount,
    taskFeedFilters,
  );
  const taskExactCount = exactTotalForUnfilteredQuery(
    taskDirectoryCount?.totalRecordCount,
    taskDirectoryCount?.totalRecordCount !== undefined,
    Boolean(taskSearchInput.trim()),
  );
  const taskRows = useMemo(() => {
    const rows = isAdmin
      ? tenantTaskPage.results
      : [...assignedTaskPage.results, ...createdTaskPage.results];
    return [...new Map(rows.map((task) => [task._id, task])).values()].sort(
      (left, right) => right.createdAt - left.createdAt,
    );
  }, [
    isAdmin,
    tenantTaskPage.results,
    assignedTaskPage.results,
    createdTaskPage.results,
  ]);
  const tasksLoading = isAdmin
    ? tenantTaskPage.status === "LoadingFirstPage"
    : assignedTaskPage.status === "LoadingFirstPage" ||
      createdTaskPage.status === "LoadingFirstPage";
  // Keep the page mounted while search arguments refresh the cursor query.
  // Replacing the whole page here unmounted the search input on every query,
  // losing focus and making the screen jump during typing.
  const tasks: TaskRow[] = taskRows;
  const tasksLoadingMore = isAdmin
    ? tenantTaskPage.status === "LoadingMore"
    : assignedTaskPage.status === "LoadingMore" ||
      createdTaskPage.status === "LoadingMore";
  const tasksCanLoadMore = isAdmin
    ? tenantTaskPage.status === "CanLoadMore"
    : assignedTaskPage.status === "CanLoadMore" ||
      createdTaskPage.status === "CanLoadMore";
  const loadMoreTasks = () => {
    if (isAdmin) {
      if (tenantTaskPage.status === "CanLoadMore") tenantTaskPage.loadMore(50);
      return;
    }
    if (assignedTaskPage.status === "CanLoadMore")
      assignedTaskPage.loadMore(25);
    if (createdTaskPage.status === "CanLoadMore") createdTaskPage.loadMore(25);
  };
  const templates = useQuery(api.tasks.templateDirectory, {});

  const createTask = useMutation(api.tasks.create);
  const updateStatus = useMutation(api.tasks.updateStatus);
  const updateDetails = useMutation(api.tasks.updateDetails);
  const removeTask = useMutation(api.tasks.remove);
  const removeAllTasks = useMutation(api.tasks.removeAll);
  const [deletingAll, setDeletingAll] = useState(false);
  const deleteAllTasks = async () => {
    setDeletingAll(true);
    let removed = 0;
    let hasMore = true;
    let batches = 0;
    try {
      // Keep this user-initiated operation bounded in each Convex transaction
      // while allowing the explicit bulk workflow to continue across batches.
      while (hasMore && batches < 20) {
        const res = await removeAllTasks({});
        removed += res.removed;
        hasMore = res.hasMore;
        batches += 1;
      }
      toast.success(
        hasMore
          ? tr("Deleted {count} task(s). More remain; run again to continue.", {
              count: removed,
            })
          : tr("Deleted {count} task(s)", { count: removed }),
      );
    } catch (e) {
      toast.error(
        removed > 0
          ? tr(
              "Deleted {count} task(s) before deletion stopped. Run again to continue.",
              { count: removed },
            )
          : friendlyError(e, tr("Failed to delete")),
      );
    } finally {
      setDeletingAll(false);
    }
  };
  const generateUploadUrl = useMutation(api.tasks.generateUploadUrl);
  const verifyUploadContent = useAction(api.storageUploads.verifyContent);
  const abandonUpload = useMutation(api.storageUploads.abandon);
  const createTemplate = useMutation(api.tasks.createTemplate);
  const updateTemplateMut = useMutation(api.tasks.updateTemplate);
  const removeTemplateMut = useMutation(api.tasks.removeTemplate);

  const [view, setView] = useState<"board" | "list">("board");
  const filtered = useMemo(() => {
    let rows = tasks ?? [];
    if (assigneeFilter === "me")
      rows = rows.filter((t) => t.assigneeId === uid);
    else if (assigneeFilter === "unassigned")
      rows = rows.filter((t) => !t.assigneeId);
    else if (assigneeFilter !== "all")
      rows = rows.filter((t) => t.assigneeId === assigneeFilter);
    if (priorityFilter !== "all")
      rows = rows.filter((t) => t.priority === priorityFilter);
    if (statusFilter !== "all")
      rows = rows.filter((t) => t.status === statusFilter);
    if (dueFilter) rows = rows.filter((t) => t.dueDate === dueFilter);
    return rows;
  }, [tasks, assigneeFilter, priorityFilter, statusFilter, dueFilter, uid]);

  const board = useMemo(() => groupBoard(filtered), [filtered]);
  const openCount = (tasks ?? []).filter((t) => t.status !== "done").length;
  const overdueCount = (tasks ?? []).filter((t) => isOverdue(t)).length;

  // ── Dialog ─────────────────────────────────────────────────────────────────
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<TaskRow | null>(null);
  const [form, setForm] = useState({
    title: "",
    description: "",
    priority: "medium" as TaskPriority,
    assigneeId: "",
    dueDate: "",
  });
  const [saving, setSaving] = useState(false);
  // New image picked in the dialog (uploaded on submit); existing image URL
  // comes from the task row for edit/view.
  const [image, setImage] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState("");
  // Edit mode: explicit "remove existing image" intent (the × on the preview).
  const [removeImage, setRemoveImage] = useState(false);

  // Template picked in the create dialog (creates happen from templates too)
  const [templateId, setTemplateId] = useState("");
  const activeTemplates = (templates ?? [])
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name));

  const applyTemplate = (id: string) => {
    setTemplateId(id);
    if (!id) return; // "Blank task" option chosen — keep the form as-is
    const tpl = activeTemplates.find((t) => t._id === id);
    if (!tpl) return;
    setForm((f) => ({
      ...f,
      title: tpl.title,
      description: tpl.description ?? "",
      priority: tpl.priority,
      assigneeId: tpl.defaultAssigneeId ?? "",
    }));
  };

  const openCreate = () => {
    setEditing(null);
    setTemplateId("");
    setForm({
      title: "",
      description: "",
      priority: "medium",
      assigneeId: "",
      dueDate: "",
    });
    setImage(null);
    setImagePreview("");
    setRemoveImage(false);
    setDialogOpen(true);
  };

  const openEdit = (t: TaskRow) => {
    setEditing(t);
    setTemplateId("");
    setForm({
      title: t.title,
      description: t.description ?? "",
      priority: t.priority,
      assigneeId: t.assigneeId ?? "",
      dueDate: t.dueDate ?? "",
    });
    setImage(null);
    setImagePreview(t.imageUrl ?? "");
    setRemoveImage(false);
    setDialogOpen(true);
  };

  // Read-only detail view (everyone who can see the task can view it).
  const [viewing, setViewing] = useState<TaskRow | null>(null);
  const openView = (t: TaskRow) => {
    setViewing(t);
  };

  // ── Drag & drop between board columns ─────────────────────────────────
  // A card can always be dragged; it can only be DROPPED on a column the
  // actor may move it to (assignee/creator/admin per canEditTask().status).
  // `perms.status` gates the drop; the column highlights when hovered.
  const draggingRef = useRef<TaskRow | null>(null);

  const MAX_IMAGE_BYTES = 15 * 1024 * 1024;

  const pickImage = (file: File | null) => {
    if (file && file.size > MAX_IMAGE_BYTES) {
      toast.error(tr("Image must be 15 MB or smaller"));
      return;
    }
    setImage(file);
    setImagePreview(file ? URL.createObjectURL(file) : "");
  };

  const clearImage = () => {
    setImage(null);
    setImagePreview("");
    setRemoveImage(true);
  };

  const submit = async () => {
    if (!form.title.trim()) {
      toast.error(tr("Give the task a title"));
      return;
    }
    setSaving(true);
    let orphanedUpload:
      | { intentId: Id<"uploadIntents">; storageId: string }
      | undefined;
    try {
      // Upload the image first (if a new file was picked) so create can
      // reference its storage id — same pattern as expense attachments.
      let imageStorageId: string | undefined;
      let imageUploadIntentId: Id<"uploadIntents"> | undefined;
      if (image) {
        const upload = await generateUploadUrl({});
        const res = await fetch(upload.uploadUrl, {
          method: "POST",
          headers: { "Content-Type": image.type || "application/octet-stream" },
          body: image,
        });
        if (!res.ok) throw new Error(tr("Image upload failed"));
        const uploadResult: unknown = await res.json();
        if (!isStorageIdResponse(uploadResult)) {
          throw new Error(tr("Image upload failed"));
        }
        const { storageId } = uploadResult;
        imageStorageId = storageId;
        imageUploadIntentId = upload.intentId;
        orphanedUpload = { intentId: upload.intentId, storageId };
        await verifyUploadContent({ intentId: upload.intentId, storageId });
      }
      if (editing) {
        // A newly picked file replaces the old one; the × removal clears it.
        await updateDetails({
          id: editing._id,
          title: form.title,
          description: form.description || undefined,
          priority: form.priority,
          assigneeId: (staff ?? []).find(
            (member) => member._id === form.assigneeId,
          )?._id,
          ...(shouldClearTaskAssignee(editing.assigneeId, form.assigneeId)
            ? { clearAssignee: true }
            : {}),
          dueDate: form.dueDate || undefined,
          ...(removeImage && !image ? { removeImage: true } : {}),
          ...(imageStorageId && imageUploadIntentId
            ? {
                imageStorageId,
                imageUploadIntentId,
              }
            : {}),
        });
        toast.success(tr("Task updated"));
      } else {
        await createTask({
          title: form.title,
          description: form.description || undefined,
          priority: form.priority,
          assigneeId: (staff ?? []).find(
            (member) => member._id === form.assigneeId,
          )?._id,
          dueDate: form.dueDate || undefined,
          ...(imageStorageId && imageUploadIntentId
            ? {
                imageStorageId,
                imageUploadIntentId,
              }
            : {}),
        });
        toast.success(
          tr("Task created") + (form.assigneeId ? tr(" and assigned") : ""),
        );
      }
      setDialogOpen(false);
    } catch (e) {
      if (orphanedUpload) {
        try {
          await abandonUpload(orphanedUpload);
        } catch {
          // Preserve the original task error; the pending intent will expire.
        }
      }
      toast.error(friendlyError(e, tr("Failed to save task")));
    } finally {
      setSaving(false);
    }
  };

  const move = async (t: TaskRow, status: TaskStatus) => {
    if (status === t.status) return;
    try {
      await updateStatus({ id: t._id, status });
      // Keep any open detail view in sync so it never shows a stale status.
      setViewing((v) => (v && v._id === t._id ? { ...v, status } : v));
    } catch (e) {
      toast.error(friendlyError(e, tr("Failed to move task")));
    }
  };

  const [confirmDelete, setConfirmDelete] = useState<TaskRow | null>(null);
  const [deleting, setDeleting] = useState(false);
  const handleRemove = async (t: TaskRow) => {
    setDeleting(true);
    try {
      // Backend deletes the stored image with the task.
      await removeTask({ id: t._id });
      toast.success(tr("Task deleted"));
      setConfirmDelete(null);
    } catch (e) {
      toast.error(friendlyError(e, tr("Failed to delete")));
    } finally {
      setDeleting(false);
    }
  };

  const staffOptions = (staff ?? []).map((s) => ({
    value: s._id,
    label: s.name,
    hint: s.role ? s.role.replace(/_/g, " ") : undefined,
  }));
  // ── Template manager (tenant admins) ──────────────────────────────────
  const [tplOpen, setTplOpen] = useState(false);
  const [tplEditing, setTplEditing] = useState<TemplateRow | null>(null);
  const [tplForm, setTplForm] = useState({
    name: "",
    title: "",
    description: "",
    priority: "medium" as TaskPriority,
    triggerStatus: "operational",
    defaultAssigneeId: "",
  });

  const openTplCreate = () => {
    setTplEditing(null);
    setTplForm({
      name: "",
      title: "",
      description: "",
      priority: "medium",
      triggerStatus: "operational",
      defaultAssigneeId: "",
    });
  };

  const openTplEdit = (t: TemplateRow) => {
    setTplEditing(t);
    setTplForm({
      name: t.name,
      title: t.title,
      description: t.description ?? "",
      priority: t.priority,
      triggerStatus: t.triggerStatus,
      defaultAssigneeId: t.defaultAssigneeId ?? "",
    });
  };

  const submitTemplate = async () => {
    if (!tplForm.name.trim() || !tplForm.title.trim()) {
      toast.error(tr("Template needs a name and a task title"));
      return;
    }
    try {
      if (tplEditing) {
        await updateTemplateMut({
          id: tplEditing._id,
          name: tplForm.name,
          title: tplForm.title,
          description: tplForm.description || undefined,
          priority: tplForm.priority,
          triggerStatus: tplForm.triggerStatus,
          defaultAssigneeId: (staff ?? []).find(
            (member) => member._id === tplForm.defaultAssigneeId,
          )?._id,
        });
        toast.success(tr("Template updated"));
      } else {
        await createTemplate({
          name: tplForm.name,
          title: tplForm.title,
          description: tplForm.description || undefined,
          priority: tplForm.priority,
          triggerStatus: tplForm.triggerStatus,
          defaultAssigneeId: (staff ?? []).find(
            (member) => member._id === tplForm.defaultAssigneeId,
          )?._id,
        });
        toast.success(tr("Template created"));
      }
      setTplEditing(null);
      openTplCreate();
    } catch (e) {
      toast.error(friendlyError(e, tr("Failed to save template")));
    }
  };

  const handleRemoveTemplate = async (t: TemplateRow) => {
    try {
      await removeTemplateMut({ id: t._id });
      toast.success(tr("Template deleted"));
    } catch (e) {
      toast.error(friendlyError(e, tr("Failed to delete template")));
    }
  };

  // ── Board card ─────────────────────────────────────────────────────────────
  const TaskCard = ({ t }: { t: TaskRow }) => {
    const perms = uid
      ? canEditTask(t, role, uid)
      : { status: false, details: false };
    const manage = uid ? canManageTask(t, role, uid) : false;
    return (
      <div
        draggable
        onDragStart={(e) => {
          draggingRef.current = t;
          e.dataTransfer.effectAllowed = "move";
          e.dataTransfer.setData("text/plain", t._id);
        }}
        onDragEnd={() => {
          draggingRef.current = null;
        }}
        className="cursor-grab rounded-xl border bg-card p-3 shadow-sm transition-shadow hover:shadow-md active:cursor-grabbing"
      >
        <div className="flex items-start justify-between gap-2">
          <p className="text-sm font-medium leading-snug">
            <button
              type="button"
              onClick={() => openView(t)}
              className="text-left hover:text-primary hover:underline"
              title={tr("View task details")}
              aria-label={tr("View task details")}
            >
              {t.title}
            </button>
          </p>
          <Badge className={`border-0 ${PRIORITY_STYLE[t.priority]}`}>
            {tr(PRIORITY_LABELS[t.priority])}
          </Badge>
        </div>
        {t.description && (
          <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
            {t.description}
          </p>
        )}
        <div className="mt-3 flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5">
            <Avatar name={t.assigneeName} />
            <span className="max-w-28 truncate text-xs text-muted-foreground">
              {t.assigneeName ?? "Unassigned"}
            </span>
          </span>
          <DueChip due={t.dueDate} status={t.status} />
        </div>
        <div className="mt-2 flex items-center justify-between gap-1 border-t pt-2">
          {perms.status ? (
            <Select
              value={t.status}
              onValueChange={(v) => move(t, v as TaskStatus)}
            >
              <SelectTrigger className="h-7 w-36 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {TASK_STATUSES.map((s) => (
                  <SelectItem key={s} value={s}>
                    {tr(STATUS_LABELS[s])}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : (
            <Badge className={`border-0 ${STATUS_CHIP[t.status]}`}>
              {tr(STATUS_LABELS[t.status])}
            </Badge>
          )}
          <div className="flex gap-0.5">
            {perms.details && (
              <Button
                size="icon"
                variant="ghost"
                className="size-7 text-muted-foreground hover:text-foreground"
                onClick={() => openEdit(t)}
                title={tr("Edit task")}
                aria-label={tr("Edit task")}
              >
                <Pencil className="size-3.5" />
              </Button>
            )}
            {manage && (
              <Button
                size="icon"
                variant="ghost"
                className="size-7 text-destructive hover:text-destructive"
                onClick={() => handleRemove(t)}
                title={tr("Delete task")}
                aria-label={tr("Delete task")}
              >
                <Trash2 className="size-3.5" />
              </Button>
            )}
          </div>
        </div>
      </div>
    );
  };

  // ── List columns ───────────────────────────────────────────────────────────
  const columns: Column<TaskRow>[] = [
    {
      key: "title",
      header: tr("Task"),
      value: (t) => t.title,
      render: (t) => (
        <div>
          <p className="font-medium">
            <button
              type="button"
              onClick={() => openView(t)}
              className="text-left hover:text-primary hover:underline"
              title={tr("View task details")}
              aria-label={tr("View task details")}
            >
              {t.title}
            </button>
          </p>
          {t.description && (
            <p className="line-clamp-1 text-xs text-muted-foreground">
              {t.description}
            </p>
          )}
        </div>
      ),
    },
    {
      key: "assignee",
      header: tr("Assignee"),
      value: (t) => t.assigneeName ?? "",
      render: (t) => (
        <span className="flex items-center gap-1.5">
          <Avatar name={t.assigneeName} />
          <span className="text-sm">
            {t.assigneeName ?? (
              <span className="text-muted-foreground">Unassigned</span>
            )}
          </span>
        </span>
      ),
    },
    {
      key: "priority",
      header: tr("Priority"),
      value: (t) => TASK_PRIORITIES.indexOf(t.priority),
      render: (t) => (
        <Badge className={`border-0 ${PRIORITY_STYLE[t.priority]}`}>
          {tr(PRIORITY_LABELS[t.priority])}
        </Badge>
      ),
    },
    {
      key: "status",
      header: tr("Status"),
      value: (t) => t.status,
      render: (t) => (
        <Badge className={`border-0 ${STATUS_CHIP[t.status]}`}>
          {tr(STATUS_LABELS[t.status])}
        </Badge>
      ),
    },
    {
      key: "due",
      header: tr("Due"),
      value: (t) => t.dueDate ?? "",
      render: (t) => <DueChip due={t.dueDate} status={t.status} />,
    },
    {
      key: "creator",
      header: tr("Created by"),
      value: (t) => t.creatorName,
      render: (t) => (
        <span className="text-sm text-muted-foreground">{t.creatorName}</span>
      ),
    },
    {
      key: "actions",
      header: "",
      sortable: false,
      align: "right",
      render: (t) => {
        const perms = uid
          ? canEditTask(t, role, uid)
          : { status: false, details: false };
        const manage = uid ? canManageTask(t, role, uid) : false;
        return (
          <div className="flex justify-end gap-1">
            {perms.status && t.status !== "done" && (
              <Button
                size="icon"
                variant="ghost"
                className="size-8 text-muted-foreground hover:text-emerald-600"
                onClick={() => move(t, "done")}
                title={tr("Mark done")}
                aria-label={tr("Mark done")}
              >
                <CheckCircle2 className="size-4" />
              </Button>
            )}
            {perms.status && t.status === "done" && (
              <Button
                size="icon"
                variant="ghost"
                className="size-8 text-muted-foreground hover:text-sky-600"
                onClick={() => move(t, "in_progress")}
                title={tr("Reopen task")}
                aria-label={tr("Reopen task")}
              >
                <Redo2 className="size-4" />
              </Button>
            )}
            {perms.details && (
              <Button
                size="icon"
                variant="ghost"
                className="size-8 text-muted-foreground hover:text-foreground"
                onClick={() => openEdit(t)}
                title={tr("Edit task")}
                aria-label={tr("Edit task")}
              >
                <Pencil className="size-4" />
              </Button>
            )}
            {manage && (
              <Button
                size="icon"
                variant="ghost"
                className="size-8 text-destructive hover:text-destructive"
                onClick={() => setConfirmDelete(t)}
                title={tr("Delete task")}
                aria-label={tr("Delete task")}
              >
                <Trash2 className="size-4" />
              </Button>
            )}
          </div>
        );
      },
    },
  ];

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6">
      <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-start">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
            <KanbanSquare className="size-6 text-primary" /> {tr("Tasks")}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {mayCreate
              ? tr("Create, assign and track work across your team.")
              : tr("Your assigned tasks — move them as you work.")}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <div className="flex rounded-lg border p-0.5">
            <Button
              size="sm"
              variant={view === "board" ? "secondary" : "ghost"}
              onClick={() => setView("board")}
            >
              <KanbanSquare className="size-4" /> {tr("Board")}
            </Button>
            <Button
              size="sm"
              variant={view === "list" ? "secondary" : "ghost"}
              onClick={() => setView("list")}
            >
              <ListTodo className="size-4" /> {tr("List")}
            </Button>
          </div>
          {isAdmin && (
            <Button
              variant="outline"
              onClick={() => {
                setTplOpen(true);
                openTplCreate();
              }}
            >
              <LayoutTemplate className="size-4" /> {tr("Templates")}
            </Button>
          )}
          {mayCreate && (
            <Button onClick={openCreate}>
              <Plus className="size-4" /> {tr("New task")}
            </Button>
          )}
          {isAdmin && tasks && tasks.length > 0 && (
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button
                  variant="outline"
                  className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                  disabled={deletingAll}
                >
                  <Trash2 className="size-4" /> {tr("Delete all tasks")}
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>{tr("Delete ALL tasks?")}</AlertDialogTitle>
                  <AlertDialogDescription>
                    {tr(
                      "This permanently removes every task in this workspace — including assigned ones. It cannot be undone.",
                    )}
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>{tr("Cancel")}</AlertDialogCancel>
                  <AlertDialogAction
                    className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                    onClick={deleteAllTasks}
                  >
                    {tr("Delete everything")}
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          )}
        </div>
      </div>

      {tasksLoading && view === "board" && (
        <p className="sr-only" role="status" aria-live="polite">
          {tr("Loading…")}
        </p>
      )}
      <>
        {/* Mini stats */}
        <div className="grid gap-3 sm:grid-cols-3">
          <Card className="border shadow-sm">
            <CardContent className="flex items-center gap-3 p-4">
              <div className="flex size-10 items-center justify-center rounded-xl bg-slate-100 text-slate-600 dark:bg-slate-900 dark:text-slate-300">
                <ListTodo className="size-5" />
              </div>
              <div>
                <p className="text-xs font-medium text-muted-foreground">
                  {tr("Open tasks")}
                </p>
                <p className="text-xl font-semibold tracking-tight">
                  {tasksLoading ? "—" : openCount}
                </p>
              </div>
            </CardContent>
          </Card>
          <Card className="border shadow-sm">
            <CardContent className="flex items-center gap-3 p-4">
              <div className="flex size-10 items-center justify-center rounded-xl bg-rose-100 text-rose-600 dark:bg-rose-950 dark:text-rose-400">
                <CalendarClock className="size-5" />
              </div>
              <div>
                <p className="text-xs font-medium text-muted-foreground">
                  {tr("Overdue")}
                </p>
                <p className="text-xl font-semibold tracking-tight">
                  {tasksLoading ? "—" : overdueCount}
                </p>
              </div>
            </CardContent>
          </Card>
          <Card className="border shadow-sm">
            <CardContent className="flex items-center gap-3 p-4">
              <div className="flex size-10 items-center justify-center rounded-xl bg-emerald-100 text-emerald-600 dark:bg-emerald-950 dark:text-emerald-400">
                <CheckCircle2 className="size-5" />
              </div>
              <div>
                <p className="text-xs font-medium text-muted-foreground">
                  {tr("Completed")}
                </p>
                <p className="text-xl font-semibold tracking-tight">
                  {tasksLoading
                    ? "—"
                    : tasks.filter((t) => t.status === "done").length}
                </p>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Filters */}
        <div className="flex flex-wrap items-center gap-2 rounded-2xl border bg-card/60 p-2.5">
          <Select value={assigneeFilter} onValueChange={setAssigneeFilter}>
            <SelectTrigger
              className="w-48"
              aria-label={tr("Filter tasks by assignee")}
            >
              <SelectValue placeholder={tr("Assignee: everyone")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{tr("Assignee: everyone")}</SelectItem>
              <SelectItem value="me">{tr("My tasks")}</SelectItem>
              <SelectItem value="unassigned">{tr("Unassigned")}</SelectItem>
              {(staff ?? [])
                .filter((s) => s._id !== uid)
                .map((s) => (
                  <SelectItem key={s._id} value={s._id}>
                    {s.name}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
          <Select value={priorityFilter} onValueChange={setPriorityFilter}>
            <SelectTrigger className="w-36">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{tr("All priorities")}</SelectItem>
              {TASK_PRIORITIES.map((p) => (
                <SelectItem key={p} value={p}>
                  {tr(PRIORITY_LABELS[p])}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className="w-36" data-testid="task-status-filter">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{tr("All statuses")}</SelectItem>
              {TASK_STATUSES.map((s) => (
                <SelectItem key={s} value={s}>
                  {tr(STATUS_LABELS[s])}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <div className="w-44">
            <Label className="sr-only" htmlFor="task-due-filter">
              {tr("Filter tasks by due date")}
            </Label>
            <Input
              id="task-due-filter"
              type="date"
              value={dueFilter}
              onChange={(event) => setDueFilter(event.target.value)}
              aria-label={tr("Filter tasks by due date")}
              data-testid="due-filter"
            />
          </div>
          {(assigneeFilter !== "all" ||
            priorityFilter !== "all" ||
            statusFilter !== "all" ||
            dueFilter) && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setAssigneeFilter("all");
                setPriorityFilter("all");
                setStatusFilter("all");
                setDueFilter("");
              }}
            >
              {tr("Clear filters")}
            </Button>
          )}
        </div>

        {view === "board" ? (
          <div className="grid gap-4 lg:grid-cols-3">
            {TASK_STATUSES.map((status) => {
              const Icon = STATUS_ICON[status];
              return (
                <div
                  key={status}
                  onDragOver={(e) => {
                    const dragged = draggingRef.current;
                    if (!dragged || dragged.status === status) return;
                    const ok = uid
                      ? canEditTask(dragged, role, uid).status
                      : false;
                    if (!ok) return;
                    e.preventDefault();
                    e.dataTransfer.dropEffect = "move";
                    e.currentTarget.dataset.dropActive = "true";
                  }}
                  onDragLeave={(e) => {
                    delete e.currentTarget.dataset.dropActive;
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    delete e.currentTarget.dataset.dropActive;
                    const dragged = draggingRef.current;
                    if (!dragged || dragged.status === status) return;
                    if (!uid) return;
                    // Re-check permission at drop time (state may have
                    // changed since drag started).
                    if (!canEditTask(dragged, role, uid).status) {
                      toast.error(
                        tr("You can only move your own or assigned tasks"),
                      );
                      return;
                    }
                    void move(dragged, status);
                    draggingRef.current = null;
                  }}
                  data-testid={`board-col-${status}`}
                  className="rounded-2xl border bg-muted/40 p-3 data-[drop-active=true]:border-primary data-[drop-active=true]:bg-primary/5"
                >
                  <div className="mb-3 flex items-center justify-between px-1">
                    <span className="flex items-center gap-2 text-sm font-semibold">
                      <Icon className="size-4 text-muted-foreground" />
                      {tr(STATUS_LABELS[status])}
                    </span>
                    <Badge variant="secondary">{board[status].length}</Badge>
                  </div>
                  <div className="min-h-16 space-y-2">
                    {board[status].length === 0 ? (
                      <p className="rounded-xl border border-dashed py-6 text-center text-xs text-muted-foreground">
                        {tasksLoading
                          ? tr("Loading…")
                          : tr("Nothing here — drag a task over")}
                      </p>
                    ) : (
                      board[status].map((t) => <TaskCard key={t._id} t={t} />)
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="rounded-2xl border bg-card p-4 shadow-sm">
            <DataTable
              columns={columns}
              rows={filtered}
              rowKey={(t) => t._id}
              pageSize={50}
              maxPageSize={50}
              totalRecordCount={taskExactCount}
              hasMoreRows={tasksCanLoadMore}
              isLoadingMore={tasksLoadingMore}
              isLoading={tasksLoading}
              onLoadMore={loadMoreTasks}
              serverSearch={taskSearch.length >= 2}
              onSearchChange={setTaskSearchInput}
              searchPlaceholder={tr("Search task titles…")}
              emptyState={
                <span className="flex flex-col items-center gap-2 py-6 text-sm text-muted-foreground">
                  <KanbanSquare className="size-6" />
                  {tr("No tasks match this view.")}
                </span>
              }
            />
          </div>
        )}
        {(tasksCanLoadMore || tasksLoadingMore) && view !== "board" && (
          <div className="flex flex-col items-center gap-2 pt-3">
            <p className="text-center text-xs text-muted-foreground">
              {taskExactCount !== undefined
                ? tr(
                    "Showing {loaded} of {total} tasks. Use Next to load older tasks.",
                    {
                      loaded: tasks.length,
                      total: taskExactCount,
                    },
                  )
                : tr(
                    "Showing {count} loaded tasks. Exact total is unavailable beyond the safe count limit.",
                    { count: tasks.length },
                  )}
            </p>
          </div>
        )}
        {(tasksCanLoadMore || tasksLoadingMore) && view === "board" && (
          <div className="flex flex-wrap items-center justify-center gap-3 pt-3">
            <CursorPaginationSummary
              recordCount={tasks.length}
              pageSize={50}
              hasMore
              label={tr("Tasks")}
            />
            <CursorNextButton
              onClick={loadMoreTasks}
              loading={tasksLoadingMore}
            />
          </div>
        )}
        {!tasksCanLoadMore &&
          !tasksLoadingMore &&
          view === "board" &&
          tasks.length > 0 && (
            <div className="flex justify-center pt-3">
              <CursorPaginationSummary
                recordCount={tasks.length}
                pageSize={50}
                hasMore={false}
                label={tr("Tasks")}
              />
            </div>
          )}
      </>

      {/* Create / edit dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {editing ? tr("Edit task") : tr("New task")}
            </DialogTitle>
            <DialogDescription>
              {editing
                ? tr(
                    "Update the details. Only you (the creator) and admins can edit them.",
                  )
                : tr(
                    "Assign work to a team member. They'll see it on their board.",
                  )}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            {!editing && activeTemplates.length > 0 && (
              <div className="space-y-1.5">
                <Label>{tr("Start from a template")}</Label>
                <Select value={templateId} onValueChange={applyTemplate}>
                  <SelectTrigger data-testid="task-template-select">
                    <SelectValue
                      placeholder={tr(
                        "Blank task — pick a template to pre-fill",
                      )}
                    />
                  </SelectTrigger>
                  <SelectContent>
                    {/* Blank is the default: templates are optional pre-fill,
                        not a required starting point. */}
                    <SelectItem value="blank">
                      {tr("Blank task (no template)")}
                    </SelectItem>
                    {activeTemplates.map((t) => (
                      <SelectItem key={t._id} value={t._id}>
                        {t.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-[11px] text-muted-foreground">
                  {tr(
                    "Templates pre-fill title, description, priority and default assignee — you can still edit everything below.",
                  )}
                </p>
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="task-title">{tr("Title")}</Label>
              <Input
                id="task-title"
                maxLength={LIMITS.shortText}
                placeholder={tr("e.g. Replace burnt switch SW-002")}
                value={form.title}
                onChange={(e) =>
                  setForm((f) => ({ ...f, title: e.target.value }))
                }
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="task-desc">{tr("Description")}</Label>
              <Textarea
                id="task-desc"
                rows={3}
                maxLength={LIMITS.description}
                placeholder={tr("What needs to be done?")}
                value={form.description}
                onChange={(e) =>
                  setForm((f) => ({ ...f, description: e.target.value }))
                }
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>{tr("Priority")}</Label>
                <Select
                  value={form.priority}
                  onValueChange={(v) =>
                    setForm((f) => ({ ...f, priority: v as TaskPriority }))
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {TASK_PRIORITIES.map((p) => (
                      <SelectItem key={p} value={p}>
                        {tr(PRIORITY_LABELS[p])}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="task-due">{tr("Due date")}</Label>
                <Input
                  id="task-due"
                  type="date"
                  value={form.dueDate}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, dueDate: e.target.value }))
                  }
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>{tr("Assignee")}</Label>
              <SearchCombobox
                value={form.assigneeId}
                onValueChange={(v) => setForm((f) => ({ ...f, assigneeId: v }))}
                options={staffOptions}
                placeholder={tr("Unassigned")}
                searchPlaceholder={tr("Search team members…")}
                clearable
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="task-image">{tr("Image (optional)")}</Label>
              <Input
                id="task-image"
                type="file"
                accept="image/*"
                onChange={(e) => pickImage(e.target.files?.[0] ?? null)}
                data-testid="task-image-input"
              />
              {imagePreview && (
                <div className="relative w-fit">
                  <img
                    src={imagePreview}
                    alt=""
                    className="max-h-36 rounded-lg border object-cover"
                    data-testid="task-image-preview"
                  />
                  {/* Remove: deletes an existing image on save (edit mode) or
                      just drops the picked file (create mode). */}
                  <button
                    type="button"
                    onClick={() => {
                      clearImage();
                      const input = document.getElementById(
                        "task-image",
                      ) as HTMLInputElement | null;
                      if (input) input.value = "";
                    }}
                    className="absolute end-1.5 top-1.5 rounded-md bg-black/60 px-1.5 py-0.5 text-xs font-medium text-white transition-colors hover:bg-black/80"
                    data-testid="task-image-remove"
                  >
                    {tr("Remove image")}
                  </button>
                </div>
              )}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)}>
              {tr("Cancel")}
            </Button>
            <Button onClick={submit} disabled={saving}>
              {saving
                ? tr("Saving…")
                : editing
                  ? tr("Save changes")
                  : tr("Create task")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Read-only task view */}
      <Dialog
        open={!!viewing}
        onOpenChange={(o) => {
          if (!o) setViewing(null);
        }}
      >
        <DialogContent className="sm:max-w-md" data-testid="task-view">
          <DialogHeader>
            {/* Title on its own line so long titles wrap cleanly instead of
                squeezing against the close button and status badge. */}
            <DialogTitle className="pr-6 leading-snug">
              {viewing?.title}
            </DialogTitle>
            <DialogDescription className="flex flex-wrap items-center gap-2">
              {viewing && (
                <>
                  <Badge className={`border-0 ${STATUS_CHIP[viewing.status]}`}>
                    {STATUS_LABELS[viewing.status]}
                  </Badge>
                  <span>
                    {tr("Created by {name}", { name: viewing.creatorName })}
                  </span>
                </>
              )}
            </DialogDescription>
          </DialogHeader>
          {viewing && (
            <div className="space-y-3">
              {viewing.description && (
                <p className="max-h-48 overflow-y-auto whitespace-pre-wrap break-words rounded-lg border bg-muted/30 p-3 text-sm">
                  {viewing.description}
                </p>
              )}
              {viewing.imageUrl && (
                <a
                  href={viewing.imageUrl}
                  target="_blank"
                  rel="noreferrer"
                  data-testid="task-image-link"
                >
                  <img
                    src={viewing.imageUrl}
                    alt={viewing.title}
                    className="max-h-64 w-full rounded-lg border object-contain"
                  />
                </a>
              )}
              <div className="grid grid-cols-2 gap-3 text-sm">
                <div>
                  <p className="text-xs text-muted-foreground">
                    {tr("Assignee")}
                  </p>
                  <p className="mt-0.5 flex items-center gap-1.5">
                    <Avatar name={viewing.assigneeName} />
                    {viewing.assigneeName ?? (
                      <span className="text-muted-foreground">Unassigned</span>
                    )}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">
                    {tr("Priority")}
                  </p>
                  <p className="mt-0.5">
                    <Badge
                      className={`border-0 ${PRIORITY_STYLE[viewing.priority]}`}
                    >
                      {tr(PRIORITY_LABELS[viewing.priority])}
                    </Badge>
                  </p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">
                    {tr("Due date")}
                  </p>
                  <p className="mt-0.5">
                    {viewing.dueDate
                      ? new Date(
                          `${viewing.dueDate}T00:00:00`,
                        ).toLocaleDateString(undefined, {
                          day: "numeric",
                          month: "short",
                          year: "numeric",
                        })
                      : "—"}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">
                    {tr("Created")}
                  </p>
                  <p className="mt-0.5">
                    {new Date(viewing.createdAt).toLocaleDateString(undefined, {
                      day: "numeric",
                      month: "short",
                      year: "numeric",
                    })}
                  </p>
                </div>
              </div>
            </div>
          )}
          <DialogFooter>
            {/* Edit is only offered to people who may actually edit the task
                (creator or admin) — it previously showed for everyone. */}
            {viewing && uid && canEditTask(viewing, role, uid).details && (
              <Button
                variant="outline"
                onClick={() => {
                  openEdit(viewing);
                  setViewing(null);
                }}
              >
                <Pencil className="size-3.5" /> {tr("Edit")}
              </Button>
            )}
            <Button onClick={() => setViewing(null)}>{tr("Close")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete confirmation — deleting a task also deletes its image. */}
      <Dialog
        open={!!confirmDelete}
        onOpenChange={(o) => !o && setConfirmDelete(null)}
      >
        <DialogContent className="sm:max-w-md" data-testid="task-delete-dialog">
          <DialogHeader>
            <DialogTitle>{tr("Delete task")}</DialogTitle>
            <DialogDescription>
              {tr(
                'Delete "{title}"? This also removes its image. This cannot be undone.',
                {
                  title: confirmDelete?.title ?? "",
                },
              )}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmDelete(null)}>
              {tr("Cancel")}
            </Button>
            <Button
              variant="destructive"
              disabled={deleting}
              onClick={() => confirmDelete && handleRemove(confirmDelete)}
              data-testid="task-delete-confirm"
            >
              {deleting ? tr("Deleting…") : tr("Delete")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Template manager (tenant admins) */}
      <Dialog open={tplOpen} onOpenChange={setTplOpen}>
        <DialogContent
          className="max-h-[85vh] overflow-y-auto sm:max-w-lg"
          data-testid="template-manager"
        >
          <DialogHeader>
            <DialogTitle>{tr("Task templates")}</DialogTitle>
            <DialogDescription>
              {tr(
                "Reusable blueprints for follow-up work. Each template is tied to a status change on one device family — cabinets use operational / maintenance / offline, while TV cables and switches use active / suspended / archived. When someone saves that status change, the app offers to create the template's task with a suggested assignee.",
              )}
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-64 space-y-1.5 overflow-y-auto pr-1">
            {activeTemplates.length === 0 && (
              <p className="rounded-md border border-dashed px-3 py-4 text-center text-sm text-muted-foreground">
                {tr("No templates yet — create the first one below.")}
              </p>
            )}
            {activeTemplates.map((t) => (
              <div
                key={t._id}
                className="flex items-center gap-3 rounded-lg border px-3 py-2"
              >
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-2 text-sm font-medium">
                    <span className="truncate">{t.name}</span>
                    <Badge
                      variant="outline"
                      className="shrink-0 text-[10px] font-normal text-muted-foreground"
                      data-testid="template-trigger"
                      title={`${tr("Fires when")} ${triggerMeta(t.triggerStatus).hint}`}
                    >
                      {triggerSummary(t.triggerStatus)}
                    </Badge>
                    <Badge
                      className={`shrink-0 border-0 ${PRIORITY_STYLE[t.priority]}`}
                    >
                      {tr(PRIORITY_LABELS[t.priority])}
                    </Badge>
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {t.title}
                  </p>
                </div>
                <Button
                  size="icon"
                  variant="ghost"
                  className="size-7 text-muted-foreground hover:text-foreground"
                  onClick={() => openTplEdit(t)}
                  title={tr("Edit template")}
                  aria-label={tr("Edit template")}
                >
                  <Pencil className="size-3.5" />
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  className="size-7 text-muted-foreground hover:text-destructive"
                  onClick={() => handleRemoveTemplate(t)}
                  title={tr("Delete template")}
                  aria-label={tr("Delete template")}
                >
                  <Trash2 className="size-3.5" />
                </Button>
              </div>
            ))}
          </div>
          <Separator className="my-2" />
          <div className="space-y-3" data-testid="template-form">
            <p className="text-sm font-medium">
              {tplEditing
                ? tr("Edit “{name}”", { name: tplEditing.name })
                : tr("New template")}
            </p>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="tpl-name">{tr("Template name")}</Label>
                <Input
                  id="tpl-name"
                  maxLength={LIMITS.name}
                  placeholder={tr("e.g. Cabinet maintenance visit")}
                  value={tplForm.name}
                  onChange={(e) =>
                    setTplForm((f) => ({ ...f, name: e.target.value }))
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="tpl-trigger">
                  {tr("When to offer this task")}
                </Label>
                <Select
                  value={tplForm.triggerStatus}
                  onValueChange={(v) =>
                    setTplForm((f) => ({ ...f, triggerStatus: v }))
                  }
                >
                  <SelectTrigger id="tpl-trigger" data-testid="tpl-trigger">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {TRIGGER_GROUPS.map((group) => (
                      <SelectGroup key={group.family}>
                        <SelectLabel className="text-[11px] font-semibold text-muted-foreground">
                          {group.devices}
                        </SelectLabel>
                        {group.triggers.map((t) => (
                          <SelectItem key={t.value} value={t.value}>
                            {t.label}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    ))}
                  </SelectContent>
                </Select>
                <p
                  className="text-[11px] text-muted-foreground"
                  data-testid="tpl-trigger-hint"
                >
                  {tr("Fires when")}{" "}
                  {triggerMeta(tplForm.triggerStatus).hint.toLowerCase()}
                </p>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="tpl-title">{tr("Task title")}</Label>
              <Input
                id="tpl-title"
                placeholder={tr("e.g. Inspect cabinet after maintenance flag")}
                maxLength={LIMITS.shortText}
                value={tplForm.title}
                onChange={(e) =>
                  setTplForm((f) => ({ ...f, title: e.target.value }))
                }
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="tpl-desc">{tr("Description")}</Label>
              <Textarea
                id="tpl-desc"
                rows={2}
                placeholder={tr("What should the assignee check or do?")}
                maxLength={LIMITS.description}
                value={tplForm.description}
                onChange={(e) =>
                  setTplForm((f) => ({ ...f, description: e.target.value }))
                }
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>{tr("Priority")}</Label>
                <Select
                  value={tplForm.priority}
                  onValueChange={(v) =>
                    setTplForm((f) => ({ ...f, priority: v as TaskPriority }))
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {TASK_PRIORITIES.map((p) => (
                      <SelectItem key={p} value={p}>
                        {tr(PRIORITY_LABELS[p])}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>{tr("Default assignee")}</Label>
                <SearchCombobox
                  value={tplForm.defaultAssigneeId}
                  onValueChange={(v) =>
                    setTplForm((f) => ({ ...f, defaultAssigneeId: v }))
                  }
                  options={staffOptions}
                  placeholder={tr("No default — picked at creation")}
                  searchPlaceholder={tr("Search team members…")}
                  clearable
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              {tplEditing && (
                <Button variant="outline" onClick={openTplCreate}>
                  {tr("New instead")}
                </Button>
              )}
              <Button
                onClick={submitTemplate}
                disabled={!tplForm.name.trim() || !tplForm.title.trim()}
                data-testid="template-save"
              >
                {tplEditing ? tr("Save template") : tr("Create template")}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
