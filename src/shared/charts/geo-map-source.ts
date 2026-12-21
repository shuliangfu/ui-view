/**
 * 地图按需从 CDN 拉取，不打进包。
 * 世界：Natural Earth 110m，钉死一次提交，避免 master 变动。
 * 中国省、市、县：阿里云 DataV。县这一级不再下钻。
 * 县、区、镇的内部分界（乡镇、街道）另从 jsDelivr 补，没有就只留外轮廓。
 * 其他国家的省、市：geoBoundaries 的简化图。不用原始省界，单国可达数百 MiB。
 * 自建数据用 `mapDataUrl` / `loadMapFrom`：目录布局与 `geoDataPath` 一致，CDN 关闭后仍可读。
 */

import { childEntries } from "./geo-region-id.ts";
import {
  featureName,
  featuresWithin,
  type GeoFeature,
  type GeoFeatureCollection,
  type GeoLevel,
  isChinaId,
} from "./geo-project.ts";

export interface GeoLoadRequest {
  level: GeoLevel;
  regionId: string;
}

const NATURAL_EARTH_COMMIT = "0b9a6ceb0a7032713abd9460ac1e995a9c60cd1e";

export const WORLD_GEOJSON_URL =
  `https://cdn.jsdelivr.net/gh/martynafford/natural-earth-geojson@${NATURAL_EARTH_COMMIT}/110m/cultural/ne_110m_admin_0_countries.json`;

export function chinaBoundUrl(adcode: string): string {
  return `https://geo.datav.aliyun.com/areas_v3/bound/${adcode}_full.json`;
}

/** 县没有 `_full`。天河 `440106_full.json` 是 404，轮廓在不带 `_full` 的文件里。 */
export function chinaOutlineUrl(adcode: string): string {
  return `https://geo.datav.aliyun.com/areas_v3/bound/${adcode}.json`;
}

/**
 * 全国乡镇界，钉死提交。路径是「省/市/geo_县.json」。
 * 京沪津渝没有地级市目录，市这一段用省名再写一次。
 */
const CHINA_TOWN_COMMIT = "9ed8e0121f1ef050d92a83ab489e3bc718915e3b";

export function chinaTownUrl(
  province: string,
  city: string,
  county: string,
): string {
  const seg = (part: string) => encodeURIComponent(part);
  return `https://cdn.jsdelivr.net/gh/rooma1989/china_geo_data@${CHINA_TOWN_COMMIT}/${
    seg(province)
  }/${seg(city)}/geo_${seg(county)}.json`;
}

/** 乡镇文件是 Feature 数组，名称在 `乡`。不够两块就没有内部分界。 */
export function townFeatures(raw: unknown): GeoFeature[] {
  const list = Array.isArray(raw) ? raw : raw && typeof raw === "object" &&
      Array.isArray((raw as { features?: unknown }).features)
    ? (raw as { features: unknown[] }).features
    : [];
  const features: GeoFeature[] = [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const feature = item as GeoFeature;
    if (feature.type !== "Feature" || !feature.geometry) continue;
    const src = feature.properties ?? {};
    const town = typeof src["乡"] === "string" ? src["乡"].trim() : "";
    if (!town) continue;
    features.push({
      ...feature,
      properties: { ...src, name: town },
    });
  }
  return features;
}

function isDirectMunicipality(adcode: string): boolean {
  const prefix = adcode.slice(0, 2);
  return prefix === "11" || prefix === "12" || prefix === "31" ||
    prefix === "50";
}

const nameCache = new Map<string, Promise<string>>();

function areaName(adcode: string): Promise<string> {
  const hit = nameCache.get(adcode);
  if (hit) return hit;
  const pending = (async () => {
    const collection = asFeatureCollection(
      await fetchJson(chinaOutlineUrl(adcode)),
    );
    const name = featureName(collection.features[0]?.properties);
    if (!name || name === "未命名") throw new Error(`没有行政区名称 ${adcode}`);
    return name;
  })();
  nameCache.set(adcode, pending);
  pending.catch(() => {
    nameCache.delete(adcode);
  });
  return pending;
}

/** 县、区、镇这一层的内部分界。失败时调用方继续用外轮廓。 */
async function loadTownOverlay(
  adcode: string,
  outline: GeoFeatureCollection,
): Promise<GeoFeatureCollection | null> {
  const county = featureName(outline.features[0]?.properties);
  if (!county || county === "未命名") return null;
  const province = await areaName(`${adcode.slice(0, 2)}0000`);
  const city = isDirectMunicipality(adcode)
    ? province
    : await areaName(`${adcode.slice(0, 4)}00`);
  const features = townFeatures(
    await fetchJson(chinaTownUrl(province, city, county)),
  );
  if (features.length < 2) return null;
  return { type: "FeatureCollection", features };
}

async function loadChinaAdcode(adcode: string): Promise<GeoFeatureCollection> {
  if (!adcode.endsWith("00")) {
    const outline = asFeatureCollection(
      await fetchJson(chinaOutlineUrl(adcode)),
    );
    try {
      const towns = await loadTownOverlay(adcode, outline);
      if (towns) return towns;
    } catch {
      // 乡镇 CDN 没有这一县时，仍显示阿里云外轮廓。
    }
    return outline;
  }
  try {
    return asFeatureCollection(await fetchJson(chinaBoundUrl(adcode)));
  } catch (err) {
    try {
      return asFeatureCollection(await fetchJson(chinaOutlineUrl(adcode)));
    } catch {
      throw err;
    }
  }
}

const cache = new Map<string, Promise<GeoFeatureCollection>>();
const rawCache = new Map<string, Promise<GeoFeatureCollection>>();

export function asFeatureCollection(raw: unknown): GeoFeatureCollection {
  if (!raw || typeof raw !== "object") {
    throw new Error("地图数据不是 GeoJSON");
  }
  const obj = raw as Record<string, unknown>;
  if (obj.type === "FeatureCollection" && Array.isArray(obj.features)) {
    const features: GeoFeature[] = [];
    for (const item of obj.features) {
      if (item && typeof item === "object") features.push(item as GeoFeature);
    }
    return { type: "FeatureCollection", features };
  }
  if (obj.type === "Feature") {
    return { type: "FeatureCollection", features: [obj as GeoFeature] };
  }
  throw new Error("地图数据不是 FeatureCollection");
}

export function normalizeGeoRequest(req: GeoLoadRequest): GeoLoadRequest {
  const regionId = req.regionId.trim();
  if (req.level === "world" || regionId === "") {
    return { level: "world", regionId: "" };
  }
  if (req.level === "country" && isChinaId(regionId)) {
    return { level: "country", regionId: "100000" };
  }
  return { level: req.level, regionId };
}

async function fetchJson(url: string): Promise<unknown> {
  const res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`地图请求失败 ${res.status}`);
  return await res.json();
}

function geoBoundariesApi(iso: string, adm: "ADM1" | "ADM2"): string {
  return `https://www.geoboundaries.org/api/current/gbOpen/${iso}/${adm}/`;
}

/** 一个国家的简化 ADM1 或 ADM2，按国家缓存。 */
export function loadGeoBoundary(
  iso: string,
  adm: "ADM1" | "ADM2",
): Promise<GeoFeatureCollection> {
  const key = `${iso}\0${adm}`;
  const hit = rawCache.get(key);
  if (hit) return hit;
  const pending = (async () => {
    const meta = await fetchJson(geoBoundariesApi(iso, adm)) as {
      simplifiedGeometryGeoJSON?: unknown;
    };
    const url = meta.simplifiedGeometryGeoJSON;
    if (typeof url !== "string" || url === "") {
      throw new Error(`没有 ${iso} 的${adm === "ADM1" ? "省" : "市"}级地图`);
    }
    return asFeatureCollection(await fetchJson(url));
  })();
  rawCache.set(key, pending);
  pending.catch(() => {
    rawCache.delete(key);
  });
  return pending;
}

function splitScoped(
  regionId: string,
): { iso: string; parts: string[] } | null {
  const bits = regionId.split(":");
  if (bits.length < 2) return null;
  const iso = bits[0].toUpperCase();
  if (!/^[A-Z]{3}$/.test(iso)) return null;
  return { iso, parts: bits.slice(1) };
}

async function loadScoped(regionId: string): Promise<GeoFeatureCollection> {
  const scoped = splitScoped(regionId);
  if (!scoped) throw new Error(`没有该区域的下级地图：${regionId}`);
  const adm1 = await loadGeoBoundary(scoped.iso, "ADM1");
  const provinces = childEntries(scoped.iso, adm1.features);
  const provinceId = `${scoped.iso}:${scoped.parts[0]}`;
  const province = provinces.find((item) => item.regionId === provinceId);
  if (!province) throw new Error(`没有该省：${regionId}`);
  const adm2 = await loadGeoBoundary(scoped.iso, "ADM2");
  const cities = featuresWithin(province.feature, adm2.features);
  if (scoped.parts.length === 1) {
    if (cities.length > 0) {
      return { type: "FeatureCollection", features: cities };
    }
    return { type: "FeatureCollection", features: [province.feature] };
  }
  const pool = cities.length > 0 ? cities : [province.feature];
  const cityId = `${provinceId}:${scoped.parts.slice(1).join(":")}`;
  const city = childEntries(provinceId, pool).find((item) =>
    item.regionId === cityId
  );
  if (!city) throw new Error(`没有该市：${regionId}`);
  return { type: "FeatureCollection", features: [city.feature] };
}

async function loadUncached(
  req: GeoLoadRequest,
): Promise<GeoFeatureCollection> {
  const spec = normalizeGeoRequest(req);
  if (spec.level === "world") {
    return asFeatureCollection(await fetchJson(WORLD_GEOJSON_URL));
  }
  if (spec.level === "country") {
    if (spec.regionId === "100000") {
      return asFeatureCollection(await fetchJson(chinaBoundUrl("100000")));
    }
    const iso = spec.regionId.toUpperCase();
    if (!/^[A-Z]{3}$/.test(iso)) {
      throw new Error(`没有该国家的省级地图：${spec.regionId}`);
    }
    return await loadGeoBoundary(iso, "ADM1");
  }
  if (/^\d{6}$/.test(spec.regionId)) {
    return await loadChinaAdcode(spec.regionId);
  }
  if (spec.regionId.includes(":")) return await loadScoped(spec.regionId);
  throw new Error(`没有该区域的下级地图：${spec.regionId}`);
}

/** 同一区域的请求共用一个 Promise。失败不留在缓存里。 */
export function defaultLoadMap(
  req: GeoLoadRequest,
): Promise<GeoFeatureCollection> {
  const spec = normalizeGeoRequest(req);
  const key = `${spec.level}\0${spec.regionId}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const pending = loadUncached(spec).catch((err) => {
    cache.delete(key);
    throw err;
  });
  cache.set(key, pending);
  return pending;
}

/**
 * 自建地图目录里的相对路径。
 * 世界是 `world.json`。中国用 6 位代码，如 `440000.json`。
 * 其他国家用 ISO3，省、市按冒号分成目录，如 `USA/California.json`。
 */
export function geoDataPath(req: GeoLoadRequest): string {
  const spec = normalizeGeoRequest(req);
  if (spec.level === "world" || spec.regionId === "") return "world.json";
  return `${
    spec.regionId.split(":").map((part) => encodeURIComponent(part)).join("/")
  }.json`;
}

const hostedCache = new Map<string, Promise<GeoFeatureCollection>>();

/** 从用户网站的地图目录读取。`baseUrl` 如 `/assets/geo` 或 `https://example.com/geo`。 */
export function loadMapFrom(
  baseUrl: string,
): (req: GeoLoadRequest) => Promise<GeoFeatureCollection> {
  const root = baseUrl.trim().replace(/\/$/, "");
  return (req) => {
    const spec = normalizeGeoRequest(req);
    const key = `${root}\0${spec.level}\0${spec.regionId}`;
    const hit = hostedCache.get(key);
    if (hit) return hit;
    const pending = (async () => {
      return asFeatureCollection(
        await fetchJson(`${root}/${geoDataPath(spec)}`),
      );
    })().catch((err) => {
      hostedCache.delete(key);
      throw err;
    });
    hostedCache.set(key, pending);
    return pending;
  };
}
