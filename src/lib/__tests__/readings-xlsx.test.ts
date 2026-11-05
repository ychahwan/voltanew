import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { readReadingsWorksheetFile } from "../readings-xlsx";

describe("readReadingsWorksheetFile", () => {
  it("reads the first worksheet and parses the supported import formats", async () => {
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.aoa_to_sheet([
        ["Switch", "Current"],
        ["SW-1", 1234],
        ["SW-2", "1 567"],
      ]),
      "Readings",
    );
    const data = XLSX.write(workbook, { type: "array", bookType: "xlsx" });
    const bytes = new Uint8Array(data);
    const file = {
      arrayBuffer: async () =>
        bytes.buffer.slice(
          bytes.byteOffset,
          bytes.byteOffset + bytes.byteLength,
        ) as ArrayBuffer,
    };

    await expect(readReadingsWorksheetFile(file)).resolves.toEqual({
      rows: [
        { switchCode: "SW-1", currValue: 1234 },
        { switchCode: "SW-2", currValue: 1567 },
      ],
      skipped: 0,
    });
  });
});
