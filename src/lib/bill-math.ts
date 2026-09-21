/**
 * Pure bill computation. (TDD: covered by billing.test.ts → computeBillLines)
 */
import { addMoney, mulMoney, type Money } from "./billing";

export interface DraftLine {
  key: string;
  label: string;
  /** integer cents */
  unitPrice: Money;
  quantity: number;
}

export interface BillLine extends DraftLine {
  /** integer cents */
  amount: Money;
}

export interface ComputeBillInput {
  lines: DraftLine[];
  /** kWh from this month's reading, null when none taken */
  kwh: number | null;
  /** price per kWh in cents, null when not configured */
  kwhRate: Money | null;
  /** fixed monthly electricity fee in cents, used when no consumption-based line applies */
  fixedKwhFee: Money | null;
}

export interface ComputedBill {
  lines: BillLine[];
  kwh: number | null;
  total: Money;
}

export function computeBillLines(input: ComputeBillInput): ComputedBill {
  const lines: BillLine[] = input.lines.map((l) => ({
    ...l,
    amount: mulMoney(l.unitPrice, l.quantity),
  }));

  let total = lines.reduce((acc, l) => addMoney(acc, l.amount), 0);

  let kwh: number | null = null;
  if (input.kwh !== null && input.kwhRate !== null) {
    kwh = input.kwh;
    const amount = mulMoney(input.kwhRate, input.kwh);
    lines.push({
      key: "elec:consumption",
      label: `Electricity consumption (${input.kwh} kWh)`,
      unitPrice: input.kwhRate,
      quantity: input.kwh,
      amount,
    });
    total = addMoney(total, amount);
  } else if (input.fixedKwhFee !== null) {
    lines.push({
      key: "elec:fixed",
      label: "Electricity (fixed fee)",
      unitPrice: input.fixedKwhFee,
      quantity: 1,
      amount: input.fixedKwhFee,
    });
    total = addMoney(total, input.fixedKwhFee);
  }

  return { lines, kwh, total };
}
