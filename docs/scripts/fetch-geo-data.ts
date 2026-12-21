/**
 * 把散点图用到的地图下载到 docs/src/assets/geo。
 * 已经落盘的文件会跳过，中断后可以再跑。
 * 一次只发一个请求，成功后再等 1.5 秒，避开限流。
 * 不打包，也不覆盖已经写好的文件。
 *
 *   deno run -A docs/scripts/fetch-geo-data.ts
 *   deno run -A docs/scripts/fetch-geo-data.ts --china-only
 *   deno run -A docs/scripts/fetch-geo-data.ts --countries-only
 */
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  asFeatureCollection,
  chinaBoundUrl,
  chinaOutlineUrl,
  townFeatures,
  WORLD_GEOJSON_URL,
} from "../../src/shared/charts/geo-map-source.ts";
import {
  featureName,
  featuresWithin,
  type GeoFeatureCollection,
} from "../../src/shared/charts/geo-project.ts";
import {
  childEntries,
  countryEntries,
} from "../../src/shared/charts/geo-region-id.ts";
const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, "../src/assets/geo");
const chinaOnly = Deno.args.includes("--china-only");
const countriesOnly = Deno.args.includes("--countries-only");
/** 串行，并在每次成功请求后再停一会儿，避开限流。 */
const REQUEST_GAP_MS = 1_500;
const gate = limit(1);
let wrote = 0;
let skipped = 0;

class MissingSource extends Error {}

function limit(n: number) {
  let active = 0;
  const wait: Array<() => void> = [];
  return async function run<T>(task: () => Promise<T>): Promise<T> {
    if (active >= n) {
      await new Promise<void>((resolve) => wait.push(resolve));
    }
    active += 1;
    try {
      return await task();
    } finally {
      active -= 1;
      wait.shift()?.();
    }
  };
}

async function fetchJson(url: string): Promise<unknown> {
  return await gate(async () => {
    let last: unknown;
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(90_000) });
        if (res.status === 404) {
          throw new MissingSource(`404 ${url}`);
        }
        if (res.status === 403 || res.status === 429) {
          await new Promise((resolve) =>
            setTimeout(resolve, 15_000 * (attempt + 1))
          );
          last = new Error(`${res.status} ${url}`);
          continue;
        }
        if (!res.ok) throw new Error(`${res.status} ${url}`);
        const data = await res.json();
        if (REQUEST_GAP_MS > 0) {
          await new Promise((resolve) => setTimeout(resolve, REQUEST_GAP_MS));
        }
        return data;
      } catch (err) {
        if (err instanceof MissingSource) throw err;
        last = err;
        await new Promise((resolve) =>
          setTimeout(resolve, 800 * (attempt + 1))
        );
      }
    }
    throw last instanceof Error ? last : new Error(String(last));
  });
}

function diskPath(regionId: string): string {
  const rel = regionId === ""
    ? "world.json"
    : `${regionId.split(":").join("/")}.json`;
  return join(outDir, rel);
}

async function save(
  regionId: string,
  data: GeoFeatureCollection,
): Promise<void> {
  const path = diskPath(regionId);
  try {
    const stat = await Deno.stat(path);
    if (stat.isFile && stat.size > 2) {
      skipped += 1;
      return;
    }
  } catch {
    // 还没有这个文件
  }
  await Deno.mkdir(dirname(path), { recursive: true });
  await Deno.writeTextFile(path, JSON.stringify(data));
  wrote += 1;
  if ((wrote + skipped) % 50 === 0) {
    console.log(
      `进度 新写 ${wrote} 跳过 ${skipped} 最近 ${regionId || "world"}`,
    );
  }
}

async function loadBoundary(
  iso: string,
  adm: "ADM1" | "ADM2",
): Promise<GeoFeatureCollection> {
  const meta = await fetchJson(
    `https://www.geoboundaries.org/api/current/gbOpen/${iso}/${adm}/`,
  ) as { simplifiedGeometryGeoJSON?: unknown };
  const url = meta.simplifiedGeometryGeoJSON;
  if (typeof url !== "string" || url === "") {
    throw new Error(`没有 ${iso} ${adm}`);
  }
  return asFeatureCollection(await fetchJson(url));
}

async function loadChinaFull(adcode: string): Promise<GeoFeatureCollection> {
  try {
    return asFeatureCollection(await fetchJson(chinaBoundUrl(adcode)));
  } catch {
    return asFeatureCollection(await fetchJson(chinaOutlineUrl(adcode)));
  }
}

async function readSaved(
  regionId: string,
): Promise<GeoFeatureCollection | null> {
  try {
    const text = await Deno.readTextFile(diskPath(regionId));
    const data = JSON.parse(text) as GeoFeatureCollection;
    if (data?.type === "FeatureCollection" && Array.isArray(data.features)) {
      return data;
    }
  } catch {
    // 还没有，或文件不完整
  }
  return null;
}

async function saveCounty(
  adcode: string,
  provinceName: string,
  cityName: string,
  towns: Map<string, string>,
): Promise<void> {
  try {
    if (await exists(adcode)) {
      skipped += 1;
      return;
    }
    const outline = asFeatureCollection(
      await fetchJson(chinaOutlineUrl(adcode)),
    );
    const county = featureName(outline.features[0]?.properties);
    const hit = towns.get(`${provinceName}\0${cityName}\0${county}`);
    if (hit) {
      const raw = JSON.parse(await Deno.readTextFile(hit));
      const features = townFeatures(raw);
      if (features.length >= 2) {
        await save(adcode, { type: "FeatureCollection", features });
        return;
      }
    }
    await save(adcode, outline);
  } catch (err) {
    console.log(
      `跳过 ${adcode}`,
      err instanceof Error ? err.message : err,
    );
  }
}

async function exists(regionId: string): Promise<boolean> {
  try {
    const stat = await Deno.stat(diskPath(regionId));
    return stat.isFile && stat.size > 2;
  } catch {
    return false;
  }
}

async function chinaNode(adcode: string): Promise<GeoFeatureCollection> {
  return await readSaved(adcode) ?? await loadChinaFull(adcode);
}

async function saveChina(towns: Map<string, string>): Promise<void> {
  const country = await chinaNode("100000");
  await save("100000", country);
  const provinces = childEntries("100000", country.features).filter((row) =>
    row.regionId !== "100000"
  );
  for (const province of provinces) {
    let provinceMap: GeoFeatureCollection;
    try {
      provinceMap = await chinaNode(province.regionId);
      await save(province.regionId, provinceMap);
    } catch (err) {
      console.log(
        `跳过 ${province.name}`,
        err instanceof Error ? err.message : err,
      );
      continue;
    }
    const municipality = /^(11|12|31|50)0000$/.test(province.regionId);
    const children = childEntries(province.regionId, provinceMap.features)
      .filter((row) => row.regionId !== province.regionId);
    const jobs: Array<Promise<void>> = [];
    for (const child of children) {
      const countyLevel = municipality || !child.regionId.endsWith("00");
      if (countyLevel) {
        jobs.push(
          saveCounty(child.regionId, province.name, province.name, towns),
        );
        continue;
      }
      jobs.push((async () => {
        try {
          const cityMap = await chinaNode(child.regionId);
          await save(child.regionId, cityMap);
          const counties = childEntries(child.regionId, cityMap.features)
            .filter((row) =>
              row.regionId !== child.regionId && !row.regionId.endsWith("00")
            );
          await Promise.all(
            counties.map((county) =>
              saveCounty(county.regionId, province.name, child.name, towns)
            ),
          );
        } catch (err) {
          console.log(
            `跳过 ${child.name}`,
            err instanceof Error ? err.message : err,
          );
        }
      })());
    }
    await Promise.all(jobs);
    console.log(`中国 ${province.name} 完成`);
  }
}

async function reportChinaGap(): Promise<void> {
  const country = await readSaved("100000");
  if (!country) {
    console.log("中国 100000 还没有文件");
    return;
  }
  const provinces = childEntries("100000", country.features).filter((row) =>
    /^\d{2}0000$/.test(row.regionId)
  );
  const missing: string[] = [];
  for (const province of provinces) {
    if (await exists(province.regionId)) continue;
    missing.push(`${province.name} ${province.regionId}`);
  }
  if (missing.length === 0) {
    console.log(`中国省级文件 ${provinces.length} 个都在`);
    return;
  }
  console.log(`中国还有 ${missing.length} 个省没落盘：${missing.join("、")}`);
}

async function ensureCountry(
  name: string,
  regionId: string,
): Promise<"ready" | "patched" | "failed"> {
  let adm1 = await readSaved(regionId);
  if (!adm1) {
    try {
      adm1 = await loadBoundary(regionId, "ADM1");
    } catch (err) {
      console.log(
        `跳过 ${name} ${regionId}`,
        err instanceof Error ? err.message : err,
      );
      return "failed";
    }
    await save(regionId, adm1);
  }
  const provinces = childEntries(regionId, adm1.features);
  const missing: typeof provinces = [];
  let wroteCity = false;
  for (const province of provinces) {
    const saved = await readSaved(province.regionId);
    if (!saved) {
      missing.push(province);
      continue;
    }
    for (const city of childEntries(province.regionId, saved.features)) {
      if (city.regionId === province.regionId) continue;
      if (await exists(city.regionId)) continue;
      await save(city.regionId, {
        type: "FeatureCollection",
        features: [city.feature],
      });
      wroteCity = true;
    }
  }
  if (missing.length === 0) {
    console.log(
      `检查 ${name} ${regionId} 省 ${provinces.length}${
        wroteCity ? " 补了市" : " 齐全"
      }`,
    );
    return wroteCity ? "patched" : "ready";
  }
  let adm2: GeoFeatureCollection | null = null;
  try {
    adm2 = await loadBoundary(regionId, "ADM2");
  } catch (err) {
    console.log(
      `没有市界 ${regionId}`,
      err instanceof Error ? err.message : err,
    );
  }
  for (const province of missing) {
    const cities = adm2 ? featuresWithin(province.feature, adm2.features) : [];
    await save(
      province.regionId,
      cities.length > 0
        ? { type: "FeatureCollection", features: cities }
        : { type: "FeatureCollection", features: [province.feature] },
    );
    for (const city of childEntries(province.regionId, cities)) {
      if (city.regionId === province.regionId) continue;
      await save(city.regionId, {
        type: "FeatureCollection",
        features: [city.feature],
      });
    }
  }
  console.log(`检查 ${name} ${regionId} 补了 ${missing.length} 个省`);
  return "patched";
}

async function saveCountries(world: GeoFeatureCollection): Promise<void> {
  let ready = 0;
  let patched = 0;
  let failed = 0;
  for (const country of countryEntries(world)) {
    if (country.regionId === "100000") continue;
    const outcome = await ensureCountry(country.name, country.regionId);
    if (outcome === "ready") ready += 1;
    else if (outcome === "patched") patched += 1;
    else failed += 1;
    const seen = ready + patched + failed;
    if (seen % 25 === 0) {
      console.log(
        `已检查 ${seen} 个国家，齐全 ${ready}，补过 ${patched}，没有省界 ${failed}`,
      );
    }
  }
  console.log(`各国检查完成 齐全 ${ready} 补过 ${patched} 没有省界 ${failed}`);
}

async function loadWorld(): Promise<GeoFeatureCollection> {
  return await readSaved("") ??
    asFeatureCollection(await fetchJson(WORLD_GEOJSON_URL));
}

await Deno.mkdir(outDir, { recursive: true });
if (countriesOnly) {
  console.log(
    "检查各国：一次一个请求，成功后间隔 1.5 秒；已经落盘的跳过，缺的才下载",
  );
  await reportChinaGap();
  const world = await loadWorld();
  await save("", world);
  await saveCountries(world);
} else {
  console.log(
    chinaOnly
      ? "中国补下：一次一个请求，成功后间隔 1.5 秒；遇到限流再等 15 秒重试"
      : "补全：一次一个请求，成功后间隔 1.5 秒；已经落盘的跳过。先中国，再检查其余国家",
  );
  await saveChina(new Map());
  if (!chinaOnly) {
    const world = await loadWorld();
    await save("", world);
    await saveCountries(world);
  }
}
const manifest = {
  files: wrote + skipped,
  wrote,
  skipped,
  updated: new Date().toISOString().slice(0, 10),
};
if (!countriesOnly) {
  await Deno.writeTextFile(
    join(outDir, "manifest.json"),
    JSON.stringify(manifest, null, 2),
  );
}
console.log("完成", JSON.stringify(manifest));
