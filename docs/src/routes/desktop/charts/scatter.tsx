/**
 * ChartScatter 地理散点图文档页
 * 路由: /desktop/charts/scatter
 */

import { createSignal, getDocument } from "@dreamer/view";
import { Paragraph, Title } from "@dreamer/ui-view/basic";
import { CodeBlock } from "@dreamer/ui-view/data-display";
import {
  ChartScatter,
  defaultLoadMap,
  type GeoFeatureCollection,
  loadMapFrom,
} from "@dreamer/ui-view/charts";
import type {
  GeoDrill,
  GeoLevel,
  GeoLoadRequest,
  GeoScatterPoint,
} from "@dreamer/ui-view/charts";
import { DOCS_DEMO_CODE_MAX_HEIGHT } from "../../../components/DocsDemo.tsx";
import { GeoDataPicker } from "../../../components/GeoDataPicker.tsx";
import { ScatterRegionIds } from "../../../components/ScatterRegionIds.tsx";

const DEMO_POINTS: readonly GeoScatterPoint[] = [
  { name: "北京", lng: 116.4074, lat: 39.9042, value: 2184 },
  { name: "上海", lng: 121.4737, lat: 31.2304, value: 2487 },
  { name: "广州", lng: 113.2644, lat: 23.1291, value: 1868 },
  { name: "深圳", lng: 114.0579, lat: 22.5431, value: 1756 },
  { name: "成都", lng: 104.0665, lat: 30.5723, value: 2094 },
  { name: "西安", lng: 108.9398, lat: 34.3416, value: 1295 },
  { name: "纽约", lng: -74.006, lat: 40.7128, value: 880 },
  { name: "伦敦", lng: -0.1276, lat: 51.5072, value: 900 },
  { name: "巴黎", lng: 2.3522, lat: 48.8566, value: 210 },
  { name: "东京", lng: 139.6917, lat: 35.6895, value: 1396 },
  { name: "新加坡", lng: 103.8198, lat: 1.3521, value: 570 },
  { name: "悉尼", lng: 151.2093, lat: -33.8688, value: 530 },
];

const LOCAL_GEO = "/assets/geo";
const localMap = loadMapFrom(LOCAL_GEO);

/** 本站 assets 里已经有的文件直接用。还没下完或某个区域没有文件时，再回退 CDN。 */
function loadDocsMap(req: GeoLoadRequest): Promise<GeoFeatureCollection> {
  return localMap(req).catch(() => defaultLoadMap(req));
}

const importCode = `import { createSignal } from "@dreamer/view";
import { ChartScatter } from "@dreamer/ui-view/charts";

const level = createSignal("world");
const regionId = createSignal("");
const regionName = createSignal("世界");

<ChartScatter
  mapDataUrl="/assets/geo"
  level={level}
  regionId={regionId}
  regionName={regionName}
  points={points}
  class="h-[480px] w-full"
  onDrill={(v) => {
    level.value = v.level;
    regionId.value = v.regionId;
    regionName.value = v.name;
  }}
/>`;

const exampleCode =
  `<button type="button" onClick={() => open("world", "", "世界")}>世界</button>
<button type="button" onClick={() => open("country", "100000", "中国")}>中国</button>
<button type="button" onClick={() => open("province", "440000", "广东")}>广东</button>
<ChartScatter
  level={level}
  regionId={regionId}
  regionName={regionName}
  points={points}
  onDrill={(v) => open(v.level, v.regionId, v.name)}
/>`;

interface ApiRow {
  name: string;
  type: string;
  default: string;
  description: string;
}

const API_ROWS: ApiRow[] = [
  {
    name: "points",
    type: "GeoScatterPoint[] | Signal",
    default: "[]",
    description: "经纬度点。不在当前区域面内的不画。value 映射半径",
  },
  {
    name: "level",
    type: '"world" | "country" | "province" | "city" | "county" | Signal',
    default: "world",
    description: "显示层级。与 regionId 传 Signal 时受控",
  },
  {
    name: "regionId",
    type: "string | Signal",
    default: '""',
    description:
      "世界用空串。国家、省、市和市的下一级 id 见下方对照表，点开后复制",
  },
  {
    name: "regionName",
    type: "string | Signal",
    default: "世界",
    description: "面包屑上的名字",
  },
  {
    name: "mapDataUrl",
    type: "string",
    default: "CDN",
    description:
      "改从自己的网站读地图。目录结构和本站 /assets/geo 相同，例如 https://example.com/geo。不传则用 CDN",
  },
  {
    name: "loadMap",
    type: "(req) => Promise<FeatureCollection>",
    default: "-",
    description: "完全替换加载过程。与 mapDataUrl 同时传时以 loadMap 为准",
  },
  {
    name: "onDrill",
    type: "(drill) => void",
    default: "-",
    description: "点击国家、省、市或市的下一级时回调。市的下一级不再往下钻",
  },
  {
    name: "onPointClick",
    type: "(point) => void",
    default: "-",
    description: "点击散点",
  },
  {
    name: "class",
    type: "string",
    default: "-",
    description: "容器 class",
  },
  {
    name: "height",
    type: "number",
    default: "480",
    description: "画布高度（像素）",
  },
];

const JUMP =
  "rounded-md border border-slate-200 bg-white px-3 py-1 text-sm text-slate-700 hover:border-indigo-400 hover:text-indigo-600 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200";

/** 路由元数据：浏览器 <title> / SEO（dweb resolveMetadata） */
export const metadata = {
  title: "ChartScatter 散点地图 · ui-view",
};

export default function ChartsScatter() {
  const level = createSignal<GeoLevel>("world");
  const regionId = createSignal("");
  const regionName = createSignal("世界");

  const open = (nextLevel: GeoLevel, id: string, name: string) => {
    level.value = nextLevel;
    regionId.value = id;
    regionName.value = name;
    getDocument()?.getElementById("scatter-demo")?.scrollIntoView({
      behavior: "smooth",
      block: "start",
    });
  };

  return (
    <div class="space-y-10">
      <section>
        <Title level={1}>ChartScatter 散点地图</Title>
        <Paragraph class="mt-2">
          地理散点图：鼠标移到区域上会显示这一级的名称，世界是国家，国家是省，省是市，市的下一级是区、县或镇。滚轮缩放，拖拽平移。点国家进入该国，点省进入该省，点市进入该市，再点进入市的下一级。这一层不再下钻，但会画出乡镇或街道的分界线，移上去能看到名称。也可以用
          regionId 直接指定。全部 id
          见下方对照表。点只画在当前区域面内，所以打开广东时只剩广州和深圳，打开广州时只剩广州。地图数据放在本站
          /assets/geo，也可下载后放到自己的网站，用 mapDataUrl 指向该目录。
        </Paragraph>
      </section>

      <section class="space-y-3">
        <Title level={2}>引入</Title>
        <CodeBlock
          title="代码示例"
          code={importCode}
          language="tsx"
          showLineNumbers
          wrapLongLines
          maxHeight={DOCS_DEMO_CODE_MAX_HEIGHT}
        />
      </section>

      <section class="space-y-8">
        <Title level={2}>示例</Title>
        <div id="scatter-demo" class="scroll-mt-24 space-y-4">
          <Title level={3}>世界 / 中国 / 广东</Title>
          <div class="mb-3 flex flex-wrap gap-2">
            <button
              type="button"
              class={JUMP}
              onClick={() => open("world", "", "世界")}
            >
              世界
            </button>
            <button
              type="button"
              class={JUMP}
              onClick={() => open("country", "100000", "中国")}
            >
              中国
            </button>
            <button
              type="button"
              class={JUMP}
              onClick={() => open("province", "440000", "广东")}
            >
              广东
            </button>
          </div>
          <ChartScatter
            level={level}
            regionId={regionId}
            regionName={regionName}
            points={DEMO_POINTS}
            class="w-full"
            loadMap={loadDocsMap}
            onDrill={(v: GeoDrill) => open(v.level, v.regionId, v.name)}
          />
          <Paragraph class="text-sm text-slate-500 dark:text-slate-400">
            点的大小是示例数值，不是实时数据。滚轮以光标为中心缩放。
          </Paragraph>
          <CodeBlock
            title="代码示例"
            code={exampleCode}
            language="tsx"
            showLineNumbers
            copyable
            wrapLongLines
            maxHeight={DOCS_DEMO_CODE_MAX_HEIGHT}
          />
        </div>
      </section>

      <section class="space-y-3">
        <Title level={2}>地图数据</Title>
        <Paragraph>
          地图文件在文档站 /assets/geo。世界是 world.json，中国用 6 位代码，例如
          440000.json、430529.json。其他国家用 ISO3，省和市分成子目录，例如
          USA/California.json。把选中的文件解压到自己的网站后，用 mapDataUrl
          指向该目录，组件就不再访问 CDN。
        </Paragraph>
        <CodeBlock
          title="改读自己的网站"
          code={`<ChartScatter mapDataUrl="https://example.com/geo" />`}
          language="tsx"
          showLineNumbers
          copyable
        />
        <Paragraph>
          本页示例先读 /assets/geo，某个文件还没有时才回退 CDN。
        </Paragraph>
        <GeoDataPicker />
      </section>

      <section class="space-y-3">
        <Title level={2}>API</Title>
        <Paragraph class="text-sm text-slate-600 dark:text-slate-400">
          组件接收以下属性。
        </Paragraph>
        <div class="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-600">
          <table class="w-full min-w-lg text-sm">
            <thead>
              <tr class="border-b border-slate-200 bg-slate-50 dark:border-slate-600 dark:bg-slate-800/80">
                <th class="px-4 py-3 text-left font-medium text-slate-900 dark:text-slate-100">
                  属性
                </th>
                <th class="px-4 py-3 text-left font-medium text-slate-900 dark:text-slate-100">
                  类型
                </th>
                <th class="px-4 py-3 text-left font-medium text-slate-900 dark:text-slate-100">
                  默认值
                </th>
                <th class="px-4 py-3 text-left font-medium text-slate-900 dark:text-slate-100">
                  说明
                </th>
              </tr>
            </thead>
            <tbody>
              {API_ROWS.map((row) => (
                <tr
                  key={row.name}
                  class="border-b border-slate-100 dark:border-slate-700 last:border-b-0"
                >
                  <td class="px-4 py-2.5 font-mono text-slate-700 dark:text-slate-300">
                    {row.name}
                  </td>
                  <td class="px-4 py-2.5 text-slate-600 dark:text-slate-400">
                    {row.type}
                  </td>
                  <td class="px-4 py-2.5 text-slate-600 dark:text-slate-400">
                    {row.default}
                  </td>
                  <td class="px-4 py-2.5 text-slate-600 dark:text-slate-400">
                    {row.description}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section class="space-y-3">
        <Title level={2}>regionId</Title>
        <Paragraph class="text-sm text-slate-600 dark:text-slate-400">
          世界用空串。中国是 100000，也认
          CHN、CN、中国。中国的省、市和市的下一级都是 6 位行政区划代码，例如广东
          440000、广州 440100、天河
          440106。市的下一级不区分区、县、镇，数据里有哪一级就列出哪一级。其他国家用
          ISO3，省和市在后面加冒号和名称，例如
          USA:California，没有再下一级。点国家名或「查看」列出该国全部省
          id，点省名或「查看」列出该省全部市
          id，点市名或「查看」列出该市全部下一级
          id。列表和上面的地图用同一套数据。
        </Paragraph>
        <ScatterRegionIds loadMap={loadDocsMap} />
      </section>
    </div>
  );
}
