import { useMemo, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { toast } from "sonner";
import { friendlyError } from "@/lib/auth-error";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SearchCombobox } from "@/components/SearchCombobox";
import { triggerMeta } from "@/lib/triggers";
import {
  matchingTemplates,
  pickTemplate,
  plainTaskDescriptionArgs,
  plainTaskTitle,
  toStaffOptions,
} from "@/lib/status-task";
import { useLanguage } from "@/lib/i18n";
import { KanbanSquare, ListTodo } from "lucide-react";

type StaffMember = FunctionReturnType<typeof api.tasks.staffDirectory>[number];

export type StatusTaskContext = {
  /** Device label, e.g. "Switch SW-000123" or "Cabinet EL-001 (Zone A — North)" */
  entityLabel: string;
  /** New status that triggered the prompt */
  status: string;
  /** Zone of the device, for the default field-operator assignee */
  zone?: string;
  tenantId?: Id<"tenants">;
};

interface StatusTaskPromptProps {
  ctx: StatusTaskContext | null;
  onOpenChange: (open: boolean) => void;
}

/**
 * After a cabinet / TV cable / switch status change, offer to create a
 * follow-up task from the tenant template assigned to that status. The user
 * can skip (no task), keep or change the suggested assignee (defaults to the
 * zone's field operator), and tweak the title.
 */
export function StatusTaskPrompt(props: StatusTaskPromptProps) {
  const key = props.ctx
    ? `${props.ctx.tenantId}:${props.ctx.entityLabel}:${props.ctx.status}`
    : "closed";
  return <StatusTaskPromptForm key={key} {...props} />;
}

function StatusTaskPromptForm({ ctx, onOpenChange }: StatusTaskPromptProps) {
  const { t } = useLanguage();
  const open = ctx !== null;
  const templates = useQuery(api.tasks.templateDirectory, open ? {} : "skip");
  const staff = useQuery(api.tasks.staffDirectory, open ? {} : "skip");
  const zoneOp = useQuery(
    api.tasks.zoneFieldOperator,
    open && ctx?.zone && ctx.tenantId
      ? { tenantId: ctx.tenantId, zone: ctx.zone }
      : "skip",
  );

  const createFromTemplate = useMutation(api.tasks.createFromTemplate);
  const createBlank = useMutation(api.tasks.createFollowUp);

  const matching = useMemo(
    () => matchingTemplates(templates ?? [], ctx?.status),
    [templates, ctx?.status],
  );

  const [templateId, setTemplateId] = useState("");
  const [assigneeChoice, setAssigneeChoice] = useState<{
    id: Id<"users"> | undefined;
  } | null>(null);
  const [titleOverride, setTitleOverride] = useState("");
  const [saving, setSaving] = useState(false);
  const assigneeId = assigneeChoice === null ? zoneOp?._id : assigneeChoice.id;

  // A single matching template is preselected automatically; with several,
  // the user must pick one from the Select (which sets templateId).
  const selected = pickTemplate(templateId, matching);

  const staffOptions = useMemo(() => toStaffOptions(staff ?? []), [staff]);

  const statusLabel = ctx ? t(triggerMeta(ctx.status).label) : "";

  const create = async () => {
    if (!ctx) return;
    // No matching template: create a plain task pointing at the device
    // instead of forcing the user into a dead end.
    if (!selected) {
      setSaving(true);
      try {
        await createBlank({
          title:
            titleOverride.trim() ||
            t("Follow up: {label}", { label: plainTaskTitle(ctx.entityLabel, ctx.status) }),
          description: t(
            ctx.zone
              ? "Auto-created after {label} changed status to {status} (zone {zone})."
              : "Auto-created after {label} changed status to {status}.",
            plainTaskDescriptionArgs(ctx.entityLabel, ctx.status, ctx.zone),
          ),
          priority: "high",
          assigneeId,
        });
        toast.success(t("Task created for {label}", { label: ctx.entityLabel }));
        onOpenChange(false);
      } catch (e) {
        toast.error(friendlyError(e, t("Failed to create task")));
      } finally {
        setSaving(false);
      }
      return;
    }
    setSaving(true);
    try {
      await createFromTemplate({
        templateId: selected._id,
        assigneeId,
        titleSuffix: titleOverride.trim() || undefined,
      });
      toast.success(t("Task created for {label}", { label: ctx.entityLabel }));
      onOpenChange(false);
    } catch (e) {
      toast.error(friendlyError(e, t("Failed to create task")));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md" data-testid="status-task-prompt">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ListTodo className="size-5 text-primary" /> {t("Create a follow-up task?")}
          </DialogTitle>
          <DialogDescription>
            {t("{label} is now", { label: ctx?.entityLabel ?? "" })}{" "}
            <Badge variant="secondary" className="mx-0.5" data-testid="prompt-status">
              {statusLabel}
            </Badge>
            {t(". A template is assigned to this status — create its task now, or skip it.")}
          </DialogDescription>
        </DialogHeader>

        {templates !== undefined && matching.length === 0 ? (
          <>
            <p className="rounded-md border border-dashed px-3 py-4 text-center text-sm text-muted-foreground">
              {t("No task template is assigned to the “{status}” status yet. You can still create a plain follow-up task below, or ask a tenant admin to add a template on the Tasks page.", { status: statusLabel })}
            </p>
            <div className="space-y-1.5">
              <Label htmlFor="stp-title">{t("Task title")}</Label>
              <Input
                id="stp-title"
                placeholder={t("Follow up: {label}", { label: ctx?.entityLabel ?? "" })}
                value={titleOverride}
                onChange={(e) => setTitleOverride(e.target.value)}
                data-testid="prompt-title"
              />
            </div>
            <div className="space-y-1.5">
              <Label>{t("Assignee")}</Label>
              <SearchCombobox
                value={assigneeId ?? ""}
                onValueChange={(value) => setAssigneeChoice({
                  id: staff?.find((member: StaffMember) => member._id === value)?._id,
                })}
                options={staffOptions}
                placeholder={
                  zoneOp ? t("{name} (zone field operator)", { name: zoneOp.name }) : t("Unassigned")
                }
                searchPlaceholder={t("Search team members…")}
                clearable
              />
            </div>
          </>
        ) : (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label>{t("Template")}</Label>
              {matching.length > 1 ? (
                <Select value={templateId} onValueChange={setTemplateId}>
                  <SelectTrigger data-testid="prompt-template-select">
                    <SelectValue placeholder={t("Pick a template…")} />
                  </SelectTrigger>
                  <SelectContent>
                    {matching.map((tpl) => (
                      <SelectItem key={tpl._id} value={tpl._id}>
                        {tpl.name} · {t(tpl.priority)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <div
                  className="flex items-center gap-2 rounded-md border px-3 py-2 text-sm"
                  data-testid="prompt-template-name"
                >
                  <KanbanSquare className="size-4 text-muted-foreground" />
                  {matching[0]?.name}
                  <Badge variant="outline" className="ml-auto text-[10px]">
                    {matching[0] ? t(matching[0].priority) : ""}
                  </Badge>
                </div>
              )}
              {selected?.description && (
                <p className="text-xs text-muted-foreground">{selected.description}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="stp-title">{t("Task title (optional extra)")}</Label>
              <Input
                id="stp-title"
                placeholder={t("{title} — {label}", { title: selected?.title ?? t("Task"), label: ctx?.entityLabel ?? "" })}
                value={titleOverride}
                onChange={(e) => setTitleOverride(e.target.value)}
                data-testid="prompt-title"
              />
              <p className="text-[11px] text-muted-foreground">
                {t("Appended to the template title so the task points at this device.")}
              </p>
            </div>

            <div className="space-y-1.5">
              <Label>{t("Assignee")}</Label>
              <SearchCombobox
                value={assigneeId ?? ""}
                onValueChange={(value) => setAssigneeChoice({
                  id: staff?.find((member: StaffMember) => member._id === value)?._id,
                })}
                options={staffOptions}
                placeholder={
                  zoneOp ? t("{name} (zone field operator)", { name: zoneOp.name }) : t("Unassigned")
                }
                searchPlaceholder={t("Search team members…")}
                clearable
              />
              <p className="text-[11px] text-muted-foreground">
                {t("Defaults to the field operator assigned to {zone} — change it if someone else should handle it.", { zone: ctx?.zone ? t("zone “{zone}”", { zone: ctx.zone }) : t("this zone") })}
              </p>
            </div>
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} data-testid="prompt-skip">
            {t("No task")}
          </Button>
          <Button
            onClick={create}
            disabled={saving}
            data-testid="prompt-create"
          >
            {saving ? t("Creating…") : matching.length === 0 ? t("Create plain task") : t("Create task")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
