import { InternetPlans } from "../network/internet-services";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { FunctionReturnType } from "convex/server";
import { useState } from "react";
import { toast } from "sonner";
import { friendlyError } from "@/lib/auth-error";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { parseMoneyToCents } from "@/lib/format";
import {
  switchTypeLabel,
  switchTypeLabels,
  type SwitchTypeDef,
} from "@/lib/switch-types";
import { THEMES, normalizeTheme } from "@/lib/themes";
import { LIMITS } from "@/lib/limits";
import { DEFAULT_RECEIPT_PAPER_SIZE, normalizeReceiptPaperSize } from "@/lib/receipt-layout";
import { cn } from "@/lib/utils";
import { useAuth } from "@/hooks/use-auth";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  Download,
  Plus,
  Save,
  Sparkles,
  UserCog,
  Wrench,
  X,
  MessageSquareText,
  Palette,
} from "lucide-react";
import { getMobileAndroidDownload } from "@/lib/mobile-download";
import { useLanguage } from "@/lib/i18n";
import { appPageContainerClass } from "@/lib/app-shell-layout";
import { PlatformEventLogging } from "./platform-event-logging";

export type Settings = Extract<
  NonNullable<FunctionReturnType<typeof api.settings.get>>,
  { aiProvider?: "gemini" | "openai" }
>;

type SwitchKind = "mono" | "triphase";

export type ZoneStaffQuery = FunctionReturnType<typeof api.settings.zoneStaff>;

export function SettingsForm({
  settings,
  zoneStaffData,
}: {
  settings: Settings | null | undefined;
  zoneStaffData: ZoneStaffQuery | undefined;
}) {
  const { user: me } = useAuth();
  const { t } = useLanguage();
  const isPlatformAdmin = me?.role === "platform_admin";
  const mobileAppDownload = getMobileAndroidDownload(
    import.meta.env.VITE_APP_ENV ?? (import.meta.env.DEV ? "dev" : ""),
  );

  // Tenant context comes from the platform admin's ACTIVE WORKSPACE
  // (header switcher) — every page re-scopes automatically, no per-page
  // picker needed.
  const update = useMutation(api.settings.update);
  const assignZoneStaff = useMutation(api.settings.assignZoneStaff);
  const unassignZoneStaff = useMutation(api.settings.unassignZoneStaff);

  const [currency, setCurrency] = useState<"USD" | "LBP">(
    settings?.currency ?? "USD",
  );
  const [cablePrice, setCablePrice] = useState(
    ((settings?.defaultCablePrice ?? 500) / 100).toFixed(2),
  );
  const [kwhRate, setKwhRate] = useState(
    ((settings?.kwhRate ?? 0) / 100).toFixed(2),
  );
  const [fixedCostPerSwitch, setFixedCostPerSwitch] = useState(
    ((settings?.switchFixedCost ?? 0) / 100).toFixed(2),
  );
  const [usdLbpRate, setUsdLbpRate] = useState(
    settings?.usdToLbpRate !== undefined ? String(settings.usdToLbpRate) : "",
  );
  const [billDueDays, setBillDueDays] = useState(
    String(settings?.billDueDays ?? 20),
  );
  const [receiptPaperWidthMm, setReceiptPaperWidthMm] = useState(
    String(settings?.receiptPaperWidthMm ?? DEFAULT_RECEIPT_PAPER_SIZE.widthMm),
  );
  const [receiptPaperHeightMm, setReceiptPaperHeightMm] = useState(
    String(settings?.receiptPaperHeightMm ?? DEFAULT_RECEIPT_PAPER_SIZE.heightMm),
  );
  const [businessPhoneNumbers, setBusinessPhoneNumbers] = useState<string[]>(
    settings?.businessPhoneNumbers ?? [],
  );
  const [stationStatus, setStationStatus] = useState<
    "operational" | "maintenance" | "offline"
  >(settings?.stationStatus ?? "operational");
  // Dynamic switch-type catalog draft rows (Settings → Electricity). The
  // admin can add unlimited types: each has a capacity (amperes), a wiring
  // kind (mono/triphase) and an optional fixed cost used for fixed-mode bills.
  const [typeRows, setTypeRows] = useState<
    Array<{ capacity: string; kind: SwitchKind; fixedCost: string }>
  >(
    (settings?.switchTypes ?? []).map((definition) => ({
      capacity: String(definition.capacity),
      kind: definition.kind,
      fixedCost:
        definition.fixedCost !== undefined
          ? (definition.fixedCost / 100).toFixed(2)
          : "",
    })),
  );
  const [aiModel, setAiModel] = useState<string>(
    settings?.aiModel ?? "gemini-flash-latest",
  );
  const [aiProvider, setAiProvider] = useState<"gemini" | "openai">(
    settings?.aiProvider === "openai" ? "openai" : "gemini",
  );
  const [aiPromptExtra, setAiPromptExtra] = useState(
    settings?.aiPromptExtra ?? "",
  );
  const [geminiKey, setGeminiKey] = useState("");
  const [hasGeminiKey, setHasGeminiKey] = useState(
    settings?.hasGeminiKey ?? false,
  );
  const [clearGeminiKey, setClearGeminiKey] = useState(false);
  // OpenAI-compatible provider (OpenAI, Azure, OpenRouter, local gateways).
  // Key is write-only/masked like the Gemini key; the base URL is echoed back.
  const [openaiKey, setOpenaiKey] = useState("");
  const [hasOpenaiKey, setHasOpenaiKey] = useState(
    settings?.hasOpenaiKey ?? false,
  );
  const [clearOpenaiKey, setClearOpenaiKey] = useState(false);
  const [openaiBaseUrl, setOpenaiBaseUrl] = useState(
    settings?.openaiBaseUrl ?? "",
  );
  // Per-tenant WhatsApp Cloud API credentials — write-only, masked like the
  // Gemini key. All three fields are saved together (atomic: any partial
  // set is ignored by the dispatcher, which needs all three).
  const [waPhoneId, setWaPhoneId] = useState("");
  const [waToken, setWaToken] = useState("");
  const [waFrom, setWaFrom] = useState("");
  const [hasWhatsappCredentials, setHasWhatsappCredentials] = useState(
    settings?.hasWhatsappCredentials ?? false,
  );
  const [clearWhatsapp, setClearWhatsapp] = useState(false);
  const [theme, setTheme] = useState<string>(normalizeTheme(settings?.theme));
  const [saving, setSaving] = useState(false);
  const [zones, setZones] = useState<string[]>(settings?.zones ?? []);
  const [newZone, setNewZone] = useState("");
  const [vatEnabled, setVatEnabled] = useState(settings?.vatEnabled ?? false);
  const [vatRate, setVatRate] = useState(String(settings?.vatRatePercent ?? 0));

  /** Persist the zones list immediately (the mutation's zones arg is optional). */
  const saveZones = async (next: string[]): Promise<boolean> => {
    const prev = zones;
    setZones(next);
    try {
      await update({ zones: next });
      return true;
    } catch (e) {
      setZones(prev);
      toast.error(friendlyError(e, t("Could not save zones")));
      return false;
    }
  };

  const addZone = async () => {
    const v = newZone.trim();
    setNewZone("");
    if (!v) return;
    if (zones.some((x) => x.toLowerCase() === v.toLowerCase())) {
      toast.error(t('Zone "{name}" already exists', { name: v }));
      return;
    }
    if (await saveZones([...zones, v])) {
      toast.success(t('Zone "{name}" saved', { name: v }));
    }
  };

  const removeZone = async (z: string) => {
    if (await saveZones(zones.filter((x) => x !== z))) {
      toast.success(t('Zone "{name}" removed', { name: z }));
    }
  };

  const save = async () => {
    setSaving(true);
    try {
      const switchTypes: SwitchTypeDef[] = [];
      for (const row of typeRows) {
        const capacity = Number(row.capacity.trim());
        if (!Number.isInteger(capacity) || capacity <= 0 || capacity > 1000) {
          throw new Error(
            t("Switch type capacity must be a whole number between 1 and 1000"),
          );
        }
        const fixedCost =
          row.fixedCost.trim() === ""
            ? undefined
            : parseMoneyToCents(row.fixedCost);
        if (
          row.fixedCost.trim() !== "" &&
          (fixedCost === undefined ||
            !Number.isInteger(fixedCost) ||
            fixedCost < 0)
        ) {
          throw new Error(t("Switch type fixed cost must be zero or more"));
        }
        const def: SwitchTypeDef = {
          capacity,
          kind: row.kind,
          ...(fixedCost !== undefined ? { fixedCost } : {}),
        };
        if (
          switchTypes.some(
            (d) => d.capacity === capacity && d.kind === row.kind,
          )
        ) {
          throw new Error(
            t("Duplicate switch type: {label}", {
              label: switchTypeLabel(def),
            }),
          );
        }
        switchTypes.push(def);
      }
      await update({
        currency,
        ...(() => {
          const size = normalizeReceiptPaperSize(Number(receiptPaperWidthMm), Number(receiptPaperHeightMm));
          return {
            receiptPaperWidthMm: size.widthMm,
            receiptPaperHeightMm: size.heightMm,
            businessPhoneNumbers,
          };
        })(),
        defaultCablePrice: parseMoneyToCents(cablePrice),
        kwhRate: parseMoneyToCents(kwhRate),
        switchFixedCost: (() => {
          const c = parseMoneyToCents(fixedCostPerSwitch);
          if (!Number.isInteger(c) || c < 0) {
            throw new Error(t("Fixed cost per switch must be zero or more"));
          }
          return c;
        })(),
        usdToLbpRate: (() => {
          const v = usdLbpRate.trim();
          if (v === "") {
            throw new Error(t("USD → LBP rate is required for bill generation"));
          }
          const r = Number(v);
          if (!Number.isFinite(r) || r <= 0) {
            throw new Error(t("USD → LBP rate must be a positive number"));
          }
          return r;
        })(),
        billDueDays: Math.max(
          1,
          Math.min(365, parseInt(billDueDays, 10) || 20),
        ),
        stationStatus,
        vatEnabled,
        vatRatePercent: (() => {
          const r = Number(vatRate);
          if (!Number.isFinite(r) || r < 0 || r > 100) {
            throw new Error(t("TVA rate must be between 0 and 100"));
          }
          return r;
        })(),
        switchTypes,
        aiProvider,
        aiModel,
        aiPromptExtra: aiPromptExtra || undefined,
        theme,
        zones,
        // OpenAI-compatible credentials — same write-only pattern as the
        // Gemini key: only send when a new key was typed or a clear was asked.
        openaiBaseUrl: openaiBaseUrl.trim(),
        // A too-short value (autofill, stray paste) is ignored so the saved
        // key is never overwritten and the save never fails because of it.
        ...((openaiKey.trim().length >= 20 && !clearOpenaiKey) || clearOpenaiKey
          ? { openaiApiKey: clearOpenaiKey ? "" : openaiKey.trim() }
          : {}),
        // Only send the Gemini key when the user typed a new one (or asked to clear
        // it) — the field is write-only and stays masked otherwise.
        ...(geminiKey.trim() !== "" || clearGeminiKey
          ? { geminiApiKey: geminiKey.trim() }
          : {}),
        // Same write-only pattern for the WhatsApp Cloud API credentials.
        ...(clearWhatsapp
          ? {
              whatsappPhoneNumberId: "",
              whatsappAccessToken: "",
              whatsappFromNumber: "",
            }
          : waPhoneId.trim() !== "" &&
              waToken.trim() !== "" &&
              waFrom.trim() !== ""
            ? {
                whatsappPhoneNumberId: waPhoneId.trim(),
                whatsappAccessToken: waToken.trim(),
                whatsappFromNumber: waFrom.trim(),
              }
            : {}),
      });
      if (geminiKey.trim() !== "") {
        setHasGeminiKey(true);
        setGeminiKey("");
      }
      if (clearGeminiKey) {
        setHasGeminiKey(false);
        setClearGeminiKey(false);
      }
      if (openaiKey.trim().length >= 20) {
        setHasOpenaiKey(true);
        setOpenaiKey("");
      } else if (openaiKey.trim() !== "") {
        setOpenaiKey("");
      }
      if (clearOpenaiKey) {
        setHasOpenaiKey(false);
        setClearOpenaiKey(false);
      }
      if (clearWhatsapp) {
        setHasWhatsappCredentials(false);
        setClearWhatsapp(false);
      }
      if (waPhoneId.trim() && waToken.trim() && waFrom.trim()) {
        setHasWhatsappCredentials(true);
        setWaPhoneId("");
        setWaToken("");
        setWaFrom("");
      }
      toast.success(t("Settings saved — applies to the next billing run"));
    } catch (e) {
      toast.error(friendlyError(e, "Save failed"));
    } finally {
      setSaving(false);
    }
  };

  if (settings === undefined) {
    return (
      <div
        className={appPageContainerClass}
        aria-busy="true"
        aria-label={t("Loading settings")}
      >
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {t("Settings")}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {t("Fees, currency and station status for your utility.")}
          </p>
        </div>
        <Card className="card-layered rounded-2xl">
          <CardContent className="space-y-4 p-6">
            <Skeleton className="h-5 w-40" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-2/3" />
          </CardContent>
        </Card>
      </div>
    );
  }

  if (settings === null) {
    if (isPlatformAdmin && !me?.tenantId) {
      return (
        <div className={appPageContainerClass}>
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">
              {t("Settings")}
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {t("Fees, currency and station status for your utility.")}
            </p>
          </div>
          <Card className="card-layered rounded-2xl">
            <CardContent className="p-10 text-center text-sm text-muted-foreground">
              {t(
                "No workspace selected. Use the Workspace switcher in the header (or create a tenant from Users & Tenants) to manage its settings.",
              )}
            </CardContent>
          </Card>
          <PlatformEventLogging />
        </div>
      );
    }
    return (
      <div className={appPageContainerClass}>
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {t("Settings")}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {t("Fees, currency and station status for your utility.")}
          </p>
        </div>
        <Card className="card-layered rounded-2xl">
          <CardContent
            className="p-8 text-center text-sm text-muted-foreground"
            role="alert"
          >
            {t(
              "Settings are unavailable for this workspace. Ask a platform administrator to initialize its settings.",
            )}
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className={appPageContainerClass}>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">
          {t("Settings")}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {t("Fees, currency and station status for your utility.")}
        </p>
      </div>

      {isPlatformAdmin && <PlatformEventLogging />}

      {mobileAppDownload && (
        <Card className="card-layered rounded-2xl">
          <CardHeader>
            <CardTitle className="text-base">{t("Mobile app")}</CardTitle>
            <CardDescription>
              {t(mobileAppDownload.descriptionKey)}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button asChild variant="outline">
              <a
                href={mobileAppDownload.href}
                download={mobileAppDownload.filename}
              >
                <Download className="size-4" /> {t(mobileAppDownload.labelKey)}
              </a>
            </Button>
          </CardContent>
        </Card>
      )}

      <Card className="card-layered rounded-2xl">
        <CardHeader>
          <CardTitle className="text-base">{t("Billing")}</CardTitle>
          <CardDescription>
            {t("Billing currency and exchange rate.")}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>{t("Currency")}</Label>
              <Select
                value={currency}
                onValueChange={(v) => setCurrency(v as "USD" | "LBP")}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="USD">USD ($)</SelectItem>
                  <SelectItem value="LBP">LBP (ل.ل)</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="usd-lbp-rate">
                {t("USD → LBP exchange rate")}
              </Label>
              <Input
                id="usd-lbp-rate"
                maxLength={LIMITS.numeric}
                value={usdLbpRate}
                onChange={(e) => setUsdLbpRate(e.target.value)}
                inputMode="decimal"
                placeholder={t("e.g. 89000")}
                data-testid="usd-lbp-rate"
              />
              <p className="text-xs text-muted-foreground">
                {t(
                  "How many LBP one US dollar buys. Required for new bills; each bill keeps the rate used to generate it.",
                )}
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card className="card-layered rounded-2xl">
        <CardHeader>
          <CardTitle className="text-base">{t("Bill receipt")}</CardTitle>
          <CardDescription>
            {t("Set the landscape paper size used by web and mobile bill statements. The default is 210 × 98 mm.")}
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2 sm:col-span-2">
            <Label>{t("Company phone numbers")}</Label>
            {businessPhoneNumbers.map((phone, index) => (
              <div key={index} className="flex gap-2">
                <Input
                  type="tel"
                  autoComplete="off"
                  value={phone}
                  onChange={(event) => setBusinessPhoneNumbers((current) => current.map((value, i) => i === index ? event.target.value : value))}
                  aria-label={t("Company phone {number}", { number: index + 1 })}
                  placeholder={t("e.g. +961 1 234 567")}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={t("Remove company phone {number}", { number: index + 1 })}
                  onClick={() => setBusinessPhoneNumbers((current) => current.filter((_, i) => i !== index))}
                >
                  <X className="size-4" />
                </Button>
              </div>
            ))}
            {businessPhoneNumbers.length < 5 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setBusinessPhoneNumbers((current) => [...current, ""])}
              >
                <Plus className="size-4" /> {t("Add company phone")}
              </Button>
            )}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="receipt-paper-width">{t("Width (mm)")}</Label>
            <Input id="receipt-paper-width" type="number" min={120} max={300} step={1} value={receiptPaperWidthMm} onChange={(event) => setReceiptPaperWidthMm(event.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="receipt-paper-height">{t("Height (mm)")}</Label>
            <Input id="receipt-paper-height" type="number" min={70} max={210} step={1} value={receiptPaperHeightMm} onChange={(event) => setReceiptPaperHeightMm(event.target.value)} />
          </div>
          <p className="text-xs text-muted-foreground sm:col-span-2">
            {t("Paper must be landscape. Changes apply when any bill is printed, including older bills.")}
          </p>
        </CardContent>
      </Card>

      <InternetPlans />

      <Card className="card-layered rounded-2xl">
        <CardHeader>
          <CardTitle className="text-base">{t("TV cables")}</CardTitle>
          <CardDescription>
            {t("Default monthly fee for TV cables.")}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="space-y-1.5 sm:max-w-xs">
            <Label>{t("Default TV cable fee (USD)")}</Label>
            <Input
              maxLength={LIMITS.numeric}
              value={cablePrice}
              onChange={(e) => setCablePrice(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              {t(
                "Per cable per month; override per cable on the Network page.",
              )}
            </p>
          </div>
        </CardContent>
      </Card>

      <Card className="card-layered rounded-2xl">
        <CardHeader>
          <CardTitle className="text-base">{t("Electricity")}</CardTitle>
          <CardDescription>
            {t(
              "Consumption rate and the fixed cost charged per electricity switch.",
            )}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>{t("Price per kWh (LBP)")}</Label>
              <Input
                maxLength={LIMITS.numeric}
                value={kwhRate}
                onChange={(e) => setKwhRate(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                {t("Can vary each month — update before billing.")}
              </p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="switch-fixed-cost">
                {t("Fixed cost per switch (LBP)")}
              </Label>
              <Input
                id="switch-fixed-cost"
                maxLength={LIMITS.numeric}
                value={fixedCostPerSwitch}
                onChange={(e) => setFixedCostPerSwitch(e.target.value)}
                inputMode="decimal"
                data-testid="switch-fixed-cost"
              />
              <p className="text-xs text-muted-foreground">
                {t(
                  "Added to the bill once for every active switch — on top of the switch's own fee or consumption. 0 disables it.",
                )}
              </p>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>{t("Bill due days")}</Label>
              <Input
                type="number"
                min={1}
                max={365}
                maxLength={3}
                value={billDueDays}
                onChange={(e) => setBillDueDays(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                {t(
                  "Days until an unpaid bill becomes overdue (drives the red Overdue badge).",
                )}
              </p>
            </div>
          </div>

          <div className="space-y-3">
            <div>
              <Label className="mb-1 block">{t("Switch types")}</Label>
              <p className="text-xs text-muted-foreground">
                {t(
                  "The switch types your teams can pick from — add as many as you need. Each type has a capacity (amperes) and a wiring kind; the fixed cost is the monthly price charged for fixed-mode switches of this type.",
                )}
              </p>
            </div>
            {typeRows.length === 0 && (
              <p className="rounded-lg border border-dashed px-3 py-4 text-center text-sm text-muted-foreground">
                {t("No switch types yet — add your first one below.")}
              </p>
            )}
            {typeRows.map((row, i) => {
              const cap = Number(row.capacity);
              const preview =
                Number.isInteger(cap) && cap > 0
                  ? switchTypeLabel({ capacity: cap, kind: row.kind })
                  : "—";
              return (
                <div
                  key={i}
                  className="grid min-w-0 grid-cols-2 items-end gap-2 sm:grid-cols-[5.5rem_minmax(0,1fr)_minmax(0,1fr)_auto]"
                >
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">
                      {i === 0 ? t("Capacity (A)") : ""}
                    </Label>
                    <Input
                      aria-label={t("Capacity (A)")}
                      maxLength={4}
                      inputMode="numeric"
                      value={row.capacity}
                      onChange={(e) =>
                        setTypeRows((rows) =>
                          rows.map((r, j) =>
                            j === i ? { ...r, capacity: e.target.value } : r,
                          ),
                        )
                      }
                      placeholder="10"
                      data-testid={`switch-type-capacity-${i}`}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">
                      {i === 0 ? t("Wiring") : ""}
                    </Label>
                    <Select
                      value={row.kind}
                      onValueChange={(v) =>
                        setTypeRows((rows) =>
                          rows.map((r, j) =>
                            j === i ? { ...r, kind: v as SwitchKind } : r,
                          ),
                        )
                      }
                    >
                      <SelectTrigger
                        aria-label={t("Wiring")}
                        data-testid={`switch-type-kind-${i}`}
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="mono">{t("Mono")}</SelectItem>
                        <SelectItem value="triphase">
                          {t("Triphase")}
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">
                      {i === 0 ? t("Fixed cost (LBP)") : ""}
                    </Label>
                    <Input
                      aria-label={t("Fixed cost (LBP)")}
                      maxLength={LIMITS.numeric}
                      value={row.fixedCost}
                      onChange={(e) =>
                        setTypeRows((rows) =>
                          rows.map((r, j) =>
                            j === i ? { ...r, fixedCost: e.target.value } : r,
                          ),
                        )
                      }
                      placeholder="0.00"
                      data-testid={`switch-type-cost-${i}`}
                    />
                  </div>
                  <div className="col-span-2 flex min-w-0 items-center gap-2 pb-1 sm:col-span-1">
                    <Badge
                      variant="secondary"
                      className="rounded-full font-mono"
                      data-testid={`switch-type-label-${i}`}
                    >
                      {preview}
                    </Badge>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="size-8 text-muted-foreground hover:text-destructive"
                      onClick={() =>
                        setTypeRows((rows) => rows.filter((_, j) => j !== i))
                      }
                      aria-label={t("Remove switch type {label}", {
                        label: preview,
                      })}
                      data-testid={`switch-type-remove-${i}`}
                    >
                      <X className="size-4" />
                    </Button>
                  </div>
                </div>
              );
            })}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                setTypeRows((rows) => [
                  ...rows,
                  { capacity: "", kind: "mono", fixedCost: "" },
                ])
              }
              data-testid="switch-type-add"
            >
              <Plus className="size-4" /> {t("Add switch type")}
            </Button>
            <p className="text-xs text-muted-foreground">
              {typeRows.length > 0
                ? t("Types available on the Network page: {types}", {
                    types:
                      switchTypeLabels(
                        typeRows
                          .filter((r) => Number(r.capacity) > 0)
                          .map((r) => ({
                            capacity: Number(r.capacity),
                            kind: r.kind,
                          })),
                      )?.join(", ") || "—",
                  })
                : t("No switch types yet — add your first one below.")}
            </p>
          </div>

          <div className="border-t pt-4">
            <Label className="mb-2 block">
              {t("Switch type prices (fixed mode)")}
            </Label>
            <p className="mb-3 text-xs text-muted-foreground">
              {t(
                "Fixed-mode switches bill at their type's fixed cost above. The per-kWh rate applies to consumption switches.",
              )}
            </p>
          </div>
        </CardContent>
      </Card>

      <Card className="card-layered rounded-2xl">
        <CardHeader>
          <CardTitle className="text-base">
            {t("TVA / VAT (optional)")}
          </CardTitle>
          <CardDescription>
            {t(
              "Off by default. When enabled, a VAT line is added to every new bill at the given rate. Tenants that don't charge TVA leave it off and no TVA ever appears on their bills.",
            )}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center justify-between gap-4 rounded-xl border bg-muted/30 px-4 py-3">
            <div>
              <Label htmlFor="vat-enabled">{t("Charge TVA on bills")}</Label>
              <p className="text-xs text-muted-foreground">
                {t(
                  "Applies to bills generated after saving — existing bills keep their original amounts.",
                )}
              </p>
            </div>
            <Switch
              id="vat-enabled"
              checked={vatEnabled}
              onCheckedChange={setVatEnabled}
            />
          </div>
          {vatEnabled && (
            <div className="space-y-1.5 sm:max-w-xs">
              <Label>{t("TVA rate (%)")}</Label>
              <Input
                maxLength={LIMITS.numeric}
                value={vatRate}
                onChange={(e) => setVatRate(e.target.value)}
                inputMode="decimal"
                placeholder={t("e.g. 10")}
              />
              <p className="text-xs text-muted-foreground">
                {t(
                  "Whole or decimal percent between 0 and 100, e.g. 10 or 10.5.",
                )}
              </p>
            </div>
          )}
        </CardContent>
      </Card>

      <Card className="card-layered rounded-2xl">
        <CardHeader>
          <CardTitle className="text-base">{t("Station status")}</CardTitle>
          <CardDescription>
            {t("Shown to customers in realtime.")}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Select
            value={stationStatus}
            onValueChange={(v) => setStationStatus(v as typeof stationStatus)}
          >
            <SelectTrigger className="sm:w-56">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="operational">{t("Operational")}</SelectItem>
              <SelectItem value="maintenance">{t("Maintenance")}</SelectItem>
              <SelectItem value="offline">{t("Offline")}</SelectItem>
            </SelectContent>
          </Select>
        </CardContent>
      </Card>

      <Card className="card-layered rounded-2xl">
        <CardHeader>
          <CardTitle className="text-base">{t("Distribution zones")}</CardTitle>
          <CardDescription>
            {t(
              "Predefined zones for cabinets — used by the cabinet form dropdown, the network map filters, and staff assignment.",
            )}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {zones.length === 0 && (
              <p className="text-sm text-muted-foreground">
                {t("No zones defined yet. Add your first zone below.")}
              </p>
            )}
            {zones.map((z) => (
              <Badge
                key={z}
                variant="secondary"
                  className="max-w-full gap-1.5 rounded-full py-1 pl-3 pr-1.5"
                >
                  <span className="min-w-0 whitespace-normal wrap-anywhere">{z}</span>
                <button
                  type="button"
                  aria-label={t("Remove {name}", { name: z })}
                    className="shrink-0 rounded-full p-0.5 hover:bg-accent"
                  onClick={() => void removeZone(z)}
                >
                  <X className="size-3" />
                </button>
              </Badge>
            ))}
          </div>
          <div className="flex max-w-md gap-2">
            <Input
              maxLength={60}
              value={newZone}
              onChange={(e) => setNewZone(e.target.value)}
              placeholder={t("e.g. Zone A — North")}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void addZone();
                }
              }}
            />
            <Button
              type="button"
              variant="secondary"
              onClick={() => void addZone()}
            >
              <Plus className="size-4" /> {t("Add")}
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            {t(
              "Zones are saved automatically. Cabinets keep their zone even if it is later removed from this list.",
            )}
          </p>

          {zones.length > 0 && (
            <div className="space-y-3 border-t pt-4">
              <div>
                <Label className="mb-1 block">{t("Zone staff")}</Label>
                <p className="text-xs text-muted-foreground">
                  {t(
                    "Assign a collector (records payments) and a field operator (maintenance and readings) to each zone. Staff assignments are saved immediately — no need to press Save settings.",
                  )}
                </p>
              </div>
              {zones.map((zone) => (
                <ZoneStaffRow
                  key={zone}
                  zone={zone}
                  savedZones={settings.zones ?? []}
                  assignments={zoneStaffData?.assignments ?? []}
                  staff={zoneStaffData?.staff ?? []}
                  onAssign={async (userId, kind) => {
                    try {
                      await assignZoneStaff({
                        zone,
                        userId: userId as Id<"users">,
                        kind,
                      });
                      toast.success(t("Staff assigned to {zone}", { zone }));
                    } catch (e) {
                      toast.error(friendlyError(e, t("Assign failed")));
                    }
                  }}
                  onUnassign={async (userId) => {
                    try {
                      await unassignZoneStaff({
                        zone,
                        userId: userId as Id<"users">,
                      });
                      toast.success(t("Removed from {zone}", { zone }));
                    } catch (e) {
                      toast.error(friendlyError(e, t("Remove failed")));
                    }
                  }}
                />
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Card className="card-layered rounded-2xl">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Sparkles className="size-4 text-violet-600 dark:text-violet-400" />
            {t("AI agent (meter photo reading + analyst)")}
          </CardTitle>
          <CardDescription>
            {t(
              "Choose the AI provider and model that read your meter photos and power the analyst. Set your own API key below, or the platform key from the Keys panel is used.",
            )}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-1.5">
            <Label>{t("Provider")}</Label>
            <Select
              value={aiProvider}
              onValueChange={(v) =>
                setAiProvider(v === "openai" ? "openai" : "gemini")
              }
            >
              <SelectTrigger
                className="w-full min-w-0 sm:w-80"
                aria-label={t("Provider")}
                data-testid="ai-provider"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="gemini">{t("Google Gemini")}</SelectItem>
                <SelectItem value="openai">
                  {t("OpenAI-compatible (OpenAI, Azure, OpenRouter…)")}
                </SelectItem>
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              {t(
                "Gemini uses a Google API key; OpenAI-compatible uses a key in the sk-… format and optionally a custom base URL.",
              )}
            </p>
          </div>
          {aiProvider === "openai" && (
            <div className="space-y-4 rounded-xl border bg-muted/20 p-3">
              <div className="space-y-1.5">
                <Label htmlFor="openai-key">
                  {t("OpenAI API key (optional)")}
                </Label>
                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    id="openai-key"
                    type="password"
                    autoComplete="new-password"
                    className="sm:w-80 font-mono text-xs"
                    placeholder={
                      hasOpenaiKey
                        ? t("•••••••• (saved) — paste a new key to replace")
                        : "sk-…"
                    }
                    value={openaiKey}
                    onChange={(e) => {
                      setOpenaiKey(e.target.value);
                      if (e.target.value) setClearOpenaiKey(false);
                    }}
                    data-testid="openai-key"
                  />
                  {hasOpenaiKey && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className={
                        clearOpenaiKey
                          ? "border-destructive text-destructive"
                          : ""
                      }
                      onClick={() => {
                        setClearOpenaiKey((v) => !v);
                        setOpenaiKey("");
                      }}
                    >
                      {clearOpenaiKey
                        ? t("Will remove on save — undo?")
                        : t("Remove saved key")}
                    </Button>
                  )}
                </div>
                <p className="text-xs text-muted-foreground">
                  {hasOpenaiKey
                    ? t(
                        "A key is saved for your utility. It is used before the platform key and never shown again.",
                      )
                    : t(
                        "No key saved — the platform OPENAI_API_KEY is used. Get a key at platform.openai.com/api-keys.",
                      )}{" "}
                  {t(
                    "Stored per-tenant, write-only (never returned to the browser).",
                  )}
                </p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="openai-base-url">
                  {t("Base URL (optional)")}
                </Label>
                <Input
                  id="openai-base-url"
                  autoComplete="off"
                  maxLength={200}
                  className="sm:w-80 font-mono text-xs"
                  placeholder="https://api.openai.com/v1"
                  value={openaiBaseUrl}
                  onChange={(e) => setOpenaiBaseUrl(e.target.value)}
                  data-testid="openai-base-url"
                />
                <p className="text-xs text-muted-foreground">
                  {t(
                    "Leave empty for the official OpenAI API. Custom gateways are disabled for security.",
                  )}
                </p>
              </div>
            </div>
          )}
          {aiProvider === "gemini" && (
            <div className="space-y-1.5">
              <Label htmlFor="gemini-key">
                {t("Gemini API key (optional)")}
              </Label>
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  id="gemini-key"
                  type="password"
                  autoComplete="off"
                  className="sm:w-80"
                  placeholder={
                    hasGeminiKey
                      ? t("•••••••• (saved) — paste a new key to replace")
                      : "AIza…"
                  }
                  value={geminiKey}
                  onChange={(e) => {
                    setGeminiKey(e.target.value);
                    if (e.target.value) setClearGeminiKey(false);
                  }}
                />
                {hasGeminiKey && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className={
                      clearGeminiKey
                        ? "border-destructive text-destructive"
                        : ""
                    }
                    onClick={() => {
                      setClearGeminiKey((v) => !v);
                      setGeminiKey("");
                    }}
                  >
                    {clearGeminiKey
                      ? t("Will remove on save — undo?")
                      : t("Remove saved key")}
                  </Button>
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                {hasGeminiKey
                  ? t(
                      "A key is saved for your utility. It is used before the platform key and never shown again.",
                    )
                  : t(
                      "No key saved — the platform GEMINI_API_KEY is used. Get a key at aistudio.google.com/apikey.",
                    )}{" "}
                {t(
                  "Stored per-tenant, write-only (never returned to the browser).",
                )}
              </p>
            </div>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="ai-model">{t("Model")}</Label>
            <Input
              id="ai-model"
              maxLength={80}
              className="sm:w-80 font-mono text-xs"
              value={aiModel}
              onChange={(e) => setAiModel(e.target.value)}
              placeholder="gemini-flash-latest"
              data-testid="ai-model"
            />
            <p className="text-xs text-muted-foreground">
              {aiProvider === "openai"
                ? t(
                    "Any model name available on your endpoint, e.g. gpt-4o-mini (recommended default), gpt-4o or gpt-4.1-mini. Vision-capable models are required for meter photos.",
                  )
                : t(
                    "Any Gemini model name, e.g. gemini-flash-latest (recommended), gemini-flash-lite-latest or gemini-3.8-flash. Flash models are fastest and cheapest; Pro is most accurate for hard-to-read meters.",
                  )}
            </p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ai-extra">
              {t("Custom instructions (optional)")}
            </Label>
            <Textarea
              id="ai-extra"
              rows={3}
              maxLength={1000}
              placeholder={t(
                'e.g. Meters are labelled with stickers like "A1" below each dial. Ignore disconnected wires.',
              )}
              value={aiPromptExtra}
              onChange={(e) => setAiPromptExtra(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              {t(
                "{count}/1000 characters — appended to the vision prompt for your tenant only.",
                { count: aiPromptExtra.length },
              )}
            </p>
          </div>
        </CardContent>
      </Card>

      <Card className="card-layered rounded-2xl">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <MessageSquareText className="size-4 text-emerald-600 dark:text-emerald-400" />
            {t("WhatsApp messages (Meta Cloud API)")}
          </CardTitle>
          <CardDescription>
            {t(
              "Send bill reminders over WhatsApp from your own Meta WhatsApp Business account. Saved credentials apply to every send by your staff; without them the platform keys are used, and without platform keys sends are simulated (logged, no real traffic).",
            )}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="wa-phone-id">{t("Phone number ID")}</Label>
              <Input
                id="wa-phone-id"
                autoComplete="off"
                maxLength={20}
                className="font-mono text-xs"
                placeholder={
                  hasWhatsappCredentials
                    ? t("•••• (saved) — paste a new ID to replace")
                    : "123456789012345"
                }
                value={waPhoneId}
                onChange={(e) => {
                  setWaPhoneId(e.target.value);
                  if (e.target.value) setClearWhatsapp(false);
                }}
                data-testid="wa-phone-id"
              />
              <p className="text-xs text-muted-foreground">
                {t(
                  "The numeric ID from your Meta business (WhatsApp → API Setup).",
                )}
              </p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="wa-token">{t("Access token")}</Label>
              <Input
                id="wa-token"
                type="password"
                autoComplete="off"
                maxLength={LIMITS.password}
                placeholder={
                  hasWhatsappCredentials
                    ? t("•••••••• (saved) — paste a new token to replace")
                    : "EAA… (permanent token)"
                }
                value={waToken}
                onChange={(e) => {
                  setWaToken(e.target.value);
                  if (e.target.value) setClearWhatsapp(false);
                }}
                data-testid="wa-token"
              />
              <p className="text-xs text-muted-foreground">
                {t(
                  "A permanent token from your WhatsApp Business account (starts with EAA).",
                )}
              </p>
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="wa-from">{t("WhatsApp sender number")}</Label>
              <Input
                id="wa-from"
                autoComplete="off"
                maxLength={LIMITS.phone}
                className="font-mono text-xs sm:w-80"
                placeholder={
                  hasWhatsappCredentials
                    ? t("+1 415 523 8886 (saved)")
                    : "+14155238886"
                }
                value={waFrom}
                onChange={(e) => {
                  setWaFrom(e.target.value);
                  if (e.target.value) setClearWhatsapp(false);
                }}
                data-testid="wa-from"
              />
              <p className="text-xs text-muted-foreground">
                {t(
                  "Your WhatsApp business number in international format, e.g. +14155238886.",
                )}
              </p>
            </div>
          </div>
          {hasWhatsappCredentials && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className={
                clearWhatsapp ? "border-destructive text-destructive" : ""
              }
              onClick={() => {
                setClearWhatsapp((v) => !v);
                setWaPhoneId("");
                setWaToken("");
                setWaFrom("");
              }}
              data-testid="wa-clear"
            >
              {clearWhatsapp
                ? t("Will remove on save — undo?")
                : t("Remove saved credentials")}
            </Button>
          )}
          <p className="text-xs text-muted-foreground" data-testid="wa-status">
            {clearWhatsapp
              ? t(
                  "Saved credentials will be removed when you save — sends fall back to the platform keys.",
                )
              : hasWhatsappCredentials
                ? t(
                    "Credentials are saved for your utility. They are used before the platform keys and never shown again.",
                  )
                : t(
                    "No credentials saved — the platform WHATSAPP_* keys are used (sends are simulated if none).",
                  )}{" "}
            {t(
              "Stored per-tenant, write-only (never returned to the browser).",
            )}
          </p>
        </CardContent>
      </Card>

      <Card
        className="card-layered rounded-2xl"
        data-testid="appearance-settings"
      >
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Palette className="size-4 text-primary" />
            {t("Appearance")}
          </CardTitle>
          <CardDescription>
            {t(
              "Pick the color theme for your utility's workspace. Everyone on the team sees the same theme; it applies after you save.",
            )}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="workspace-theme">{t("Theme")}</Label>
            <Select
              value={theme}
              onValueChange={setTheme}
              data-testid="theme-select"
            >
              <SelectTrigger
                id="workspace-theme"
                className="w-full sm:w-80"
                data-testid="theme-trigger"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {THEMES.map((t) => (
                  <SelectItem
                    key={t.id}
                    value={t.id}
                    data-testid={`theme-option-${t.id}`}
                  >
                    <span className="flex items-center gap-2">
                      <span
                        aria-hidden
                        className="inline-block size-3.5 shrink-0 rounded-full border border-black/10"
                        style={{ background: t.swatch[0] }}
                      />
                      {t.label}
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p
              className="text-xs text-muted-foreground"
              data-testid="theme-hint"
            >
              {THEMES.find((t) => t.id === theme)?.description}
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-3">
            {THEMES.map((option) => (
              <button
                key={option.id}
                type="button"
                onClick={() => setTheme(option.id)}
                aria-pressed={theme === option.id}
                data-testid={`theme-swatch-${option.id}`}
                className={cn(
                  "min-w-0 rounded-lg border p-2 text-start text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                  theme === option.id
                    ? "border-primary bg-accent text-accent-foreground"
                    : "border-border hover:bg-muted",
                )}
              >
                <span
                  aria-hidden
                  className="mb-2 grid h-14 grid-cols-[1rem_minmax(0,1fr)] overflow-hidden rounded-md border border-border"
                  style={{
                    backgroundColor: option.swatch[1],
                    color: option.swatch[0],
                  }}
                >
                  <span className="bg-current opacity-25" />
                  <span className="grid content-center gap-1.5 px-2">
                    <span className="h-1 w-1/2 rounded-full bg-current opacity-60" />
                    <span className="flex h-5 items-center gap-1 rounded-sm border border-current px-1.5">
                      <span className="size-1.5 shrink-0 rounded-full bg-current" />
                      <span className="h-0.5 w-full bg-current opacity-50" />
                      <span className="size-1.5 shrink-0 rounded-full bg-current" />
                    </span>
                  </span>
                </span>
                {option.label}
              </button>
            ))}
          </div>
        </CardContent>
      </Card>

      <div className="flex justify-end">
        <Button onClick={save} disabled={saving}>
          <Save className="size-4" />
          {saving ? t("Saving…") : t("Save settings")}
        </Button>
      </div>
    </div>
  );
}

const KIND_META = {
  collector: {
    label: "Collector",
    icon: UserCog,
    hint: "Records payments from clients in this zone",
  },
  field: {
    label: "Field operator",
    icon: Wrench,
    hint: "Maintenance and meter readings in this zone",
  },
} as const;

function useKindMetaLabels() {
  const { t } = useLanguage();
  return {
    collector: {
      ...KIND_META.collector,
      label: t(KIND_META.collector.label),
      hint: t(KIND_META.collector.hint),
    },
    field: {
      ...KIND_META.field,
      label: t(KIND_META.field.label),
      hint: t(KIND_META.field.hint),
    },
  } as const;
}

/** Role filter for the zone-staff picker. */
const STAFF_ROLE_OPTIONS = [
  { value: "tenant_admin", label: "Tenant admin" },
  { value: "office_operator", label: "Office operator" },
  { value: "field_operator", label: "Field operator" },
  { value: "collector", label: "Collector" },
  { value: "platform_admin", label: "Platform admin" },
] as const;

type ZoneAssignment = ZoneStaffQuery["assignments"][number];

function ZoneStaffRow({
  zone,
  savedZones,
  assignments,
  staff,
  onAssign,
  onUnassign,
}: {
  zone: string;
  savedZones: string[];
  assignments: ZoneAssignment[];
  staff: ZoneStaffQuery["staff"];
  onAssign: (userId: string, kind: "collector" | "field") => Promise<void>;
  onUnassign: (userId: string) => Promise<void>;
}) {
  const { t } = useLanguage();
  const KIND_LABELED = useKindMetaLabels();
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickedUserId, setPickedUserId] = useState("");
  const [pickedKind, setPickedKind] = useState<"collector" | "field">(
    "collector",
  );
  const [roleFilter, setRoleFilter] = useState("");
  const [busy, setBusy] = useState(false);

  // Only assignments whose zone is still configured — a removed zone's rows
  // stop rendering here even if the backend rows linger.
  const zoneRows = assignments.filter(
    (a) => a.zone.toLowerCase() === zone.toLowerCase(),
  );
  const alreadyPicked = new Set(zoneRows.map((a) => a.userId));
  // Filter the staff directory by the chosen role (""/"all" = no filter)
  // before excluding anyone already assigned, so the dropdown only lists
  // matching candidates.
  const candidates = staff
    .filter((s) => !roleFilter || roleFilter === "all" || s.role === roleFilter)
    .filter((s) => !alreadyPicked.has(s._id));

  const add = async () => {
    if (!pickedUserId) return;
    setBusy(true);
    await onAssign(pickedUserId, pickedKind);
    setPickedUserId("");
    setPickerOpen(false);
    setBusy(false);
  };

  return (
    <div className="rounded-xl border bg-muted/20 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <Badge
              variant="secondary"
              className="max-w-full rounded-full whitespace-normal wrap-anywhere"
            >
            {zone}
          </Badge>
          <span className="text-xs text-muted-foreground">
            {zoneRows.length === 0
              ? t("No staff assigned")
              : t("{count} assigned", { count: zoneRows.length })}
          </span>
        </div>
        {!pickerOpen && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={
              !savedZones.some((z) => z.toLowerCase() === zone.toLowerCase())
            }
            onClick={() => setPickerOpen(true)}
          >
            <Plus className="size-3.5" /> {t("Add staff")}
          </Button>
        )}
      </div>

      {pickerOpen && (
        <div className="mt-3 space-y-2 rounded-lg border bg-background p-3">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <Select value={pickedUserId} onValueChange={setPickedUserId}>
                <SelectTrigger className="w-full min-w-0">
                <SelectValue placeholder={t("Choose staff member…")} />
              </SelectTrigger>
              <SelectContent>
                {candidates.length === 0 && (
                  <div className="px-3 py-2 text-xs text-muted-foreground">
                    {roleFilter
                      ? t(
                          "No available staff with this role — add one in Users.",
                        )
                      : t("Everyone is already assigned to this zone.")}
                  </div>
                )}
                {candidates.map((s) => (
                  <SelectItem key={s._id} value={s._id}>
                    {s.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select
              value={roleFilter}
              onValueChange={(v) => {
                setRoleFilter(v);
                setPickedUserId("");
              }}
            >
                <SelectTrigger
                  aria-label={t("Filter staff by role")}
                  className="w-full min-w-0"
                >
                <SelectValue placeholder={t("Role: all")} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t("Role: all")}</SelectItem>
                {STAFF_ROLE_OPTIONS.map((r) => (
                  <SelectItem key={r.value} value={r.value}>
                    {t(r.label)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select
              value={pickedKind}
              onValueChange={(v) => setPickedKind(v as "collector" | "field")}
            >
                <SelectTrigger className="w-full min-w-0">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="collector">{t("Collector")}</SelectItem>
                <SelectItem value="field">{t("Field operator")}</SelectItem>
              </SelectContent>
            </Select>
              <div className="flex flex-wrap items-center gap-2 sm:justify-end">
              <Button
                type="button"
                size="sm"
                onClick={add}
                disabled={!pickedUserId || busy}
              >
                {t("Assign")}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setPickerOpen(false);
                  setPickedUserId("");
                }}
              >
                {t("Cancel")}
              </Button>
            </div>
          </div>
        </div>
      )}

      {zoneRows.length > 0 && (
        <ul className="mt-2 divide-y">
          {zoneRows.map((a) => {
            const meta = KIND_LABELED[a.kind];
            const Icon = meta.icon;
            return (
              <li
                key={a._id}
                className="flex items-center justify-between gap-2 py-1.5"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <Icon className="size-3.5 shrink-0 text-muted-foreground" />
                  <span className="truncate text-sm">{a.userName}</span>
                  <span
                    className="shrink-0 text-xs text-muted-foreground"
                    title={meta.hint}
                  >
                    {meta.label}
                  </span>
                </div>
                <button
                  type="button"
                  aria-label={t("Remove {name} from {zone}", {
                    name: a.userName,
                    zone,
                  })}
                  className="rounded-full p-1 hover:bg-accent"
                  onClick={async () => {
                    setBusy(true);
                    await onUnassign(a.userId);
                    setBusy(false);
                  }}
                  disabled={busy}
                >
                  <X className="size-3.5" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
