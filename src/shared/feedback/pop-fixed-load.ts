/**
 * 气泡视口翻转和贴边坐标。箭头 class 在 {@link ./pop-arrow-style.ts}，收起时不加载本模块。
 */

import { createSignal } from "@dreamer/view";

export type PopFixedModule = typeof import("./popFixedStyle.ts");

export let popFixedStyle: PopFixedModule | null = null;

/** 几何模块到达后 +1，已经打开的浮层再定位一次。 */
export const popFixedRevision: { value: number } = /* @__PURE__ */ createSignal(
  0,
);

let inflight: Promise<PopFixedModule> | null = null;

export function ensurePopFixedStyle(): Promise<PopFixedModule> {
  if (popFixedStyle) return Promise.resolve(popFixedStyle);
  if (inflight) return inflight;
  inflight = import("./popFixedStyle.ts").then((mod) => {
    popFixedStyle = mod;
    popFixedRevision.value++;
    return mod;
  }).finally(() => {
    inflight = null;
  });
  return inflight;
}

/**
 * 浮层已经打开、且 {@link ensurePopFixedStyle} 已经完成时读取几何。
 */
export function loadedPopFixed(): PopFixedModule {
  const mod = popFixedStyle;
  if (!mod) {
    throw new Error("pop fixed style is loaded before the overlay opens");
  }
  return mod;
}
