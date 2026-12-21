/**
 * 地理散点图。SVG + 墨卡托，不依赖 Chart.js 或地图库。
 * 滚轮缩放、拖拽平移。世界 → 国家 → 省 → 市 → 县。县不再下钻，有乡镇界就画出分界线。
 *
 * 根节点保持静态。不要把本组件包进 `{() => <ChartScatter/>}`，否则信号会重建、请求会重发。
 */

import {
  createEffect,
  createMemo,
  createSignal,
  getDocument,
  type JSXRenderable,
  onCleanup,
  untrack,
} from "@dreamer/view";
import { twMerge } from "tailwind-merge";
import {
  isControlledMaybeSignal,
  type MaybeSignal,
  readMaybeSignal,
} from "../form/maybe-signal.ts";
import {
  defaultLoadMap,
  type GeoLoadRequest,
  loadMapFrom,
} from "./geo-map-source.ts";
import {
  drawCollection,
  GEO_VIEW_H,
  GEO_VIEW_W,
  type GeoDrill,
  type GeoFeature,
  type GeoFeatureCollection,
  type GeoLevel,
  inferGeoStack,
  isChinaFeature,
  pointInGeometry,
  projectToView,
} from "./geo-project.ts";
import { drillTarget } from "./geo-region-id.ts";

export type {
  GeoDrill,
  GeoFeature,
  GeoFeatureCollection,
  GeoLevel,
  GeoLoadRequest,
};
export {
  childEntries,
  countryEntries,
  subregionRows,
} from "./geo-region-id.ts";
export type { RegionEntry } from "./geo-region-id.ts";
export { defaultLoadMap, geoDataPath, loadMapFrom } from "./geo-map-source.ts";

export interface GeoScatterPoint {
  id?: string;
  name: string;
  lng: number;
  lat: number;
  /** 用来映射点的半径。不传则同一大小。 */
  value?: number;
}

export interface ChartScatterProps {
  /** 经纬度点。不在当前地图面内的点不画。 */
  points?: MaybeSignal<readonly GeoScatterPoint[]>;
  /**
   * 与 `regionId` 任一为 Signal / getter 时受控。
   * 否则内部自己记层级，字面量只作初值。
   */
  level?: MaybeSignal<GeoLevel>;
  /** 世界用空串。国家、省、市、县的 id 见文档 regionId 表。中国国家为 `100000`，省、市、县为 6 位代码。 */
  regionId?: MaybeSignal<string>;
  regionName?: MaybeSignal<string>;
  /**
   * 改从自己的网站读地图，例如 `/assets/geo` 或 `https://example.com/geo`。
   * 目录里按 `geoDataPath` 放文件。和 `loadMap` 同时传时以 `loadMap` 为准。
   */
  mapDataUrl?: string;
  /** 替换整个加载过程。失败且本次点击带了面数据时，退回只显示被点的那一块。 */
  loadMap?: (req: GeoLoadRequest) => Promise<GeoFeatureCollection>;
  onDrill?: (drill: GeoDrill) => void;
  onPointClick?: (point: GeoScatterPoint) => void;
  class?: string;
  /** 画布高度，默认 480。 */
  height?: number;
}

interface PlacedDot {
  id: string;
  point: GeoScatterPoint;
  x: number;
  y: number;
  r: number;
}

const EMPTY_POINTS: readonly GeoScatterPoint[] = [];
const ZOOM_MIN = 0.6;
const ZOOM_MAX = 32;
const TOOL_BTN =
  "rounded border border-slate-200 px-2 py-0.5 text-xs text-slate-600 hover:border-indigo-400 hover:text-indigo-600 dark:border-slate-600 dark:text-slate-300";

function pointText(point: GeoScatterPoint): string {
  return typeof point.value === "number"
    ? `${point.name} ${point.value}`
    : point.name;
}

function pointRadii(points: readonly GeoScatterPoint[]): number[] {
  let min = Infinity;
  let max = -Infinity;
  let any = false;
  for (const point of points) {
    if (typeof point.value !== "number" || !Number.isFinite(point.value)) {
      continue;
    }
    any = true;
    if (point.value < min) min = point.value;
    if (point.value > max) max = point.value;
  }
  return points.map((point) => {
    if (
      !any || typeof point.value !== "number" || !Number.isFinite(point.value)
    ) {
      return 4.5;
    }
    if (max <= min) return 6;
    return 3.5 + ((point.value - min) / (max - min)) * 5.5;
  });
}

function clampZoom(k: number): number {
  return Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, k));
}

/** 地理散点图。 */
export function ChartScatter(props: ChartScatterProps): JSXRenderable {
  const controlled = isControlledMaybeSignal(props.level) ||
    isControlledMaybeSignal(props.regionId);
  const levelIsSignal = isControlledMaybeSignal(props.level);
  const regionIsSignal = isControlledMaybeSignal(props.regionId);
  const nameIsSignal = isControlledMaybeSignal(props.regionName);

  const startLevel = (readMaybeSignal(props.level) ?? "world") as GeoLevel;
  const startId = readMaybeSignal(props.regionId) ?? "";
  const startName = readMaybeSignal(props.regionName) ?? "";
  const innerLevel = createSignal(startLevel);
  const innerRegionId = createSignal(startId);
  const innerName = createSignal(startName);
  const stack = createSignal<GeoDrill[]>(
    inferGeoStack(startLevel, startId, startName),
  );
  const map = createSignal<GeoFeatureCollection | null>(null);
  const shown = createSignal<{ level: GeoLevel; regionId: string }>({
    level: startLevel,
    regionId: startId,
  });
  const busy = createSignal(false);
  const errorText = createSignal("");
  const readout = createSignal("");
  const hoverAt = createSignal({ x: 12, y: 12, flip: false });
  const zoom = createSignal({ k: 1, tx: 0, ty: 0 });

  let appliedKey = "";
  let pendingKey = "";
  let loadToken = 0;
  let suppress = 0;
  let alignEpoch = 0;
  let detachWheel: (() => void) | null = null;
  // 拖拽结束后的 click 不能再下钻。点按则在 pointerup 里下钻，因为按下就捕获指针会把 click 改投到 svg。
  let eatClick = false;
  const drag = {
    on: false,
    id: -1,
    sx: 0,
    sy: 0,
    tx: 0,
    ty: 0,
    moved: false,
    regionKey: "",
    pointId: "",
  };

  onCleanup(() => {
    detachWheel?.();
    detachWheel = null;
    loadToken += 1;
  });

  function patchLeafName(level: GeoLevel, regionId: string, name: string) {
    const label = name.trim();
    if (!label) return;
    const cur = stack();
    const leaf = cur[cur.length - 1];
    if (!leaf || leaf.name === label) return;
    if (leaf.level !== level || leaf.regionId !== regionId) return;
    const copy = cur.slice();
    copy[copy.length - 1] = { ...leaf, name: label };
    stack.value = copy;
  }

  function ensureLoad(
    req: { level: GeoLevel; regionId: string },
    fallback?: GeoFeature,
  ) {
    const key = `${req.level}\0${req.regionId}`;
    if (key === appliedKey && !fallback) return;
    appliedKey = key;
    pendingKey = key;
    const token = ++loadToken;
    busy.value = true;
    errorText.value = "";
    const hosted = props.mapDataUrl?.trim().replace(/\/$/, "") ?? "";
    const loader = props.loadMap ??
      (hosted ? loadMapFrom(hosted) : defaultLoadMap);
    void loader({ level: req.level, regionId: req.regionId }).then(
      (data) => {
        if (token !== loadToken) return;
        shown.value = { level: req.level, regionId: req.regionId };
        map.value = data;
        zoom.value = { k: 1, tx: 0, ty: 0 };
        busy.value = false;
      },
      (err: unknown) => {
        if (token !== loadToken) return;
        if (fallback?.geometry) {
          shown.value = { level: req.level, regionId: req.regionId };
          map.value = { type: "FeatureCollection", features: [fallback] };
          zoom.value = { k: 1, tx: 0, ty: 0 };
          errorText.value = "";
          busy.value = false;
          return;
        }
        if (appliedKey === key) appliedKey = "";
        errorText.value = err instanceof Error ? err.message : "地图加载失败";
        busy.value = false;
      },
    );
  }

  function go(next: GeoDrill, fallback?: GeoFeature) {
    suppress += 1;
    try {
      pendingKey = `${next.level}\0${next.regionId}`;
      const cur = stack();
      const idx = cur.findIndex((item) =>
        item.level === next.level && item.regionId === next.regionId
      );
      stack.value = idx >= 0 ? cur.slice(0, idx + 1) : [...cur, next];
      if (innerLevel() !== next.level) innerLevel.value = next.level;
      if (innerRegionId() !== next.regionId) {
        innerRegionId.value = next.regionId;
      }
      if (innerName() !== next.name) innerName.value = next.name;
      props.onDrill?.(next);
      ensureLoad(next, fallback);
    } finally {
      suppress -= 1;
    }
  }

  // 同一轮里 level / regionId / name 会各写一次。等这一轮结束再对齐，避免用半截状态去拉地图。
  createEffect(() => {
    const level = controlled
      ? ((levelIsSignal ? readMaybeSignal(props.level) : untrack(innerLevel)) ??
        "world")
      : innerLevel();
    const regionId = controlled
      ? (regionIsSignal
        ? (readMaybeSignal(props.regionId) ?? "")
        : untrack(innerRegionId))
      : innerRegionId();
    const name = nameIsSignal
      ? (readMaybeSignal(props.regionName) ?? "")
      : (controlled ? untrack(innerName) : innerName());
    if (suppress > 0 || getDocument() == null) return;
    const ticket = ++alignEpoch;
    queueMicrotask(() => {
      if (ticket !== alignEpoch) return;
      untrack(() => {
        const key = `${level}\0${regionId}`;
        if (key === appliedKey || key === pendingKey) {
          patchLeafName(level, regionId, name);
          return;
        }
        stack.value = inferGeoStack(level, regionId, name);
        if (innerLevel() !== level) innerLevel.value = level;
        if (innerRegionId() !== regionId) innerRegionId.value = regionId;
        if (innerName() !== name) innerName.value = name;
        ensureLoad({ level, regionId });
      });
    });
  });

  const drawn = createMemo(() => {
    const data = map();
    if (!data) return null;
    const level = shown().level;
    return drawCollection(
      data,
      GEO_VIEW_W,
      GEO_VIEW_H,
      level === "world" ? -55 : undefined,
    );
  });

  const placed = createMemo(() => {
    const picture = drawn();
    const points = readMaybeSignal(props.points) ?? EMPTY_POINTS;
    if (!picture) return [] as PlacedDot[];
    const inside: GeoScatterPoint[] = [];
    for (const point of points) {
      if (!Number.isFinite(point.lng) || !Number.isFinite(point.lat)) continue;
      let hit = false;
      for (const region of picture.regions) {
        const box = region.box;
        if (
          box.minLng <= box.maxLng &&
          (point.lng < box.minLng || point.lng > box.maxLng ||
            point.lat < box.minLat || point.lat > box.maxLat)
        ) {
          continue;
        }
        if (pointInGeometry(point.lng, point.lat, region.geometry)) {
          hit = true;
          break;
        }
      }
      if (hit) inside.push(point);
    }
    const radii = pointRadii(inside);
    const dots: PlacedDot[] = [];
    for (let i = 0; i < inside.length; i++) {
      const point = inside[i];
      const xy = projectToView(point.lng, point.lat, picture.fit);
      dots.push({
        id: point.id ?? `${point.name}-${i}`,
        point,
        x: xy.x,
        y: xy.y,
        r: radii[i] ?? 4.5,
      });
    }
    return dots;
  });

  function zoomAbout(px: number, py: number, factor: number) {
    const z = zoom();
    const nextK = clampZoom(z.k * factor);
    const ratio = nextK / z.k;
    zoom.value = {
      k: nextK,
      tx: px - ratio * (px - z.tx),
      ty: py - ratio * (py - z.ty),
    };
  }

  function bindSvg(el: SVGSVGElement | null) {
    detachWheel?.();
    detachWheel = null;
    if (!el) return;
    const onWheel = (ev: WheelEvent) => {
      ev.preventDefault();
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const px = ((ev.clientX - rect.left) / rect.width) * GEO_VIEW_W;
      const py = ((ev.clientY - rect.top) / rect.height) * GEO_VIEW_H;
      const delta = ev.deltaMode === 1 ? ev.deltaY * 16 : ev.deltaY;
      const raw = Math.exp(-delta * 0.0016);
      const factor = Math.max(0.82, Math.min(1.22, raw));
      zoomAbout(px, py, factor);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    detachWheel = () => el.removeEventListener("wheel", onWheel);
  }

  function isSvgRoot(el: EventTarget | null): el is SVGSVGElement {
    if (!el || typeof el !== "object") return false;
    const tag = (el as { tagName?: string }).tagName;
    return typeof tag === "string" && tag.toLowerCase() === "svg";
  }

  function attrOf(node: EventTarget, name: string): string {
    const read = (node as { getAttribute?: (key: string) => string | null })
      .getAttribute;
    if (typeof read !== "function") return "";
    return read.call(node, name) ?? "";
  }

  function pressHit(ev: Event): { regionKey: string; pointId: string } {
    const nodes: EventTarget[] = [];
    if (typeof ev.composedPath === "function") {
      const path = ev.composedPath();
      if (path.length > 0) nodes.push(...path);
    }
    if (nodes.length === 0 && ev.target instanceof Node) {
      let node: Node | null = ev.target;
      while (node) {
        nodes.push(node);
        node = node.parentNode;
      }
    }
    let regionKey = "";
    let pointId = "";
    for (const node of nodes) {
      if (!pointId) pointId = attrOf(node, "data-geo-point");
      if (!regionKey) regionKey = attrOf(node, "data-region");
    }
    return { regionKey, pointId };
  }

  function showHover(ev: PointerEvent) {
    const hit = pressHit(ev);
    let label = "";
    if (hit.pointId) {
      const dot = placed().find((item) => item.id === hit.pointId);
      if (dot) label = pointText(dot.point);
    }
    if (!label && hit.regionKey) {
      const region = drawn()?.regions.find((item) =>
        item.key === hit.regionKey
      );
      if (region) {
        label = isChinaFeature(region.properties) ? "中国" : region.name;
      }
    }
    readout.value = label;
    const nodes = typeof ev.composedPath === "function"
      ? ev.composedPath()
      : [];
    const svg = nodes.find((node) => isSvgRoot(node)) ??
      (isSvgRoot(ev.currentTarget) ? ev.currentTarget : null);
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const width = rect.width > 0 ? rect.width : GEO_VIEW_W;
    const height = rect.height > 0 ? rect.height : GEO_VIEW_H;
    const x = rect.width > 0 ? ev.clientX - rect.left : ev.clientX;
    const y = rect.height > 0 ? ev.clientY - rect.top : ev.clientY;
    hoverAt.value = {
      x: Math.max(0, Math.min(width, x)),
      y: Math.max(0, Math.min(height, y)),
      flip: x > width * 0.62,
    };
  }

  function activateRegion(
    region: NonNullable<ReturnType<typeof drawn>>["regions"][number],
  ) {
    const picture = drawn();
    const siblings = picture?.regions.map((item) => item.feature) ??
      [region.feature];
    const next = drillTarget(
      shown().level,
      region.feature,
      shown().regionId,
      siblings,
    );
    if (!next) {
      readout.value = region.name;
      return;
    }
    readout.value = "";
    go(next, region.feature);
  }

  function onPointerDown(ev: PointerEvent) {
    if (ev.button !== 0) return;
    const el = ev.currentTarget;
    if (!isSvgRoot(el)) return;
    const hit = pressHit(ev);
    drag.on = true;
    drag.id = ev.pointerId;
    drag.sx = ev.clientX;
    drag.sy = ev.clientY;
    const z = zoom();
    drag.tx = z.tx;
    drag.ty = z.ty;
    drag.moved = false;
    drag.regionKey = hit.regionKey;
    drag.pointId = hit.pointId;
  }

  function onPointerMove(ev: PointerEvent) {
    const dragging = drag.on && ev.pointerId === drag.id;
    if (!dragging) {
      showHover(ev);
      return;
    }
    const dx = ev.clientX - drag.sx;
    const dy = ev.clientY - drag.sy;
    // 4px 以内当点击。提前平移会把国家从光标下挪走。
    if (dx * dx + dy * dy <= 16) {
      showHover(ev);
      return;
    }
    const startDrag = !drag.moved;
    drag.moved = true;
    const el = ev.currentTarget;
    if (!isSvgRoot(el)) return;
    if (startDrag) {
      const capture = (el as { setPointerCapture?: (id: number) => void })
        .setPointerCapture;
      if (typeof capture === "function") {
        try {
          capture.call(el, ev.pointerId);
        } catch {
          // 测试环境里指针不一定处于活动状态。
        }
      }
    }
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const z = zoom();
    zoom.value = {
      k: z.k,
      tx: drag.tx + (dx / rect.width) * GEO_VIEW_W,
      ty: drag.ty + (dy / rect.height) * GEO_VIEW_H,
    };
  }

  function endPointer(ev: PointerEvent, activate: boolean) {
    if (!drag.on || ev.pointerId !== drag.id) return;
    const moved = drag.moved;
    const regionKey = drag.regionKey;
    const pointId = drag.pointId;
    drag.on = false;
    drag.regionKey = "";
    drag.pointId = "";
    if (moved) {
      eatClick = true;
      return;
    }
    if (!activate) return;
    if (pointId) {
      const dot = placed().find((item) => item.id === pointId);
      if (!dot) return;
      eatClick = true;
      readout.value = pointText(dot.point);
      props.onPointClick?.(dot.point);
      return;
    }
    if (!regionKey) return;
    const region = drawn()?.regions.find((item) => item.key === regionKey);
    if (!region) return;
    // 地图换成下一级后，跟随而来的 click 会打在新的省界上，必须吃掉。
    eatClick = true;
    activateRegion(region);
  }

  function onPointerUp(ev: PointerEvent) {
    endPointer(ev, true);
  }

  function onPointerCancel(ev: PointerEvent) {
    endPointer(ev, false);
  }

  function onPointerLeave() {
    if (drag.on) return;
    readout.value = "";
  }

  function clickRegion(
    region: NonNullable<ReturnType<typeof drawn>>["regions"][number],
    ev: MouseEvent,
  ) {
    // happy-dom 会在 pointerup 监听之前先发出 click。拖过阈值时 moved 已经是真，这次点击不能下钻。
    if (eatClick || drag.moved) {
      eatClick = false;
      ev.stopPropagation();
      return;
    }
    activateRegion(region);
  }

  function clickPoint(dot: PlacedDot, ev: MouseEvent) {
    ev.stopPropagation();
    if (eatClick || drag.moved) {
      eatClick = false;
      return;
    }
    readout.value = pointText(dot.point);
    props.onPointClick?.(dot.point);
  }

  return (
    <div
      class={twMerge(
        "flex w-full select-none flex-col overflow-hidden rounded-lg border border-slate-200 bg-white text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100",
        props.class,
      )}
      style={{ height: `${props.height ?? 480}px` }}
    >
      <div class="flex items-center justify-between gap-2 border-b border-slate-200 px-3 py-2 dark:border-slate-700">
        <div class="flex min-w-0 flex-wrap items-center gap-1 text-sm">
          {() => {
            const items = stack();
            return items.map((item, i) => {
              const last = i === items.length - 1;
              return (
                <span
                  key={`${item.level}-${item.regionId}`}
                  class="inline-flex items-center gap-1"
                >
                  {i > 0 ? <span class="text-slate-300">/</span> : null}
                  <button
                    type="button"
                    disabled={last}
                    class={last
                      ? "font-medium text-slate-900 disabled:cursor-default disabled:opacity-100 dark:text-slate-100"
                      : "text-indigo-600 hover:underline dark:text-indigo-300"}
                    onClick={() => {
                      const crumb = stack()[i];
                      if (!crumb || i === stack().length - 1) return;
                      go(crumb);
                    }}
                  >
                    {item.name}
                  </button>
                </span>
              );
            });
          }}
        </div>
        <div class="flex shrink-0 items-center gap-1">
          <button
            type="button"
            class={TOOL_BTN}
            aria-label="缩小"
            onClick={() => zoomAbout(GEO_VIEW_W / 2, GEO_VIEW_H / 2, 1 / 1.25)}
          >
            −
          </button>
          <button
            type="button"
            class={TOOL_BTN}
            aria-label="放大"
            onClick={() => zoomAbout(GEO_VIEW_W / 2, GEO_VIEW_H / 2, 1.25)}
          >
            +
          </button>
          <button
            type="button"
            class={TOOL_BTN}
            onClick={() => {
              zoom.value = { k: 1, tx: 0, ty: 0 };
            }}
          >
            复位
          </button>
        </div>
      </div>
      <div class="flex h-7 items-center px-3 text-xs text-slate-500 dark:text-slate-400">
        {() => {
          const err = errorText();
          if (err) return <span class="text-rose-600">{err}</span>;
          if (busy() && map() == null) return <span>正在加载地图…</span>;
          const label = readout();
          return (
            <span
              class={label ? "text-slate-800 dark:text-slate-100" : undefined}
            >
              {label ||
                (shown().level === "county"
                  ? "这一层是县、区或镇，只显示下一级分界线，不再下钻。滚轮缩放，拖拽平移"
                  : "移到区域上查看名称。滚轮缩放，拖拽平移，点击下钻")}
            </span>
          );
        }}
      </div>
      <div class="relative min-h-0 w-full flex-1">
        <svg
          ref={(el: SVGSVGElement | null) => bindSvg(el)}
          class="h-full w-full touch-none bg-sky-100 dark:bg-slate-900"
          viewBox={`0 0 ${GEO_VIEW_W} ${GEO_VIEW_H}`}
          role="img"
          aria-label="地理散点图"
          data-dreamer-geo-scatter=""
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerCancel}
          onPointerLeave={onPointerLeave}
          onClick={() => {
            if (eatClick) eatClick = false;
          }}
        >
          {() => {
            const picture = drawn();
            if (!picture) return null;
            const dots = placed();
            const labelsAlways = dots.length <= 8;
            return (
              <g
                transform={() => {
                  const z = zoom();
                  return `translate(${z.tx} ${z.ty}) scale(${z.k})`;
                }}
              >
                {picture.regions.map((region) => (
                  <path
                    key={region.key}
                    d={region.d}
                    data-region={region.key}
                    class="cursor-pointer fill-slate-200 stroke-slate-500 hover:fill-indigo-200 dark:fill-slate-700 dark:stroke-slate-500 dark:hover:fill-indigo-400/80"
                    stroke-width="1"
                    vector-effect="non-scaling-stroke"
                    onPointerEnter={(ev: PointerEvent) => showHover(ev)}
                    onClick={(ev: MouseEvent) => clickRegion(region, ev)}
                  >
                    <title>{region.name}</title>
                  </path>
                ))}
                {dots.map((dot) => (
                  <g
                    key={dot.id}
                    class="cursor-pointer"
                    data-geo-point={dot.id}
                    transform={() =>
                      `translate(${dot.x} ${dot.y}) scale(${1 / zoom().k})`}
                    onPointerEnter={(ev: PointerEvent) => showHover(ev)}
                    onClick={(ev: MouseEvent) => clickPoint(dot, ev)}
                  >
                    <circle
                      r={dot.r}
                      fill="#4f46e5"
                      fill-opacity="0.92"
                      stroke="#ffffff"
                      stroke-width="1.25"
                    />
                    <text
                      y={-(dot.r + 3)}
                      text-anchor="middle"
                      font-size="11"
                      fill="currentColor"
                      class="pointer-events-none fill-slate-800 dark:fill-slate-100"
                      opacity={() => (labelsAlways || zoom().k >= 2) ? 1 : 0}
                    >
                      {dot.point.name}
                    </text>
                  </g>
                ))}
              </g>
            );
          }}
          {() => {
            if (drawn()) return null;
            const err = errorText();
            const loading = busy();
            return (
              <text
                x={GEO_VIEW_W / 2}
                y={GEO_VIEW_H / 2}
                text-anchor="middle"
                font-size="16"
                fill="currentColor"
              >
                {err ||
                  (loading || map() == null ? "正在加载地图…" : "暂无地图")}
              </text>
            );
          }}
        </svg>
        {() => {
          const label = readout();
          if (!label) return null;
          const at = hoverAt();
          return (
            <div
              data-geo-hover=""
              class="pointer-events-none absolute z-10 whitespace-nowrap rounded bg-slate-900/90 px-2 py-1 text-xs text-white shadow"
              style={{
                left: `${at.x}px`,
                top: `${at.y}px`,
                transform: at.flip
                  ? "translate(calc(-100% - 12px), 14px)"
                  : "translate(12px, 14px)",
              }}
            >
              {label}
            </div>
          );
        }}
      </div>
    </div>
  );
}
