import { normalizeSwitchTypes, type SwitchTypeDef } from "./switch-types";

export interface SettingsFinancialInput {
  defaultCablePrice?: number;
  kwhRate?: number;
  switchFixedCost?: number;
  billDueDays?: number;
  vatRatePercent?: number;
  switchTypes?: readonly SwitchTypeDef[];
}

export interface ValidatedSettingsFinancialInput extends SettingsFinancialInput {
  switchTypes?: SwitchTypeDef[];
}

function requireNonNegativeSafeInteger(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error(`${label} must be a non-negative safe integer`);
  }
}

/** Validate billing-affecting settings before either insert or patch. */
export function validateSettingsFinancialInput(
  input: SettingsFinancialInput,
): ValidatedSettingsFinancialInput {
  if (input.defaultCablePrice !== undefined) {
    requireNonNegativeSafeInteger(input.defaultCablePrice, "Default cable price in cents");
  }
  if (input.kwhRate !== undefined) {
    requireNonNegativeSafeInteger(input.kwhRate, "Price per kWh in cents");
  }
  if (input.switchFixedCost !== undefined) {
    requireNonNegativeSafeInteger(input.switchFixedCost, "Fixed cost per switch in cents");
  }
  if (input.billDueDays !== undefined) {
    requireNonNegativeSafeInteger(input.billDueDays, "Bill due days");
  }
  if (
    input.vatRatePercent !== undefined &&
    (!Number.isFinite(input.vatRatePercent) ||
      input.vatRatePercent < 0 ||
      input.vatRatePercent > 100)
  ) {
    throw new Error("TVA rate must be between 0 and 100");
  }

  if (input.switchTypes === undefined) return {};
  const normalized = normalizeSwitchTypes(input.switchTypes);
  if (normalized.length !== input.switchTypes.length) {
    throw new Error(
      "Invalid switch type: capacity must be a whole number 1–1000, wiring mono/triphase, fixed cost ≥ 0, no duplicates",
    );
  }
  return { switchTypes: normalized };
}
