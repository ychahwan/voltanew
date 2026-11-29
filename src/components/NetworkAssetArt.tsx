type Point = readonly [number, number, number?];
export type NetworkAssetKind = "cabinet" | "switch" | "cable" | "customer";

function Plane({ points, fill }: { points: readonly Point[]; fill: string }) {
  return <polygon fill={fill} points={points.map(([x, y, z = 0]) => `${x - y},${(x + y) * 0.49 - z}`).join(" ")} />;
}

function Block({ x, y, z, w, d, h, paint }: { x: number; y: number; z: number; w: number; d: number; h: number; paint: readonly [string, string, string] }) {
  return <>
    <Plane fill={paint[1]} points={[[x, y+d, z], [x+w, y+d, z], [x+w, y+d, z+h], [x, y+d, z+h]]} />
    <Plane fill={paint[2]} points={[[x+w, y, z], [x+w, y+d, z], [x+w, y+d, z+h], [x+w, y, z+h]]} />
    <Plane fill={paint[0]} points={[[x, y, z+h], [x+w, y, z+h], [x+w, y+d, z+h], [x, y+d, z+h]]} />
  </>;
}

function Face({ x, y, z, w, h, fill }: { x: number; y: number; z: number; w: number; h: number; fill: string }) {
  return <Plane fill={fill} points={[[x,y,z], [x+w,y,z], [x+w,y,z+h], [x,y,z+h]]} />;
}

export function AssetShape({ shape, prefix }: { shape: NetworkAssetKind; prefix: string }) {
  const color = (id: string) => `url(#${prefix}-${id})`;
  const metal = [color("top"), color("front"), color("side")] as const;
  const slab = [color("pad"), "var(--flow-material)", "var(--flow-shadow)"] as const;
  const glass = color("glass");
  const accent = "var(--asset-accent, var(--primary))";
  if (shape === "customer") return <>
    <Block x={-35} y={-27} z={-7} w={70} d={54} h={7} paint={slab} />
    <Block x={-24} y={-18} z={0} w={48} d={36} h={39} paint={metal} />
    <Block x={-27} y={-21} z={39} w={54} d={42} h={5} paint={metal} />
    <Face x={-16} y={18.5} z={12} w={11} h={13} fill={glass} />
    <Face x={4} y={18.5} z={0} w={12} h={22} fill={accent} />
  </>;
  if (shape === "switch" || shape === "cable") return <>
    <Block x={-38} y={-27} z={-8} w={76} d={54} h={8} paint={slab} />
    <Block x={-27} y={-18} z={0} w={54} d={36} h={39} paint={metal} />
    <Face x={-19} y={18.5} z={7} w={36} h={25} fill={glass} />
    {shape === "switch" ? <Face x={-9} y={19} z={13} w={16} h={9} fill={accent} /> :
      [-11, -1, 9].map((x) => <Face key={x} x={x} y={19} z={13} w={5} h={7} fill={accent} />)}
  </>;
  return <>
    <Block x={-39.5} y={-34} z={-10} w={79} d={68} h={10} paint={slab} />
    <Block x={-29} y={-22} z={0} w={58} d={43} h={5} paint={metal} />
    <Block x={-25} y={-18} z={5} w={50} d={37} h={65} paint={metal} />
    <Block x={-27} y={-20} z={70} w={54} d={41} h={4} paint={metal} />
    <Face x={-21} y={19.3} z={10} w={40} h={53} fill={glass} />
    <Face x={-17} y={19.6} z={39} w={31} h={16} fill="var(--flow-ground)" />
    {[0, 1, 2, 3].map((i) => <Face key={i} x={-13+i*6.5} y={20} z={45} w={3} h={4+i} fill={accent} />)}
    <Face x={-17} y={20} z={63} w={33} h={2} fill={accent} />
    <Face x={13} y={20} z={22} w={2} h={7} fill={accent} />
  </>;
}

export function SceneDefinitions({ prefix, accent = "var(--primary)" }: { prefix: string; accent?: string }) {
  return <defs>
    {([
      ["top", `color-mix(in oklab, ${accent} 65%, white)`, "var(--flow-material)"],
      ["front", "var(--flow-material)", `color-mix(in oklab, ${accent} 45%, var(--flow-shadow))`],
      ["side", `color-mix(in oklab, ${accent} 35%, var(--flow-shadow))`, "var(--flow-shadow)"],
      ["glass", `color-mix(in oklab, ${accent} 72%, var(--flow-ground))`, "var(--flow-shadow)"],
      ["pad", "var(--flow-material)", "var(--flow-ground)"],
    ] as const).map(([id, start, stop]) => <linearGradient key={id} id={`${prefix}-${id}`} x2="82%" y2="100%">
      <stop stopColor={start} /><stop offset="1" stopColor={stop} />
    </linearGradient>)}
  </defs>;
}
