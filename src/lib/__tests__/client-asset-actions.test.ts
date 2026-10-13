import { describe, expect, it, vi } from "vitest";
import type { Id } from "@/convex/_generated/dataModel";
import { updateClientAsset } from "../client-asset-actions";

describe("client detail asset actions", () => {
  const cableId = "cable-id" as Id<"tvCables">;
  const switchId = "switch-id" as Id<"switches">;

  it("sends an unpriced TV cable's status and waiver changes to the cable mutation", async () => {
    const updateCable = vi.fn().mockResolvedValue(undefined);
    const updateSwitch = vi.fn().mockRejectedValue(new Error("Switch not found"));

    await updateClientAsset({ kind: "cable", id: cableId }, { status: "suspended" }, updateCable, updateSwitch);
    await updateClientAsset({ kind: "cable", id: cableId }, { waived: true }, updateCable, updateSwitch);

    expect(updateCable).toHaveBeenCalledWith({ id: cableId, status: "suspended" });
    expect(updateCable).toHaveBeenCalledWith({ id: cableId, waived: true });
    expect(updateSwitch).not.toHaveBeenCalled();
  });

  it("sends switch changes only to the switch mutation", async () => {
    const updateCable = vi.fn().mockRejectedValue(new Error("Cable not found"));
    const updateSwitch = vi.fn().mockResolvedValue(undefined);

    await updateClientAsset({ kind: "switch", id: switchId }, { status: "active" }, updateCable, updateSwitch);
    await updateClientAsset({ kind: "switch", id: switchId }, { waived: false }, updateCable, updateSwitch);

    expect(updateSwitch).toHaveBeenCalledWith({ id: switchId, status: "active" });
    expect(updateSwitch).toHaveBeenCalledWith({ id: switchId, waived: false });
    expect(updateCable).not.toHaveBeenCalled();
  });
});
