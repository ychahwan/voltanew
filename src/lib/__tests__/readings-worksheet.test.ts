import { describe, expect, it } from "vitest";
import {
  parseMeterValue,
  validateCell,
  kwhFor,
  worksheetProgress,
  buildWorksheetAoa,
  parseWorksheetAoa,
  worksheetSheetName,
  worksheetFileName,
  worksheetPrintHtml,
  WORKSHEET_COLUMNS,
  type WorksheetRow,
} from "../readings-worksheet";

const row = (over: Partial<WorksheetRow> = {}): WorksheetRow => ({
  switchId: "s1",
  switchCode: "SW-1",
  switchType: "10A",
  status: "active",
  clientId: "c1",
  clientName: "John Doe",
  clientCode: "CL-1",
  zone: "Zone A",
  collectors: ["Ahmad"],
  cabinetId: "cab1",
  prevValue: 1000,
  hasPrior: true,
  currValue: null,
  kwh: null,
  via: null,
  ...over,
});

describe("parseMeterValue", () => {
  it("accepts plain and formatted whole numbers", () => {
    expect(parseMeterValue("12345")).toBe(12345);
    expect(parseMeterValue("1 2345")).toBe(12345);
    expect(parseMeterValue("1,2345")).toBe(12345);
    expect(parseMeterValue("0")).toBe(0);
  });
  it("rejects negatives, decimals, and garbage", () => {
    expect(parseMeterValue("-5")).toBeNull();
    expect(parseMeterValue("12.5")).toBeNull();
    expect(parseMeterValue("abc")).toBeNull();
    expect(parseMeterValue("")).toBeNull();
  });
});

describe("validateCell", () => {
  it("errors when below previous reading", () => {
    expect(validateCell(row({ prevValue: 1000 }), 999)).toEqual({
      level: "error",
      message: "Below previous reading (1,000)",
    });
  });
  it("allows equal or higher values", () => {
    expect(validateCell(row(), 1000)).toBeNull();
    expect(validateCell(row(), 1500)).toBeNull();
  });
  it("warns on implausibly high consumption", () => {
    expect(validateCell(row(), 1000 + 60_000)?.level).toBe("warn");
  });
  it("errors for non-active switches", () => {
    expect(validateCell(row({ status: "suspended" }), 1200)?.level).toBe("error");
  });
  it("first-ever reading (no prior) is always valid", () => {
    expect(validateCell(row({ hasPrior: false, prevValue: 0 }), 42)).toBeNull();
  });
});

describe("kwhFor / progress", () => {
  it("computes kWh from prior", () => {
    expect(kwhFor(row({ prevValue: 1000 }), 1250)).toBe(250);
    expect(kwhFor(row({ hasPrior: false }), 1250)).toBe(0);
  });
  it("progress counts filled rows", () => {
    const rows = [row(), row({ switchId: "s2", currValue: 1100, kwh: 100 })];
    expect(worksheetProgress(rows)).toEqual({ total: 2, done: 1 });
  });
});

describe("buildWorksheetAoa / parseWorksheetAoa round-trip", () => {
  it("exports with the canonical header and empty current for unfilled", () => {
    const aoa = buildWorksheetAoa([
      row({ currValue: 1234, kwh: 234 }),
      row({ switchCode: "SW-2", currValue: null, kwh: null }),
    ]);
    expect(aoa[0]).toEqual([...WORKSHEET_COLUMNS]);
    expect(aoa[1]).toEqual([
      "SW-1", "John Doe", "CL-1", "Zone A", "Ahmad", "10A", 1000, 1234, 234,
    ]);
    expect(aoa[2][7]).toBe(""); // empty current cell
    expect(aoa[2][8]).toBe(""); // empty kWh cell
  });

  it("re-imports the full export format (index 7 = Current)", () => {
    const aoa = buildWorksheetAoa([row()]);
    aoa[1][7] = 1500;
    const { rows, skipped } = parseWorksheetAoa(aoa);
    expect(rows).toEqual([{ switchCode: "SW-1", currValue: 1500 }]);
    expect(skipped).toBe(0);
  });

  it("accepts the 2-column [Switch, Current] shortcut", () => {
    const { rows } = parseWorksheetAoa([
      ["Switch", "Current"],
      ["SW-9", "1 234"],
      ["SW-10", 777],
    ]);
    expect(rows).toEqual([
      { switchCode: "SW-9", currValue: 1234 },
      { switchCode: "SW-10", currValue: 777 },
    ]);
  });

  it("skips blank/invalid rows and counts them", () => {
    const { rows, skipped } = parseWorksheetAoa([
      ["Switch", "Current"],
      ["", 100], // no code
      ["SW-3", "abc"], // bad value
      [], // empty row
      ["SW-4", 12],
    ]);
    expect(rows).toEqual([{ switchCode: "SW-4", currValue: 12 }]);
    expect(skipped).toBe(3);
  });

  it("accepts formatted numbers pasted from Excel", () => {
    const { rows } = parseWorksheetAoa([["SW-5", "12,345"]]);
    expect(rows[0].currValue).toBe(12345);
  });
});

describe("names", () => {
  it("builds period-based sheet/file names", () => {
    expect(worksheetSheetName(2026, 9)).toBe("Readings 2026-09");
    expect(worksheetFileName(2026, 9)).toBe("meter-readings-2026-09.xlsx");
  });
});

describe("worksheetPrintHtml", () => {
  const rows = [row({ currValue: 1234, kwh: 234 })];
  it("blank sheet has fill boxes and no kWh column", () => {
    const html = worksheetPrintHtml(rows, {
      year: 2026,
      month: 9,
      tenantName: "Grid",
      blank: true,
    });
    expect(html).toContain("Current (fill in)");
    expect(html).toContain('class="fill"');
    expect(html).not.toContain(">kWh<");
  });
  it("filled sheet shows values and kWh", () => {
    const html = worksheetPrintHtml(rows, {
      year: 2026,
      month: 9,
      tenantName: "Grid",
    });
    expect(html).toContain("1,234");
    expect(html).toContain("234");
    expect(html).toContain("1 recorded");
  });
  it("escapes user text", () => {
    const html = worksheetPrintHtml(
      [row({ clientName: '<script>x</script>' })],
      { year: 2026, month: 9, tenantName: "Grid" },
    );
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
  });
});
