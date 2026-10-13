import { describe, expect, it } from "vitest";
import { selectVisibleRows } from "../client-table";

describe("client table visible-row selection", () => {
  const rows = [
    { _id: "client-a", name: "A" },
    { _id: "client-b", name: "B" },
    { _id: "client-c", name: "C" },
  ];

  it("limits the reminder audience to rows matching the table's filtered IDs", () => {
    expect(selectVisibleRows(rows, ["client-c", "client-a"])).toEqual([
      rows[0],
      rows[2],
    ]);
  });

  it("keeps the unfiltered rows until DataTable reports its first visible set", () => {
    expect(selectVisibleRows(rows, null)).toEqual(rows);
  });

  it("treats an empty visible set as no recipients", () => {
    expect(selectVisibleRows(rows, [])).toEqual([]);
  });
});
