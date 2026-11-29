import { useId, useState } from "react";
import { Pause, Play, RotateCcw, Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/lib/i18n";
import "./power-flow.css";

const assets = [
  { id: "g1", x: 134, y: 189, tag: "GEN-01", name: "Generator 01", shape: "generator" },
  { id: "g2", x: 189, y: 307, tag: "GEN-02", name: "Generator 02", shape: "generator" },
  { id: "main", x: 408, y: 245, tag: "EL-001", name: "Main cabinet", shape: "cabinet" },
  { id: "north", x: 600, y: 152, tag: "EL-014", name: "North cabinet", shape: "cabinet" },
  { id: "east", x: 597, y: 342, tag: "EL-027", name: "East cabinet", shape: "cabinet" },
  { id: "hn", x: 806, y: 142, tag: "North homes", name: "North homes", shape: "homes" },
  { id: "he", x: 812, y: 345, tag: "East homes", name: "East homes", shape: "homes" },
] as const;

const feeders = [
  "M158 198L235 236 287 210 373 253 408 235",
  "M215 310L275 340 408 274V235",
  "M408 235L503 187 534 202 600 169",
  "M408 235L507 284 539 268 597 297V337",
  "M600 169L665 202 799 135 806 145",
  "M597 337L662 369 751 325 812 355",
] as const;

type Asset = (typeof assets)[number];
type Point = readonly [number, number, number?];
const depthOrder = [...assets].sort((a, b) => a.y - b.y);

function Plane({ points, fill, className }: { points: readonly Point[]; fill: string; className?: string }) {
  return <polygon className={className} fill={fill} points={points.map(([x, y, z = 0]) => `${x - y},${(x + y) * 0.49 - z}`).join(" ")} />;
}

function Block({ x, y, z, w, d, h, paint }: { x: number; y: number; z: number; w: number; d: number; h: number; paint: readonly [string, string, string] }) {
  return <>
    <Plane fill={paint[1]} points={[[x, y+d, z], [x+w, y+d, z], [x+w, y+d, z+h], [x, y+d, z+h]]} />
    <Plane fill={paint[2]} points={[[x+w, y, z], [x+w, y+d, z], [x+w, y+d, z+h], [x+w, y, z+h]]} />
    <Plane fill={paint[0]} points={[[x, y, z+h], [x+w, y, z+h], [x+w, y+d, z+h], [x, y+d, z+h]]} />
  </>;
}

function Face({ x, y, z, w, h, fill, lit }: { x: number; y: number; z: number; w: number; h: number; fill: string; lit?: boolean }) {
  return <Plane className={lit ? "power-flow__window" : undefined} fill={fill} points={[[x,y,z], [x+w,y,z], [x+w,y,z+h], [x,y,z+h]]} />;
}

function AssetShape({ shape, prefix }: { shape: Asset["shape"]; prefix: string }) {
  const color = (id: string) => `url(#${prefix}-${id})`;
  const metal = [color("top"), color("front"), color("side")] as const;
  const slab = [color("pad"), "var(--flow-material)", "var(--flow-shadow)"] as const;
  const glass = color("glass");
  const led = "var(--flow-lit)";
  if (shape === "generator") return <>
    <Block x={-62} y={-40} z={-10} w={124} d={80} h={10} paint={slab} />
    <Block x={-47} y={-27} z={0} w={94} d={53} h={8} paint={metal} />
    <Block x={-43} y={-24} z={8} w={86} d={48} h={47} paint={metal} />
    <Block x={-38} y={-19} z={55} w={67} d={38} h={4} paint={metal} />
    <Block x={24} y={-15} z={55} w={9} d={9} h={17} paint={metal} />
    <Face x={-37} y={24.3} z={14} w={43} h={34} fill="var(--flow-shadow)" />
    {Array.from({ length: 8 }, (_, i) => <Face key={i} x={-34+i*4.5} y={24.6} z={19} w={2} h={23} fill="var(--flow-material)" />)}
    <Face x={11} y={24.4} z={14} w={25} h={35} fill={glass} />
    <Face x={15} y={24.8} z={28} w={17} h={12} fill="var(--flow-ground)" />
    <Face x={18} y={25} z={34} w={10} h={2} fill={led} lit />
    <Face x={-35} y={25} z={49} w={67} h={2} fill={led} lit />
  </>;
  if (shape === "cabinet") return <>
    <Block x={-39.5} y={-34} z={-10} w={79} d={68} h={10} paint={slab} />
    <Block x={-29} y={-22} z={0} w={58} d={43} h={5} paint={metal} />
    <Block x={-25} y={-18} z={5} w={50} d={37} h={65} paint={metal} />
    <Block x={-27} y={-20} z={70} w={54} d={41} h={4} paint={metal} />
    <Face x={-21} y={19.3} z={10} w={40} h={53} fill={glass} />
    <Face x={-17} y={19.6} z={39} w={31} h={16} fill="var(--flow-ground)" />
    {[0, 1, 2, 3].map((i) => <Face key={i} x={-13+i*6.5} y={20} z={45} w={3} h={4+i} fill={led} lit />)}
    <Face x={-17} y={20} z={63} w={33} h={2} fill={led} lit />
    <Face x={13} y={20} z={22} w={2} h={7} fill="var(--primary)" />
  </>;
  return <>
    <Block x={-71} y={-56} z={-10} w={142} d={112} h={10} paint={slab} />
    {([[-23,-47,35,31,28], [25,-25,34,31,32], [-49,3,37,32,31], [-5,14,37,31,34]] as const).map(([x,y,w,d,h]) => <g key={x}>
      <Block x={x} y={y} z={0} w={w} d={d} h={h} paint={metal} />
      <Plane points={[[x,y+d,h],[x+w,y+d,h],[x+w/2,y+d,h+14]]} fill="var(--flow-material)" />
      <Plane points={[[x+w,y,h],[x+w,y+d,h],[x+w/2,y+d,h+14],[x+w/2,y,h+14]]} fill={metal[2]} />
      <Plane points={[[x,y,h],[x,y+d,h],[x+w/2,y+d,h+14],[x+w/2,y,h+14]]} fill={metal[0]} />
      <Face x={x+3} y={y+d+.3} z={8} w={w-6} h={h-12} fill={glass} />
      <Face x={x+6} y={y+d+.6} z={15} w={7} h={5} fill={led} lit />
      <Face x={x+w-13} y={y+d+.6} z={15} w={7} h={5} fill={led} lit />
      <Face x={x+w/2-3} y={y+d+.6} z={0} w={6} h={13} fill="var(--flow-shadow)" />
    </g>)}
  </>;
}

export default function PowerFlow() {
  const { t } = useLanguage();
  const prefix = `power-flow-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const [selected, setSelected] = useState<Asset>(assets[2]);
  const [outage, setOutage] = useState(false);
  const [paused, setPaused] = useState(false);
  const interrupted = (asset: Asset) => outage && (asset.id === "east" || asset.id === "he");
  const kind = selected.shape === "generator" ? t("Generator") : selected.shape === "cabinet" ? t("Distribution cabinet") : t("Residential branch");
  const nameFor = (asset: Asset) => t(asset.name);
  const tagFor = (asset: Asset) => asset.shape === "homes" ? t(asset.tag) : asset.tag;

  return (
    <section className="power-flow min-w-0 overflow-hidden rounded-2xl border" aria-labelledby={`${prefix}-title`} data-paused={paused}>
      <div className="flex flex-wrap items-center justify-between gap-3 p-4 sm:px-5">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 id={`${prefix}-title`} className="text-2xl font-semibold tracking-tight">{t("Power Flow")}</h2>
            <span className="power-flow__badge rounded-md border px-2 py-0.5 text-xs font-medium">{t("Illustrative simulation")}</span>
          </div>
          <p className="power-flow__muted mt-1 text-sm">{t("Follow the supply path from generators to cabinets and homes.")}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button className="power-flow__motion" variant="outline" size="sm" aria-pressed={paused} onClick={() => setPaused(!paused)}>
            {paused ? <Play /> : <Pause />}{paused ? t("Play animation") : t("Pause animation")}
          </Button>
          <Button variant="outline" size="sm" aria-pressed={outage} onClick={() => { setOutage(!outage); setSelected(assets[outage ? 2 : 4]); }}>
            {outage ? <RotateCcw /> : <Zap />}{outage ? t("Reset outage simulation") : t("Simulate east outage")}
          </Button>
        </div>
      </div>
      <div className="power-flow__board">
        <div className="power-flow__scene" dir="ltr">
          <svg viewBox="0 0 960 450" className="block h-auto w-full" role="group" aria-label={t("Isometric example electrical network")}>
            <defs>
              {([
                ["top", "color-mix(in oklab, var(--primary) 65%, white)", "var(--flow-material)"],
                ["front", "var(--flow-material)", "color-mix(in oklab, var(--primary) 45%, var(--flow-shadow))"],
                ["side", "color-mix(in oklab, var(--primary) 35%, var(--flow-shadow))", "var(--flow-shadow)"],
                ["glass", "color-mix(in oklab, var(--primary) 72%, var(--flow-ground))", "var(--flow-shadow)"],
                ["pad", "var(--flow-material)", "var(--flow-ground)"],
              ] as const).map(([id, start, stop]) => <linearGradient key={id} id={`${prefix}-${id}`} x2="82%" y2="100%">
                <stop stopColor={start} /><stop offset="1" stopColor={stop} />
              </linearGradient>)}
            </defs>
            <g aria-hidden="true">
              <path d={Array.from({ length: 39 }, (_, i) => `M${i*42-620} 0l940 470 M${i*42-110} 0l-940 470`).join(" ")} fill="none" stroke="var(--muted-foreground)" strokeWidth=".75" opacity=".28" />
              {([[86, t("Generation")], [409, t("Distribution")], [758, t("Homes")]] as const).map(([x, text]) => <g key={x}>
                <text className="power-flow__stage-label" x={x} y="39">{text}</text><path d={`M${x} 49h105`} stroke="var(--muted-foreground)" />
              </g>)}
              {feeders.map((d, index) => <g key={d} className="power-flow__feed" data-interrupted={outage && (index === 3 || index === 5)}>
                <path className="power-flow__conduit" d={d} />
                <path className="power-flow__wire" d={d} />
                <path className="power-flow__pulse" d={d} pathLength={100} style={{ animationDelay: `${-index * .37}s` }} />
              </g>)}
            </g>
            {depthOrder.map((asset) => <g key={asset.id} className="power-flow__asset" data-selected={selected.id === asset.id} data-interrupted={interrupted(asset)}
              role="button" tabIndex={0} aria-label={nameFor(asset)} aria-pressed={selected.id === asset.id}
              transform={`translate(${asset.x} ${asset.y})`} onClick={() => setSelected(asset)} onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setSelected(asset); }
              }}>
              <rect className="power-flow__focus" x="-78" y="-82" width="156" height={asset.shape === "homes" ? 155 : 143} rx="10" fill="transparent" />
              <AssetShape shape={asset.shape} prefix={prefix} />
              <g className="power-flow__label" transform={`translate(${asset.id === "g1" ? -38 : 0} ${asset.shape === "homes" ? 58 : 47})`}>
                <rect x={asset.shape === "homes" ? -66 : -45} y="-13" width={asset.shape === "homes" ? 132 : 90} height="28" rx="6" />
                <text y="6" textAnchor="middle">{tagFor(asset)}</text>
              </g>
            </g>)}
          </svg>
        </div>
        <aside className="power-flow__inspector min-w-0 p-4" aria-label={t("Power Flow asset details")}>
          <div>
            <p className="power-flow__muted text-xs font-medium">{t("Select an asset")}</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {assets.map((asset) => <Button key={asset.id} variant="outline" size="sm" className="h-8 px-2 text-xs" aria-label={nameFor(asset)} aria-pressed={asset.id === selected.id} onClick={() => setSelected(asset)}>{tagFor(asset)}</Button>)}
            </div>
          </div>
          <div className="power-flow__details min-w-0 pt-3" aria-live="polite">
            <h3 className="text-lg font-semibold">{nameFor(selected)}</h3>
            <p className="power-flow__muted text-sm">{kind}</p>
            <p className="power-flow__state mt-2 text-sm font-semibold" data-interrupted={interrupted(selected)}>{interrupted(selected) ? t("Simulated supply interrupted") : t("Simulated supply path active")}</p>
            <dl className="mt-3 border-t pt-2 text-sm">
              <div className="flex flex-wrap justify-between gap-x-2 gap-y-1">
                <dt className="power-flow__muted">{t("Sample homes without supply")}</dt>
                <dd className="font-semibold tabular-nums">{t("{affected} of {total}", { affected: outage ? 72 : 0, total: 168 })}</dd>
              </div>
            </dl>
          </div>
        </aside>
      </div>
      <footer className="power-flow__muted flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs sm:px-5">
        <div className="flex flex-wrap gap-x-4 gap-y-2">
          <span className="inline-flex items-center gap-2"><i className="power-flow__legend-line" />{t("Supply path")}</span>
          <span className="inline-flex items-center gap-2"><i className="power-flow__legend-line power-flow__legend-line--off" />{t("Interrupted in simulation")}</span>
        </div>
        <span>{t("Example network. No live telemetry.")}</span>
      </footer>
    </section>
  );
}
