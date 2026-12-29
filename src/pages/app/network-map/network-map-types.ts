import type { FunctionReturnType } from "convex/server";
import L from "leaflet";
import { api } from "@/convex/_generated/api";

export type Cabinet = FunctionReturnType<
  typeof api.cabinets.topologyPage
>["page"][number];

export const STATUS_COLORS: Record<string, string> = {
  operational: "#10b981",
  maintenance: "#f59e0b",
  offline: "#f43f5e",
};
export function cabinetPinIcon(
  kind: string,
  status: string,
  selected = false,
  simulated: "tripped" | "no-supply" | undefined = undefined,
): L.DivIcon {
  const ring = selected
    ? "#6366f1"
    : simulated
      ? "#ef4444"
      : "rgba(0,0,0,0.18)";
  const glyph = kind === "internet" ? "NET" : kind === "tv" ? "▶" : "⚡";
  const size = selected ? 38 : 30;
  const background = simulated
    ? "#ef4444"
    : (STATUS_COLORS[status] ?? "#64748b");
  const borderStyle = simulated === "no-supply" ? "dashed" : "solid";
  return L.divIcon({
    className: "",
    html: `<div style="
      width:${size}px;height:${size}px;border-radius:50% 50% 50% 0;
      background:${background};
      border:3px ${borderStyle} ${ring};
      ${selected ? "box-shadow:0 0 0 6px rgba(99,102,241,.25),0 2px 6px rgba(0,0,0,.35);" : "box-shadow:0 2px 6px rgba(0,0,0,.35);"}
      transform:rotate(-45deg);
      display:flex;align-items:center;justify-content:center;
    "><span style="transform:rotate(45deg);color:#fff;font-size:12px;font-weight:700;line-height:1">${glyph}</span></div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size],
    popupAnchor: [0, -28],
  });
}
