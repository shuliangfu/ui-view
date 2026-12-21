/**
 * 地理散点图纯逻辑：投影、点在面内、下钻目标、GeoJSON 归一。
 */
import { describe, expect, it } from "@dreamer/test";
import {
  asFeatureCollection,
  chinaTownUrl,
  geoDataPath,
  normalizeGeoRequest,
  townFeatures,
} from "../../src/shared/charts/geo-map-source.ts";
import { featuresWithin } from "../../src/shared/charts/geo-project.ts";
import {
  childEntries,
  countryEntries,
  drillTarget,
  subregionRows,
} from "../../src/shared/charts/geo-region-id.ts";
import {
  drawCollection,
  featureKey,
  fitProjectedBox,
  inferGeoStack,
  isChinaFeature,
  isChinaId,
  MERCATOR_MAX_LAT,
  pointInGeometry,
  pointInRing,
  projectMercator,
} from "../../src/shared/charts/geo-project.ts";

const SQUARE = [
  [0, 0],
  [10, 0],
  [10, 10],
  [0, 10],
  [0, 0],
];

describe("projectMercator", () => {
  it("赤道经度 0 落在 (0.5, 0.5)，北纬 y 更小", () => {
    const origin = projectMercator(0, 0);
    expect(origin.x).toBeCloseTo(0.5);
    expect(origin.y).toBeCloseTo(0.5);
    expect(projectMercator(180, 0).x).toBeCloseTo(1);
    expect(projectMercator(-180, 0).x).toBeCloseTo(0);
    expect(projectMercator(0, 45).y).toBeLessThan(0.5);
  });

  it("超出墨卡托纬度上限时与边界同值", () => {
    expect(projectMercator(0, 90).y).toBeCloseTo(
      projectMercator(0, MERCATOR_MAX_LAT).y,
    );
  });
});

describe("pointInRing / pointInGeometry", () => {
  it("方框内为真，框外为假，洞内为假", () => {
    expect(pointInRing(5, 5, SQUARE)).toBe(true);
    expect(pointInRing(15, 5, SQUARE)).toBe(false);
    const holed = {
      type: "Polygon",
      coordinates: [
        SQUARE,
        [[4, 4], [6, 4], [6, 6], [4, 6], [4, 4]],
      ],
    };
    expect(pointInGeometry(1, 1, holed)).toBe(true);
    expect(pointInGeometry(5, 5, holed)).toBe(false);
  });

  it("MultiPolygon 命中其中一块即可", () => {
    const multi = {
      type: "MultiPolygon",
      coordinates: [[
        [[20, 20], [30, 20], [30, 30], [20, 30], [20, 20]],
      ]],
    };
    expect(pointInGeometry(25, 25, multi)).toBe(true);
    expect(pointInGeometry(1, 1, multi)).toBe(false);
  });
});

describe("featureKey / drillTarget / inferGeoStack", () => {
  it("adcode 优先，ADM0_A3 跳过 -99", () => {
    expect(featureKey({ adcode: 440000, name: "广东省" })).toBe("440000");
    expect(featureKey({ ADM0_A3: "-99", ISO_A3: "USA", NAME: "United States" }))
      .toBe("USA");
  });

  it("世界点中国进入 100000，市进县，县不再下钻", () => {
    expect(isChinaId("CHN")).toBe(true);
    expect(isChinaId("中国")).toBe(true);
    expect(isChinaFeature({ ADM0_A3: "CHN", SOVEREIGNT: "China" })).toBe(true);
    const china = {
      type: "Feature" as const,
      properties: { ADM0_A3: "CHN", NAME: "China" },
    };
    const usa = {
      type: "Feature" as const,
      properties: { ADM0_A3: "USA", NAME: "United States" },
    };
    expect(drillTarget("world", china)).toEqual({
      level: "country",
      regionId: "100000",
      name: "中国",
    });
    expect(drillTarget("world", usa)).toEqual({
      level: "country",
      regionId: "USA",
      name: "United States",
    });
    const guangdong = {
      type: "Feature" as const,
      properties: { adcode: 440000, name: "广东省" },
    };
    const guangzhou = {
      type: "Feature" as const,
      properties: { adcode: 440100, name: "广州市" },
    };
    expect(drillTarget("country", guangdong, "100000", [guangdong])).toEqual({
      level: "province",
      regionId: "440000",
      name: "广东省",
    });
    expect(drillTarget("province", guangzhou, "440000", [guangzhou])).toEqual({
      level: "city",
      regionId: "440100",
      name: "广州市",
    });
    const tianhe = {
      type: "Feature" as const,
      properties: { adcode: 440106, name: "天河区" },
    };
    expect(drillTarget("city", tianhe, "440100", [tianhe])).toEqual({
      level: "county",
      regionId: "440106",
      name: "天河区",
    });
    expect(drillTarget("city", guangzhou, "440100", [guangzhou])).toBe(null);
    expect(drillTarget("county", tianhe, "440106", [tianhe])).toBe(null);
  });

  it("国家表把中国写成 100000，重名省用序号区分", () => {
    const rows = countryEntries({
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          properties: { ADM0_A3: "CHN", ADMIN: "China", NAME: "China" },
        },
        {
          type: "Feature",
          properties: { ADM0_A3: "USA", NAME: "United States" },
        },
      ],
    });
    expect(rows.map((row) => row.regionId).sort()).toEqual(["100000", "USA"]);
    expect(rows.find((row) => row.regionId === "100000")?.name).toBe("中国");
    const dupA = {
      type: "Feature" as const,
      properties: { shapeName: "A", shapeID: "1" },
    };
    const dupB = {
      type: "Feature" as const,
      properties: { shapeName: "A", shapeID: "2" },
    };
    expect(childEntries("USA", [dupA, dupB]).map((row) => row.regionId))
      .toEqual(["USA:A#1", "USA:A#2"]);
    expect(drillTarget("country", dupB, "USA", [dupA, dupB])?.regionId).toBe(
      "USA:A#2",
    );
    const tianhe = {
      type: "Feature" as const,
      properties: { adcode: 440106, name: "天河区" },
    };
    expect(
      subregionRows("440100", {
        type: "FeatureCollection",
        features: [tianhe],
      }).map((row) => row.regionId),
    ).toEqual(["440106"]);
    expect(subregionRows("440106", {
      type: "FeatureCollection",
      features: [tianhe],
    })).toEqual([]);
  });

  it("直接打开广东时面包屑是世界 / 中国 / 广东", () => {
    expect(inferGeoStack("province", "440000", "广东")).toEqual([
      { level: "world", regionId: "", name: "世界" },
      { level: "country", regionId: "100000", name: "中国" },
      { level: "province", regionId: "440000", name: "广东" },
    ]);
    expect(inferGeoStack("world", "", "")).toEqual([
      { level: "world", regionId: "", name: "世界" },
    ]);
    expect(inferGeoStack("city", "440100", "广州").map((item) => item.regionId))
      .toEqual(["", "100000", "440000", "440100"]);
    expect(
      inferGeoStack("county", "440106", "天河").map((item) => item.regionId),
    )
      .toEqual(["", "100000", "440000", "440100", "440106"]);
    expect(
      inferGeoStack("county", "110101", "东城").map((item) => item.regionId),
    )
      .toEqual(["", "100000", "110000", "110101"]);
    expect(
      inferGeoStack("province", "USA:California", "California").map((
        item,
      ) => item.regionId),
    ).toEqual(["", "USA", "USA:California"]);
  });
});

describe("featuresWithin", () => {
  it("只保留落在上级面里的子区", () => {
    const parent = {
      type: "Feature" as const,
      properties: { name: "父" },
      geometry: {
        type: "Polygon",
        coordinates: [[
          [0, 0],
          [10, 0],
          [10, 10],
          [0, 10],
          [0, 0],
        ]],
      },
    };
    const inside = {
      type: "Feature" as const,
      properties: { name: "内" },
      geometry: {
        type: "Polygon",
        coordinates: [[
          [2, 2],
          [3, 2],
          [3, 3],
          [2, 3],
          [2, 2],
        ]],
      },
    };
    const outside = {
      type: "Feature" as const,
      properties: { name: "外" },
      geometry: {
        type: "Polygon",
        coordinates: [[
          [20, 20],
          [21, 20],
          [21, 21],
          [20, 21],
          [20, 20],
        ]],
      },
    };
    const hit = featuresWithin(parent, [inside, outside, parent]);
    expect(hit).toEqual([inside]);
  });
});

describe("fitProjectedBox / drawCollection", () => {
  it("包围盒在视图内居中", () => {
    const fit = fitProjectedBox(0, 0, 1, 1, 100, 100, 10);
    expect(fit.scale).toBeCloseTo(80);
    expect(fit.ox).toBeCloseTo(10);
    expect(fit.oy).toBeCloseTo(10);
  });

  it("多边形生成路径，跨日界线断开成两段", () => {
    const drawn = drawCollection({
      type: "FeatureCollection",
      features: [{
        type: "Feature",
        properties: { NAME: "岛" },
        geometry: {
          type: "Polygon",
          coordinates: [[
            [170, 0],
            [-170, 0],
            [-170, 10],
            [170, 10],
            [170, 0],
          ]],
        },
      }],
    });
    expect(drawn).not.toBeNull();
    const d = drawn?.regions[0]?.d ?? "";
    expect(d.startsWith("M")).toBe(true);
    expect(d.endsWith("Z")).toBe(true);
    expect(d.split("M").length - 1).toBeGreaterThanOrEqual(2);
  });
});

describe("asFeatureCollection / normalizeGeoRequest", () => {
  it("单个 Feature 包成集合，垃圾数据抛错", () => {
    const wrapped = asFeatureCollection({
      type: "Feature",
      properties: { name: "甲" },
      geometry: null,
    });
    expect(wrapped.type).toBe("FeatureCollection");
    expect(wrapped.features.length).toBe(1);
    expect(() => asFeatureCollection({ type: "Nope" })).toThrow();
  });

  it("乡镇数组读出乡名，单块或没有乡名则不算内部分界", () => {
    const ring = [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 0],
    ];
    const features = townFeatures([
      {
        type: "Feature",
        properties: {
          省: "湖南省",
          市: "邵阳市",
          县: "城步苗族自治县",
          乡: "汀坪乡",
        },
        geometry: { type: "Polygon", coordinates: [ring] },
      },
      {
        type: "Feature",
        properties: { 乡: "儒林镇" },
        geometry: { type: "Polygon", coordinates: [ring] },
      },
      { type: "Feature", properties: { 乡: "" }, geometry: null },
    ]);
    expect(features.map((item) => item.properties?.name)).toEqual([
      "汀坪乡",
      "儒林镇",
    ]);
    expect(
      townFeatures([{ type: "Feature", properties: { name: "只有县界" } }]),
    )
      .toEqual([]);
    expect(chinaTownUrl("湖南省", "邵阳市", "城步苗族自治县")).toBe(
      "https://cdn.jsdelivr.net/gh/rooma1989/china_geo_data@9ed8e0121f1ef050d92a83ab489e3bc718915e3b/" +
        "%E6%B9%96%E5%8D%97%E7%9C%81/%E9%82%B5%E9%98%B3%E5%B8%82/geo_%E5%9F%8E%E6%AD%A5%E8%8B%97%E6%97%8F%E8%87%AA%E6%B2%BB%E5%8E%BF.json",
    );
    expect(chinaTownUrl("北京市", "北京市", "东城区")).toContain(
      "%E5%8C%97%E4%BA%AC%E5%B8%82/%E5%8C%97%E4%BA%AC%E5%B8%82/geo_%E4%B8%9C%E5%9F%8E%E5%8C%BA.json",
    );
  });

  it("自建目录按层级放文件，省和市拆成子目录", () => {
    expect(geoDataPath({ level: "world", regionId: "" })).toBe("world.json");
    expect(geoDataPath({ level: "country", regionId: "CHN" })).toBe(
      "100000.json",
    );
    expect(geoDataPath({ level: "county", regionId: "430529" })).toBe(
      "430529.json",
    );
    expect(geoDataPath({ level: "city", regionId: "USA:New York" })).toBe(
      "USA/New%20York.json",
    );
  });

  it("中国别名归一到 100000，空区域回到世界", () => {
    expect(normalizeGeoRequest({ level: "country", regionId: "CHN" }))
      .toEqual({ level: "country", regionId: "100000" });
    expect(normalizeGeoRequest({ level: "country", regionId: "" })).toEqual({
      level: "world",
      regionId: "",
    });
  });
});
