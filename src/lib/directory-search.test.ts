import { describe, expect, it } from "vitest";
import { isExactClientIdentifierSearch } from "./directory-search";

describe("isExactClientIdentifierSearch", () => {
  it("recognizes complete client codes and phone numbers", () => {
    expect(isExactClientIdentifierSearch("CL-000101")).toBe(true);
    expect(isExactClientIdentifierSearch("+961 3 123 4567")).toBe(true);
  });

  it("leaves names and short numeric values to loaded-row search", () => {
    expect(isExactClientIdentifierSearch("Dora")).toBe(false);
    expect(isExactClientIdentifierSearch("123")).toBe(false);
  });
});
