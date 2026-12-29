/**
 * ui-view 组件内置文案的语言判定（zh-CN / zh-TW / en-US）。
 *
 * 优先级：
 * 1. `ConfigProvider` 的 `locale`（组件配置语言）；
 * 2. 页面 `<html lang>`（dweb 等宿主按请求语言写入）；
 * 3. 都没有时保持 ui-view 组件原有默认 zh-CN。
 *
 * 识别规则：`zh-TW`、`zh-HK`、`zh-MO`、`zh-Hant` 及带这些子标签的值为繁体 zh-TW；
 * 其余以 `zh` 开头的值（`zh`、`zh-CN`、`zh-SG`、`zh-Hans`）为简体 zh-CN；
 * 以 `en` 开头的值为 en-US。其余不支持的值按组件原有规则回退 zh-CN
 * （与 DataPanel `locale` 非 en-US 时使用中文一致）。
 */

import { getConfig } from "./shared/config-provider/config-store.ts";

export type UiViewLocale = "zh-CN" | "zh-TW" | "en-US";

/** 组件在没有任何语言信息时的原有默认语言 */
export const UI_VIEW_COMPONENT_DEFAULT_LOCALE: UiViewLocale = "zh-CN";

const TRADITIONAL_ZH_SUBTAGS = new Set(["tw", "hk", "mo", "hant"]);

/** 把语言标签归一为 ui-view 支持的语言；无法识别时返回 undefined */
export function normalizeUiViewLocale(
  value: string | null | undefined,
): UiViewLocale | undefined {
  if (!value) return undefined;
  const parts = value.trim().toLowerCase().split(/[-_]/).filter(Boolean);
  const primary = parts[0];
  if (!primary) return undefined;
  if (primary === "en") return "en-US";
  if (primary === "zh") {
    return parts.slice(1).some((p) => TRADITIONAL_ZH_SUBTAGS.has(p))
      ? "zh-TW"
      : "zh-CN";
  }
  return undefined;
}

function readDocumentLang(): string | undefined {
  try {
    if (typeof document === "undefined") return undefined;
    return document.documentElement?.lang || undefined;
  } catch {
    return undefined;
  }
}

/** 当前组件内置文案语言 */
export function getUiViewLocale(): UiViewLocale {
  let configured: string | undefined;
  try {
    configured = getConfig().locale;
  } catch {
    configured = undefined;
  }
  if (configured && configured.trim()) {
    return normalizeUiViewLocale(configured) ??
      UI_VIEW_COMPONENT_DEFAULT_LOCALE;
  }
  const lang = readDocumentLang();
  if (lang && lang.trim()) {
    return normalizeUiViewLocale(lang) ?? UI_VIEW_COMPONENT_DEFAULT_LOCALE;
  }
  return UI_VIEW_COMPONENT_DEFAULT_LOCALE;
}

/**
 * 按当前语言在简体、繁体、英文文案之间选择（用于 messages 之外写死的组件文案）。
 * 模块顶层调用要标成纯调用，esbuild 才摇得掉未使用的组件。
 */
export function uiViewText(zh: string, tw: string, en: string): string {
  const locale = getUiViewLocale();
  if (locale === "en-US") return en;
  if (locale === "zh-TW") return tw;
  return zh;
}

/**
 * 把组件的默认简体中文文案对象包装成按当前语言取值的对象。
 * 读取属性、展开（`{ ...defaults }`）时按当前语言返回 zh、tw 或 en 中的值，
 * 因此各组件合并 `messages` 的代码无需改动。
 * esbuild 不会把函数上的无副作用标注传到别的文件。模块顶层的调用要标成纯调用，
 * 否则根入口会留下每个组件的文案表。
 */
export function localizedDefaults<T extends object>(
  zh: T,
  en: T,
  tw: T,
): T {
  const pick = (): T => {
    const locale = getUiViewLocale();
    if (locale === "en-US") return en;
    if (locale === "zh-TW") return tw;
    return zh;
  };
  return new Proxy(zh, {
    get(_target, prop) {
      return Reflect.get(pick(), prop);
    },
    has(_target, prop) {
      return Reflect.has(pick(), prop);
    },
    ownKeys() {
      return Reflect.ownKeys(pick());
    },
    getOwnPropertyDescriptor(_target, prop) {
      const desc = Reflect.getOwnPropertyDescriptor(pick(), prop);
      return desc ? { ...desc, configurable: true } : undefined;
    },
  });
}
