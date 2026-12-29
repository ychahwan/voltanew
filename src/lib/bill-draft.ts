import { prorateMonthlyFee } from "./service-proration";
/**
 * Bill draft-line composition — the single source of truth used by both
 * billing paths (tenant-wide generation and the per-client chunked
 * regeneration subset). Pure functions only: no Convex imports, fully unit
 * tested (bill-draft.test.ts).
 *
 * Callers pass the client's ACTIVE cables/switches and the period's readings
 * for that client; waivers are filtered here via billableServices.
 */
import { type DraftLine } from "./bill-math";
import { billableServices } from "./waivers";
import { resolveServicePrice, type PriceOverride } from "./pricing";
import { resolveSwitchFixedCost, type SwitchTypeDef } from "./switch-types";

/** Structural subset of a tvCables doc (keeps the builder testable). */
export interface CableLike {
  activationDate?: string;
  code: string;
  price?: number;
  priceMode?: "official" | "fixed" | "percent";
  percentOf?: number;
  waived?: boolean | null;
}

/** Structural subset of a switches doc. */
export interface SwitchLike {
  activationDate?: string;
  _id: string;
  code: string;
  type: string;
  billingMode: "fixed" | "consumption";
  price?: number;
  priceMode?: "official" | "fixed" | "percent";
  percentOf?: number;
  waived?: boolean | null;
}

/** Structural subset of a readings doc. */
export interface ReadingLike {
  switchId: string;
  kwh: number;
}

/** Structural subset of the settings doc used for pricing. */
export interface BillPricingSettings {
  defaultCablePrice: number;
  kwhRate?: number | null;
  /** Tenant-wide infrastructure fee per active switch (0/absent = off). */
  switchFixedCost?: number | null;
  /** Dynamic switch-type catalog; fixed mode reads fixedCost from here. */
  switchTypes?: SwitchTypeDef[] | null;
}

export interface ClientServices {
  cables: CableLike[];
  switches: SwitchLike[];
  readings: ReadingLike[];
  internet?: Array<{
    code: string;
    activationDate: string;
    name: string;
    allowanceGb: number;
    monthlyPrice: number;
    currency?: "USD" | "LBP";
    waived?: boolean;
  }>;
}

/**
 * Compose the bill lines for one client. Consumption usage requires a reading;
 * configured monthly fixed charges do not. Returns no lines when nothing is
 * billable — callers turn that into "no bill" rather than a $0.00 bill.
 */
export function buildBillDraftLines(
  services: ClientServices,
  settings: BillPricingSettings,
  period?: { year: number; month: number },
): DraftLine[] {
  const catalog = settings.switchTypes ?? [];
  const switchFixedCost = settings.switchFixedCost ?? 0;
  const draftLines: DraftLine[] = [];
  function fixedLine(line: DraftLine, activationDate?: string) {
    if (!period && activationDate)
      throw new Error("Billing period required for proration");
    const prorated = period
      ? prorateMonthlyFee(
          line.unitPrice,
          activationDate,
          period.year,
          period.month,
        )
      : { amount: line.unitPrice, note: "" };
    if (
      period &&
      activationDate &&
      activationDate.slice(0, 7) >
        `${period.year}-${String(period.month).padStart(2, "0")}`
    )
      return;
    draftLines.push({
      ...line,
      unitPrice: prorated.amount,
      label: line.label + prorated.note,
    });
  }

  // Waived cables/switches are skipped individually — a bill only charges
  // non-waived services.
  for (const cable of billableServices(services.cables as Array<CableLike>)) {
    const override: PriceOverride | undefined =
      cable.priceMode === "fixed"
        ? { mode: "fixed", value: cable.price ?? 0 }
        : cable.priceMode === "percent"
          ? { mode: "percent", value: cable.percentOf ?? 100 }
          : undefined;
    const official =
      cable.priceMode === "fixed" ? null : settings.defaultCablePrice;
    const unitPrice =
      resolveServicePrice(override, official) ?? settings.defaultCablePrice;
    const pctNote =
      cable.priceMode === "percent" && cable.percentOf
        ? ` (${cable.percentOf}% fee)`
        : "";
    fixedLine(
      {
        key: `tv:${cable.code}`,
        label: `TV cable ${cable.code}${pctNote}`,
        unitPrice,
        quantity: 1,
        currency: "USD",
      },
      cable.activationDate,
    );
  }

  for (const sw of billableServices(services.switches as Array<SwitchLike>)) {
    const reading = services.readings.find((r) => r.switchId === sw._id);
    // Resolve the type's monthly fixed charge from this tenant's catalog. A
    // type missing from the catalog yields null → 0 (no legacy fallback).
    const officialFixed = resolveSwitchFixedCost(sw.type, catalog) ?? 0;

    // Consumption switches also carry the type's monthly fixed charge, even
    // when the period has no meter reading. Fixed-mode switches use this same
    // catalog price as their sole electricity charge below.
    if (sw.billingMode === "consumption" && officialFixed > 0) {
      fixedLine(
        {
          key: `sw:${sw.code}:type-fixed-cost`,
          label: `Switch ${sw.code} fixed cost (${sw.type})`,
          unitPrice: officialFixed,
          quantity: 1,
          currency: "LBP",
        },
        sw.activationDate,
      );
    }

    // Tenant-wide fixed cost per switch (set in Settings → Electricity):
    // an infrastructure fee charged once per active switch, on top of the
    // switch's own fixed price or consumption bill. Zero/absent = disabled.
    if (switchFixedCost > 0) {
      fixedLine(
        {
          key: `sw:${sw.code}:fixed-cost`,
          label: `Switch ${sw.code} fixed cost`,
          unitPrice: switchFixedCost,
          quantity: 1,
          currency: "LBP",
        },
        sw.activationDate,
      );
    }
    const override: PriceOverride | undefined =
      sw.priceMode === "fixed"
        ? { mode: "fixed", value: sw.price ?? 0 }
        : sw.priceMode === "percent"
          ? { mode: "percent", value: sw.percentOf ?? 100 }
          : undefined;

    if (sw.billingMode === "consumption") {
      if (reading) {
        // kWh rate override: percent mode scales the official kWh rate.
        const rateOverride: PriceOverride | undefined =
          sw.priceMode === "percent"
            ? { mode: "percent", value: sw.percentOf ?? 100 }
            : sw.priceMode === "fixed" && sw.price !== undefined
              ? { mode: "fixed", value: sw.price }
              : undefined;
        const rate =
          resolveServicePrice(rateOverride, settings.kwhRate ?? 0) ??
          settings.kwhRate ??
          0;
        const pctNote =
          sw.priceMode === "percent" && sw.percentOf
            ? ` (${sw.percentOf}% fee)`
            : "";
        draftLines.push({
          key: `sw:${sw.code}:kwh`,
          label: `Electricity ${sw.code} (${reading.kwh} kWh)${pctNote}`,
          unitPrice: rate,
          quantity: reading.kwh,
          currency: "LBP",
        });
      }
    } else {
      const fixedPrice =
        resolveServicePrice(
          override,
          sw.priceMode === "fixed" ? null : officialFixed,
        ) ?? officialFixed;
      const pctNote =
        sw.priceMode === "percent" && sw.percentOf
          ? ` (${sw.percentOf}% fee)`
          : "";
      fixedLine(
        {
          key: `sw:${sw.code}:fixed`,
          label: `Electricity ${sw.code} (${sw.type})${pctNote}`,
          unitPrice: fixedPrice,
          quantity: 1,
          currency: "LBP",
        },
        sw.activationDate,
      );
    }
  }

  for (const cable of billableServices(services.internet ?? [])) {
    fixedLine(
      {
        key: `internet:${cable.code}`,
        label: `Internet ${cable.code} — ${cable.name} (${cable.allowanceGb} GB)`,
        unitPrice: cable.monthlyPrice,
        quantity: 1,
        currency: cable.currency ?? "USD",
      },
      cable.activationDate,
    );
  }
  return draftLines;
}
