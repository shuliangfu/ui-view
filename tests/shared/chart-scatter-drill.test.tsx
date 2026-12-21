/** @jsxImportSource @dreamer/view */
/**
 * 地图点按必须下钻。按下就 setPointerCapture 时，浏览器会把 click 改投到 svg，国家路径收不到。
 */
import "./happy-dom-setup.ts";
import { createSignal, mount } from "@dreamer/view";
import { describe, expect, it } from "@dreamer/test";
import {
  ChartScatter,
  type GeoDrill,
  type GeoFeature,
  type GeoFeatureCollection,
  type GeoLevel,
  type GeoLoadRequest,
} from "../../src/shared/charts/ChartScatter.tsx";
import { ScatterRegionIds } from "../../docs/src/components/ScatterRegionIds.tsx";

function box(
  properties: Record<string, unknown>,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): GeoFeature {
  return {
    type: "Feature",
    properties,
    geometry: {
      type: "Polygon",
      coordinates: [[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]],
    },
  };
}

function collection(features: GeoFeature[]): GeoFeatureCollection {
  return { type: "FeatureCollection", features };
}

const world = collection([
  box({ ADM0_A3: "CHN", NAME: "China" }, 100, 20, 120, 40),
  box({ ADM0_A3: "JPN", NAME: "Japan" }, 130, 30, 145, 45),
]);
const china = collection([
  box({ adcode: 440000, name: "广东省" }, 109, 20, 118, 26),
  box({ adcode: 110000, name: "北京市" }, 115, 39, 117, 41),
]);
const guangdong = collection([
  box({ adcode: 440100, name: "广州市" }, 112, 22, 114, 24),
  box({ adcode: 440300, name: "深圳市" }, 114, 22.4, 115, 23),
]);
const guangzhou = collection([
  box({ adcode: 440106, name: "天河区" }, 112.2, 22.2, 113, 22.8),
]);

function loadMap(req: GeoLoadRequest): Promise<GeoFeatureCollection> {
  if (req.level === "world" || req.regionId === "") {
    return Promise.resolve(world);
  }
  if (req.regionId === "100000") return Promise.resolve(china);
  if (req.regionId === "440000") return Promise.resolve(guangdong);
  if (req.regionId === "440100") return Promise.resolve(guangzhou);
  if (req.regionId === "440106") return Promise.resolve(guangzhou);
  return Promise.resolve(collection([]));
}

function pointer(type: string, x: number, y: number): MouseEvent {
  return Object.assign(
    new MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      button: 0,
      clientX: x,
      clientY: y,
    }),
    { pointerId: 1 },
  );
}

async function waitFor(read: () => boolean): Promise<void> {
  for (let i = 0; i < 30; i++) {
    if (read()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("timed out waiting for the map");
}

function pathNamed(root: ParentNode, name: string): SVGPathElement | null {
  return [...root.querySelectorAll("path")].find((path) =>
    path.querySelector("title")?.textContent === name
  ) ?? null;
}

describe("ChartScatter click drill", () => {
  it("点中国进入中国，点广东进入广东，点广州进入广州，点天河进入天河，且点按不捕获指针", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const drills: GeoDrill[] = [];
    const stop = mount(
      () => (
        <ChartScatter
          loadMap={loadMap}
          onDrill={(drill) => drills.push(drill)}
        />
      ),
      host,
    );
    try {
      await waitFor(() => host.querySelectorAll("path").length === 2);
      const svg = host.querySelector("svg")!;
      let captures = 0;
      svg.setPointerCapture = () => {
        captures++;
      };
      const press = (name: string) => {
        const path = pathNamed(host, name);
        if (!path) throw new Error(`missing region ${name}`);
        path.dispatchEvent(pointer("pointerdown", 20, 20));
        path.dispatchEvent(pointer("pointerup", 20, 20));
        // 浏览器在按下捕获指针后，click 落在 svg 上，不再落在 path 上。
        svg.dispatchEvent(
          new MouseEvent("click", { bubbles: true, button: 0 }),
        );
      };

      press("China");
      expect(captures).toBe(0);
      expect(drills).toEqual([
        { level: "country", regionId: "100000", name: "中国" },
      ]);

      await waitFor(() => pathNamed(host, "广东省") != null);
      press("广东省");
      expect(drills[1]).toEqual({
        level: "province",
        regionId: "440000",
        name: "广东省",
      });

      await waitFor(() => pathNamed(host, "广州市") != null);
      press("广州市");
      expect(drills[2]).toEqual({
        level: "city",
        regionId: "440100",
        name: "广州市",
      });

      await waitFor(() => pathNamed(host, "天河区") != null);
      press("天河区");
      expect(drills[3]).toEqual({
        level: "county",
        regionId: "440106",
        name: "天河区",
      });
      await new Promise((resolve) => setTimeout(resolve, 20));
      press("天河区");
      expect(drills.length).toBe(4);
      expect(captures).toBe(0);
    } finally {
      stop();
      host.remove();
    }
  });

  it("悬停世界显示国家，进入该国后悬停显示省", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const stop = mount(
      () => <ChartScatter loadMap={loadMap} />,
      host,
    );
    try {
      await waitFor(() => pathNamed(host, "Japan") != null);
      const japan = pathNamed(host, "Japan");
      const china = pathNamed(host, "China");
      if (!japan || !china) throw new Error("missing world map");
      japan.dispatchEvent(pointer("pointermove", 12, 16));
      await waitFor(() =>
        host.querySelector("[data-geo-hover]")?.textContent === "Japan"
      );
      china.dispatchEvent(pointer("pointermove", 20, 24));
      await waitFor(() =>
        host.querySelector("[data-geo-hover]")?.textContent === "中国"
      );

      china.dispatchEvent(pointer("pointerdown", 20, 24));
      china.dispatchEvent(pointer("pointerup", 20, 24));
      await waitFor(() => pathNamed(host, "广东省") != null);
      const gd = pathNamed(host, "广东省");
      if (!gd) throw new Error("missing 广东省");
      gd.dispatchEvent(pointer("pointermove", 18, 22));
      await waitFor(() =>
        host.querySelector("[data-geo-hover]")?.textContent === "广东省"
      );

      const svg = host.querySelector("svg");
      if (!svg) throw new Error("missing svg");
      svg.dispatchEvent(new MouseEvent("pointerleave", { bubbles: false }));
      await waitFor(() => host.querySelector("[data-geo-hover]") == null);
    } finally {
      stop();
      host.remove();
    }
  });

  it("文档页那种受控信号下，点中国仍然进入中国", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const level = createSignal<GeoLevel>("world");
    const regionId = createSignal("");
    const regionName = createSignal("世界");
    const stop = mount(
      () => (
        <ChartScatter
          level={level}
          regionId={regionId}
          regionName={regionName}
          loadMap={loadMap}
          onDrill={(drill) => {
            level.value = drill.level;
            regionId.value = drill.regionId;
            regionName.value = drill.name;
          }}
        />
      ),
      host,
    );
    try {
      await waitFor(() => pathNamed(host, "China") != null);
      const path = pathNamed(host, "China");
      const svg = host.querySelector("svg");
      if (!path || !svg) throw new Error("missing map");
      path.dispatchEvent(pointer("pointerdown", 20, 20));
      path.dispatchEvent(pointer("pointerup", 22, 21));
      svg.dispatchEvent(new MouseEvent("click", { bubbles: true, button: 0 }));
      expect(level()).toBe("country");
      expect(regionId()).toBe("100000");
      expect(regionName()).toBe("中国");
      await waitFor(() => pathNamed(host, "广东省") != null);
      const crumb = [...host.querySelectorAll("button")].map((button) =>
        button.textContent?.trim()
      );
      expect(crumb).toContain("中国");
    } finally {
      stop();
      host.remove();
    }
  });

  it("外部按钮写入信号会把受控地图切到该地区", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const level = createSignal<GeoLevel>("world");
    const regionId = createSignal("");
    const regionName = createSignal("世界");
    const stop = mount(
      () => (
        <div>
          <ChartScatter
            level={level}
            regionId={regionId}
            regionName={regionName}
            loadMap={loadMap}
          />
          {() => (
            <table>
              <tbody>
                <tr>
                  <td>
                    <button
                      type="button"
                      onClick={() => {
                        level.value = "country";
                        regionId.value = "100000";
                        regionName.value = "中国";
                      }}
                    >
                      查看
                    </button>
                  </td>
                </tr>
              </tbody>
            </table>
          )}
        </div>
      ),
      host,
    );
    try {
      await waitFor(() => pathNamed(host, "China") != null);
      const button = [...host.querySelectorAll("button")].find((item) =>
        item.textContent?.trim() === "查看"
      );
      if (!button) throw new Error("missing 查看");
      button.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      expect(level()).toBe("country");
      expect(regionId()).toBe("100000");
      await waitFor(() => pathNamed(host, "广东省") != null);
      const crumb = [...host.querySelectorAll("button")].map((item) =>
        item.textContent?.trim()
      );
      expect(crumb).toContain("中国");
    } finally {
      stop();
      host.remove();
    }
  });

  it("regionId 表的查看列出下一级全部 id", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const previous = globalThis.fetch;
    globalThis.fetch = ((input: RequestInfo | URL) => {
      const url = String(input);
      const body = url.includes("440100")
        ? guangzhou
        : url.includes("440000")
        ? guangdong
        : url.includes("100000")
        ? china
        : world;
      return Promise.resolve(
        new Response(JSON.stringify(body), { status: 200 }),
      );
    }) as typeof fetch;
    const stop = mount(() => <ScatterRegionIds />, host);
    const viewIn = (label: string): HTMLButtonElement | undefined =>
      [...host.querySelectorAll("button")].find((button) => {
        const row = button.closest("tr");
        return button.textContent?.trim() === "查看" &&
          (row?.textContent ?? "").includes(label);
      });
    const rowText = (): string =>
      [...host.querySelectorAll("tbody tr")].map((row) => row.textContent ?? "")
        .join("\n");
    try {
      await waitFor(() => viewIn("中国") != null);
      const worldRow = [...host.querySelectorAll("tbody tr")].find((row) =>
        (row.textContent ?? "").includes("世界")
      );
      expect(worldRow?.textContent ?? "").not.toContain("查看");
      viewIn("中国")!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await waitFor(() =>
        rowText().includes("440000") && rowText().includes("110000")
      );
      expect(rowText()).toContain("广东省");
      expect(rowText()).toContain("北京市");
      viewIn("广东省")!.dispatchEvent(
        new MouseEvent("click", { bubbles: true }),
      );
      await waitFor(() =>
        rowText().includes("440100") && rowText().includes("440300")
      );
      expect(rowText()).toContain("广州市");
      expect(rowText()).toContain("深圳市");
      viewIn("广州市")!.dispatchEvent(
        new MouseEvent("click", { bubbles: true }),
      );
      await waitFor(() => rowText().includes("440106"));
      expect(rowText()).toContain("天河区");
      const countyRow = [...host.querySelectorAll("tbody tr")].find((row) =>
        (row.textContent ?? "").includes("440106")
      );
      expect(countyRow?.textContent ?? "").not.toContain("查看");
    } finally {
      stop();
      host.remove();
      globalThis.fetch = previous;
    }
  });

  it("拖过 4 像素只平移，不进入下一级", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const drills: GeoDrill[] = [];
    const stop = mount(
      () => (
        <ChartScatter
          loadMap={loadMap}
          onDrill={(drill) => drills.push(drill)}
        />
      ),
      host,
    );
    try {
      await waitFor(() => host.querySelectorAll("path").length === 2);
      const svg = host.querySelector("svg")!;
      let captures = 0;
      svg.setPointerCapture = () => {
        captures++;
      };
      const path = pathNamed(host, "China");
      if (!path) throw new Error("missing region China");
      path.dispatchEvent(pointer("pointerdown", 10, 10));
      path.dispatchEvent(pointer("pointermove", 40, 10));
      path.dispatchEvent(pointer("pointerup", 40, 10));
      path.dispatchEvent(new MouseEvent("click", { bubbles: true, button: 0 }));
      expect(captures).toBe(1);
      expect(drills).toEqual([]);
    } finally {
      stop();
      host.remove();
    }
  });
});
