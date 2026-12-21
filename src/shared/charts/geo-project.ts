/**
 * 地理散点图的投影、命中和下钻。无 DOM、无网络。
 * 墨卡托 y 向下增大，可直接当 SVG 坐标。
 */

export type GeoLevel = "world" | "country" | "province" | "city" | "county";

export interface GeoDrill {
  level: GeoLevel;
  regionId: string;
  name: string;
}

export interface GeoGeometry {
  type: string;
  coordinates?: unknown;
  geometries?: GeoGeometry[];
}

export interface GeoFeature {
  type?: string;
  properties?: Record<string, unknown> | null;
  geometry?: GeoGeometry | null;
}

export interface GeoFeatureCollection {
  type: "FeatureCollection";
  features: GeoFeature[];
}

export const MERCATOR_MAX_LAT = 85.05112878;
export const GEO_VIEW_W = 800;
export const GEO_VIEW_H = 480;

export interface ProjectedPoint {
  x: number;
  y: number;
}

export interface MapFit {
  scale: number;
  ox: number;
  oy: number;
}

export interface LngLatBox {
  minLng: number;
  minLat: number;
  maxLng: number;
  maxLat: number;
}

export interface DrawnRegion {
  key: string;
  name: string;
  d: string;
  box: LngLatBox;
  properties: Record<string, unknown> | null;
  geometry: GeoGeometry | null;
  feature: GeoFeature;
}

const WORLD_CRUMB: GeoDrill = { level: "world", regionId: "", name: "世界" };

/** Web Mercator。纬度夹到 ±85.05，避免极地对数发散。 */
export function projectMercator(lng: number, lat: number): ProjectedPoint {
  const clamped = Math.max(
    -MERCATOR_MAX_LAT,
    Math.min(MERCATOR_MAX_LAT, lat),
  );
  const x = (lng + 180) / 360;
  const sin = Math.sin((clamped * Math.PI) / 180);
  const y = 0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI);
  return { x, y };
}

export function projectToView(
  lng: number,
  lat: number,
  fit: MapFit,
): ProjectedPoint {
  const p = projectMercator(lng, lat);
  return { x: p.x * fit.scale + fit.ox, y: p.y * fit.scale + fit.oy };
}

/** 把投影后的包围盒等比放进视图并居中。 */
export function fitProjectedBox(
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
  width = GEO_VIEW_W,
  height = GEO_VIEW_H,
  pad = 18,
): MapFit {
  const dx = Math.max(maxX - minX, 1e-9);
  const dy = Math.max(maxY - minY, 1e-9);
  const scale = Math.min((width - pad * 2) / dx, (height - pad * 2) / dy);
  return {
    scale,
    ox: (width - dx * scale) / 2 - minX * scale,
    oy: (height - dy * scale) / 2 - minY * scale,
  };
}

function strProp(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

export function isChinaId(id: string): boolean {
  const s = id.trim();
  const lower = s.toLowerCase();
  return s === "CHN" || s === "CN" || s === "CH1" || s === "100000" ||
    lower === "china" || s === "中国";
}

export function isChinaFeature(
  properties: Record<string, unknown> | null | undefined,
): boolean {
  if (!properties) return false;
  const a3 = strProp(properties.ADM0_A3);
  const a2 = strProp(properties.ISO_A2);
  const sov = strProp(properties.SOVEREIGNT);
  const admin = strProp(properties.ADMIN);
  const name = strProp(properties.NAME) || strProp(properties.name);
  return a3 === "CHN" || a3 === "CH1" || a2 === "CN" || sov === "China" ||
    admin === "China" || name === "China" || name === "中国";
}

export function featureKey(
  properties: Record<string, unknown> | null | undefined,
): string {
  if (!properties) return "";
  const ad = properties.adcode;
  if (typeof ad === "number" && Number.isFinite(ad) && ad > 0) {
    return String(ad);
  }
  if (typeof ad === "string" && ad.trim() && ad.trim() !== "0") {
    return ad.trim();
  }
  const shapeId = strProp(properties.shapeID);
  if (shapeId) return shapeId;
  for (const key of ["ADM0_A3", "ISO_A3", "SOV_A3", "shapeISO"]) {
    const text = strProp(properties[key]);
    if (text && text !== "-99") return text;
  }
  const a2 = strProp(properties.ISO_A2);
  if (a2 && a2 !== "-99") return a2;
  for (const key of ["name", "NAME", "ADMIN"]) {
    const text = strProp(properties[key]);
    if (text) return text;
  }
  return "";
}

export function featureName(
  properties: Record<string, unknown> | null | undefined,
): string {
  if (!properties) return "未命名";
  for (
    const key of [
      "name",
      "乡",
      "NAME_ZH",
      "shapeName",
      "NAME",
      "NAME_LONG",
      "ADMIN",
    ]
  ) {
    const text = strProp(properties[key]);
    if (text) return text;
  }
  return featureKey(properties) || "未命名";
}

/** 直接打开某一级时还原面包屑。点击路径会自己维护栈，不走这里。 */
export function inferGeoStack(
  level: GeoLevel,
  regionId: string,
  name: string,
): GeoDrill[] {
  const id = regionId.trim();
  if (level === "world" || id === "") return [WORLD_CRUMB];
  const leaf = name.trim() || id;
  if (level === "country") {
    const china = isChinaId(id);
    return [WORLD_CRUMB, {
      level: "country",
      regionId: china ? "100000" : id,
      name: leaf !== "世界" ? leaf : (china ? "中国" : id),
    }];
  }
  if (/^\d{6}$/.test(id)) {
    const china: GeoDrill = {
      level: "country",
      regionId: "100000",
      name: "中国",
    };
    const prov = `${id.slice(0, 2)}0000`;
    const province: GeoDrill = {
      level: "province",
      regionId: prov,
      name: level === "province" ? leaf : prov,
    };
    if (level === "province" || id.endsWith("0000")) {
      return [WORLD_CRUMB, china, { ...province, name: leaf }];
    }
    // 京、津、沪、渝的区直接挂在省级下面，没有地级市这一档。
    const municipality = id.startsWith("11") || id.startsWith("12") ||
      id.startsWith("31") || id.startsWith("50");
    if (level === "county" && !municipality && !id.endsWith("00")) {
      const city = `${id.slice(0, 4)}00`;
      return [
        WORLD_CRUMB,
        china,
        province,
        { level: "city", regionId: city, name: city },
        { level: "county", regionId: id, name: leaf },
      ];
    }
    return [
      WORLD_CRUMB,
      china,
      province,
      {
        level: level === "county" ? "county" : "city",
        regionId: id,
        name: leaf,
      },
    ];
  }
  const bits = id.split(":");
  if (bits.length >= 2 && /^[A-Za-z]{3}$/.test(bits[0])) {
    const iso = bits[0].toUpperCase();
    const country: GeoDrill = { level: "country", regionId: iso, name: iso };
    if (level === "province" || bits.length === 2) {
      return [
        WORLD_CRUMB,
        country,
        { level: "province", regionId: id, name: leaf },
      ];
    }
    return [
      WORLD_CRUMB,
      country,
      { level: "province", regionId: `${iso}:${bits[1]}`, name: bits[1] },
      { level: "city", regionId: id, name: leaf },
    ];
  }
  return [WORLD_CRUMB, {
    level: level === "county" || level === "city" ? level : "province",
    regionId: id,
    name: leaf,
  }];
}

function pair(v: unknown): [number, number] | null {
  if (!Array.isArray(v) || v.length < 2) return null;
  const lng = v[0];
  const lat = v[1];
  if (typeof lng !== "number" || typeof lat !== "number") return null;
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) return null;
  return [lng, lat];
}

/** 射线法。环上的洞不在这里处理。 */
export function pointInRing(lng: number, lat: number, ring: unknown): boolean {
  if (!Array.isArray(ring) || ring.length < 3) return false;
  let inside = false;
  let j = ring.length - 1;
  for (let i = 0; i < ring.length; i++) {
    const a = pair(ring[i]);
    const b = pair(ring[j]);
    j = i;
    if (!a || !b) continue;
    const yi = a[1];
    const yj = b[1];
    if ((yi > lat) !== (yj > lat)) {
      const x = ((b[0] - a[0]) * (lat - yi)) / (yj - yi) + a[0];
      if (lng < x) inside = !inside;
    }
  }
  return inside;
}

function pointInPolygonCoords(
  lng: number,
  lat: number,
  coordinates: unknown,
): boolean {
  if (!Array.isArray(coordinates) || coordinates.length === 0) return false;
  if (!pointInRing(lng, lat, coordinates[0])) return false;
  for (let i = 1; i < coordinates.length; i++) {
    if (pointInRing(lng, lat, coordinates[i])) return false;
  }
  return true;
}

export function pointInGeometry(
  lng: number,
  lat: number,
  geometry: GeoGeometry | null | undefined,
): boolean {
  if (!geometry) return false;
  if (geometry.type === "Polygon") {
    return pointInPolygonCoords(lng, lat, geometry.coordinates);
  }
  if (geometry.type === "MultiPolygon") {
    if (!Array.isArray(geometry.coordinates)) return false;
    for (const poly of geometry.coordinates) {
      if (pointInPolygonCoords(lng, lat, poly)) return true;
    }
    return false;
  }
  if (geometry.type === "GeometryCollection" && geometry.geometries) {
    for (const child of geometry.geometries) {
      if (pointInGeometry(lng, lat, child)) return true;
    }
  }
  return false;
}

function ringPath(ring: unknown, fit: MapFit, parts: string[]): void {
  if (!Array.isArray(ring)) return;
  let pen = false;
  let prevLng = 0;
  let started = false;
  for (const raw of ring) {
    const pos = pair(raw);
    if (!pos) continue;
    // 跨日界线的边断开，避免俄罗斯、斐济横穿整张图。
    if (pen && Math.abs(pos[0] - prevLng) > 180) pen = false;
    const p = projectToView(pos[0], pos[1], fit);
    parts.push(`${pen ? "L" : "M"}${p.x.toFixed(1)} ${p.y.toFixed(1)}`);
    pen = true;
    started = true;
    prevLng = pos[0];
  }
  if (started) parts.push("Z");
}

function geometryPath(
  geometry: GeoGeometry | null | undefined,
  fit: MapFit,
  parts: string[],
): void {
  if (!geometry) return;
  if (geometry.type === "Polygon" && Array.isArray(geometry.coordinates)) {
    for (const ring of geometry.coordinates) ringPath(ring, fit, parts);
    return;
  }
  if (
    geometry.type === "MultiPolygon" && Array.isArray(geometry.coordinates)
  ) {
    for (const poly of geometry.coordinates) {
      if (!Array.isArray(poly)) continue;
      for (const ring of poly) ringPath(ring, fit, parts);
    }
    return;
  }
  if (geometry.type === "GeometryCollection" && geometry.geometries) {
    for (const child of geometry.geometries) geometryPath(child, fit, parts);
  }
}

function walkGeometry(
  geometry: GeoGeometry | null | undefined,
  visit: (pos: [number, number]) => void,
): void {
  if (!geometry) return;
  if (geometry.type === "Polygon" && Array.isArray(geometry.coordinates)) {
    for (const ring of geometry.coordinates) {
      if (!Array.isArray(ring)) continue;
      for (const raw of ring) {
        const pos = pair(raw);
        if (pos) visit(pos);
      }
    }
    return;
  }
  if (
    geometry.type === "MultiPolygon" && Array.isArray(geometry.coordinates)
  ) {
    for (const poly of geometry.coordinates) {
      if (!Array.isArray(poly)) continue;
      for (const ring of poly) {
        if (!Array.isArray(ring)) continue;
        for (const raw of ring) {
          const pos = pair(raw);
          if (pos) visit(pos);
        }
      }
    }
    return;
  }
  if (geometry.type === "GeometryCollection" && geometry.geometries) {
    for (const child of geometry.geometries) walkGeometry(child, visit);
  }
}

function emptyBox(): LngLatBox {
  return {
    minLng: Infinity,
    minLat: Infinity,
    maxLng: -Infinity,
    maxLat: -Infinity,
  };
}

/**
 * 投影并生成路径。`minLat` 只影响取景（世界图丢掉南极），描边仍保留原几何。
 * 缩放和平移不要调用这里。
 */
export function drawCollection(
  collection: GeoFeatureCollection,
  width = GEO_VIEW_W,
  height = GEO_VIEW_H,
  minLat?: number,
): { regions: DrawnRegion[]; fit: MapFit } | null {
  let minX = 0;
  let minY = 0;
  let maxX = 0;
  let maxY = 0;
  let any = false;
  const staged: {
    feature: GeoFeature;
    properties: Record<string, unknown> | null;
    geometry: GeoGeometry | null;
    box: LngLatBox;
  }[] = [];

  for (const feature of collection.features) {
    const geometry = feature.geometry ?? null;
    const properties = feature.properties ?? null;
    const box = emptyBox();
    walkGeometry(geometry, (pos) => {
      const [lng, lat] = pos;
      if (lng < box.minLng) box.minLng = lng;
      if (lat < box.minLat) box.minLat = lat;
      if (lng > box.maxLng) box.maxLng = lng;
      if (lat > box.maxLat) box.maxLat = lat;
      if (minLat != null && lat < minLat) return;
      const p = projectMercator(lng, lat);
      if (!any) {
        minX = maxX = p.x;
        minY = maxY = p.y;
        any = true;
        return;
      }
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    });
    staged.push({ feature, properties, geometry, box });
  }
  if (!any) return null;

  const fit = fitProjectedBox(minX, minY, maxX, maxY, width, height);
  const regions: DrawnRegion[] = [];
  for (let i = 0; i < staged.length; i++) {
    const item = staged[i];
    const parts: string[] = [];
    geometryPath(item.geometry, fit, parts);
    if (parts.length === 0) continue;
    const keyBase = featureKey(item.properties) || "region";
    regions.push({
      key: `${keyBase}#${i}`,
      name: featureName(item.properties),
      d: parts.join(""),
      box: item.box,
      properties: item.properties,
      geometry: item.geometry,
      feature: item.feature,
    });
  }
  return regions.length > 0 ? { regions, fit } : null;
}

function geometryBox(
  geometry: GeoGeometry | null | undefined,
): LngLatBox | null {
  const box = emptyBox();
  let any = false;
  walkGeometry(geometry, (pos) => {
    any = true;
    if (pos[0] < box.minLng) box.minLng = pos[0];
    if (pos[1] < box.minLat) box.minLat = pos[1];
    if (pos[0] > box.maxLng) box.maxLng = pos[0];
    if (pos[1] > box.maxLat) box.maxLat = pos[1];
  });
  return any ? box : null;
}

/** 下级面是否落在上级面里。先看包围盒，再抽点做包含判断。 */
export function featuresWithin(
  parent: GeoFeature,
  children: readonly GeoFeature[],
): GeoFeature[] {
  const geom = parent.geometry;
  const box = geometryBox(geom);
  if (!geom || !box) return [];
  const out: GeoFeature[] = [];
  for (const child of children) {
    if (child === parent) continue;
    const samples: [number, number][] = [];
    walkGeometry(child.geometry, (pos) => {
      samples.push(pos);
    });
    if (samples.length === 0) continue;
    const step = Math.max(1, Math.floor(samples.length / 16));
    let inside = false;
    for (let i = 0; i < samples.length && !inside; i += step) {
      const pos = samples[i];
      if (
        pos[0] < box.minLng || pos[0] > box.maxLng || pos[1] < box.minLat ||
        pos[1] > box.maxLat
      ) {
        continue;
      }
      if (pointInGeometry(pos[0], pos[1], geom)) inside = true;
    }
    if (!inside) {
      const cx = (boxOf(samples).minLng + boxOf(samples).maxLng) / 2;
      const cy = (boxOf(samples).minLat + boxOf(samples).maxLat) / 2;
      if (pointInGeometry(cx, cy, geom)) inside = true;
    }
    if (inside) out.push(child);
  }
  return out;
}

function boxOf(samples: readonly [number, number][]): LngLatBox {
  const box = emptyBox();
  for (const pos of samples) {
    if (pos[0] < box.minLng) box.minLng = pos[0];
    if (pos[1] < box.minLat) box.minLat = pos[1];
    if (pos[0] > box.maxLng) box.maxLng = pos[0];
    if (pos[1] > box.maxLat) box.maxLat = pos[1];
  }
  return box;
}
