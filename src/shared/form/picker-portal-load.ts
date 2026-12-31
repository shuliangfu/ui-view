/**
 * 选择器浮层的定位、点外关闭和时间列滚动。
 * 触发器先渲染；点开浮层、把 `open` 写成 true 之前再加载本模块。
 */

export type PickerPortalModule = typeof import("./picker-portal-utils.ts");

export let pickerPortalUtils: PickerPortalModule | null = null;

let inflight: Promise<PickerPortalModule> | null = null;

export function ensurePickerPortalUtils(): Promise<PickerPortalModule> {
  if (pickerPortalUtils) return Promise.resolve(pickerPortalUtils);
  if (inflight) return inflight;
  inflight = import("./picker-portal-utils.ts").then((mod) => {
    pickerPortalUtils = mod;
    return mod;
  }).finally(() => {
    inflight = null;
  });
  return inflight;
}

/**
 * 浮层已经打开时读取定位工具。打开路径必须先 `await ensurePickerPortalUtils()`。
 */
export function loadedPickerPortal(): PickerPortalModule {
  const mod = pickerPortalUtils;
  if (!mod) {
    throw new Error(
      "picker portal utils are loaded before the panel opens",
    );
  }
  return mod;
}
