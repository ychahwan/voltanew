import { useId, useState } from "react";
import { Pause, Play } from "lucide-react";
import { usePaginatedQuery, useQuery } from "convex/react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { SearchCombobox } from "@/components/SearchCombobox";
import { StatusBadge } from "@/components/StatusBadge";
import { AssetShape, SceneDefinitions } from "@/components/NetworkAssetArt";
import { api } from "@/convex/_generated/api";
import type { FunctionReturnType } from "convex/server";
import { useLanguage } from "@/lib/i18n";
import "./power-flow.css";

type Cabinet = FunctionReturnType<typeof api.cabinets.topologyPage>["page"][number];
type SwitchPage = FunctionReturnType<typeof api.cabinets.switchesPage>;
type PreviewSwitch = SwitchPage["page"][number];
type PreviewAsset = { id: string; name: string; code: string; status: string | null; href: string };
const switchLimit = 3;
const customerLimit = 2;

function FlowLine({ path, inactive, delay = 0 }: { path: string; inactive: boolean; delay?: number }) {
  return <g className="power-flow__feed" data-interrupted={inactive} aria-hidden="true">
    <path className="power-flow__conduit" d={path} />
    <path className="power-flow__wire" d={path} />
    <path className="power-flow__pulse" d={path} pathLength={100} style={{ animationDelay: `${delay}s` }} />
  </g>;
}

function AssetLabel({ code }: { code: string }) {
  return <g className="power-flow__label" transform="translate(0 16)">
    <rect x="-55" y="-8" width="110" height="20" rx="5" />
    <text y="6" textAnchor="middle">{code.length > 14 ? `${code.slice(0, 13)}…` : code}</text>
  </g>;
}

function cabinetAsset(cabinet: Cabinet): PreviewAsset {
  return { id: cabinet._id, name: cabinet.name, code: cabinet.code, status: cabinet.status, href: `/app/cabinets/${cabinet._id}` };
}

function switchAsset(row: PreviewSwitch, name: string): PreviewAsset {
  return { id: row._id, name, code: row.code, status: row.status, href: `/app/network/switches/${row._id}` };
}

function customerAsset(row: PreviewSwitch): PreviewAsset {
  return { id: `${row._id}:${row.clientId}`, name: row.clientName, code: row.clientCode, status: row.clientStatus, href: `/app/clients/${row.clientId}` };
}

function usePreviewSwitches(cabinet?: Cabinet) {
  return useQuery(api.cabinets.switchesPage, cabinet ? {
    cabinetId: cabinet._id,
    paginationOpts: { cursor: null, numItems: switchLimit },
  } : "skip");
}

function CabinetPreview({ cabinet, page, prefix, offset, selectedId, onSelect }: { cabinet: Cabinet; page: SwitchPage | undefined; prefix: string; offset: number; selectedId: string; onSelect: (id: string) => void }) {
  const { t } = useLanguage();
  const switches = page?.page.slice(0, switchLimit) ?? [];
  const cabinetInactive = cabinet.status !== "operational";
  const select = (asset: PreviewAsset) => ({
    role: "button", tabIndex: 0, "aria-label": [asset.code, asset.name, asset.status && t(asset.status)].filter(Boolean).join(" · "), "aria-pressed": selectedId === asset.id,
    onClick: () => onSelect(asset.id),
    onKeyDown: (event: React.KeyboardEvent<SVGGElement>) => {
      if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onSelect(asset.id); }
    },
  });

  return <g data-power-flow-cabinet transform={`translate(${offset} 0)`}>
        {switches.map((row, i) => {
          const y = 43 + i * 61;
          const switchInactive = row.status !== "active";
          return <g key={row._id} data-power-flow-switch>
            <FlowLine path={`M100 104H127V${y}H185`} inactive={cabinetInactive || switchInactive} delay={-i * .35} />
            {i < customerLimit && <FlowLine path={`M228 ${y}H306`} inactive={cabinetInactive || switchInactive || row.clientStatus !== "active"} delay={-i * .35 - .3} />}
            <g {...select(switchAsset(row, t("Switch")))} className="power-flow__asset" data-interrupted={switchInactive} transform={`translate(207 ${y})`}>
              <title>{row.code} · {row.type} · {t(row.status)}</title>
              <rect className="power-flow__focus" x="-57" y="-26" width="114" height="56" rx="5" fill="transparent" />
              <g transform="scale(.54)"><AssetShape shape="switch" prefix={prefix} /></g>
              <AssetLabel code={row.code} />
            </g>
            {i < customerLimit && <g {...select(customerAsset(row))} className="power-flow__asset" data-interrupted={row.clientStatus !== "active"} data-power-flow-customer transform={`translate(331 ${y})`}>
              <title>{row.clientName} · {row.clientCode}</title>
              <rect className="power-flow__focus" x="-57" y="-26" width="114" height="56" rx="5" fill="transparent" />
              <g transform="scale(.54)"><AssetShape shape="customer" prefix={prefix} /></g>
              <AssetLabel code={row.clientCode || row.clientName} />
            </g>}
          </g>;
        })}
        <g {...select(cabinetAsset(cabinet))} className="power-flow__asset" data-interrupted={cabinetInactive} data-status={cabinet.status} transform="translate(66 104)">
          <title>{cabinet.name} · {t(cabinet.status)}</title>
          <rect className="power-flow__focus" x="-57" y="-52" width="114" height="82" rx="5" fill="transparent" />
          <g transform="scale(.67)"><AssetShape shape="cabinet" prefix={prefix} /></g>
          <AssetLabel code={cabinet.code} />
          {cabinet.status === "offline" && <circle className="power-flow__offline-dot" cx="38" cy="-19" r="8" vectorEffect="non-scaling-stroke" aria-hidden="true" />}
        </g>
        {(!page || !switches.length) && <text className="power-flow__message" x="255" y="106" textAnchor="middle">{!page ? t("Loading…") : t("No switches assigned to this cabinet.")}</text>}
    </g>;
}


export default function PowerFlow() {
  const { t } = useLanguage();
  const titleId = useId();
  const prefix = `power-flow-${titleId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const [cabinetId, setCabinetId] = useState("");
  const [activeId, setActiveId] = useState<string>();
  const [paused, setPaused] = useState(false);
  const directory = usePaginatedQuery(api.cabinets.topologyPage, {}, { initialNumItems: 50 });
  const cabinets = directory.results.filter((row) => row.kind === "electricity");
  const cabinet = cabinets.find((row) => row._id === cabinetId) ?? cabinets[0];
  const parent = cabinet && cabinets.find((row) => row._id !== cabinet._id && row._id === cabinet.parentCabinetId);
  const child = cabinet && !parent && cabinets.find((row) => row._id !== cabinet._id && row.parentCabinetId === cabinet._id);
  const shownCabinets = cabinet ? parent ? [parent, cabinet] : child ? [cabinet, child] : [cabinet] : [];
  const firstPage = usePreviewSwitches(shownCabinets[0]);
  const secondPage = usePreviewSwitches(shownCabinets[1]);
  const pages = [firstPage, secondPage];
  const visibleAssets = shownCabinets.flatMap((row, index) => [
    cabinetAsset(row),
    ...(pages[index]?.page.slice(0, switchLimit).flatMap((device, i) => [
      switchAsset(device, t("Switch")),
      ...(i < customerLimit ? [customerAsset(device)] : []),
    ]) ?? []),
  ]);
  const details = visibleAssets.find(({ id }) => id === activeId) ?? (cabinet && cabinetAsset(cabinet));
  const paired = shownCabinets.length === 2;

  return (
    <section className="power-flow min-w-0 overflow-hidden rounded-2xl border" aria-labelledby={titleId} data-paused={paused}>
      <div className="flex flex-wrap items-center gap-2 p-3">
        <h2 id={titleId} className="me-auto text-lg font-semibold tracking-tight">{t("Power Flow")}</h2>
          <SearchCombobox
            className="min-w-0 w-64 max-w-full"
            value={cabinet?._id ?? ""}
            options={cabinets.map((row) => ({ value: row._id, label: `${row.code} — ${row.name}`, hint: row._id }))}
            onValueChange={(id) => {
              if (id) setCabinetId(id);
              setActiveId(undefined);
            }}
            placeholder={directory.status === "LoadingFirstPage" || directory.status === "LoadingMore" ? t("Loading…") : t("No electricity cabinets loaded.")}
            searchPlaceholder={t("Search by name, number, or ID")}
            triggerButtonProps={{ "aria-label": cabinet ? `${t("Search cabinets")}: ${cabinet.code} — ${cabinet.name}` : t("Search cabinets") }}
            clearable={false}
            disabled={!cabinet}
          />
        {(directory.status === "CanLoadMore" || directory.status === "LoadingMore") && <Button size="sm" variant="outline" disabled={directory.status === "LoadingMore"} onClick={() => directory.loadMore(50)}>{t("Load more cabinets")}</Button>}
        <Button asChild variant="outline" size="sm"><Link to="/app/map/diagram">{t("Network diagram")}</Link></Button>
        <Button className="power-flow__motion" variant="outline" size="icon" title={paused ? t("Play animation") : t("Pause animation")} aria-label={paused ? t("Play animation") : t("Pause animation")} onClick={() => setPaused(!paused)}>
          {paused ? <Play /> : <Pause />}
        </Button>
      </div>
      {details && <div className="power-flow__board">
        <div className="power-flow__scene" dir="ltr" data-paired={paired}>
          <svg viewBox={`0 0 ${paired ? 807 : 397} 205`} className="block h-auto w-full" role="group" aria-label={t("Recorded topology")}>
            <SceneDefinitions prefix={prefix} />
            <path aria-hidden="true" d={Array.from({ length: paired ? 42 : 27 }, (_, i) => `M${i * 33 - 410} 0l410 205 M${i * 33} 0l-410 205`).join(" ")} fill="none" stroke="var(--muted-foreground)" strokeWidth=".6" opacity=".22" />
            {paired && <FlowLine path="M66 133V198H476V134" inactive={shownCabinets.some((row) => row.status !== "operational")} />}
              {shownCabinets.map((row, index) => <CabinetPreview key={row._id} cabinet={row} page={pages[index]} prefix={prefix} offset={index * 410} selectedId={details.id} onSelect={setActiveId} />)}
          </svg>
        </div>
        <div className="power-flow__inspector grid content-center gap-3 p-3">
          <div className="flex min-w-0 flex-wrap items-center gap-2 text-sm" aria-live="polite">
            <span className="min-w-0 break-words font-semibold">{details.code} · {details.name}</span>
            {details.status && <StatusBadge status={details.status} />}
          </div>
          <Button asChild variant="outline" size="sm" className="justify-self-start"><Link to={details.href}>{t("Open details")}</Link></Button>
          <div className="flex flex-wrap gap-x-3 gap-y-2 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-2"><i className="power-flow__legend-line" />{t("Recorded connection")}</span>
            <span className="inline-flex items-center gap-2"><i className="power-flow__legend-line power-flow__legend-line--off" />{t("Equipment marked inactive")}</span>
          </div>
        </div>
      </div>}
      <footer className="px-3 py-2 text-xs text-muted-foreground">{t("Equipment records only. No live telemetry.")}</footer>
    </section>
  );
}
