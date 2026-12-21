/**
 * 国家、省、市的 regionId。地图点击和文档里的 id 表用同一套规则。
 * 中国是 6 位行政区划代码。其他国家是 ISO3，省、市在后面用冒号接名称。
 */

import {
  featureName,
  type GeoDrill,
  type GeoFeature,
  type GeoFeatureCollection,
  type GeoLevel,
  isChinaFeature,
} from "./geo-project.ts";

export interface RegionEntry {
  name: string;
  regionId: string;
  feature: GeoFeature;
}

function textProp(
  properties: Record<string, unknown> | null | undefined,
  key: string,
): string {
  const value = properties?.[key];
  return typeof value === "string" ? value.trim() : "";
}

function adcodeOf(
  properties: Record<string, unknown> | null | undefined,
): string {
  const ad = properties?.adcode;
  if (typeof ad === "number" && Number.isFinite(ad) && ad > 0) {
    return String(ad);
  }
  if (typeof ad === "string" && /^\d{6}$/.test(ad.trim())) return ad.trim();
  return "";
}

function countryCode(
  properties: Record<string, unknown> | null | undefined,
): string {
  for (const key of ["ADM0_A3", "ISO_A3"]) {
    const text = textProp(properties, key);
    if (text && text !== "-99") return text;
  }
  return "";
}

function unitLabel(
  properties: Record<string, unknown> | null | undefined,
): string {
  for (const key of ["shapeName", "name", "NAME_ZH", "NAME"]) {
    const text = textProp(properties, key);
    if (text) return text;
  }
  return featureName(properties);
}

function idPart(label: string): string {
  return label.trim().replaceAll(":", "：");
}

/** 世界图上的国家。中国固定为 100000，其余用 ISO3。 */
export function countryEntries(
  collection: GeoFeatureCollection,
): RegionEntry[] {
  const rows: RegionEntry[] = [];
  const seen = new Set<string>();
  for (const feature of collection.features) {
    const props = feature.properties ?? null;
    const china = isChinaFeature(props);
    const regionId = china ? "100000" : countryCode(props);
    if (!regionId || seen.has(regionId)) continue;
    seen.add(regionId);
    rows.push({
      name: china ? "中国" : featureName(props),
      regionId,
      feature,
    });
  }
  rows.sort((a, b) => a.name.localeCompare(b.name));
  return rows;
}

/**
 * 上一级 regionId 下面的子区。
 * 有 adcode 时用 6 位代码。否则用「上级 id:名称」，重名加 #序号。
 */
export function childEntries(
  parentRegionId: string,
  features: readonly GeoFeature[],
): RegionEntry[] {
  const labels = features.map((feature) => unitLabel(feature.properties));
  const tally = new Map<string, number>();
  for (let i = 0; i < features.length; i++) {
    if (adcodeOf(features[i].properties)) continue;
    const label = labels[i] || "";
    tally.set(label, (tally.get(label) ?? 0) + 1);
  }
  const seq = new Map<string, number>();
  const rows: RegionEntry[] = [];
  for (let i = 0; i < features.length; i++) {
    const feature = features[i];
    const props = feature.properties ?? null;
    const ad = adcodeOf(props);
    const label = labels[i] || ad || textProp(props, "shapeID") || "未命名";
    if (ad) {
      rows.push({ name: label, regionId: ad, feature });
      continue;
    }
    let part = idPart(label);
    if (!part) continue;
    if ((tally.get(labels[i] || "") ?? 0) > 1) {
      const n = (seq.get(part) ?? 0) + 1;
      seq.set(part, n);
      part = `${part}#${n}`;
    }
    const regionId = parentRegionId ? `${parentRegionId}:${part}` : part;
    rows.push({ name: label, regionId, feature });
  }
  rows.sort((a, b) => a.name.localeCompare(b.name));
  return rows;
}

/** 加载结果如果只是被点中的那一块，就没有下级 id。 */
export function subregionRows(
  parentRegionId: string,
  collection: GeoFeatureCollection,
): RegionEntry[] {
  if (collection.features.length === 1 && parentRegionId.includes(":")) {
    return [];
  }
  const children = collection.features.filter((feature) => {
    const ad = adcodeOf(feature.properties);
    return ad === "" || ad !== parentRegionId;
  });
  if (children.length === 0) return [];
  return childEntries(parentRegionId, children);
}

/**
 * 世界 → 国家 → 省 → 市 → 县。县不再下钻。
 * 当前这块就是被点开的区域时也不再下钻。
 * siblings 用当前地图上的面，这样重名省、市、县和 id 表一致。
 */
export function drillTarget(
  level: GeoLevel,
  feature: GeoFeature,
  parentRegionId = "",
  siblings?: readonly GeoFeature[],
): GeoDrill | null {
  if (level === "county") return null;
  const props = feature.properties ?? null;
  if (level === "world") {
    if (isChinaFeature(props)) {
      return { level: "country", regionId: "100000", name: "中国" };
    }
    const regionId = countryCode(props);
    if (!regionId) return null;
    return { level: "country", regionId, name: featureName(props) };
  }
  const list = siblings && siblings.length > 0 ? siblings : [feature];
  const rows = childEntries(parentRegionId, list);
  const row = rows.find((item) => item.feature === feature);
  if (!row || row.regionId === parentRegionId) return null;
  const next: GeoLevel = level === "country"
    ? "province"
    : level === "province"
    ? "city"
    : "county";
  return { level: next, regionId: row.regionId, name: row.name };
}
