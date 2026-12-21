/** @jsxImportSource @dreamer/view */
/**
 * 散点地图 regionId 对照表。
 * 先列出全部国家。点国家名或「查看」列出该国全部省 id，点省名或「查看」列出该省全部市 id，
 * 点市名或「查看」列出该市的下一级 id，不区分区、县、镇。id 和地图组件是同一套。这里的点击只展开表格，不改上面的地图。
 */

import { createEffect, createSignal, getDocument } from "@dreamer/view";
// 本文件在 docs/ 下。docs/package.json 会挡住 Node 解析 @dreamer/ui-view/charts，测试改走源码路径。
import {
  childEntries,
  countryEntries,
  defaultLoadMap,
  type GeoFeatureCollection,
  type GeoLevel,
  type GeoLoadRequest,
  type RegionEntry,
  subregionRows,
} from "../../../src/shared/charts/ChartScatter.tsx";

const BTN =
  "text-indigo-600 hover:underline disabled:cursor-default disabled:text-slate-400 disabled:no-underline dark:text-indigo-300";

interface OpenTarget {
  level: GeoLevel;
  regionId: string;
  name: string;
}

function hit(row: { name: string; regionId: string }, query: string): boolean {
  if (!query) return true;
  return row.name.toLowerCase().includes(query) ||
    row.regionId.toLowerCase().includes(query);
}

export function ScatterRegionIds(props: {
  loadMap?: (req: GeoLoadRequest) => Promise<GeoFeatureCollection>;
}) {
  const loadMap = props.loadMap ?? defaultLoadMap;
  const countries = createSignal<RegionEntry[] | null>(null);
  const countryError = createSignal("");
  const openCountry = createSignal("");
  const provinces = createSignal<RegionEntry[] | null>(null);
  const provinceError = createSignal("");
  const provinceBusy = createSignal(false);
  const openProvince = createSignal("");
  const cities = createSignal<RegionEntry[] | null>(null);
  const cityError = createSignal("");
  const cityBusy = createSignal(false);
  const openCity = createSignal("");
  const counties = createSignal<RegionEntry[] | null>(null);
  const countyError = createSignal("");
  const countyBusy = createSignal(false);
  const query = createSignal("");
  const copied = createSignal("");

  createEffect(() => {
    if (getDocument() == null || countries() != null) return;
    void loadMap({ level: "world", regionId: "" }).then(
      (data) => {
        countries.value = countryEntries(data);
      },
      (err: unknown) => {
        countryError.value = err instanceof Error ? err.message : "国家列表加载失败";
      },
    );
  });

  async function revealCountry(row: { regionId: string }) {
    if (
      openCountry() === row.regionId &&
      (provinceBusy() || provinces() != null)
    ) {
      return;
    }
    openCountry.value = row.regionId;
    openProvince.value = "";
    openCity.value = "";
    provinces.value = null;
    cities.value = null;
    counties.value = null;
    provinceError.value = "";
    provinceBusy.value = true;
    try {
      const data = await loadMap({
        level: "country",
        regionId: row.regionId,
      });
      provinces.value = childEntries(row.regionId, data.features);
    } catch (err) {
      provinceError.value = err instanceof Error ? err.message : "省列表加载失败";
      provinces.value = [];
    } finally {
      provinceBusy.value = false;
    }
  }

  async function toggleCountry(row: RegionEntry) {
    if (openCountry() === row.regionId) {
      openCountry.value = "";
      openProvince.value = "";
      openCity.value = "";
      return;
    }
    await revealCountry(row);
  }

  async function revealProvince(row: { regionId: string }) {
    if (
      openProvince() === row.regionId &&
      (cityBusy() || cities() != null)
    ) {
      return;
    }
    openProvince.value = row.regionId;
    openCity.value = "";
    cities.value = null;
    counties.value = null;
    cityError.value = "";
    cityBusy.value = true;
    try {
      const data = await loadMap({
        level: "province",
        regionId: row.regionId,
      });
      cities.value = subregionRows(row.regionId, data);
    } catch (err) {
      cityError.value = err instanceof Error ? err.message : "市列表加载失败";
      cities.value = [];
    } finally {
      cityBusy.value = false;
    }
  }

  async function toggleProvince(row: RegionEntry) {
    if (openProvince() === row.regionId) {
      openProvince.value = "";
      openCity.value = "";
      return;
    }
    await revealProvince(row);
  }

  async function revealCity(row: { regionId: string }) {
    if (openCity() === row.regionId && (countyBusy() || counties() != null)) {
      return;
    }
    openCity.value = row.regionId;
    counties.value = null;
    countyError.value = "";
    countyBusy.value = true;
    try {
      const data = await loadMap({
        level: "city",
        regionId: row.regionId,
      });
      counties.value = subregionRows(row.regionId, data);
    } catch (err) {
      countyError.value = err instanceof Error
        ? err.message
        : "下一级列表加载失败";
      counties.value = [];
    } finally {
      countyBusy.value = false;
    }
  }

  async function toggleCity(row: RegionEntry) {
    if (openCity() === row.regionId) {
      openCity.value = "";
      return;
    }
    await revealCity(row);
  }

  async function copyId(regionId: string) {
    try {
      await navigator.clipboard.writeText(regionId);
      copied.value = regionId;
    } catch {
      copied.value = "";
    }
  }

  function actions(target: OpenTarget) {
    const canListNext = target.level === "country" ||
      target.level === "province" ||
      (target.level === "city" && /^\d{6}$/.test(target.regionId));
    return (
      <span class="inline-flex gap-2">
        {canListNext
          ? (
            <button
              type="button"
              class={BTN}
              onClick={() => {
                if (target.level === "country") void revealCountry(target);
                else if (target.level === "province") void revealProvince(target);
                else void revealCity(target);
              }}
            >
              查看
            </button>
          )
          : null}
        <button
          type="button"
          class={BTN}
          onClick={() => void copyId(target.regionId)}
        >
          {copied() !== "" && copied() === target.regionId ? "已复制" : "复制"}
        </button>
      </span>
    );
  }

  return (
    <div class="space-y-3">
      <input
        type="search"
        class="w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-indigo-400 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
        placeholder="搜索已加载的名称或 regionId，如 中国、USA、440000"
        onInput={(ev: Event) => {
          const el = ev.target;
          query.value = el instanceof HTMLInputElement ? el.value : "";
        }}
      />
      <div class="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-600">
        <table class="w-full min-w-lg text-sm">
          <thead>
            <tr class="border-b border-slate-200 bg-slate-50 dark:border-slate-600 dark:bg-slate-800/80">
              <th class="px-4 py-3 text-left font-medium text-slate-900 dark:text-slate-100">
                名称
              </th>
              <th class="px-4 py-3 text-left font-medium text-slate-900 dark:text-slate-100">
                层级
              </th>
              <th class="px-4 py-3 text-left font-medium text-slate-900 dark:text-slate-100">
                regionId
              </th>
              <th class="px-4 py-3 text-left font-medium text-slate-900 dark:text-slate-100">
                操作
              </th>
            </tr>
          </thead>
          {() => {
            const q = query().trim().toLowerCase();
            const list = countries();
            const provinceList = provinces() ?? [];
            const cityList = cities() ?? [];
            const countyList = counties() ?? [];
            const opened = openCountry();
            const openedProvince = openProvince();
            const openedCity = openCity();
            const cityMatches = (city: RegionEntry) =>
              hit(city, q) ||
              (openedCity === city.regionId &&
                countyList.some((county) => hit(county, q)));
            const visible = (list ?? []).filter((row) => {
              if (!q) return true;
              if (hit(row, q)) return true;
              if (opened !== row.regionId) return false;
              return provinceList.some((province) =>
                hit(province, q) ||
                (openedProvince === province.regionId &&
                  cityList.some((city) => cityMatches(city)))
              );
            });
            return (
              <tbody>
                {hit({ name: "世界", regionId: "" }, q)
                  ? (
                    <tr class="border-b border-slate-100 dark:border-slate-700">
                      <td class="px-4 py-2.5 text-slate-800 dark:text-slate-100">
                        世界
                      </td>
                      <td class="px-4 py-2.5 text-slate-500">世界</td>
                      <td class="px-4 py-2.5 font-mono text-slate-700 dark:text-slate-300">
                        空串
                      </td>
                      <td class="px-4 py-2.5">
                        {actions({ level: "world", regionId: "", name: "世界" })}
                      </td>
                    </tr>
                  )
                  : null}
                {countryError()
                  ? (
                    <tr>
                      <td class="px-4 py-3 text-rose-600" colSpan={4}>
                        {countryError()}
                      </td>
                    </tr>
                  )
                  : null}
                {list == null && !countryError()
                  ? (
                    <tr>
                      <td class="px-4 py-3 text-slate-500" colSpan={4}>
                        正在加载全部国家…
                      </td>
                    </tr>
                  )
                  : null}
                {visible.map((row) => {
                  const showProvinces = opened === row.regionId;
                  const shownProvinces = showProvinces
                    ? provinceList.filter((province) =>
                      !q || hit(row, q) || hit(province, q) ||
                      (openedProvince === province.regionId &&
                        cityList.some((city) => cityMatches(city)))
                    )
                    : [];
                  return (
                    <>
                      <tr
                        key={row.regionId}
                        class="border-b border-slate-100 dark:border-slate-700"
                      >
                        <td class="px-4 py-2.5">
                          <button
                            type="button"
                            class={BTN}
                            aria-expanded={showProvinces}
                            onClick={() => void toggleCountry(row)}
                          >
                            {showProvinces ? "▾" : "▸"} {row.name}
                          </button>
                        </td>
                        <td class="px-4 py-2.5 text-slate-500">国家</td>
                        <td class="px-4 py-2.5 font-mono text-slate-700 dark:text-slate-300">
                          {row.regionId}
                        </td>
                        <td class="px-4 py-2.5">
                          {actions({
                            level: "country",
                            regionId: row.regionId,
                            name: row.name,
                          })}
                        </td>
                      </tr>
                      {showProvinces && provinceBusy()
                        ? (
                          <tr class="border-b border-slate-100 bg-slate-50/60 dark:border-slate-700 dark:bg-slate-900/40">
                            <td class="px-4 py-2 pl-10 text-slate-500" colSpan={4}>
                              正在加载 {row.name} 的省…
                            </td>
                          </tr>
                        )
                        : null}
                      {showProvinces && provinceError()
                        ? (
                          <tr class="border-b border-slate-100 dark:border-slate-700">
                            <td class="px-4 py-2 pl-10 text-rose-600" colSpan={4}>
                              {provinceError()}
                            </td>
                          </tr>
                        )
                        : null}
                      {shownProvinces.map((province) => {
                        const showCities = openedProvince === province.regionId;
                        const shownCities = showCities
                          ? cityList.filter((city) =>
                            !q || hit(row, q) || hit(province, q) ||
                            cityMatches(city)
                          )
                          : [];
                        return (
                          <>
                            <tr
                              key={province.regionId}
                              class="border-b border-slate-100 bg-slate-50/60 dark:border-slate-700 dark:bg-slate-900/40"
                            >
                              <td class="px-4 py-2 pl-10">
                                <button
                                  type="button"
                                  class={BTN}
                                  aria-expanded={showCities}
                                  onClick={() => void toggleProvince(province)}
                                >
                                  {showCities ? "▾" : "▸"} {province.name}
                                </button>
                              </td>
                              <td class="px-4 py-2 text-slate-500">省</td>
                              <td class="px-4 py-2 font-mono text-slate-700 dark:text-slate-300">
                                {province.regionId}
                              </td>
                              <td class="px-4 py-2">
                                {actions({
                                  level: "province",
                                  regionId: province.regionId,
                                  name: province.name,
                                })}
                              </td>
                            </tr>
                            {showCities && cityBusy()
                              ? (
                                <tr class="border-b border-slate-100 dark:border-slate-700">
                                  <td
                                    class="px-4 py-2 pl-16 text-slate-500"
                                    colSpan={4}
                                  >
                                    正在加载 {province.name} 的市…
                                  </td>
                                </tr>
                              )
                              : null}
                            {showCities && cityError()
                              ? (
                                <tr class="border-b border-slate-100 dark:border-slate-700">
                                  <td
                                    class="px-4 py-2 pl-16 text-rose-600"
                                    colSpan={4}
                                  >
                                    {cityError()}
                                  </td>
                                </tr>
                              )
                              : null}
                            {showCities && !cityBusy() && !cityError() &&
                                shownCities.length === 0
                              ? (
                                <tr class="border-b border-slate-100 dark:border-slate-700">
                                  <td
                                    class="px-4 py-2 pl-16 text-slate-500"
                                    colSpan={4}
                                  >
                                    没有下级市 id。
                                  </td>
                                </tr>
                              )
                              : null}
                            {shownCities.map((city) => {
                              const chinaCity = /^\d{6}$/.test(city.regionId);
                              const showCounties = chinaCity &&
                                openedCity === city.regionId;
                              const shownCounties = showCounties
                                ? countyList.filter((county) =>
                                  !q || hit(row, q) || hit(province, q) ||
                                  hit(city, q) || hit(county, q)
                                )
                                : [];
                              return (
                                <>
                                  <tr
                                    key={city.regionId}
                                    class="border-b border-slate-100 dark:border-slate-700"
                                  >
                                    <td class="px-4 py-2 pl-16 text-slate-800 dark:text-slate-100">
                                      {chinaCity
                                        ? (
                                          <button
                                            type="button"
                                            class={BTN}
                                            aria-expanded={showCounties}
                                            onClick={() => void toggleCity(city)}
                                          >
                                            {showCounties ? "▾" : "▸"} {city.name}
                                          </button>
                                        )
                                        : city.name}
                                    </td>
                                    <td class="px-4 py-2 text-slate-500">市</td>
                                    <td class="px-4 py-2 font-mono text-slate-700 dark:text-slate-300">
                                      {city.regionId}
                                    </td>
                                    <td class="px-4 py-2">
                                      {actions({
                                        level: "city",
                                        regionId: city.regionId,
                                        name: city.name,
                                      })}
                                    </td>
                                  </tr>
                                  {showCounties && countyBusy()
                                    ? (
                                      <tr class="border-b border-slate-100 dark:border-slate-700">
                                        <td
                                          class="px-4 py-2 pl-24 text-slate-500"
                                          colSpan={4}
                                        >
                                          正在加载 {city.name} 的下一级…
                                        </td>
                                      </tr>
                                    )
                                    : null}
                                  {showCounties && countyError()
                                    ? (
                                      <tr class="border-b border-slate-100 dark:border-slate-700">
                                        <td
                                          class="px-4 py-2 pl-24 text-rose-600"
                                          colSpan={4}
                                        >
                                          {countyError()}
                                        </td>
                                      </tr>
                                    )
                                    : null}
                                  {showCounties && !countyBusy() &&
                                      !countyError() &&
                                      shownCounties.length === 0
                                    ? (
                                      <tr class="border-b border-slate-100 dark:border-slate-700">
                                        <td
                                          class="px-4 py-2 pl-24 text-slate-500"
                                          colSpan={4}
                                        >
                                          没有下一级 id。
                                        </td>
                                      </tr>
                                    )
                                    : null}
                                  {shownCounties.map((county) => (
                                    <tr
                                      key={county.regionId}
                                      class="border-b border-slate-100 dark:border-slate-700"
                                    >
                                      <td class="px-4 py-2 pl-24 text-slate-800 dark:text-slate-100">
                                        {county.name}
                                      </td>
                                      <td class="px-4 py-2 text-slate-500">下级</td>
                                      <td class="px-4 py-2 font-mono text-slate-700 dark:text-slate-300">
                                        {county.regionId}
                                      </td>
                                      <td class="px-4 py-2">
                                        {actions({
                                          level: "county",
                                          regionId: county.regionId,
                                          name: county.name,
                                        })}
                                      </td>
                                    </tr>
                                  ))}
                                </>
                              );
                            })}
                          </>
                        );
                      })}
                    </>
                  );
                })}
              </tbody>
            );
          }}
        </table>
      </div>
    </div>
  );
}
