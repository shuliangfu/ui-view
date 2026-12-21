/**
 * Charts 图表组件
 * ChartLine / ChartBar / ChartPie / ChartDoughnut / ChartRadar / ChartPolarArea / ChartBubble 基于 Chart.js。
 * ChartScatter 是 SVG 地理散点图，地图按需从 CDN 加载。
 * 各组件直接返回 VNode（与 @dreamer/view 及 shared/basic 约定一致）。
 */

export type {
  BaseChartProps,
  ChartData,
  ChartOptions,
  ChartType,
} from "./types.ts";
export { ChartBase } from "./ChartBase.tsx";
export { ChartLine } from "./ChartLine.tsx";
export type { ChartLineProps } from "./ChartLine.tsx";
export { ChartBar } from "./ChartBar.tsx";
export type { ChartBarProps } from "./ChartBar.tsx";
export { ChartPie } from "./ChartPie.tsx";
export type { ChartPieProps } from "./ChartPie.tsx";
export { ChartDoughnut } from "./ChartDoughnut.tsx";
export type { ChartDoughnutProps } from "./ChartDoughnut.tsx";
export { ChartRadar } from "./ChartRadar.tsx";
export type { ChartRadarProps } from "./ChartRadar.tsx";
export { ChartPolarArea } from "./ChartPolarArea.tsx";
export type { ChartPolarAreaProps } from "./ChartPolarArea.tsx";
export { ChartBubble } from "./ChartBubble.tsx";
export type { ChartBubbleProps } from "./ChartBubble.tsx";
export { ChartScatter } from "./ChartScatter.tsx";
export type {
  ChartScatterProps,
  GeoDrill,
  GeoFeatureCollection,
  GeoLevel,
  GeoLoadRequest,
  GeoScatterPoint,
  RegionEntry,
} from "./ChartScatter.tsx";
export {
  childEntries,
  countryEntries,
  defaultLoadMap,
  geoDataPath,
  loadMapFrom,
  subregionRows,
} from "./ChartScatter.tsx";
