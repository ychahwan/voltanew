import { describe, expect, it } from "vitest";
import { appPageContainerClass } from "./app-shell-layout";

describe("standard app page container", () => {
  it("uses the shared responsive width and vertical rhythm", () => {
    expect(appPageContainerClass).toBe("mx-auto w-full max-w-[1600px] space-y-6");
  });
});
