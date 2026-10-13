import type { Id } from "@/convex/_generated/dataModel";

type AssetTarget =
  | { kind: "cable"; id: Id<"tvCables"> }
  | { kind: "switch"; id: Id<"switches"> };

type AssetChange = { status: "active" | "suspended" } | { waived: boolean };

export async function updateClientAsset(
  target: AssetTarget,
  change: AssetChange,
  updateCable: (args: { id: Id<"tvCables"> } & AssetChange) => Promise<unknown>,
  updateSwitch: (args: { id: Id<"switches"> } & AssetChange) => Promise<unknown>,
) {
  if (target.kind === "cable") {
    await updateCable({ id: target.id, ...change });
  } else {
    await updateSwitch({ id: target.id, ...change });
  }
}
