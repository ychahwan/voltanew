import { describe, expect, it } from "vitest";
import { clampFloatingOffset } from "../floating-panel";

describe("draggable photo panel viewport bounds", () => {
  it("keeps the image panel reachable at each viewport edge", () => {
    expect(
      clampFloatingOffset(
        { x: 900, y: -900 },
        { width: 1440, height: 900 },
        { width: 576, height: 600 },
      ),
    ).toEqual({ x: 416, y: -134 });
  });

  it("does not move a panel that fills the available viewport", () => {
    expect(
      clampFloatingOffset(
        { x: 100, y: 100 },
        { width: 375, height: 700 },
        { width: 343, height: 668 },
      ),
    ).toEqual({ x: 0, y: 0 });
  });
});
