import { describe, expect, it } from "vitest";
import { runtimeErrorPresentation } from "../runtime-error";

describe("runtime error presentation", () => {
  it("hides exception details from production users", () => {
    expect(runtimeErrorPresentation(new Error("database schema leaked"), false)).toEqual({
      message: "The app hit an unexpected problem. Reload the page and try again.",
      stack: "",
    });
  });

  it("keeps diagnostics available in development", () => {
    const error = new Error("local failure");

    expect(runtimeErrorPresentation(error, true)).toEqual({
      message: "local failure",
      stack: error.stack,
    });
  });
});
