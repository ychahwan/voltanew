import { memo } from "react";
import { View } from "react-native";
import Svg, { Path } from "react-native-svg";

interface Props {
  points: number[];
  width: number;
  height?: number;
  color: string;
  /** 0–1 opacity of the area under the line. */
  areaOpacity?: number;
}

/**
 * Tiny, axis-less trend line with a soft fill. Path is built by hand so the
 * SVG is ~2 nodes instead of a chart engine, and the width always comes from
 * the caller's `onLayout` measurement (never a hardcoded device size).
 */
export const Sparkline = memo(function Sparkline({
  points,
  width,
  height = 32,
  color,
  areaOpacity = 0.2,
}: Props) {
  if (width <= 0 || points.length < 2) {
    return <View style={{ height, width: "100%" }} />;
  }

  const max = Math.max(...points);
  const min = Math.min(...points);
  const span = max - min || 1;
  const inset = 2;
  const usable = Math.max(1, height - inset * 2);
  const step = width / (points.length - 1);

  const coords = points.map((value, index) => {
    const x = index * step;
    const y = inset + (1 - (value - min) / span) * usable;
    return `${x.toFixed(2)},${y.toFixed(2)}`;
  });

  const line = coords
    .map((point, index) => `${index === 0 ? "M" : "L"}${point}`)
    .join(" ");
  const area = `${line} L${width.toFixed(2)},${height} L0,${height} Z`;

  return (
    <Svg width={width} height={height}>
      <Path d={area} fill={color} fillOpacity={areaOpacity} />
      <Path
        d={line}
        stroke={color}
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
    </Svg>
  );
});
