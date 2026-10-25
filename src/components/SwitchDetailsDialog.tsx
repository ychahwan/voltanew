import { useMutation, usePaginatedQuery, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { useState } from "react";
import { toast } from "sonner";
import { Cable, Gauge, Pencil, ReceiptText, X, Zap } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  CursorNextButton,
  CursorPaginationSummary,
} from "@/components/CursorNextButton";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { MONTH_NAMES, fmtMoney, parseMoneyToCents } from "@/lib/format";
import { friendlyError } from "@/lib/auth-error";
import { LIMITS } from "@/lib/limits";
import { useLanguage } from "@/lib/i18n";

interface SwitchDetailsDialogProps {
  switchId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** When true (admins + office operators), the dialog offers an edit form. */
  canManage?: boolean;
  /** Client picker options for the type select (tenant catalog + legacy labels). */
  typeOptions?: string[];
  currency?: string;
  /** Render an Edit switch button which opens the existing editor from a detail page. */
  pageEditTrigger?: boolean;
}

type SwitchStatus = "active" | "suspended" | "archived";
type BillingMode = "fixed" | "consumption";
type PricingMode = "official" | "fixed" | "percent";

function isSwitchStatus(value: string): value is SwitchStatus {
  return value === "active" || value === "suspended" || value === "archived";
}

function isBillingMode(value: string): value is BillingMode {
  return value === "fixed" || value === "consumption";
}

function isPricingMode(value: string): value is PricingMode {
  return value === "official" || value === "fixed" || value === "percent";
}

/** Pop-up details view for a single switch: identity, billing, readings. */
export function SwitchDetailsDialog({
  switchId,
  open,
  onOpenChange,
  canManage = false,
  typeOptions = [],
  currency = "USD",
  pageEditTrigger = false,
}: SwitchDetailsDialogProps) {
  const { t } = useLanguage();
  const sw = useQuery(
    api.network.getSwitch,
    switchId ? { id: switchId } : "skip",
  );
  const readingPages = usePaginatedQuery(
    api.readings.forSwitchPage,
    switchId ? { switchId } : "skip",
    { initialNumItems: 25 },
  );
  const readings = readingPages.results;
  const updateSwitch = useMutation(api.network.updateSwitch);

  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [pageDialogOpen, setPageDialogOpen] = useState(false);
  const [form, setForm] = useState({
    cableCode: "",
    type: "",
    billingMode: "fixed" as BillingMode,
    status: "active" as SwitchStatus,
    priceMode: "official" as PricingMode,
    price: "",
    percentOf: "",
  });

  if (!switchId) return null;

  const beginEditing = () => {
    if (!sw) return;
    setForm({
      cableCode: sw.cableCode ?? "",
      type: sw.type ?? "",
      billingMode: sw.billingMode ?? "fixed",
      status: sw.status ?? "active",
      priceMode: sw.priceMode ?? "official",
      price: sw.price !== undefined ? (sw.price / 100).toFixed(2) : "",
      percentOf: sw.percentOf !== undefined ? String(sw.percentOf) : "",
    });
    setEditing(true);
  };

  const save = async () => {
    if (!sw) return;
    if (!form.cableCode.trim()) {
      toast.error(t("Cable code is required"));
      return;
    }
    if (!form.type.trim()) {
      toast.error(t("Select a switch type first"));
      return;
    }
    setSaving(true);
    try {
      // Billing amount must be a whole number of cents; percent a whole 1..1000.
      let priceCents: number | undefined;
      if (form.priceMode === "fixed") {
        if (form.price.trim() === "") {
          priceCents = undefined; // clear the per-switch override
        } else {
          priceCents = parseMoneyToCents(form.price);
        }
      }
      const percentOf =
        form.priceMode === "percent" && form.percentOf.trim() !== ""
          ? Number(form.percentOf)
          : undefined;
      if (
        form.priceMode === "percent" &&
        (!percentOf || !Number.isInteger(percentOf))
      ) {
        throw new Error(t("Percent must be a whole number"));
      }
      if (
        form.priceMode === "percent" &&
        percentOf !== undefined &&
        (percentOf < 1 || percentOf > 1000)
      ) {
        throw new Error(t("Percent must be a whole number between 1 and 1000"));
      }
      await updateSwitch({
        id: sw._id,
        cableCode: form.cableCode,
        type: form.type,
        billingMode: form.billingMode,
        status: form.status,
        priceMode: form.priceMode,
        ...(form.priceMode === "fixed" ? { price: priceCents } : {}),
        ...(form.priceMode === "percent" ? { percentOf } : {}),
      });
      toast.success(t("Switch {code} updated", { code: sw.code }));
      setEditing(false);
    } catch (e) {
      toast.error(friendlyError(e, t("Failed to save switch")));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      {pageEditTrigger && (
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            beginEditing();
            setPageDialogOpen(true);
          }}
        >
          <Pencil className="mr-1.5 size-3.5" /> {t("Edit switch")}
        </Button>
      )}
      <Dialog
      open={pageEditTrigger ? pageDialogOpen : open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) setEditing(false);
        if (pageEditTrigger) setPageDialogOpen(nextOpen);
        else onOpenChange(nextOpen);
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Zap className="size-5 text-amber-600 dark:text-amber-300" />
            {t("Switch {code}", { code: sw?.code ?? "…" })}
          </DialogTitle>
          <DialogDescription>
            {editing
              ? t(
                  "Change the billing configuration, wiring or status of this switch.",
                )
              : t("Full details, billing configuration and reading history.")}
          </DialogDescription>
        </DialogHeader>
        {sw === undefined ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            {t("Loading…")}
          </p>
        ) : sw === null ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            {t("Switch not found.")}
          </p>
        ) : editing ? (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>{t("Cable code")}</Label>
                <Input
                  maxLength={LIMITS.code}
                  value={form.cableCode}
                  onChange={(e) =>
                    setForm({ ...form, cableCode: e.target.value })
                  }
                  placeholder={t("e.g. CB-101")}
                />
              </div>
              <div className="space-y-1.5">
                <Label>{t("Status")}</Label>
                <Select
                  value={form.status}
                  onValueChange={(v) => {
                    if (isSwitchStatus(v)) setForm({ ...form, status: v });
                  }}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="active">{t("Active")}</SelectItem>
                    <SelectItem value="suspended">{t("Suspended")}</SelectItem>
                    <SelectItem value="archived">{t("Archived")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>{t("Type")}</Label>
                <Select
                  value={form.type || undefined}
                  onValueChange={(v) => setForm({ ...form, type: v })}
                >
                  <SelectTrigger>
                    <SelectValue placeholder={t("Select type…")} />
                  </SelectTrigger>
                  <SelectContent>
                    {(typeOptions.length > 0 ? typeOptions : [form.type]).map(
                      (ty) => (
                        <SelectItem key={ty} value={ty}>
                          {ty}
                        </SelectItem>
                      ),
                    )}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>{t("Billing")}</Label>
                <Select
                  value={form.billingMode}
                  onValueChange={(v) =>
                    isBillingMode(v) && setForm({ ...form, billingMode: v })
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="fixed">{t("Fixed sum")}</SelectItem>
                    <SelectItem value="consumption">
                      {t("By consumption")}
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>{t("Pricing")}</Label>
                <Select
                  value={form.priceMode}
                  onValueChange={(v) => {
                    if (!isPricingMode(v)) return;
                    setForm({
                      ...form,
                      priceMode: v,
                      price: v === "fixed" ? form.price : "",
                      percentOf: v === "percent" ? form.percentOf : "",
                    });
                  }}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="official">
                      {t("Official price")}
                    </SelectItem>
                    <SelectItem value="fixed">{t("Fixed override")}</SelectItem>
                    <SelectItem value="percent">
                      {t("% of official")}
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
              {form.priceMode === "fixed" && (
                <div className="space-y-1.5">
                  <Label>{t("Fixed price (blank = type default)")}</Label>
                  <Input
                    maxLength={LIMITS.numeric}
                    value={form.price}
                    onChange={(e) =>
                      setForm({ ...form, price: e.target.value })
                    }
                    placeholder={t("e.g. 3.00")}
                    inputMode="decimal"
                  />
                </div>
              )}
              {form.priceMode === "percent" && (
                <div className="space-y-1.5">
                  <Label>{t("Percent of official")}</Label>
                  <Input
                    maxLength={5}
                    value={form.percentOf}
                    onChange={(e) =>
                      setForm({ ...form, percentOf: e.target.value })
                    }
                    placeholder={t("e.g. 50")}
                    inputMode="numeric"
                  />
                </div>
              )}
            </div>
            <div className="flex items-center justify-between pt-2">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setEditing(false)}
                disabled={saving}
              >
                <X className="mr-1.5 size-4" /> {t("Cancel")}
              </Button>
              <Button onClick={save} disabled={saving}>
                {saving ? t("Saving…") : t("Save changes")}
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 text-sm">
              <div>
                <p className="text-xs text-muted-foreground">{t("Code")}</p>
                <p className="font-mono font-medium">{sw.code}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">
                  {t("Cable code")}
                </p>
                <p className="flex items-center gap-1 font-mono font-medium">
                  <Cable className="size-3.5 text-sky-600 dark:text-sky-300" />{" "}
                  {sw.cableCode}
                </p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">{t("Type")}</p>
                <Badge className="border-0 bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                  {sw.type}
                </Badge>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">{t("Billing")}</p>
                <p>
                  {sw.billingMode === "consumption"
                    ? t("Per kWh")
                    : t("Fixed sum")}
                </p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">
                  {t("Price override")}
                </p>
                <p>
                  {sw.priceMode === "fixed" && sw.price !== undefined
                    ? fmtMoney(sw.price, currency)
                    : t(sw.priceMode ?? "official")}
                </p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">{t("Status")}</p>
                <p className="font-medium">{t(sw.status)}</p>
              </div>
            </div>
            {canManage && (
              <div className="flex justify-end gap-2">
                <Button variant="outline" size="sm" onClick={beginEditing}>
                  <Pencil className="mr-1.5 size-3.5" /> {t("Edit switch")}
                </Button>
              </div>
            )}
            <Separator />
            <div>
              <p className="mb-2 flex items-center gap-1.5 text-sm font-medium">
                <Gauge className="size-4 text-primary" /> {t("Reading history")}
              </p>
              {readingPages.status === "LoadingFirstPage" ? (
                <p className="text-sm text-muted-foreground">{t("Loading…")}</p>
              ) : readings.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {t("No readings yet.")}
                </p>
              ) : (
                <div className="max-h-48 space-y-1 overflow-y-auto rounded-md border p-2">
                  {readings.map((r) => (
                    <div
                      key={r._id}
                      className="flex items-center justify-between text-sm"
                    >
                      <span className="flex items-center gap-1.5">
                        <ReceiptText className="size-3.5 text-muted-foreground" />
                        {MONTH_NAMES[r.month - 1]} {r.year}
                      </span>
                      <span className="flex items-center gap-2 text-xs text-muted-foreground">
                        {r.currValue.toLocaleString()}
                        <span className="font-medium text-foreground">
                          {r.kwh} kWh
                        </span>
                        {r.via === "ai" && (
                          <Badge
                            variant="outline"
                            className="h-4 px-1 text-[10px]"
                          >
                            AI
                          </Badge>
                        )}
                      </span>
                    </div>
                  ))}
                </div>
              )}
              {(readingPages.status === "CanLoadMore" ||
                readingPages.status === "LoadingMore") && (
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                  <CursorPaginationSummary
                    recordCount={readings.length}
                    pageSize={25}
                    hasMore
                    label={t("Readings")}
                  />
                  <CursorNextButton
                    size="sm"
                    loading={readingPages.status === "LoadingMore"}
                    onClick={() => readingPages.loadMore(25)}
                  />
                </div>
              )}
              {readingPages.status === "Exhausted" && readings.length > 0 && (
                <div className="mt-2 flex justify-center">
                  <CursorPaginationSummary
                    recordCount={readings.length}
                    pageSize={25}
                    hasMore={false}
                    label={t("Readings")}
                  />
                </div>
              )}
            </div>
          </div>
        )}
      </DialogContent>
      </Dialog>
    </>
  );
}
