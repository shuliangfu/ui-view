/**
 * ui-view 插件（Tailwind 扫描、上传）日志文案的语言。
 *
 * 规则与 @dreamer/plugins 一致，语言集合为 ui-view 支持的 zh-CN / zh-TW / en-US：
 * - 容器 `config.language` 有值且受支持：使用它；
 * - 有值但不受支持：回退 en-US；
 * - 没有值：读系统语言 LANGUAGE > LC_ALL > LANG，仍无法识别时 en-US。
 *
 * `zh-TW`、`zh-HK`、`zh-MO`、`zh-Hant` 识别为繁体；`zh`、`zh-CN`、`zh-SG`、`zh-Hans` 识别为简体；
 * 以 `en` 开头识别为 en-US。
 */

import { getEnv } from "@dreamer/runtime-adapter";
import type { ServiceContainer } from "@dreamer/service";
import { normalizeUiViewLocale, type UiViewLocale } from "./locale.ts";

export type UiViewPluginLocale = UiViewLocale;

const PLUGIN_FALLBACK_LOCALE: UiViewPluginLocale = "en-US";

/** 系统语言：LANGUAGE > LC_ALL > LANG；未设置或不受支持时 en-US */
export function detectUiViewPluginSystemLocale(): UiViewPluginLocale {
  let langEnv: string | undefined;
  try {
    langEnv = getEnv("LANGUAGE") || getEnv("LC_ALL") || getEnv("LANG");
  } catch {
    langEnv = undefined;
  }
  if (!langEnv) return PLUGIN_FALLBACK_LOCALE;
  const first = langEnv.split(/[:\s]/)[0]?.trim();
  // 去掉 `.UTF-8` 之类的编码后缀和 `@modifier`
  const tag = first?.split(/[.@]/)[0];
  return normalizeUiViewLocale(tag) ?? PLUGIN_FALLBACK_LOCALE;
}

/** 由可选的 config.language 解析插件语言 */
export function resolveUiViewPluginLocale(
  language?: string | null,
): UiViewPluginLocale {
  if (language && language.trim()) {
    return normalizeUiViewLocale(language) ?? PLUGIN_FALLBACK_LOCALE;
  }
  return detectUiViewPluginSystemLocale();
}

/** 从容器 `config.language` 读取插件语言；容器没有 config 时按系统语言 */
export function getUiViewPluginLocaleFromContainer(
  container: ServiceContainer,
): UiViewPluginLocale {
  let language: string | undefined | null;
  try {
    if (container.has("config")) {
      const config = container.get<{ language?: string }>("config");
      language = config?.language;
    }
  } catch {
    language = undefined;
  }
  return resolveUiViewPluginLocale(language);
}

/** 按插件语言在简体、繁体、英文之间选择文案 */
export function pluginText(
  locale: UiViewPluginLocale,
  zh: string,
  tw: string,
  en: string,
): string {
  if (locale === "zh-CN") return zh;
  if (locale === "zh-TW") return tw;
  return en;
}
