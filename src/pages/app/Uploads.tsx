import { useQuery, useMutation, useAction } from "convex/react";
import { useAuthToken } from "@convex-dev/auth/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { FunctionReturnType } from "convex/server";
import { useRef, useState, type PointerEvent } from "react";
import { toast } from "sonner";
import { Link } from "react-router";
import { uploadAuthenticatedFile } from "@/lib/storage-upload";
import {
  Check,
  Eye,
  X,
  Loader2,
  Radio,
  Sparkles,
  Trash2,
  UploadCloud,
  Zap,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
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
} from "@/components/ui/alert-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { DataTable, type Column } from "@/components/DataTable";
import { SearchCombobox } from "@/components/SearchCombobox";
import { MONTH_NAMES } from "@/lib/format";
import { friendlyError } from "@/lib/auth-error";
import { clampFloatingOffset } from "@/lib/floating-panel";
import { usePeriod } from "@/hooks/use-period";
import { useLanguage } from "@/lib/i18n";

type Upload = FunctionReturnType<typeof api.aiReading.listUploads>[number];
type UploadProposal = NonNullable<Upload["proposals"]>[number];

function StatusBadge({ status }: { status: string }) {
  const { t } = useLanguage();
  const style: Record<string, string> = {
    pending:
      "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300",
    processing: "bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300",
    review:
      "bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300",
    done: "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300",
    failed: "bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300",
  };
  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${style[status] ?? "bg-muted text-muted-foreground"}`}
    >
      {t(status)}
    </span>
  );
}

export default function Uploads() {
  const accessToken = useAuthToken();
  const { t } = useLanguage();
  const period = usePeriod();
  const uploads = useQuery(api.aiReading.listUploads, {});
  const generateUploadUrl = useMutation(api.aiReading.generateUploadUrl);
  const abandonUpload = useMutation(api.storageUploads.abandon);
  const createUpload = useMutation(api.aiReading.createUpload);
  const processNow = useAction(api.aiReading.processNow);
  const removeUpload = useMutation(api.aiReading.removeUpload);
  const removeUploadMany = useMutation(api.aiReading.removeUploadMany);
  const approveProposal = useMutation(api.aiReading.approveAiProposal);
  const rejectProposal = useMutation(api.aiReading.rejectAiProposal);

  const fileInput = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [cabinetId, setCabinetId] = useState<Id<"cabinets"> | "">("");
  const [cabinetSearch, setCabinetSearch] = useState("");
  const cabinetSearchResults = useQuery(api.cabinets.searchOptions, {
    q: cabinetSearch,
    kind: "electricity",
    selectedId: cabinetId || undefined,
  });
  const [year, setYear] = useState(period.year);
  const [month, setMonth] = useState(period.month);
  const [busy, setBusy] = useState(false);

  // ── Delete (single + bulk) ─────────────────────────────────────────────
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [selectionResetKey, setSelectionResetKey] = useState(0);
  const [deleteTarget, setDeleteTarget] = useState<Upload | null>(null); // single-row confirm
  const [bulkConfirm, setBulkConfirm] = useState(false);
  const [deleteReadings, setDeleteReadings] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [reviewingKey, setReviewingKey] = useState<string | null>(null);
  const [photoPreview, setPhotoPreview] = useState<{
    url: string;
    label: string;
  } | null>(null);
  const [photoOffset, setPhotoOffset] = useState({ x: 0, y: 0 });
  const photoDrag = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);

  const beginPhotoDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    if ((event.target as HTMLElement).closest("button")) return;
    photoDrag.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: photoOffset.x,
      originY: photoOffset.y,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const movePhoto = (event: PointerEvent<HTMLDivElement>) => {
    const drag = photoDrag.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const panel = document.querySelector<HTMLElement>(
      '[data-slot="dialog-content"][data-state="open"]',
    );
    const rect = panel?.getBoundingClientRect();
    setPhotoOffset(
      clampFloatingOffset(
        {
          x: drag.originX + event.clientX - drag.startX,
          y: drag.originY + event.clientY - drag.startY,
        },
        { width: window.innerWidth, height: window.innerHeight },
        { width: rect?.width ?? 0, height: rect?.height ?? 0 },
      ),
    );
  };
  const endPhotoDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (photoDrag.current?.pointerId !== event.pointerId) return;
    photoDrag.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const cabinetOptions = (cabinetSearchResults ?? []).map((cabinet) => ({
    value: cabinet._id,
    label: `${cabinet.code} — ${cabinet.name}`,
    hint: cabinet.zone,
  }));

  const submit = async () => {
    if (!file || !cabinetId) {
      toast.error(t("Pick a photo and a cabinet first"));
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      toast.error(t("Image must be under 15 MB"));
      return;
    }
    setBusy(true);
    let orphanedUpload:
      | { intentId: Id<"uploadIntents">; storageId?: string }
      | undefined;
    try {
      const { intentId } = await generateUploadUrl({ kind: "meterPhoto" });
      orphanedUpload = { intentId };
      const { storageId } = await uploadAuthenticatedFile(
        file,
        intentId,
        accessToken,
      );
      orphanedUpload.storageId = storageId;
      await createUpload({
        storageId,
        uploadIntentId: intentId,
        mimeType: file.type,
        cabinetId,
        year,
        month,
      });
      toast.success(
        t("Photo uploaded — AI suggestions will be ready for review shortly"),
      );
      setOpen(false);
      setFile(null);
      if (fileInput.current) fileInput.current.value = "";
    } catch (e) {
      if (orphanedUpload) {
        try {
          await abandonUpload(orphanedUpload);
        } catch {
          // Preserve the original upload error; expired pending intents are cleaned later.
        }
      }
      toast.error(friendlyError(e, t("Upload failed")));
    } finally {
      setBusy(false);
    }
  };

  const runNow = async () => {
    try {
      await processNow({});
      toast.success(t("Processing triggered"));
    } catch (e) {
      toast.error(friendlyError(e, t("Processing failed")));
    }
  };

  const reviewProposal = async (
    upload: Upload,
    proposal: UploadProposal,
    action: "approve" | "reject",
  ) => {
    const key = `${upload._id}:${proposal.switchId}`;
    setReviewingKey(key);
    try {
      const args: { uploadId: Id<"uploads">; switchId: Id<"switches"> } = {
        uploadId: upload._id,
        switchId: proposal.switchId,
      };
      if (action === "approve") {
        await approveProposal(args);
        toast.success(t("AI meter proposal approved; reading recorded"));
      } else {
        await rejectProposal(args);
        toast.success(t("AI meter proposal rejected"));
      }
    } catch (e) {
      toast.error(friendlyError(e, t("Could not review AI reading")));
    } finally {
      setReviewingKey(null);
    }
  };

  // Delete one upload (confirm dialog). Readings made from the photo are
  // removed too only when the checkbox was ticked.
  const doDeleteOne = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await removeUpload({
        id: deleteTarget._id,
        deleteReadings,
      });
      toast.success(
        t("Photo deleted{readings}", {
          readings:
            deleteReadings && res.readingsDeleted > 0
              ? t(" — {count} reading(s) removed", {
                  count: res.readingsDeleted,
                })
              : "",
        }),
      );
      setDeleteTarget(null);
      setDeleteReadings(false);
    } catch (e) {
      toast.error(friendlyError(e, t("Delete failed")));
    } finally {
      setDeleting(false);
    }
  };

  // Bulk delete (selection). Skips (processing rows etc.) are reported.
  const doDeleteSelected = async () => {
    if (selectedIds.length === 0) return;
    setDeleting(true);
    try {
      const res = await removeUploadMany({
        ids: selectedIds,
        deleteReadings,
      });
      const parts: string[] = [t("{count} deleted", { count: res.deleted })];
      if (res.skipped > 0) {
        parts.push(
          t("{count} skipped (processing or already removed)", {
            count: res.skipped,
          }),
        );
      }
      if (deleteReadings && res.readingsDeleted > 0) {
        parts.push(
          t("{count} reading(s) removed", { count: res.readingsDeleted }),
        );
      }
      toast.success(parts.join(" · "));
      setBulkConfirm(false);
      setSelectedIds([]);
      setSelectionResetKey((k) => k + 1);
      setDeleteReadings(false);
    } catch (e) {
      toast.error(friendlyError(e, t("Delete failed")));
    } finally {
      setDeleting(false);
    }
  };

  const columns: Column<Upload>[] = [
    {
      key: "cabinet",
      header: t("Cabinet"),
      value: (u) => u.cabinetCode ?? "",
      render: (u) => {
        return u.cabinetCode ? (
          <Link
            to={`/app/cabinets/${u.cabinetId}`}
            className="inline-flex items-center gap-1.5 text-primary hover:underline"
          >
            <Radio className="size-3.5" /> {u.cabinetCode} · {u.cabinetName}
          </Link>
        ) : (
          "—"
        );
      },
    },
    {
      key: "period",
      header: t("Tagged period"),
      value: (u) => `${u.year}-${String(u.month).padStart(2, "0")}`,
      render: (u) => `${MONTH_NAMES[u.month - 1]} ${u.year}`,
    },
    {
      key: "readings",
      header: t("Readings approved"),
      align: "right",
      value: (u) => u.readingsCreated ?? 0,
      render: (u) =>
        (u.readingsCreated ?? 0) > 0 ? (
          <span className="inline-flex items-center gap-1 font-semibold text-emerald-600 dark:text-emerald-300">
            <Zap className="size-3.5" /> {u.readingsCreated ?? 0}
          </span>
        ) : (
          <span className="text-muted-foreground">—</span>
        ),
    },
    {
      key: "status",
      header: t("AI status"),
      value: (u) => u.status,
      render: (u) => <StatusBadge status={u.status} />,
    },
    {
      key: "error",
      header: t("Note"),
      sortable: false,
      render: (u) => (
        <span className="line-clamp-2 max-w-64 text-xs text-muted-foreground">
          {u.error ?? ""}
        </span>
      ),
    },
    {
      key: "proposals",
      header: t("AI proposals"),
      sortable: false,
      render: (u) => {
        const pending = (u.proposals ?? []).filter(
          (p) => p.status === "pending",
        );
        if (pending.length === 0)
          return <span className="text-muted-foreground">—</span>;
        return (
          <div className="min-w-56 space-y-2">
            {pending.map((proposal) => {
              const key = `${u._id}:${proposal.switchId}`;
              const busy = reviewingKey === key;
              return (
                <div
                  key={proposal.switchId}
                  className="flex items-center justify-between gap-2 text-xs"
                >
                  <span className="min-w-0 truncate">
                    <span className="font-mono font-medium">
                      {proposal.switchCode}
                    </span>
                    {" · "}
                    {proposal.meterValue.toLocaleString()}
                    {proposal.confidence !== undefined && (
                      <span className="text-muted-foreground">
                        {" · "}
                        {Math.round(proposal.confidence * 100)}%
                      </span>
                    )}
                  </span>
                </div>
              );
            })}
          </div>
        );
      },
    },
    {
      key: "createdAt",
      header: t("Uploaded"),
      value: (u) => u.createdAt,
      render: (u) => new Date(u.createdAt).toLocaleString(),
    },
    {
      key: "actions",
      header: t("Actions"),
      sortable: false,
      align: "right",
      render: (u) => {
        const pending = (u.proposals ?? []).filter(
          (p) => p.status === "pending",
        );
        return (
          <div className="flex flex-col items-end gap-1">
            <div className="flex justify-end gap-1">
              {u.imageUrl && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-8 text-primary"
            title={t("View photo")}
            onClick={() =>
              {
                setPhotoOffset({ x: 0, y: 0 });
                setPhotoPreview({
                  url: u.imageUrl!,
                  label: `${u.cabinetCode ?? t("Cabinet")} · ${MONTH_NAMES[u.month - 1]} ${u.year}`,
                });
              }
            }
            aria-label={t("View photo for {code}", {
              code: u.cabinetCode ?? t("cabinet"),
            })}
          >
            <Eye className="size-3.5" />
          </Button>
              )}
              {/* rows mid-processing are owned by the worker — hide delete */}
              {u.status !== "processing" && (
          <Button
            variant="ghost"
            size="icon"
            className="size-8 text-destructive hover:text-destructive"
            onClick={() => {
              setDeleteReadings(false);
              setDeleteTarget(u);
            }}
            title={t("Delete photo")}
            aria-label={t("Delete photo")}
          >
            <Trash2 className="size-3.5" />
          </Button>
              )}
            </div>
            {pending.map((proposal) => {
              const busy = reviewingKey === `${u._id}:${proposal.switchId}`;
              return (
                <div key={proposal.switchId} className="flex items-center justify-end gap-1 text-xs">
                  <span className="font-mono text-muted-foreground">{proposal.switchCode}</span>
                  <span className="flex shrink-0 gap-1">
                    <Button
                      size="icon"
                      variant="ghost"
                      className="size-8 text-emerald-600 hover:text-emerald-700 dark:text-emerald-400"
                      title={t("Approve")}
                      aria-label={t("Approve")}
                      disabled={busy}
                      onClick={() =>
                        void reviewProposal(u, proposal, "approve")
                      }
                    >
                      <Check className="size-3.5" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="size-8 text-destructive hover:text-destructive"
                      title={t("Reject")}
                      aria-label={t("Reject")}
                      disabled={busy}
                      onClick={() => void reviewProposal(u, proposal, "reject")}
                    >
                      <X className="size-3.5" />
                    </Button>
                  </span>
                </div>
              );
            })}
          </div>
        );
      },
    },
  ];

  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight lg:text-[30px] lg:leading-9">
            <Sparkles className="size-6 text-primary" />{" "}
            {t("AI meter readings")}
          </h1>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {t(
              "Photograph a cabinet and tag the month. AI readings remain suggestions until an authorized operator reviews them.",
            )}
          </p>
        </div>
        <div className="flex gap-2">
          {selectedIds.length > 0 && (
            <Button
              variant="destructive"
              onClick={() => setBulkConfirm(true)}
              disabled={deleting}
              data-testid="uploads-delete-selected"
            >
              <Trash2 className="size-4" />{" "}
              {t("Delete selected ({count})", { count: selectedIds.length })}
            </Button>
          )}
          <Button variant="outline" onClick={runNow}>
            <Zap className="size-4" /> {t("Process now")}
          </Button>
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
              <Button>
                <UploadCloud className="size-4" /> {t("Upload meter photo")}
              </Button>
            </DialogTrigger>
            <DialogContent className="sm:max-w-md">
              <DialogHeader>
                <DialogTitle>{t("Upload cabinet photo")}</DialogTitle>
              </DialogHeader>
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <Label>{t("Cabinet (electricity)")}</Label>
                  <SearchCombobox
                    value={cabinetId}
                    onValueChange={(value) =>
                      setCabinetId(
                        cabinetSearchResults?.find(
                          (cabinet) => cabinet._id === value,
                        )?._id ?? "",
                      )
                    }
                    options={cabinetOptions}
                    placeholder={t("Select cabinet…")}
                    searchPlaceholder={t("Search cabinet…")}
                    searchValue={cabinetSearch}
                    onSearchValueChange={setCabinetSearch}
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label>{t("Year")}</Label>
                    <Input
                      type="number"
                      value={year}
                      onChange={(e) => setYear(Number(e.target.value))}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>{t("Month")}</Label>
                    <Select
                      value={String(month)}
                      onValueChange={(v) => setMonth(Number(v))}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {MONTH_NAMES.map((m, i) => (
                          <SelectItem key={m} value={String(i + 1)}>
                            {m}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label>{t("Photo (JPG/PNG, ≤ 15 MB)")}</Label>
                  <Input
                    ref={fileInput}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                  />
                  {file && (
                    <p className="text-xs text-muted-foreground">
                      {file.name} · {(file.size / 1024).toFixed(0)} KB
                    </p>
                  )}
                </div>
              </div>
              <DialogFooter>
                <Button onClick={submit} disabled={busy || !file || !cabinetId}>
                  {busy ? (
                    <>
                      <Loader2 className="mr-2 size-4 animate-spin" />{" "}
                      {t("Uploading…")}
                    </>
                  ) : (
                    <>
                      <UploadCloud className="mr-2 size-4" />{" "}
                      {t("Upload & tag")}
                    </>
                  )}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </div>
      </div>

      {!uploads && (
        <Card>
          <CardContent className="flex items-center justify-center p-10 text-sm text-muted-foreground">
            <Loader2 className="mr-2 size-4 animate-spin" />{" "}
            {t("Loading uploads…")}
          </CardContent>
        </Card>
      )}
      {uploads && (
        <Card className="card-layered">
          <CardContent className="p-4">
            <DataTable
              columns={columns}
              rows={uploads}
              rowKey={(u) => u._id}
              pageSize={10}
              selectable
              onSelectionChange={setSelectedIds}
              selectionResetKey={selectionResetKey}
              searchPlaceholder={t("Search cabinet, status…")}
              filters={[
                {
                  key: "status",
                  label: t("Status"),
                  options: [
                    "pending",
                    "processing",
                    "review",
                    "done",
                    "failed",
                  ].map((s) => ({
                    value: s,
                    label: t(s),
                  })),
                  match: (u, v) => u.status === v,
                },
              ]}
              emptyState={
                <span className="flex flex-col items-center gap-2 py-6 text-sm text-muted-foreground">
                  <UploadCloud className="size-6" />
                  {t("No meter photos yet — upload the first one above")}
                </span>
              }
            />
          </CardContent>
        </Card>
      )}

      <Dialog
        modal={false}
        open={photoPreview !== null}
        onOpenChange={(nextOpen) => !nextOpen && setPhotoPreview(null)}
      >
        <DialogContent
          overlayClassName="pointer-events-none bg-transparent"
          className="w-[min(36rem,90vw)] max-w-none max-h-[calc(100dvh-2rem)] overflow-hidden p-3 shadow-2xl sm:p-5"
          style={{ translate: `calc(-50% + ${photoOffset.x}px) calc(-50% + ${photoOffset.y}px)` }}
        >
          <DialogHeader
            className="cursor-grab touch-none select-none active:cursor-grabbing"
            onPointerDown={beginPhotoDrag}
            onPointerMove={movePhoto}
            onPointerUp={endPhotoDrag}
            onPointerCancel={endPhotoDrag}
          >
            <DialogTitle>{photoPreview?.label ?? t("Meter photo")}</DialogTitle>
            <p className="text-xs text-muted-foreground">{t("Drag this header to move the photo and compare it with the readings table.")}</p>
          </DialogHeader>
          {photoPreview && (
            <div className="flex min-h-0 items-center justify-center overflow-auto rounded-lg bg-muted/40 p-2">
              <img
                src={photoPreview.url}
                alt={photoPreview.label}
                className="max-h-[75dvh] max-w-full object-contain"
              />
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* ── Single delete confirm ─────────────────────────────────────────── */}
      <AlertDialog
        open={!!deleteTarget}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Delete this meter photo?")}</AlertDialogTitle>
            <AlertDialogDescription className="space-y-2">
              {t(
                "The stored photo and its record are permanently removed. It cannot be undone.",
              )}
              {(deleteTarget?.readingsCreated ?? 0) > 0 && (
                <span className="mt-3 flex items-center gap-2 text-sm font-normal text-foreground">
                  <Checkbox
                    id="delete-readings-single"
                    checked={deleteReadings}
                    onCheckedChange={(v) => setDeleteReadings(v === true)}
                  />
                  <label
                    htmlFor="delete-readings-single"
                    className="cursor-pointer"
                  >
                    {t(
                      "Also delete the {count} approved reading(s) from this photo",
                      {
                        count: deleteTarget?.readingsCreated ?? 0,
                      },
                    )}
                  </label>
                </span>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Cancel")}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={doDeleteOne}
              disabled={deleting}
            >
              {deleting ? t("Deleting…") : t("Delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* ── Bulk delete confirm ───────────────────────────────────────────── */}
      <AlertDialog open={bulkConfirm} onOpenChange={setBulkConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t("Delete {count} meter photo(s)?", {
                count: selectedIds.length,
              })}
            </AlertDialogTitle>
            <AlertDialogDescription className="space-y-2">
              {t(
                "The stored photos and their records are permanently removed. It cannot be undone.",
              )}
              {selectedIds.some(
                (id) =>
                  (uploads?.find((u) => u._id === id)?.readingsCreated ?? 0) >
                  0,
              ) && (
                <span className="mt-3 flex items-center gap-2 text-sm font-normal text-foreground">
                  <Checkbox
                    id="delete-readings-bulk"
                    checked={deleteReadings}
                    onCheckedChange={(v) => setDeleteReadings(v === true)}
                  />
                  <label
                    htmlFor="delete-readings-bulk"
                    className="cursor-pointer"
                  >
                    {t("Also delete approved readings from these photos")}
                  </label>
                </span>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Cancel")}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={doDeleteSelected}
              disabled={deleting}
            >
              {deleting ? t("Deleting…") : t("Delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
