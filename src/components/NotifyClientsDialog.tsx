import { useMemo, useRef, useState } from "react";
import { useAction, useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { FunctionReturnType } from "convex/server";
import { toast } from "sonner";
import { friendlyError } from "@/lib/auth-error";
import {
  claimReminderSend,
  releaseReminderSend,
  reminderPreviewBody,
  reminderPreviewFields,
  renderTemplate,
} from "@/lib/messages";
import { useLanguage } from "@/lib/i18n";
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
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SearchCombobox } from "@/components/SearchCombobox";
import {
  MessageSquareText,
  Pencil,
  Plus,
  Send,
  Trash2,
  Users,
} from "lucide-react";

type Client = FunctionReturnType<typeof api.clients.list>[number];

type Template = FunctionReturnType<typeof api.whatsapp.listTemplates>[number];

type Audience = "all" | "filtered" | "individual";

const DEFAULT_BODY =
  "Hello {{fullname}}, this is a reminder that your bill for {{month}} {{year}} is due. Outstanding balance: {{balance}} {{currency}}. Please settle it at your earliest convenience. Thank you!";

/**
 * WhatsApp bill reminders: pick an audience (all active clients, a filtered
 * subset, or one client), pick/edit a template, preview it, and send. Every
 * send is logged in messageLog; delivery goes through the Meta WhatsApp
 * Cloud API when configured, otherwise it is simulated.
 */
type NotifyClientsDialogProps = {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  clients: Client[];
  /** When set, the dialog opens in individual mode for this client. */
  initialClientId?: string | null;
  /** Loaded clients support previews and individual recipient selection. */
  filteredClients?: Client[];
  filteredSearch?: string;
  filteredStatus?: "active" | "suspended" | "archived";
  /** Zone/cabinet filters currently affect loaded grid pages only. */
  filteredAudienceUnavailable?: boolean;
};

export function NotifyClientsDialog(props: NotifyClientsDialogProps) {
  const { open, onOpenChange, initialClientId } = props;
  const sendInFlightRef = useRef(false);
  const [sending, setSending] = useState(false);

  const beginSend = () => {
    if (!claimReminderSend(sendInFlightRef)) return false;
    setSending(true);
    return true;
  };

  const finishSend = () => {
    releaseReminderSend(sendInFlightRef);
    setSending(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open && (
        <NotifyClientsDialogContent
          key={initialClientId ?? "bulk"}
          {...props}
          sending={sending}
          beginSend={beginSend}
          finishSend={finishSend}
        />
      )}
    </Dialog>
  );
}

function NotifyClientsDialogContent({
  clients,
  onOpenChange,
  initialClientId,
  filteredClients,
  filteredSearch,
  filteredStatus,
  filteredAudienceUnavailable = false,
  sending,
  beginSend,
  finishSend,
}: NotifyClientsDialogProps & {
  sending: boolean;
  beginSend: () => boolean;
  finishSend: () => void;
}) {
  const { t } = useLanguage();
  const templates = useQuery(api.whatsapp.listTemplates, {});
  // Preview in the tenant's billing currency (same source the backend uses);
  // also drives the simulated-mode hint.
  const settings = useQuery(api.settings.get, {});

  const createTemplate = useMutation(api.whatsapp.createTemplate);
  const updateTemplate = useMutation(api.whatsapp.updateTemplate);
  const removeTemplate = useMutation(api.whatsapp.removeTemplate);
  const sendAction = useAction(api.whatsapp.sendRemindersAction);

  const [mode, setMode] = useState<"send" | "templates">("send");
  const [audience, setAudience] = useState<Audience>(() =>
    initialClientId
      ? "individual"
      : !filteredAudienceUnavailable && filteredClients && filteredClients.length < clients.length
        ? "filtered"
        : "all",
  );
  const [individualId, setIndividualId] = useState(initialClientId ?? "");
  const [templateId, setTemplateId] = useState("");
  const [runId, setRunId] = useState<Id<"reminderRuns"> | null>(null);
  const runStatus = useQuery(
    api.whatsapp.reminderRunStatus,
    runId ? { runId } : "skip",
  );

  // Template editor state.
  const [editingId, setEditingId] = useState<Template["_id"] | null>(null);
  const [tplForm, setTplForm] = useState({ name: "", body: DEFAULT_BODY });

  const active = clients.filter((c) => c.status === "active");
  const filteredTargets = useMemo(() => {
    return filteredClients ?? clients;
  }, [filteredClients, clients]);
  const audiencePreview = useQuery(
    api.whatsapp.reminderAudiencePreview,
    audience === "individual" || (audience === "filtered" && filteredAudienceUnavailable)
      ? "skip"
      : {
          audience,
          ...(audience === "filtered" && filteredSearch ? { search: filteredSearch } : {}),
          ...(audience === "filtered" && filteredStatus ? { status: filteredStatus } : {}),
        },
  );
  const individual = clients.find((c) => c._id === individualId);

  const targets: Client[] = useMemo(() => {
    if (audience === "individual") return individual ? [individual] : [];
    if (audience === "filtered") return filteredTargets;
    return active;
  }, [audience, individual, filteredTargets, active]);

  const withPhone = targets.filter((c) => c.phone && c.phone.trim().length >= 6);
  const selectedTemplateId = templates?.some((item) => item._id === templateId)
    ? templateId
    : (templates?.[0]?._id ?? "");
  const template = templates?.find((t) => t._id === selectedTemplateId);
  const first = withPhone[0] ?? targets[0];
  const authoritativeBalance = useQuery(
    api.clients.balance,
    first ? { clientId: first._id } : "skip",
  );

  const reminderFields = reminderPreviewFields(authoritativeBalance, settings?.currency ?? "USD");
  const previewBody = reminderPreviewBody(mode, tplForm.body, template?.body);
  const preview = first && previewBody
    ? renderTemplate(previewBody, {
      name: first.name,
      family: first.family,
      code: first.code,
      ...reminderFields,
    })
    : "";

  const startNewTemplate = () => {
    setEditingId(null);
    setTplForm({ name: "", body: DEFAULT_BODY });
    setMode("templates");
  };

  const startEditTemplate = (t: Template) => {
    setEditingId(t._id);
    setTplForm({ name: t.name, body: t.body });
    setMode("templates");
  };

  const saveTemplate = async () => {
    try {
      if (editingId) {
        await updateTemplate({ id: editingId, ...tplForm });
        toast.success(t("Template updated"));
      } else {
        const id = await createTemplate(tplForm);
        setTemplateId(id);
        toast.success(t("Template created"));
      }
      setMode("send");
    } catch (e) {
      toast.error(friendlyError(e, t("Failed to save template")));
    }
  };

  const deleteTemplate = async () => {
    if (!editingId) return;
    try {
      await removeTemplate({ id: editingId });
      toast.success(t("Template deleted"));
      setTemplateId("");
      setEditingId(null);
      setTplForm({ name: "", body: DEFAULT_BODY });
      setMode("send");
    } catch (e) {
      toast.error(friendlyError(e, t("Failed to delete template")));
    }
  };

  const send = async () => {
    if (!template) {
      toast.error(t("Pick a template first"));
      return;
    }
    if (!beginSend()) return;
    try {
      const res = await sendAction({
        templateId: template._id,
        audience,
        clientIds:
          audience === "individual"
            ? individual
              ? [individual._id]
              : []
            : undefined,
        ...(audience === "filtered"
          ? { resolveFiltered: true, filteredSearch, filteredStatus }
          : {}),
      });
      setRunId(res);
      toast.success(t("Reminder run started. All matching clients will be processed in batches."));
    } catch (e) {
      toast.error(friendlyError(e, t("Failed to send reminders")));
    } finally {
      finishSend();
    }
  };

  const previewCount = audience === "individual" ? (individual ? 1 : 0) : audiencePreview?.count ?? 0;
  const individualMessageable = individual?.phone && individual.phone.trim().length >= 6;
  const canSend =
    !!template &&
    !runId &&
    !(audience === "filtered" && filteredAudienceUnavailable) &&
    (audience === "individual" ? !!individualMessageable : previewCount > 0);

  const sendButtonLabel = sending
    ? t("Starting…")
    : !template
      ? t("Choose a template to continue")
      : audience === "filtered" && filteredAudienceUnavailable
        ? t("Clear local filters to continue")
        : audiencePreview === undefined && audience !== "individual"
          ? t("Counting matching clients…")
          : previewCount === 0
            ? t("No matching active clients")
            : audience === "individual"
              ? individualMessageable
                ? t("Send reminder")
                : t("Client needs a valid phone number")
              : t("Send to all {count} matching active clients", {
                  count: audiencePreview?.exact ? previewCount : `${previewCount}+`,
                });

  return (
      <DialogContent className="max-h-[90dvh] w-[calc(100%-2rem)] overflow-y-auto sm:max-w-2xl" data-testid="notify-dialog">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <MessageSquareText className="size-5 text-primary" />{" "}
            {t("WhatsApp bill reminders")}
          </DialogTitle>
          <DialogDescription>
            {t("Send a payment reminder to {audience} over WhatsApp. Placeholders like {placeholder} are filled per client.", {
              audience:
                audience === "individual"
                  ? t("one client")
                  : audience === "filtered"
                    ? t("a filtered group of clients")
                    : t("all active clients"),
              placeholder: "{{name}}",
            })}
          </DialogDescription>
        </DialogHeader>

        {mode === "templates" ? (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium">
                {editingId ? t("Edit template") : t("New template")}
              </p>
              <Select
                value={editingId ?? "__new__"}
                onValueChange={(v) => {
                  if (v === "__new__") startNewTemplate();
                  else {
                    const t = templates?.find((x) => x._id === v);
                    if (t) startEditTemplate(t);
                  }
                }}
              >
                <SelectTrigger className="w-52" data-testid="notify-template-pick">
                  <SelectValue placeholder={t("Pick a template…")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__new__">{t("New template…")}</SelectItem>
                  {(templates ?? []).map((t) => (
                    <SelectItem key={t._id} value={t._id}>
                      {t.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="tplm-name">{t("Template name")}</Label>
              <Input
                id="tplm-name"
                value={tplForm.name}
                onChange={(e) => setTplForm((f) => ({ ...f, name: e.target.value }))}
                placeholder={t("e.g. Monthly bill reminder")}
                data-testid="notify-tpl-name"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="tplm-body">{t("Message body")}</Label>
              <Textarea
                id="tplm-body"
                rows={5}
                value={tplForm.body}
                onChange={(e) => setTplForm((f) => ({ ...f, body: e.target.value }))}
                data-testid="notify-tpl-body"
              />
              <p className="text-[11px] text-muted-foreground">
                {t("Placeholders:")} {"{{fullname}}"} {"{{name}}"} {"{{family}}"}{" "}
                {"{{code}}"} {"{{balance}}"} {"{{currency}}"} {"{{month}}"}{" "}
                {"{{year}}"}
              </p>
            </div>
            {targets[0] && (
              <div className="rounded-lg border bg-muted/30 p-3">
                <p className="mb-1 text-xs font-medium text-muted-foreground">
                  {t("Preview for {name}", { name: targets[0].name })}
                </p>
                <p className="whitespace-pre-wrap text-sm" data-testid="notify-preview">
                  {preview}
                </p>
              </div>
            )}
            <DialogFooter>
              {editingId && (
                <Button variant="outline" onClick={deleteTemplate} data-testid="notify-tpl-delete">
                  <Trash2 className="size-4" /> {t("Delete")}
                </Button>
              )}
              <Button variant="outline" onClick={() => setMode("send")}>
                {t("Back")}
              </Button>
              <Button
                onClick={saveTemplate}
                disabled={!tplForm.name.trim() || !tplForm.body.trim()}
                data-testid="notify-tpl-save"
              >
                {editingId ? t("Save template") : t("Create template")}
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <div className="space-y-4">
            <p className="rounded-lg border bg-muted/30 px-3 py-2 text-sm leading-5 text-muted-foreground">
              {t("There is no recipient cap. All matching active clients are processed in background batches; clients without a valid phone number are skipped.")}
            </p>
            <div className="grid min-w-0 grid-cols-1 items-end gap-3 sm:grid-cols-[minmax(12rem,0.7fr)_minmax(0,1.3fr)]">
              <div className="space-y-1.5">
                <Label htmlFor="notify-audience">{t("Audience")}</Label>
                <Select
                  value={audience}
                  onValueChange={(v) => setAudience(v as Audience)}
                >
                  <SelectTrigger id="notify-audience" data-testid="notify-audience">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{t("All active clients")}</SelectItem>
                    <SelectItem value="filtered" disabled={filteredAudienceUnavailable}>{t("Filtered clients")}</SelectItem>
                    <SelectItem value="individual">{t("One client")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              {audience === "individual" ? (
                <div className="space-y-1.5">
                  <Label>{t("Client")}</Label>
                  <SearchCombobox
                    value={individualId}
                    onValueChange={setIndividualId}
                    options={clients.map((c) => ({
                      value: c._id,
                      label: `${c.name} ${c.family ?? ""}`.trim(),
                      hint: c.phone ? c.code : t("{code} · no phone", { code: c.code }),
                    }))}
                    placeholder={t("Pick a client…")}
                    searchPlaceholder={t("Search clients…")}
                  />
                </div>
              ) : (
                <div className="flex min-w-0 items-start gap-2.5 rounded-lg border bg-muted/30 px-3 py-2.5" data-testid="notify-count">
                  <Users aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                  <p className="min-w-0 break-words text-sm font-medium leading-5 tabular-nums">
                    {filteredAudienceUnavailable
                      ? t("Clear local-only filters")
                      : audiencePreview === undefined
                      ? t("Counting clients…")
                      : audiencePreview.exact
                        ? t("{count} matching active client(s)", { count: previewCount })
                        : t("At least {count} matching active client(s); all matches will be processed", { count: previewCount })}
                  </p>
                </div>
              )}
            </div>

            {audience === "filtered" && !filteredAudienceUnavailable && (
              <p className="text-xs leading-5 text-muted-foreground">
                {t("The search applies to the whole tenant, not just the rows currently loaded.")}
              </p>
            )}

            {audience === "filtered" && filteredAudienceUnavailable && (
              <p className="text-sm text-destructive" role="status">
                {t("Clear zone/cabinet filters and use a search of at least 2 characters to target the full filtered audience. Some table filters currently apply only to loaded pages.")}
              </p>
            )}

            {audience === "filtered" && !filteredAudienceUnavailable && filteredStatus !== "active" && (
              <p className="text-xs text-muted-foreground">
                {t("Bulk WhatsApp reminders include active clients only.")}
              </p>
            )}

            {audience !== "all" && audience !== "filtered" && (
              <p className="text-sm text-muted-foreground" data-testid="notify-count">
                {t("{count} of {total} selected client(s) can be messaged (phone on file)", { count: withPhone.length, total: targets.length })}
                {targets.length - withPhone.length > 0
                  ? t(" — {count} will be skipped", { count: targets.length - withPhone.length })
                  : ""}
              </p>
            )}

            <div className="space-y-1.5">
              <Label>{t("Template")}</Label>
              <div className="flex gap-2">
                <Select
                  value={selectedTemplateId}
                  onValueChange={(v) => {
                    setTemplateId(v);
                    const t = templates?.find((x) => x._id === v);
                    if (t) setTplForm({ name: t.name, body: t.body });
                  }}
                >
                  <SelectTrigger className="flex-1" data-testid="notify-template-select">
                    <SelectValue placeholder={t("Pick a template…")} />
                  </SelectTrigger>
                  <SelectContent>
                    {(templates ?? []).map((t) => (
                      <SelectItem key={t._id} value={t._id}>
                        {t.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button
                  variant="outline"
                  size="icon"
                  onClick={() => template && startEditTemplate(template)}
                  disabled={!templateId}
                  title={t("Edit template")}
                  data-testid="notify-tpl-edit"
                >
                  <Pencil className="size-4" />
                </Button>
                <Button
                  variant="outline"
                  size="icon"
                  onClick={startNewTemplate}
                  title={t("New template")}
                >
                  <Plus className="size-4" />
                </Button>
              </div>
            </div>

            {targets[0] && (
              <div className="min-w-0 rounded-lg border bg-muted/30 p-3">
                <p className="mb-1 text-xs font-medium text-muted-foreground">
                  {t("Preview for {name}", { name: targets[0].name })}
                </p>
                <p className="whitespace-pre-wrap text-sm" data-testid="notify-preview">
                  {preview}
                </p>
              </div>
            )}

            <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <Users className="size-3.5" />
              {t("Every send is logged.")}{" "}
              {settings?.hasWhatsappCredentials
                ? t("Sending via your saved Meta WhatsApp account (Settings).")
                : t("Without WhatsApp credentials (yours or the platform's), messages are simulated (no real WhatsApp traffic).")}
            </p>
          </div>
        )}

        {runId && (
          <section className="rounded-lg border border-primary/20 bg-primary/5 p-4" aria-live="polite" data-testid="notify-progress">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-medium">{t("Reminder delivery progress")}</h3>
              <Badge variant={runStatus?.status === "completed" ? "secondary" : "outline"}>
                {t(runStatus?.status ?? "Starting")}
              </Badge>
            </div>
            {runStatus ? (
              <div className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
                <div><span className="block text-muted-foreground">{t("Clients processed")}</span><strong>{runStatus.queued + runStatus.skipped}</strong></div>
                <div><span className="block text-muted-foreground">{t("Queued")}</span><strong>{runStatus.queued}</strong></div>
                <div><span className="block text-muted-foreground">{t("Sent")}</span><strong>{runStatus.delivered}</strong></div>
                <div><span className="block text-muted-foreground">{t("Skipped / failed")}</span><strong>{runStatus.skipped + runStatus.failed}</strong></div>
              </div>
            ) : (
              <p className="mt-2 text-sm text-muted-foreground">{t("Preparing the first batch…")}</p>
            )}
            {runStatus?.error && <p className="mt-2 text-sm text-destructive">{runStatus.error}</p>}
          </section>
        )}

        {mode === "send" && (
          <DialogFooter>
            {!runId && <Button variant="outline" onClick={startNewTemplate}>
              {t("Manage templates")}
            </Button>}
            {runId ? (
              <Button variant="outline" onClick={() => onOpenChange(false)}>{t("Close")}</Button>
            ) : <Button onClick={send} disabled={!canSend || sending} data-testid="notify-send">
              <Send className="size-4" />
              <span className="min-w-0 whitespace-normal text-start">{sendButtonLabel}</span>
            </Button>}
          </DialogFooter>
        )}
      </DialogContent>
  );
}
