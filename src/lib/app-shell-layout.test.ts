import { describe, expect, it } from "vitest";
import { desktopSidebarWidthClass } from "./app-shell-layout";

describe("desktop sidebar width", () => {
  it("keeps the expanded menu compact and the collapsed menu icon-sized", () => {
    expect(desktopSidebarWidthClass(false)).toBe("w-60");
    expect(desktopSidebarWidthClass(true)).toBe("w-16");
  });
});
