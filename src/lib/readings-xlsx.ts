import {
  buildWorksheetAoa,
  parseWorksheetAoa,
  worksheetFileName,
  worksheetSheetName,
  type WorksheetRow,
} from "./readings-worksheet";

type ReadableSpreadsheet = Pick<Blob, "arrayBuffer">;

/** Parse an uploaded workbook. SheetJS is loaded only when import is requested. */
export async function readReadingsWorksheetFile(file: ReadableSpreadsheet) {
  const XLSX = await import("xlsx");
  const workbook = XLSX.read(await file.arrayBuffer(), { type: "array" });
  const firstSheet = workbook.SheetNames[0];
  if (!firstSheet) return { rows: [], skipped: 0 };

  const sheet = workbook.Sheets[firstSheet];
  const aoa = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    defval: "",
  });
  return parseWorksheetAoa(aoa);
}

/** Download a workbook. SheetJS is loaded only when export is requested. */
export async function downloadReadingsWorksheet(
  rows: WorksheetRow[],
  year: number,
  month: number,
): Promise<void> {
  const XLSX = await import("xlsx");
  const workbook = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet(buildWorksheetAoa(rows));
  sheet["!cols"] = [
    { wch: 12 },
    { wch: 24 },
    { wch: 10 },
    { wch: 16 },
    { wch: 18 },
    { wch: 9 },
    { wch: 12 },
    { wch: 12 },
    { wch: 10 },
  ];
  XLSX.utils.book_append_sheet(workbook, sheet, worksheetSheetName(year, month));
  XLSX.writeFile(workbook, worksheetFileName(year, month));
}
