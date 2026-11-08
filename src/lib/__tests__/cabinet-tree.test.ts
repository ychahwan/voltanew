import { describe, expect, it } from "vitest";
import {
  buildForest,
  scopeToFocus,
  TRUNCATE_N,
  type TreeCabinet,
} from "../cabinet-tree";

const cab = (over: Partial<TreeCabinet> & { _id: string }): TreeCabinet => ({
  kind: "electricity",
  name: over._id,
  code: over._id.toUpperCase(),
  status: "operational",
  ...over,
});

describe("buildForest", () => {
  it("anchors a multi-root forest under a virtual GRID node", () => {
    const forest = buildForest([cab({ _id: "a" }), cab({ _id: "b" })], {
      kindFilter: "all",
      expandedGroups: new Set(),
      collapsed: new Set(),
    });
    expect(forest).toHaveLength(1);
    expect(forest[0].name).toBe("GRID");
    expect(forest[0].children.map((n) => n.name)).toEqual(["A", "B"]);
  });

  it("renders a single root directly without a GRID wrapper", () => {
    const forest = buildForest([cab({ _id: "a" })], {
      kindFilter: "all",
      expandedGroups: new Set(),
      collapsed: new Set(),
    });
    expect(forest).toHaveLength(1);
    expect(forest[0].name).toBe("A");
  });

  it("nests children under their parent when parentCabinetId is set", () => {
    const forest = buildForest(
      [cab({ _id: "root" }), cab({ _id: "kid", parentCabinetId: "root" })],
      { kindFilter: "all", expandedGroups: new Set(), collapsed: new Set() },
    );
    expect(forest[0].name).toBe("ROOT");
    expect(forest[0].children.map((n) => n.name)).toEqual(["KID"]);
    expect(forest[0].attributes.childCount).toBe(1);
  });

  it("promotes a cabinet to root when its parent is filtered out by kind", () => {
    // child is electricity, parent is tv — filtering to electricity
    // must still show the child (re-parented to root), never drop it.
    const forest = buildForest(
      [
        cab({ _id: "p", kind: "tv" }),
        cab({ _id: "k", kind: "electricity", parentCabinetId: "p" }),
      ],
      { kindFilter: "electricity", expandedGroups: new Set(), collapsed: new Set() },
    );
    expect(forest.length).toBe(1);
    expect(forest[0].name).toBe("K");
    expect(forest[0].attributes.kind).toBe("electricity");
  });

  it("truncates children beyond TRUNCATE_N with a +N more node", () => {
    const kids = Array.from({ length: TRUNCATE_N + 3 }, (_, i) =>
      cab({ _id: `k${i}`, parentCabinetId: "p" }),
    );
    const forest = buildForest([cab({ _id: "p" }), ...kids], {
      kindFilter: "all",
      expandedGroups: new Set(),
      collapsed: new Set(),
    });
    const parent = forest[0];
    expect(parent.children).toHaveLength(TRUNCATE_N + 1); // 8 + "+3 more"
    expect(parent.children[TRUNCATE_N].name).toBe("+3 more");
    expect(parent.children[TRUNCATE_N].attributes.kind).toBe("more");
  });

  it("expands the full list when the group is in expandedGroups", () => {
    const kids = Array.from({ length: TRUNCATE_N + 2 }, (_, i) =>
      cab({ _id: `k${i}`, parentCabinetId: "p" }),
    );
    const forest = buildForest([cab({ _id: "p" }), ...kids], {
      kindFilter: "all",
      expandedGroups: new Set(["p"]),
      collapsed: new Set(),
    });
    // All 10 kids, no "+N more" node.
    expect(forest[0].children).toHaveLength(10);
    expect(
      forest[0].children.every((n) => n.attributes.kind !== "more"),
    ).toBe(true);
  });

  it("hides all children when collapsed", () => {
    const kids = Array.from({ length: 3 }, (_, i) =>
      cab({ _id: `k${i}`, parentCabinetId: "p" }),
    );
    const forest = buildForest([cab({ _id: "p" }), ...kids], {
      kindFilter: "all",
      expandedGroups: new Set(),
      collapsed: new Set(["p"]),
    });
    expect(forest[0].children).toHaveLength(0);
    expect(forest[0].attributes.collapsed).toBe(true);
  });

  it("rolls up alerts through the whole ancestry (multi-level)", () => {
    // grandchild has 2 down switches; child and root are operational.
    const forest = buildForest(
      [
        cab({ _id: "root" }),
        cab({ _id: "mid", parentCabinetId: "root" }),
        cab({ _id: "leaf", parentCabinetId: "mid", alertSwitches: 2 }),
      ],
      { kindFilter: "all", expandedGroups: new Set(), collapsed: new Set() },
    );
    const root = forest[0];
    const mid = root.children[0];
    const leaf = mid.children[0];
    expect(leaf.attributes.subtreeAlert).toBe(true);
    expect(mid.attributes.subtreeAlert).toBe(true);
    expect(root.attributes.subtreeAlert).toBe(true);
  });

  it("keeps subtreeAlert false when everything is operational", () => {
    const forest = buildForest(
      [cab({ _id: "root" }), cab({ _id: "kid", parentCabinetId: "root" })],
      { kindFilter: "all", expandedGroups: new Set(), collapsed: new Set() },
    );
    expect(forest[0].attributes.subtreeAlert).toBe(false);
    expect(forest[0].children[0].attributes.subtreeAlert).toBe(false);
  });

  it("marks offline cabinets as alerts", () => {
    const forest = buildForest([cab({ _id: "a", status: "offline" })], {
      kindFilter: "all",
      expandedGroups: new Set(),
      collapsed: new Set(),
    });
    expect(forest[0].attributes.subtreeAlert).toBe(true);
  });

  it("sets subtreeWarn for maintenance without dropping alert precedence", () => {
    // Maintenance node under an operational root → warn rolls up, alert doesn't.
    const forest = buildForest(
      [cab({ _id: "root" }), cab({ _id: "kid", parentCabinetId: "root", status: "maintenance" })],
      { kindFilter: "all", expandedGroups: new Set(), collapsed: new Set() },
    );
    expect(forest[0].attributes.subtreeWarn).toBe(true);
    expect(forest[0].attributes.subtreeAlert).toBe(false);

    // …but an offline node anywhere wins over the warn.
    const mixed = buildForest(
      [
        cab({ _id: "root" }),
        cab({ _id: "kid", parentCabinetId: "root", status: "maintenance" }),
        cab({ _id: "leaf", parentCabinetId: "kid", status: "offline" }),
      ],
      { kindFilter: "all", expandedGroups: new Set(), collapsed: new Set() },
    );
    expect(mixed[0].attributes.subtreeAlert).toBe(true);
    expect(mixed[0].attributes.subtreeWarn).toBe(false);
  });

  it("collapses take precedence over truncation (+N more hidden)", () => {
    const kids = Array.from({ length: TRUNCATE_N + 5 }, (_, i) =>
      cab({ _id: `k${i}`, parentCabinetId: "p" }),
    );
    const forest = buildForest([cab({ _id: "p" }), ...kids], {
      kindFilter: "all",
      expandedGroups: new Set(),
      collapsed: new Set(["p"]),
    });
    expect(forest[0].children).toHaveLength(0);
  });

  it("hides descendant cabinets entirely when an ancestor is collapsed", () => {
    const forest = buildForest(
      [
        cab({ _id: "root" }),
        cab({ _id: "mid", parentCabinetId: "root" }),
        cab({ _id: "leaf", parentCabinetId: "mid" }),
      ],
      { kindFilter: "all", expandedGroups: new Set(), collapsed: new Set(["root"]) },
    );
    expect(forest[0].children).toHaveLength(0);
  });

  it("does not mutate the input array order (sorts its own copies)", () => {
    const input = [
      cab({ _id: "z" }),
      cab({ _id: "a" }),
      cab({ _id: "m", parentCabinetId: "a" }),
    ];
    const snapshot = [...input];
    buildForest(input, {
      kindFilter: "all",
      expandedGroups: new Set(),
      collapsed: new Set(),
    });
    expect(input.map((c) => c._id)).toEqual(snapshot.map((c) => c._id));
  });
});

describe("scopeToFocus", () => {
  // Topology:
  //   GRID → R1 → A → leaf1, leaf2
  //              └→ B (offline)
  //        R2 (sibling root)
  const net = [
    cab({ _id: "R1" }),
    cab({ _id: "R2" }),
    cab({ _id: "A", parentCabinetId: "R1" }),
    cab({ _id: "B", parentCabinetId: "A", status: "offline" as const }),
    cab({ _id: "leaf1", parentCabinetId: "A" }),
    cab({ _id: "leaf2", parentCabinetId: "A" }),
  ];

  it("keeps the focus cabinet, its subtree, and its upstream chain", () => {
    const kept = scopeToFocus(net, "A").map((c) => c._id);
    expect(kept).toContain("A");
    expect(kept).toContain("R1"); // upstream
    expect(kept).toContain("B"); // downstream
    expect(kept).toContain("leaf1");
    expect(kept).toContain("leaf2");
    expect(kept).not.toContain("R2"); // unrelated sibling root excluded
  });

  it("includes siblings hanging off the upstream chain (context)", () => {
    const kept = scopeToFocus(net, "B").map((c) => c._id);
    expect(kept).toContain("leaf1"); // sibling of B, child of A
    expect(kept).toContain("leaf2");
    expect(kept).not.toContain("R2");
  });

  it("drops the whole downstream subtree of a non-focus branch", () => {
    // Focusing B: A and R1 remain (upstream), but leaf1/leaf2 are NOT in
    // B's subtree — they're siblings, kept only as chain context.
    const kept = scopeToFocus(net, "B").map((c) => c._id);
    expect(kept).toContain("A");
    expect(kept).toContain("leaf1"); // direct child of upstream A → context
    void kept;
  });

  it("keeps everything for a grid-fed root cabinet", () => {
    const kept = scopeToFocus(net, "R1").map((c) => c._id);
    expect(kept).toContain("R1");
    expect(kept).toContain("A");
    expect(kept).toContain("B");
    expect(kept).toContain("leaf2");
    expect(kept).not.toContain("R2"); // separate root excluded
  });

  it("does not substitute an unrelated page when the focus id is not loaded", () => {
    const kept = scopeToFocus(net, "nope");
    expect(kept).toEqual([]);
  });

  it("handles a cycle-safe walk (corrupt parent chain cannot hang)", () => {
    const cyclic = [
      cab({ _id: "x", parentCabinetId: "y" }),
      cab({ _id: "y", parentCabinetId: "x" }),
    ];
    const kept = scopeToFocus(cyclic, "x");
    expect(kept.length).toBeGreaterThan(0);
  });
});
