import { useEffect, useRef, useState, type ReactNode } from "react";
import type { FunctionReturnType } from "convex/server";
import {
  Check,
  Download,
  ImageOff,
  Maximize,
  Minimize,
  RotateCw,
  Scan,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import type { api } from "@/convex/_generated/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { StatusBadge } from "@/components/StatusBadge";
import { useLanguage } from "@/lib/i18n";
import { cn } from "@/lib/utils";

type Upload = FunctionReturnType<typeof api.aiReading.listUploads>[number];
type Proposal = NonNullable<Upload["proposals"]>[number];

export function UploadProposalTable({
  proposals,
  uploadId,
  reviewingKey,
  onReview,
}: {
  proposals: Proposal[];
  uploadId: Upload["_id"];
  reviewingKey: string | null;
  onReview: (
    proposal: Proposal,
    action: "approve" | "reject",
    manualValue?: number,
  ) => void;
}) {
  const { t } = useLanguage();
  // Rejecting opens an inline editor so the operator can type the correct
  // reading instead of leaving the meter without one.
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [manual, setManual] = useState("");
  const manualNumber = manual.trim() === "" ? null : Number(manual);
  const manualValid =
    manualNumber !== null && Number.isSafeInteger(manualNumber) && manualNumber >= 0;
  if (!proposals.length)
    return (
      <p className="p-3 text-sm text-muted-foreground">
        {t("No AI proposals for this photo.")}
      </p>
    );

  return (
    <div className="overflow-x-auto rounded-md border bg-background">
      <table className="w-full text-sm">
        <caption className="sr-only">{t("AI proposals")}</caption>
        <thead className="bg-muted/50 text-xs text-muted-foreground">
          <tr>
            <th scope="col" className="px-2 py-2 text-start font-medium">
              {t("Meter ID")}
            </th>
            <th scope="col" className="px-2 py-2 text-end font-medium">
              {t("Reading")}
            </th>
            <th scope="col" className="px-2 py-2 text-start font-medium">
              {t("Confidence")}
            </th>
            <th scope="col" className="px-2 py-2 text-end font-medium">
              {t("Review")}
            </th>
          </tr>
        </thead>
        <tbody>
          {proposals.map((proposal) => {
            const confidence =
              proposal.confidence === undefined
                ? null
                : Math.round(proposal.confidence * 100);
            const tone =
              confidence === null
                ? "text-muted-foreground"
                : confidence >= 90
                  ? "text-emerald-700 dark:text-emerald-300"
                  : confidence >= 70
                    ? "text-amber-700 dark:text-amber-300"
                    : "text-destructive";
            const busy = reviewingKey === `${uploadId}:${proposal.switchId}`;
            return (
              <tr key={proposal.switchId} className="border-t">
                <th
                  scope="row"
                  className="break-all px-2 py-1 text-start font-mono text-xs font-medium"
                >
                  {proposal.switchCode}
                </th>
                <td className="px-2 py-1 text-end tabular-nums">
                  {proposal.meterValue.toLocaleString()}
                </td>
                <td className={cn("px-2 py-1 text-xs tabular-nums", tone)}>
                  {confidence === null ? (
                    "—"
                  ) : (
                    <div className="w-12">
                      {confidence}%
                      <div
                        aria-hidden="true"
                        className="mt-1 h-1 overflow-hidden rounded-full bg-muted"
                      >
                        <div
                          className="h-full rounded-full bg-current"
                          style={{ width: `${confidence}%` }}
                        />
                      </div>
                    </div>
                  )}
                </td>
                <td className="px-2 py-1 text-end">
                  {proposal.status === "pending" && rejectingId === proposal.switchId ? (
                    <div className="flex flex-wrap items-center justify-end gap-1" aria-busy={busy}>
                      <Input
                        type="number"
                        inputMode="numeric"
                        min={0}
                        step={1}
                        autoFocus
                        className="h-8 w-28 text-end tabular-nums"
                        placeholder={t("Correct reading")}
                        aria-label={t("Correct reading for {meter}", {
                          meter: proposal.switchCode,
                        })}
                        value={manual}
                        onChange={(e) => setManual(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Escape") setRejectingId(null);
                          if (e.key === "Enter" && manualValid && !busy) {
                            onReview(proposal, "reject", manualNumber);
                            setRejectingId(null);
                          }
                        }}
                        disabled={busy}
                      />
                      <Button
                        type="button"
                        size="sm"
                        className="h-8"
                        disabled={busy || !manualValid}
                        onClick={() => {
                          onReview(proposal, "reject", manualNumber ?? undefined);
                          setRejectingId(null);
                        }}
                      >
                        {t("Save reading")}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-8 text-destructive"
                        disabled={busy}
                        onClick={() => {
                          onReview(proposal, "reject");
                          setRejectingId(null);
                        }}
                      >
                        {t("Reject only")}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-8"
                        onClick={() => setRejectingId(null)}
                      >
                        {t("Cancel")}
                      </Button>
                    </div>
                  ) : proposal.status === "pending" ? (
                    <div className="flex justify-end gap-1" aria-busy={busy}>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="size-8 text-emerald-700 dark:text-emerald-300"
                        disabled={busy}
                        title={t("Approve")}
                        aria-label={t("Approve {meter}", {
                          meter: proposal.switchCode,
                        })}
                        onClick={() => onReview(proposal, "approve")}
                      >
                        <Check />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="size-8 text-destructive"
                        disabled={busy}
                        title={t("Reject")}
                        aria-label={t("Reject {meter}", {
                          meter: proposal.switchCode,
                        })}
                        onClick={() => {
                          setManual("");
                          setRejectingId(proposal.switchId);
                        }}
                      >
                        <X />
                      </Button>
                    </div>
                  ) : (
                    <StatusBadge status={proposal.status} />
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function UploadPhotoDialog({
  url,
  label,
  filename,
  onClose,
  restoreFocus,
  children,
}: {
  url?: string | null;
  label: string;
  filename: string;
  onClose: () => void;
  restoreFocus: () => void;
  children: ReactNode;
}) {
  const { t } = useLanguage();
  const [full, setFull] = useState(false);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        className={cn(
          "flex flex-col gap-3 p-4 sm:p-5 sm:max-w-[76rem]",
          full && "h-dvh max-h-dvh max-w-none rounded-none sm:max-w-none",
        )}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          restoreFocus();
        }}
      >
        <DialogHeader className="shrink-0 pe-8 text-start sm:text-start">
          <DialogTitle>{t("Original photo")}</DialogTitle>
          <DialogDescription>{label}</DialogDescription>
        </DialogHeader>
        <div
          className={cn(
            "grid min-h-0 min-w-0 gap-4",
            full
              ? "flex-1 grid-rows-[minmax(0,1fr)]"
              : "lg:grid-cols-[minmax(0,3fr)_minmax(20rem,2fr)]",
          )}
        >
          <PhotoViewer
            key={url}
            url={url}
            label={label}
            filename={filename}
            full={full}
            toggleFull={() => setFull(!full)}
          />
          <section
            hidden={full}
            className="min-w-0 lg:max-h-[65dvh] lg:overflow-auto"
          >
            <h2 className="mb-2 text-sm font-semibold">{t("AI proposals")}</h2>
            {children ?? (
              <p className="text-sm text-muted-foreground">
                {t("No AI proposals for this photo.")}
              </p>
            )}
          </section>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function PhotoViewer({
  url,
  label,
  filename,
  full,
  toggleFull,
}: {
  url?: string | null;
  label: string;
  filename: string;
  full: boolean;
  toggleFull: () => void;
}) {
  const { t } = useLanguage();
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [failed, setFailed] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [downloadFailed, setDownloadFailed] = useState(false);
  const [natural, setNatural] = useState({ width: 0, height: 0 });
  const [size, setSize] = useState({ width: 0, height: 0 });
  const viewport = useRef<HTMLDivElement>(null);
  const drag = useRef<{
    id: number;
    x: number;
    y: number;
    left: number;
    top: number;
  } | null>(null);
  const unavailable = !url || failed;
  const ready = !unavailable && natural.width > 0;

  useEffect(() => {
    const element = viewport.current;
    if (!element) return;
    const observer = new ResizeObserver(() =>
      setSize({ width: element.clientWidth, height: element.clientHeight }),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const element = viewport.current;
    if (!element) return;
    element.scrollLeft = (element.scrollWidth - element.clientWidth) / 2;
    element.scrollTop = (element.scrollHeight - element.clientHeight) / 2;
  }, [zoom, rotation, size, natural]);

  const sideways = rotation % 180 !== 0;
  const fit = ready
    ? Math.min(
        Math.max(0, size.width - 16) /
          (sideways ? natural.height : natural.width),
        Math.max(0, size.height - 16) /
          (sideways ? natural.width : natural.height),
        1,
      )
    : 0;
  const width = natural.width * fit * zoom;
  const height = natural.height * fit * zoom;

  async function download() {
    if (!url) return;
    setDownloading(true);
    setDownloadFailed(false);
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error("Download failed");
      const blob = await response.blob();
      const href = URL.createObjectURL(blob);
      const link = document.createElement("a");
      const extension = blob.type.split("/")[1]?.split(/[+;]/)[0];
      link.href = href;
      link.download = extension ? `${filename}.${extension}` : filename;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(href), 1000);
    } catch {
      setDownloadFailed(true);
    } finally {
      setDownloading(false);
    }
  }

  const controls = [
    {
      Icon: ZoomOut,
      name: t("Zoom out"),
      action: () => setZoom(Math.max(1, zoom - 0.5)),
      disabled: !ready || zoom === 1,
    },
    {
      Icon: ZoomIn,
      name: t("Zoom in"),
      action: () => setZoom(Math.min(6, zoom + 0.5)),
      disabled: !ready || zoom === 6,
    },
    {
      Icon: Scan,
      name: t("Fit photo"),
      action: () => setZoom(1),
      disabled: !ready,
    },
    {
      Icon: RotateCw,
      name: t("Rotate photo"),
      action: () => setRotation((rotation + 90) % 360),
      disabled: !ready,
    },
    {
      Icon: full ? Minimize : Maximize,
      name: full ? t("Exit full screen") : t("Full screen"),
      action: toggleFull,
      disabled: !ready && !full,
    },
    {
      Icon: Download,
      name: t("Download original photo"),
      action: () => void download(),
      disabled: !ready || downloading,
    },
  ];

  return (
    <div className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-lg border">
      <div
        role="group"
        aria-label={t("Photo controls")}
        className="flex shrink-0 flex-wrap items-center gap-1 border-b bg-background p-1.5"
      >
        {controls.map(({ Icon, name, action, disabled }) => (
          <Button
            type="button"
            key={name}
            variant="ghost"
            size="icon"
            title={name}
            aria-label={name}
            disabled={disabled}
            onClick={action}
          >
            <Icon />
          </Button>
        ))}
        {ready && (
          <output
            aria-label={t("Zoom relative to fit")}
            className="ms-auto px-1 text-xs tabular-nums text-muted-foreground"
          >
            {Math.round(zoom * 100)}%
          </output>
        )}
      </div>
      {downloadFailed && (
        <p role="alert" className="border-b px-3 py-2 text-sm text-destructive">
          {t("Could not download the original photo.")}{" "}
          {url && (
            <a
              className="underline"
              href={url}
              target="_blank"
              rel="noreferrer"
            >
              {t("Open original photo")}
            </a>
          )}
        </p>
      )}
      <div
        ref={viewport}
        dir="ltr"
        role="region"
        aria-label={t("Photo viewport")}
        tabIndex={ready ? 0 : undefined}
        className={cn(
          "relative min-h-0 overflow-auto bg-muted/50 outline-none focus-visible:ring-inset focus-visible:ring-2 focus-visible:ring-ring",
          full ? "flex-1" : "h-[38dvh] min-h-44 lg:h-[59dvh]",
          zoom > 1 && "cursor-grab active:cursor-grabbing",
        )}
        onPointerDown={(event) => {
          if (zoom === 1 || event.button !== 0 || event.pointerType === "touch")
            return;
          const element = event.currentTarget;
          element.setPointerCapture(event.pointerId);
          drag.current = {
            id: event.pointerId,
            x: event.clientX,
            y: event.clientY,
            left: element.scrollLeft,
            top: element.scrollTop,
          };
        }}
        onPointerMove={(event) => {
          const start = drag.current;
          if (start?.id !== event.pointerId) return;
          event.currentTarget.scrollLeft = start.left + start.x - event.clientX;
          event.currentTarget.scrollTop = start.top + start.y - event.clientY;
        }}
        onLostPointerCapture={() => {
          drag.current = null;
        }}
      >
        {unavailable ? (
          <div className="grid h-full place-content-center justify-items-center gap-2 p-4 text-center text-sm text-muted-foreground">
            <ImageOff className="size-6" aria-hidden="true" />
            {t("Original photo is unavailable.")}
          </div>
        ) : (
          <div
            className="relative min-h-full min-w-full"
            style={{
              width: (sideways ? height : width) + 16,
              height: (sideways ? width : height) + 16,
            }}
          >
            <img
              src={url}
              alt={label}
              draggable={false}
              onError={() => setFailed(true)}
              onLoad={(event) =>
                setNatural({
                  width: event.currentTarget.naturalWidth,
                  height: event.currentTarget.naturalHeight,
                })
              }
              className="pointer-events-none absolute top-1/2 left-1/2 max-w-none -translate-1/2 select-none"
              style={{ width, height, rotate: `${rotation}deg` }}
            />
            {!ready && (
              <span
                role="status"
                className="absolute inset-0 grid place-items-center text-sm text-muted-foreground"
              >
                {t("Loading photo…")}
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
