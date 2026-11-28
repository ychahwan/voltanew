import { describe, expect, it } from "vitest";
import { buildTopologyLayout, getRelatedCabinetIds, getTopologyFitZoom, getTopologyNodeScale, type TopologyCabinet } from "../network-topology-layout";

const cabinets: TopologyCabinet[] = [
  { id: "a", code: "EL-001", name: "Main", status: "operational", kind: "electricity", zone: "North" },
  { id: "b", parentId: "a", code: "EL-002", name: "Branch", status: "maintenance", kind: "electricity", zone: "North", switchCount: 12 },
  { id: "c", parentId: "b", code: "EL-003", name: "Offline cabinet", status: "offline", kind: "electricity", zone: "South", customerCount: 23 },
  { id: "d", code: "EL-004", name: "Other root", status: "operational", kind: "tv", zone: "South" },
];

describe("network topology layouts", () => {
  it("resolves a selected cabinet's full upstream and downstream relation path", () => {
    expect([...getRelatedCabinetIds(cabinets, "b")].sort()).toEqual(["a", "b", "c"]);
    expect([...getRelatedCabinetIds(cabinets, "d")]).toEqual(["d"]);
    expect(getRelatedCabinetIds(cabinets, null).size).toBe(0);
  });

  it("fits flow layouts along their primary axis so cards stay readable", () => {
    const viewport = { width: 1800, height: 600 };
    const content = { width: 300, height: 2000 };
    expect(getTopologyFitZoom("horizontal", viewport, content)).toBe(1.35);
    expect(getTopologyFitZoom("vertical", viewport, content)).toBeCloseTo(0.276);
    expect(getTopologyFitZoom("radial", viewport, content)).toBe(0.38);
  });

  it("sizes cabinets by their total rated switch amperage", () => {
    expect(getTopologyNodeScale(0, 25)).toBeCloseTo(0.82);
    expect(getTopologyNodeScale(25, 25)).toBeCloseTo(1.18);
    expect(getTopologyNodeScale(12.5, 25)).toBeLessThan(1.18);
    expect(getTopologyNodeScale(null, 25)).toBeCloseTo(0.82);
    expect(getTopologyNodeScale(undefined, 25)).toBeCloseTo(0.82);
  });

  it("leaves readable space between spider nodes when expanded branches are dense", () => {
    const denseNetwork: TopologyCabinet[] = Array.from({ length: 3 }, (_, rootIndex) => {
      const rootId = `root-${rootIndex}`;
      return [
        { id: rootId, code: `ROOT-${rootIndex}`, name: `Root ${rootIndex}`, status: "operational", kind: "electricity" },
        ...Array.from({ length: 15 }, (_, childIndex) => ({
          id: `${rootId}-child-${childIndex}`,
          parentId: rootId,
          code: `CH-${rootIndex}-${childIndex}`,
          name: `Branch ${rootIndex}.${childIndex}`,
          status: "operational",
          kind: "electricity",
        })),
      ];
    }).flat();
    const roots = new Set(denseNetwork.filter((cabinet) => !cabinet.parentId).map((cabinet) => cabinet.id));
    const layout = buildTopologyLayout(denseNetwork, "radial", roots);
    const childCenters = [...layout.positions]
      .filter(([, position]) => position.depth === 1)
      .map(([, position]) => ({ x: position.x + 88, y: position.y + 35 }));
    let closest = Infinity;
    childCenters.forEach((point, index) => childCenters.slice(index + 1).forEach((other) => {
      closest = Math.min(closest, Math.hypot(point.x - other.x, point.y - other.y));
    }));
    expect(closest).toBeGreaterThanOrEqual(190);
  });

  it.each(["vertical", "horizontal", "radial"] as const)("lays out %s nodes with directed parent-child edges", (view) => {
    const layout = buildTopologyLayout(cabinets, view, new Set(["a", "b"]));
    expect(layout.positions.size).toBe(4);
    expect(layout.edges).toEqual([
      { fromId: "a", toId: "b" },
      { fromId: "b", toId: "c" },
    ]);
    for (const point of layout.positions.values()) {
      expect(Number.isFinite(point.x)).toBe(true);
      expect(Number.isFinite(point.y)).toBe(true);
    }
    expect(layout.width).toBeGreaterThan(0);
    expect(layout.height).toBeGreaterThan(0);
  });

  it("keeps upstream context when filters match a downstream cabinet", () => {
    const layout = buildTopologyLayout(cabinets, "vertical", new Set(["a", "b"]), {
      status: "offline",
    });
    expect([...layout.positions.keys()].sort()).toEqual(["a", "b", "c"]);
    expect(layout.matchingCount).toBe(1);
  });

  it("search expands the matching cabinet path without opening details", () => {
    const layout = buildTopologyLayout(cabinets, "horizontal", new Set(), {
      search: "offline cabinet",
    });
    expect([...layout.positions.keys()].sort()).toEqual(["a", "b", "c"]);
    expect(layout.edges).toHaveLength(2);
  });

  it("reveals matching cabinets when a filter narrows the hierarchy", () => {
    const layout = buildTopologyLayout(cabinets, "vertical", new Set(), { zone: "North" });
    expect([...layout.positions.keys()].sort()).toEqual(["a", "b"]);
    expect(layout.matchingCount).toBe(2);
  });
});
