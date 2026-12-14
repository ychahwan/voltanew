import { useQuery, useMutation, useAction } from "convex/react";
import { useAuthToken } from "@convex-dev/auth/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useId, useRef, useState } from "react";
import { toast } from "sonner";
import { Link } from "react-router";
import { uploadAuthenticatedFile } from "@/lib/storage-upload";
import {
  ChevronDown,
  ImageIcon,
  Loader2,
  MessageSquareText,
  MoreHorizontal,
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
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
import { usePeriod } from "@/hooks/use-period";
import { StatusBadge } from "@/components/StatusBadge";
import { useLanguage } from "@/lib/i18n";
import { UploadProposalTable, UploadPhotoDialog } from "./uploads/upload-review";

import {
  type Upload,
  type UploadProposal,
} from "./uploads/types";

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
  const [photoId, setPhotoId] = useState<Upload["_id"] | null>(null);
  const photoTrigger = useRef<HTMLButtonElement>(null);
  const photoUpload = uploads?.find((upload) => upload._id === photoId);
  const [expanded, setExpanded] = useState<ReadonlySet<Upload["_id"]>>(
    new Set(),
  );
  const detailsPrefix = useId();
  const detailsId = (u: Upload) => `${detailsPrefix}-${u._id}`;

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
    manualValue?: number,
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
        await rejectProposal(
          manualValue === undefined ? args : { ...args, manualValue },
        );
        toast.success(
          manualValue === undefined
            ? t("AI meter proposal rejected")
            : t("AI proposal rejected; manual reading recorded"),
        );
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

  function proposalTable(upload: Upload) {
    return (
      <UploadProposalTable
        proposals={upload.proposals ?? []}
        reviewingKey={reviewingKey}
        uploadId={upload._id}
        onReview={(proposal, action, manualValue) =>
          void reviewProposal(upload, proposal, action, manualValue)
        }
      />
    );
  }

  const columns: Column<Upload>[] = [
    {
      key: "cabinet",
      header: t("Cabinet"),
      value: (u) => u.cabinetCode ?? "",
      render: (u) => {
        return u.cabinetCode ? (
          <Link
            to={`/app/cabinets/${u.cabinetId}`}
            className="block w-fit font-semibold text-primary hover:underline"
          >
            {u.cabinetCode}
            <span
              className="block max-w-48 truncate text-xs font-normal text-muted-foreground"
              title={u.cabinetName ?? undefined}
            >
              {u.cabinetName}
            </span>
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
      render: (u) => (
        <>
          <span className="font-medium">{MONTH_NAMES[u.month - 1]}</span>
          <span className="block text-xs text-muted-foreground">{u.year}</span>
        </>
      ),
    },
    {
      key: "readings",
      header: t("Readings approved"),
      value: (u) => u.readingsCreated ?? 0,
      render: (u) => {
        const total = u.proposals?.length ?? 0;
        const approved = u.readingsCreated ?? 0;
        return total > 0 && approved <= total ? (
          <div className="w-14 tabular-nums">
            <span
              className="font-medium"
              aria-label={t("{approved} of {total} approved", {
                approved,
                total,
              })}
            >
              {approved}
              <span className="text-muted-foreground"> / {total}</span>
            </span>
            <div
              aria-hidden="true"
              className="mt-1 h-1 overflow-hidden rounded-full bg-muted"
            >
              <div
                className="h-full rounded-full bg-primary"
                style={{ width: `${(approved / total) * 100}%` }}
              />
            </div>
          </div>
        ) : (
          <span className="tabular-nums">{approved || "—"}</span>
        );
      },
    },
    {
      key: "status",
      header: t("AI status"),
      value: (u) => u.status,
      render: (u) => (
        <div className="flex items-center gap-1">
          <StatusBadge status={u.status} />
          {u.error && (
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-8 text-muted-foreground"
                  aria-label={t("View upload note")}
                  title={t("View upload note")}
                >
                  <MessageSquareText />
                </Button>
              </PopoverTrigger>
              <PopoverContent className="max-h-60 max-w-[calc(100vw-2rem)] overflow-auto whitespace-pre-wrap break-words text-sm">
                {u.error}
              </PopoverContent>
            </Popover>
          )}
        </div>
      ),
    },
    {
      key: "proposals",
      header: t("AI proposals"),
      sortable: false,
      render: (u) => {
        const proposals = u.proposals ?? [];
        if (proposals.length === 0)
          return <span className="text-muted-foreground">—</span>;
        const pending = proposals.filter((p) => p.status === "pending").length;
        const isExpanded = expanded.has(u._id);
        return (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="gap-1.5 px-2"
            aria-expanded={isExpanded}
            aria-controls={isExpanded ? detailsId(u) : undefined}
            onClick={() =>
              setExpanded((current) => {
                const next = new Set(current);
                if (!next.delete(u._id)) next.add(u._id);
                return next;
              })
            }
          >
            <ChevronDown className={isExpanded ? "rotate-180" : ""} />
            {pending
              ? t("{count} to review", { count: pending })
              : t("{count} proposals", { count: proposals.length })}
          </Button>
        );
      },
    },
    {
      key: "createdAt",
      header: t("Uploaded"),
      value: (u) => u.createdAt,
      render: (u) => {
        const date = new Date(u.createdAt);
        return (
          <time dateTime={date.toISOString()} className="tabular-nums">
            {date.toLocaleDateString()}
            <span className="block text-xs text-muted-foreground">
              {date.toLocaleTimeString(undefined, {
                hour: "numeric",
                minute: "2-digit",
              })}
            </span>
          </time>
        );
      },
    },
    {
      key: "actions",
      header: t("Actions"),
      sortable: false,
      align: "right",
      render: (u) => (
        <div className="flex justify-end gap-1">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-8 text-blue-700 dark:text-blue-300"
            title={t("View original photo")}
            aria-label={t("View original photo")}
            onClick={(event) => {
              photoTrigger.current = event.currentTarget;
              setPhotoId(u._id);
            }}
          >
            <ImageIcon />
          </Button>
          {u.status !== "processing" ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-8"
                  aria-label={t("More actions")}
                  title={t("More actions")}
                >
                  <MoreHorizontal />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem
                  variant="destructive"
                  onSelect={() => {
                    setDeleteReadings(false);
                    setDeleteTarget(u);
                  }}
                >
                  <Trash2 />
                  {t("Delete photo")}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <span aria-hidden="true" className="size-8" />
          )}
        </div>
      ),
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
        <div className="flex shrink-0 flex-wrap items-center gap-2">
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
        <Card className="card-flat">
          <CardContent className="flex items-center justify-center p-10 text-sm text-muted-foreground">
            <Loader2 className="mr-2 size-4 animate-spin" />{" "}
            {t("Loading uploads…")}
          </CardContent>
        </Card>
      )}
      {uploads && (
        <Card className="card-layered">
          <CardContent className="p-4">
            {selectedIds.length > 0 && (
              <div
                className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-xl border border-primary/30 bg-primary/5 px-3 py-2"
                data-testid="selection-bar"
              >
                <span className="text-sm font-semibold">
                  {t("{count} selected", { count: selectedIds.length })}
                </span>
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={() => setBulkConfirm(true)}
                  disabled={deleting}
                  data-testid="uploads-delete-selected"
                >
                  <Trash2 className="size-4" />{" "}
                  {t("Delete selected ({count})", { count: selectedIds.length })}
                </Button>
              </div>
            )}
            <DataTable
              columns={columns}
              rows={uploads}
              rowKey={(u) => u._id}
              renderRowDetails={(u) =>
                expanded.has(u._id) && !!u.proposals?.length ? (
                  <div id={detailsId(u)} className="px-3 py-2 sm:px-5">
                    {proposalTable(u)}
                  </div>
                ) : null
              }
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

      {photoId && (
        <UploadPhotoDialog
          key={photoId}
          url={photoUpload?.imageUrl}
          label={
            photoUpload
              ? `${photoUpload.cabinetCode ?? t("Cabinet")} · ${MONTH_NAMES[photoUpload.month - 1]} ${photoUpload.year}`
              : t("Meter photo")
          }
          filename={`${photoUpload?.cabinetCode ?? "cabinet"}-${photoUpload?.year ?? "photo"}-${photoUpload?.month ?? "original"}`}
          onClose={() => setPhotoId(null)}
          restoreFocus={() => photoTrigger.current?.focus()}
        >
          {photoUpload && proposalTable(photoUpload)}
        </UploadPhotoDialog>
      )}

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
