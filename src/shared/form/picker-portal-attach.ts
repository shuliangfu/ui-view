/**
 * 下拉收起时就要用到的浮层判断：层叠 class、裁切祖先、是否改视口定位。
 * 几何计算、时间列和点外关闭在 {@link ./picker-portal-utils.ts}，展开视口浮层时再加载。
 */

import { layer } from "../../layer.ts";

/**
 * Tailwind CSS **v4**：`z-*` 对任意整数会生成工具类，**写 `z-1070` 即 `z-index:1070`**。
 * 必须是完整字面量，扫描器才能生成 CSS。数值等于 {@link layer.picker}。
 */
export const pickerPortalZClass = "z-1070";

/**
 * 弹层 `z-index` 内联值。见 {@link layer.pickerOverlay}，不依赖 Tailwind 是否扫描到本文件。
 */
export const pickerOverlayZIndexInline = String(layer.pickerOverlay);

/** 视口定位浮层的标记，供点外部关闭把挂到 `body` 的面板仍视为内部。 */
export const PICKER_OVERLAY_ATTR = "data-ui-picker-overlay";

/** 会裁切绝对定位子孙的 overflow 值（不含 visible）。 */
const OVERFLOW_CLIP_VALUES = new Set([
  "hidden",
  "auto",
  "scroll",
  "clip",
  "overlay",
]);

function overflowValueClips(value: string): boolean {
  return OVERFLOW_CLIP_VALUES.has(value);
}

function classNameOf(el: Element): string {
  const cls = el.className;
  if (typeof cls === "string") return cls;
  return (cls as { baseVal?: string } | null)?.baseVal ?? "";
}

/** `globalThis.getComputedStyle` 在部分测试运行时不存在，改走 document.defaultView 或行内 style。 */
function readComputedStyle(el: Element): CSSStyleDeclaration | null {
  const view = el.ownerDocument?.defaultView;
  const fn = view && typeof view.getComputedStyle === "function"
    ? view.getComputedStyle.bind(view)
    : typeof globalThis.getComputedStyle === "function"
    ? globalThis.getComputedStyle.bind(globalThis)
    : null;
  if (!fn) return null;
  try {
    return fn(el);
  } catch {
    return null;
  }
}

function elementClipsAnchoredOverlay(el: HTMLElement): boolean {
  if (
    el.hasAttribute("data-ui-modal-panel") ||
    el.hasAttribute("data-ui-modal-body")
  ) {
    return true;
  }
  if (
    overflowValueClips(el.style.overflow) ||
    overflowValueClips(el.style.overflowX) ||
    overflowValueClips(el.style.overflowY)
  ) {
    return true;
  }
  const st = readComputedStyle(el);
  if (
    st &&
    (overflowValueClips(st.overflow) ||
      overflowValueClips(st.overflowX) ||
      overflowValueClips(st.overflowY))
  ) {
    return true;
  }
  return /(?:^|\s)overflow-(?:x-|y-)?(?:hidden|auto|scroll|clip)(?:\s|$)/
    .test(classNameOf(el));
}

/**
 * 触发器是否位于会裁切 `position:absolute` 浮层的祖先内。
 * 会跳过 `html`/`body`（页面滚动不应迫使所有下拉改视口定位）。
 * 识别 {@link Modal} 的 `data-ui-modal-panel` / `data-ui-modal-body`，
 * 以便在未解析 Tailwind overflow 类的测试环境里也能逃出底栏裁切。
 *
 * @param start - 通常为触发器或组件根；从**父级**开始向上走，避免把浮层自身的 `overflow-auto` 当成裁切祖先
 */
export function ancestorClipsAnchoredOverlay(
  start: Element | null | undefined,
): boolean {
  if (start == null) return false;
  const doc = start.ownerDocument;
  const body = doc?.body ?? null;
  const root = doc?.documentElement ?? null;
  let cur: HTMLElement | null = start.parentElement;
  while (cur && cur !== body && cur !== root) {
    if (elementClipsAnchoredOverlay(cur)) return true;
    cur = cur.parentElement;
  }
  return false;
}

/**
 * 是否把选择器/日期等浮层改成视口 `fixed`。
 * 显式 `viewport`，或默认 `anchored` 但祖先会裁切时，都返回 true。
 *
 * @param panelAttach - 组件 props，未传视为 `anchored`
 * @param anchor - 触发器或根节点，供检测裁切祖先
 */
export function resolvePickerViewportAttach(
  panelAttach: "anchored" | "viewport" | undefined,
  anchor: Element | null | undefined,
): boolean {
  return panelAttach === "viewport" || ancestorClipsAnchoredOverlay(anchor);
}
