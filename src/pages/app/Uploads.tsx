import { useQuery, useMutation, useAction } from "convex/react";
import { api } from "@/convex/_generated/api";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Link } from "react-router";
import {
  Camera,
  Loader2,
  Radio,
  Sparkles,
  UploadCloud,
  Zap,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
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
import { usePeriod } from "@/hooks/use-period";
import { useLanguage } from "@/lib/i18n";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Upload = any;

function StatusBadge({ status }: { status: string }) {
  const { t } = useLanguage();
  const style: Record<string, string> = {
    pending: "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300",
    processing: "bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300",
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
  const { t } = useLanguage();
  const period = usePeriod();
  const uploads = useQuery(api.aiReading.listUploads, {}) as Upload[] | undefined;
  const cabinets = useQuery(api.cabinets.list, {}) as
    | { _id: string; name: string; code: string; kind: string }[]
    | undefined;
  const generateUploadUrl = useMutation(api.aiReading.generateUploadUrl);
  const createUpload = useMutation(api.aiReading.createUpload);
  const processNow = useAction(api.aiReading.processNow);

  const fileInput = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [cabinetId, setCabinetId] = useState("");
  const [year, setYear] = useState(period.year);
  const [month, setMonth] = useState(period.month);
  const [busy, setBusy] = useState(false);

  const elecCabinets = (cabinets ?? []).filter((c) => c.kind === "electricity");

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
    try {
      const url = await generateUploadUrl({});
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": file.type },
        body: file,
      });
      if (!res.ok) throw new Error(t("Image upload failed"));
      const { storageId } = (await res.json()) as { storageId: string };
      await createUpload({
        storageId: storageId as any,
        mimeType: file.type,
        cabinetId: cabinetId as any,
        year,
        month,
      });
      toast.success(
        t("Photo uploaded — the AI will extract readings within a minute"),
      );
      setOpen(false);
      setFile(null);
      if (fileInput.current) fileInput.current.value = "";
    } catch (e) {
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

  const columns: Column<Upload>[] = [
    {
      key: "cabinet",
      header: t("Cabinet"),
      value: (u) => cabinets?.find((c) => c._id === u.cabinetId)?.code ?? "",
      render: (u) => {
        const cab = cabinets?.find((c) => c._id === u.cabinetId);
        return cab ? (
          <Link
            to={`/app/cabinets/${cab._id}`}
            className="inline-flex items-center gap-1.5 text-primary hover:underline"
          >
            <Radio className="size-3.5" /> {cab.code} · {cab.name}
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
      key: "image",
      header: t("Photo"),
      sortable: false,
      render: (u) =>
        u.imageUrl ? (
          <a
            href={u.imageUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-primary hover:underline"
          >
            <Camera className="size-3.5" /> {t("View")}
          </a>
        ) : (
          "—"
        ),
    },
    {
      key: "readings",
      header: t("Readings inserted"),
      align: "right",
      value: (u) => u.readingsCreated ?? 0,
      render: (u) =>
        u.status === "done" ? (
          <span className="inline-flex items-center gap-1 font-semibold text-emerald-600 dark:text-emerald-300">
            <Zap className="size-3.5" /> {u.readingsCreated ?? 0}
          </span>
        ) : (
          <span className="text-muted-foreground">—</span>
        ),
    },
    { key: "status", header: t("AI status"), value: (u) => u.status, render: (u) => <StatusBadge status={u.status} /> },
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
      key: "createdAt",
      header: t("Uploaded"),
      value: (u) => u.createdAt,
      render: (u) => new Date(u.createdAt).toLocaleString(),
    },
  ];

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
            <Sparkles className="size-6 text-primary" /> {t("AI meter readings")}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {t("Photograph a cabinet, tag the month — the AI reads every switch's meter value and inserts the readings automatically (one photo per minute is processed).")}
          </p>
        </div>
        <div className="flex gap-2">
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
                    onValueChange={setCabinetId}
                    options={elecCabinets.map((c) => ({
                      value: c._id,
                      label: `${c.code} — ${c.name}`,
                    }))}
                    placeholder={t("Select cabinet…")}
                    searchPlaceholder={t("Search cabinet…")}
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
                    <Select value={String(month)} onValueChange={(v) => setMonth(Number(v))}>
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
                      <Loader2 className="mr-2 size-4 animate-spin" /> {t("Uploading…")}
                    </>
                  ) : (
                    <>
                      <UploadCloud className="mr-2 size-4" /> {t("Upload & tag")}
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
            <Loader2 className="mr-2 size-4 animate-spin" /> {t("Loading uploads…")}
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
              searchPlaceholder={t("Search cabinet, status…")}
              filters={[
                {
                  key: "status",
                  label: t("Status"),
                  options: ["pending", "processing", "done", "failed"].map((s) => ({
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
    </div>
  );
}
