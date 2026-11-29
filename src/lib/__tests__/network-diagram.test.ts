import { describe, expect, it } from "vitest";
import { affectedNodes, diagramLayout, hiddenBranchNodes, traceConnections, traceNodeIds } from "../network-diagram";

describe("network diagram", () => {
  const nodes = [
    { id: "root" }, { id: "left", parent: "root" }, { id: "right", parent: "root" },
    { id: "switch", parent: "left" }, { id: "customer", parent: "switch" },
    { id: "unlinked", parent: "missing" },
  ];

  it("isolates the simulated branch without affecting a sibling", () => {
    expect(affectedNodes(nodes, new Set(["left"]))).toEqual(new Set(["left", "switch", "customer"]));
  });

  it("traces the full source chain and downstream branches without including siblings", () => {
    expect(traceConnections(nodes, "left")).toEqual({ upstream: ["root"], downstream: new Set(["switch", "customer"]) });
    expect(traceConnections(nodes, "customer")).toEqual({ upstream: ["root", "left", "switch"], downstream: new Set() });
  });

  it("keeps the branch root and siblings visible when collapsing a branch", () => {
    expect(hiddenBranchNodes(nodes, new Set(["left"]))).toEqual(new Set(["switch", "customer"]));
    expect(hiddenBranchNodes(nodes, new Set())).toEqual(new Set());
  });

  it("limits the focused view to the top-parent path and the selected branch", () => {
    expect(traceNodeIds("left", traceConnections(nodes, "left"))).toEqual(new Set(["left", "root", "switch", "customer"]));
  });

  it("places direct and indirect descendants below their source", () => {
    const { positions, levelsById } = diagramLayout(nodes);
    expect([levelsById.get("root"), levelsById.get("left"), levelsById.get("switch")]).toEqual([1, 2, 3]);
    expect(positions.get("root")!.y).toBeLessThan(positions.get("left")!.y);
    expect(positions.get("left")!.y).toBeLessThan(positions.get("switch")!.y);
    expect(positions.get("left")!.x).not.toBe(positions.get("right")!.x);
    expect(positions.get("unlinked")!.y).toBe(positions.get("root")!.y);
  });

  it("terminates and displays every node even when recorded links contain a cycle", () => {
    const cycle = [{ id: "a", parent: "b" }, { id: "b", parent: "a" }];
    expect(diagramLayout(cycle).positions.size).toBe(2);
    expect(affectedNodes(cycle, new Set(["a"]))).toEqual(new Set(["a", "b"]));
    expect(traceConnections(cycle, "a")).toEqual({ upstream: ["b"], downstream: new Set() });
    expect(hiddenBranchNodes(cycle, new Set(["a"]))).toEqual(new Set(["b"]));
  });
});
