/**
 * ImageViewer 图片查看器（View）。
 * 全屏遮罩内大图查看：多图切换、缩放、旋转、拖动平移、鼠标滚轮缩放、缩略图、键盘与遮罩关闭。
 * `maskClosable` 默认开启：点击遮罩，或点在位图以外的空白（含缩放、旋转后露出的留白）都会关闭。
 * `rounded` 默认开启：打开的图片带 10px 圆角，圆角裁在位图上，不裁整块舞台。
 * **变换分层**：平移在外层（无 transition、拖动跟手）；缩放/旋转在内层（CSS transition，工具栏操作有过渡）。
 * 归属数据展示，与 Image 并列。
 *
 * **打开态与 {@link Modal} 对齐**：`open` 支持 `boolean`、零参 getter 或 **`Signal<boolean>`**（`createSignal` 返回值，推荐 `open={sig}`），
 * 勿仅依赖 `open={sig.value}` 在 Hybrid/函数槽 patch 下可能不触发子树更新。
 * **全屏壳**：有真实 `document.body` 时用 {@link createPortal} 挂到 `body`。`position` / `inset` / `z-index` 写在行内，不依赖 Tailwind 是否扫到本文件。层叠取有符号 32 位上限，盖过页面顶栏、`position: sticky` 和浮层。遮罩默认 85% 黑，背后页面隐约可见。主图按原始尺寸居中，比窗口大才缩小到完整可见，不放大。
 * **关闭态**：有 `body` 时占槽与 {@link Modal}、Hybrid 约定一致；无 `body`（纯 SSR）时内联 {@link Show}，关闭为 `null`。
 * 勿在组件顶层 `open === false` 时提前 `return` 跳过 `createEffect`/`createRenderEffect` 注册；「是否挂 Portal」须无条件注册 `createRenderEffect`，在 effect 内再读 `isOpen()`。
 * **再次打开**：Portal 会新建 `img`，对象 ref 在卸载后仍指向已脱离文档的旧节点。写 `src` 的 effect 比 Portal 先跑，必须确认节点仍 `isConnected`，否则地址写在旧节点上，新图一直空白。
 * **根返回值**：与 `view/examples` 相册一致，用 {@link Show} 包一层 `when={isOpen}`，勿再 `return () => …` 整段 getter（易与父级 `insert` 的响应式子叠出卡死）；缩放/平移用 {@link createMemo} + `style`（同相册 `previewStyle`），勿用 `createRenderEffect` 写 `ref.style`。
 * **勿在根 getter 里读 `currentIndex` / 主图 `src`**：否则每次切图整棵 `fixed` 壳重算，主图与缩略图会一起闪断；主图/缩略条/张数指示应挂在占位节点上，由 **JSX 函数子**（`{() => …}`，运行时与 `insert` 同源）单独订阅，避免与外壳同一渲染节拍。
 * **为何单 `img` 改 `src` 会「先空再出」**：浏览器在赋值新 URL 后会立刻释放旧位图，新图未 `load/decode` 前没有像素可画；主图用双缓冲预载到底层再切换叠放。缩略条若 getter 订阅了当前索引，会整行 DOM 重挂载，小图也会闪；结构只跟列表走、高亮单独改 `class`。
 * **换图动画**：由 {@link ImageViewerProps.transition} 指定，见 {@link ImageViewerTransition}；双缓冲预载后播放，系统「减少动态效果」时一律瞬时切层。
 */

import {
  createEffect,
  createMemo,
  createPortal,
  createRef,
  createRenderEffect,
  createSignal,
  type JSXRenderable,
  onCleanup,
  Show,
  type Signal,
  untrack,
} from "@dreamer/view";
import { safeIsSignal } from "../safe-signal.ts";
import { twMerge } from "tailwind-merge";
/** 按需：单文件图标，避免经 icons/mod 拉入全表 */
import { IconChevronLeft } from "../basic/icons/ChevronLeft.tsx";
import { IconChevronRight } from "../basic/icons/ChevronRight.tsx";
import { IconClose } from "../basic/icons/Close.tsx";
import { IconRotateCcw } from "../basic/icons/RotateCcw.tsx";
import { IconRotateCw } from "../basic/icons/RotateCw.tsx";
import { IconZoomIn } from "../basic/icons/ZoomIn.tsx";
import { IconZoomOut } from "../basic/icons/ZoomOut.tsx";
import { getBrowserBodyPortalHost } from "../feedback/portal-host.ts";
import { isHtmlElement } from "../dom-guards.ts";
import { localizedDefaults } from "../../locale.ts";
import { uiViewText } from "../../locale.ts";

/** `open` 合法形态：布尔快照、`Signal<boolean>`、或返回 boolean 的零参 getter */
export type ImageViewerOpenInput =
  | boolean
  | (() => boolean)
  | Signal<boolean>;

/** `currentIndex` 受控时的合法形态：数字快照、`Signal<number>`、或返回 number 的零参 getter */
export type ImageViewerIndexInput = number | (() => number) | Signal<number>;

/**
 * 主图切换效果（双缓冲解码完成后再播，避免闪黑）。
 *
 * - **`none`**：无动画，瞬时换层。
 * - **`fade`**（默认）：新图在上叠化渐入，旧图在下保持不透明。
 * - **`slide`**：新图从一侧平移入、旧图反向移出（环形列表按最短弧决定方向）。
 * - **`blur`**：新图在上，自 **强模糊 + 透明** 过渡到清晰（与 `slide` 的纯位移完全不同）。
 * - **`zoom`**：新图自略小尺寸放大并渐入。
 * - **`mosaic`**：新图按 **小方格网格** 分块渐入（随机顺序），旧图仍在下层直至叠层结束。
 */
export type ImageViewerTransition =
  | "none"
  | "fade"
  | "slide"
  | "blur"
  | "zoom"
  | "mosaic";

/**
 * 旧类型名，等价于 {@link ImageViewerTransition}，保留以兼容既有 import。
 *
 * @deprecated 请改用 {@link ImageViewerTransition}
 */
export type ImageViewerImageTransition = ImageViewerTransition;

/**
 * `transition` 合法形态：枚举字面量、`Signal<ImageViewerTransition>`、或返回枚举的零参 getter（与 `open` 一致便于受控）。
 */
export type ImageViewerTransitionInput =
  | ImageViewerTransition
  | (() => ImageViewerTransition)
  | Signal<ImageViewerTransition>;

/**
 * 解析 `open` prop（在 {@link createMemo} 内调用以订阅 `Signal` / getter）。
 *
 * @param v - {@link ImageViewerProps.open}
 */
function readImageViewerOpenInput(
  v: ImageViewerOpenInput | undefined,
): boolean {
  if (v === undefined) return false;
  /** 用无参调用与 `.value` 等价且兼容解构出的 getter（getter 无 `.value` 属性）。 */
  if (safeIsSignal(v)) return !!(v as () => boolean)();
  if (typeof v === "function") {
    if ((v as () => unknown).length !== 0) return false;
    return !!(v as () => boolean)();
  }
  return !!v;
}

/**
 * 解析受控 `currentIndex`（在 {@link createMemo} 内调用以订阅 `Signal` / getter）。
 *
 * @param v - {@link ImageViewerProps.currentIndex}（已排除 `undefined`）
 */
function readImageViewerIndexInput(v: ImageViewerIndexInput): number {
  let n: number;
  /** 同 {@link readImageViewerOpenInput}：解构 getter 须用 `()` 追踪。 */
  if (safeIsSignal(v)) n = Number((v as () => number)());
  else if (typeof v === "function") {
    if ((v as () => unknown).length !== 0) return 0;
    n = Number((v as () => number)());
  } else {
    n = Number(v);
  }
  return Number.isFinite(n) ? Math.trunc(n) : 0;
}

/**
 * 解析 `transition` prop（在 {@link createMemo} 内调用以订阅 `Signal` / getter）。
 *
 * @param v - {@link ImageViewerProps.transition}
 */
function readImageViewerTransitionInput(
  v: ImageViewerTransitionInput | undefined,
): ImageViewerTransition {
  if (v === undefined) return "fade";
  if (safeIsSignal(v)) {
    return (v as () => ImageViewerTransition)() as ImageViewerTransition;
  }
  if (typeof v === "function") {
    if ((v as () => unknown).length !== 0) return "fade";
    return (v as () => ImageViewerTransition)();
  }
  return v;
}

/**
 * 比较 `img` 的 `src` 属性与列表 URL 是否同一资源（预载双缓冲切换前判断「已是当前图」）。
 *
 * @param attrOrResolved - `getAttribute("src")` 或完整 URL
 * @param listUrl - `images` 列表中的字符串
 */
function viewerUrlsMatch(attrOrResolved: string, listUrl: string): boolean {
  if (attrOrResolved === listUrl) return true;
  try {
    const base = typeof globalThis.location !== "undefined"
      ? globalThis.location.href
      : "http://localhost/";
    return new URL(attrOrResolved, base).href === new URL(listUrl, base).href;
  } catch {
    return false;
  }
}

/**
 * 将任意整数下标映射到 `[0, length - 1]`，用于多图时左右切换首尾相接。
 *
 * @param index - 偏移后的下标（可为负）
 * @param length - 图片张数，须 ≥ 1
 * @returns 合法环形下标
 */
function wrapImageListIndex(index: number, length: number): number {
  if (length <= 0) return 0;
  const m = index % length;
  return m < 0 ? m + length : m;
}

/**
 * 环形索引上从前一张到当前张的滑动方向（最短弧），用于横向切换时新图从哪一侧进入。
 *
 * @param prev - 上一张已稳定展示的索引
 * @param next - 当前要展示的索引
 * @param len - 列表长度（≥1）
 * @returns `1` 表示顺延方向（新图从右侧进入），`-1` 表示逆序（新图从左侧进入）
 */
function viewerSlideDirection(prev: number, next: number, len: number): 1 | -1 {
  if (len <= 1) return 1;
  let forward = next - prev;
  if (forward > len / 2) forward -= len;
  if (forward < -len / 2) forward += len;
  return forward >= 0 ? 1 : -1;
}

/**
 * 在存在真实 `document.body` 时设置 `overflow`，避免滚动穿透。
 *
 * @param overflow - CSS overflow 值
 */
function trySetDocumentBodyOverflow(overflow: string): void {
  try {
    if (typeof globalThis.document === "undefined") return;
    const b = globalThis.document.body;
    if (b == null || b.nodeType !== 1) return;
    b.style.overflow = overflow;
  } catch {
    /* 非浏览器 */
  }
}

/**
 * 在容器上按下指针（鼠标主键 / 触摸 / 笔）后拖动平移。
 * 使用 `setPointerCapture`，移出元素边界仍能收到 `pointermove`。
 *
 * @param getPosition - 当前平移量
 * @param setPosition - 写入新平移量
 */
function useImagePan(
  getPosition: () => { x: number; y: number },
  setPosition: (v: { x: number; y: number }) => void,
) {
  return (e: PointerEvent) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const target = e.currentTarget;
    if (!isHtmlElement(target)) return;
    try {
      target.setPointerCapture(e.pointerId);
    } catch {
      return;
    }
    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    const startPos = getPosition();
    const onMove = (ev: PointerEvent) => {
      setPosition({
        x: startPos.x + ev.clientX - startX,
        y: startPos.y + ev.clientY - startY,
      });
    };
    const onUp = (ev: PointerEvent) => {
      try {
        target.releasePointerCapture(ev.pointerId);
      } catch {
        /* 已释放或非 capture 目标 */
      }
      target.removeEventListener("pointermove", onMove);
      target.removeEventListener("pointerup", onUp);
      target.removeEventListener("pointercancel", onUp);
    };
    target.addEventListener("pointermove", onMove);
    target.addEventListener("pointerup", onUp);
    target.addEventListener("pointercancel", onUp);
  };
}

export interface ImageViewerProps {
  /**
   * 是否打开（受控）。
   * 推荐 `open={createSignal 的容器}` 或 `open={() => sig.value}`；与 Modal 一致，避免仅 `open={sig.value}` 在 patch 下不更新。
   */
  open?: ImageViewerOpenInput;
  /** 关闭回调 */
  onClose?: () => void;
  /** 图片列表（单张传 string 或 string[]） */
  images: string | string[];
  /**
   * 当前展示的索引（受控，不传则内部用 defaultIndex）。
   * 推荐 `currentIndex={sig}` 或 `currentIndex={() => sig.value}`，与 `open` 同理避免仅传 `.value` 时子树不更新。
   */
  currentIndex?: ImageViewerIndexInput;
  /** 默认展示的索引（非受控时生效） */
  defaultIndex?: number;
  /** 当前索引变化回调 */
  onIndexChange?: (index: number) => void;
  /**
   * 点击遮罩或图片外的空白是否关闭，默认 true。
   * 点在位图上仍是拖动；工具栏、缩略图和按钮不会关掉。
   * 图片还没解码出尺寸时，空白点击不关闭。
   */
  maskClosable?: boolean;
  /**
   * 打开的图片是否使用 10px 圆角，默认 true。
   * 圆角贴在位图四角，不贴在整块舞台上。传 false 时为直角。
   */
  rounded?: boolean;
  /** 是否支持 Esc 关闭、左右键切换，默认 true */
  keyboard?: boolean;
  /** 是否显示底部缩略图，默认 true（多图时） */
  showThumbnails?: boolean;
  /** 遮罩层 class（默认与壳内叠层合并为较深半透明黑，传此项可覆盖或追加） */
  maskClass?: string;
  /** 内容区 class */
  class?: string;
  /**
   * 主图切换动画，默认 `fade`；可选 `none` / `slide` / `blur` / `zoom` / `mosaic`。
   * 支持字面量、`Signal` 或零参 getter（推荐 `transition={sig}`），与 `open` 一致。
   */
  transition?: ImageViewerTransitionInput;
  /** 多语言/自定义文案；未传字段走 {@link defaultImageViewerMessages} */
  messages?: Partial<ImageViewerMessages>;
}

/** ImageViewer 内置文案 */
export interface ImageViewerMessages {
  /** 全屏壳 `aria-label` */
  dialog: string;
  /** 关闭按钮 `aria-label` */
  close: string;
  /** 上一张按钮 `aria-label` */
  prev: string;
  /** 下一张按钮 `aria-label` */
  next: string;
  /** 放大按钮 `aria-label` */
  zoomIn: string;
  /** 缩小按钮 `aria-label` */
  zoomOut: string;
  /** 逆时针旋转按钮 `aria-label` */
  rotateCcw: string;
  /** 顺时针旋转按钮 `aria-label` */
  rotateCw: string;
  /** 重置按钮 `aria-label` */
  resetAriaLabel: string;
  /** 重置按钮文本 */
  reset: string;
}

/** 默认中文文案 */
export const defaultImageViewerMessages: ImageViewerMessages =
  /* @__PURE__ */ localizedDefaults({
    dialog: "图片查看",
    close: "关闭",
    prev: "上一张",
    next: "下一张",
    zoomIn: "放大",
    zoomOut: "缩小",
    rotateCcw: "逆时针旋转",
    rotateCw: "顺时针旋转",
    resetAriaLabel: "重置缩放与旋转",
    reset: "重置",
  }, {
    dialog: "Image viewer",
    close: "Close",
    prev: "Previous image",
    next: "Next image",
    zoomIn: "Zoom in",
    zoomOut: "Zoom out",
    rotateCcw: "Rotate counterclockwise",
    rotateCw: "Rotate clockwise",
    resetAriaLabel: "Reset zoom and rotation",
    reset: "Reset",
  }, {
    dialog: "圖片檢視",
    close: "關閉",
    prev: "上一張",
    next: "下一張",
    zoomIn: "放大",
    zoomOut: "縮小",
    rotateCcw: "逆時針旋轉",
    rotateCw: "順時針旋轉",
    resetAriaLabel: "重置縮放與旋轉",
    reset: "重置",
  });

const MIN_SCALE = 0.25;
const MAX_SCALE = 4;
const SCALE_STEP = 0.25;
/** 一个鼠标滚轮齿距大约是 100 CSS 像素，对应工具栏的一步 {@link SCALE_STEP}。 */
const WHEEL_NOTCH_PX = 100;

/**
 * 滚轮缩放后的比例。向下滚缩小，向上滚放大；触控板的小 `deltaY` 按比例走，不按整步跳。
 *
 * @param scale - 当前比例
 * @param deltaY - `WheelEvent.deltaY`，向下为正
 * @param deltaMode - 0 像素、1 行、2 页
 * @returns 夹在 {@link MIN_SCALE} 与 {@link MAX_SCALE} 之间的新比例
 */
function viewerScaleAfterWheel(
  scale: number,
  deltaY: number,
  deltaMode: number,
): number {
  let dy = deltaY;
  if (deltaMode === 1) dy *= 40;
  if (deltaMode === 2) dy *= 800;
  if (dy === 0) return scale;
  const next = scale - (dy / WHEEL_NOTCH_PX) * SCALE_STEP;
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, next));
}

/**
 * 以光标为中心缩放时补上的平移。外层是 translate，内层绕中心 scale，
 * 所以光标相对缩放中心的偏移要按比例差挪回去。
 *
 * @param pan - 当前平移
 * @param scale - 缩放前的比例
 * @param next - 缩放后的比例
 * @param clientX - 光标横坐标
 * @param clientY - 光标纵坐标
 * @param originX - 缩放中心横坐标（变换后的元素中心）
 * @param originY - 缩放中心纵坐标
 * @returns 新的平移
 */
function viewerPanForWheelZoom(
  pan: { x: number; y: number },
  scale: number,
  next: number,
  clientX: number,
  clientY: number,
  originX: number,
  originY: number,
): { x: number; y: number } {
  if (next === scale || scale === 0) return pan;
  const ratio = next / scale;
  return {
    x: pan.x + (clientX - originX) * (1 - ratio),
    y: pan.y + (clientY - originY) * (1 - ratio),
  };
}

/** 工具栏、缩略图和表单控件上的滚轮留给它们自己，不拿去缩放主图。 */
function viewerWheelHitsChrome(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return target.closest(
    "button, a, input, textarea, select, [data-image-viewer-chrome]",
  ) != null;
}
const ROTATE_STEP = 90;

/**
 * 全屏层 z-index。与 Toast / Message 相同，取有符号 32 位上限，
 * 高于页面顶栏、选择器浮层（100000）和加载遮罩（99999）。
 */
const IMAGE_VIEWER_Z = 2147483647;

/**
 * 主图叠化时长（毫秒）：略长以便肉眼分辨叠化；新图在上 `opacity 0→1` 盖在旧图之上，旧图保持不透明以免透出黑底。
 */
const VIEWER_MAIN_CROSSFADE_MS = 420;
/** 横向滑动切换时长（毫秒） */
const VIEWER_MAIN_SLIDE_MS = 280;
/** 缩放切入时长（毫秒） */
const VIEWER_MAIN_ZOOM_MS = 260;
/** 模糊渐入：滤镜 + 透明度时长（毫秒） */
const VIEWER_MAIN_BLUR_MS = 420;
/** 模糊渐入起始 `blur()` 半径（px），需与 `slide` 区分明显 */
const VIEWER_BLUR_START_PX = 18;
/** 打开查看器时离屏预取的最大张数，避免超长列表占满带宽 */
const VIEWER_PREFETCH_MAX = 32;
/** 马赛克切换：网格列数、行数 */
const VIEWER_MOSAIC_COLS = 8;
const VIEWER_MOSAIC_ROWS = 6;
/** 单格 opacity 过渡时长（毫秒） */
const VIEWER_MOSAIC_CELL_MS = 260;
/** 随机顺序下相邻「批次」间隔（毫秒），控制整体时长 */
const VIEWER_MOSAIC_STAGGER_MS = 14;

/**
 * 移除主图容器上 `mosaic` 效果留下的临时叠层（`data-dreamer-image-viewer-mosaic`），避免换图或换 `transition` 后残留方格。
 *
 * @param mount - {@link ImageViewer} 主图挂载节点，可为 `null`
 */
function viewerRemoveMosaicOverlays(
  mount: HTMLElement | null | undefined,
): void {
  if (mount == null) return;
  mount.querySelectorAll("[data-dreamer-image-viewer-mosaic]").forEach((el) => {
    el.remove();
  });
}

/**
 * 计算与 `object-fit: scale-down` 一致时，位图在容器内的绘制尺寸与左上角偏移。
 * 比舞台小的图保持原始像素，比舞台大才缩小到放得下，打开时不放大。
 *
 * @param containerW - 容器内容宽度（如 `clientWidth`）
 * @param containerH - 容器内容高度
 * @param naturalW - 已解码图片的 `naturalWidth`；无效时按容器宽回退
 * @param naturalH - 已解码图片的 `naturalHeight`；无效时按容器高回退
 */
function viewerObjectContainRect(
  containerW: number,
  containerH: number,
  naturalW: number,
  naturalH: number,
): { drawW: number; drawH: number; offX: number; offY: number } {
  const cw = Math.max(0, containerW);
  const ch = Math.max(0, containerH);
  let iw = naturalW;
  let ih = naturalH;
  if (!Number.isFinite(iw) || iw <= 0) iw = cw > 0 ? cw : 1;
  if (!Number.isFinite(ih) || ih <= 0) ih = ch > 0 ? ch : 1;
  if (cw <= 0 || ch <= 0) {
    return { drawW: cw, drawH: ch, offX: 0, offY: 0 };
  }
  const s = Math.min(1, cw / iw, ch / ih);
  const drawW = iw * s;
  const drawH = ih * s;
  const offX = (cw - drawW) / 2;
  const offY = (ch - drawH) / 2;
  return { drawW, drawH, offX, offY };
}

/** 点击相对 scale-down 位图的位置。尺寸无效时为 unknown，不能当成空白关掉。 */
export type ViewerContainHit = "bitmap" | "blank" | "unknown";

/**
 * 判断视口上的点是否落在 `object-fit: scale-down` 的位图里。
 * 布局盒中心是 scale / rotate 的原点，平移已经含在这个中心里。
 * CSS `rotate` 顺时针；先按比例还原，再按顺时针的逆变换回到布局坐标。
 *
 * @param layoutW - 未变换的布局宽度（`offsetWidth`）
 * @param layoutH - 未变换的布局高度
 * @param naturalW - 图片 `naturalWidth`
 * @param naturalH - 图片 `naturalHeight`
 * @param scale - 当前缩放，须大于 0
 * @param rotationDeg - 当前顺时针角度
 * @param originX - 变换中心的视口横坐标
 * @param originY - 变换中心的视口纵坐标
 * @param clientX - 点击横坐标
 * @param clientY - 点击纵坐标
 */
export function viewerContainHit(
  layoutW: number,
  layoutH: number,
  naturalW: number,
  naturalH: number,
  scale: number,
  rotationDeg: number,
  originX: number,
  originY: number,
  clientX: number,
  clientY: number,
): ViewerContainHit {
  if (
    !(layoutW > 0) || !(layoutH > 0) || !(naturalW > 0) || !(naturalH > 0) ||
    !(scale > 0) ||
    !Number.isFinite(rotationDeg) ||
    !Number.isFinite(originX) || !Number.isFinite(originY) ||
    !Number.isFinite(clientX) || !Number.isFinite(clientY)
  ) {
    return "unknown";
  }
  const fitted = viewerObjectContainRect(layoutW, layoutH, naturalW, naturalH);
  const rad = (rotationDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = (clientX - originX) / scale;
  const dy = (clientY - originY) / scale;
  const localX = dx * cos + dy * sin + layoutW / 2;
  const localY = -dx * sin + dy * cos + layoutH / 2;
  const onBitmap = localX >= fitted.offX &&
    localX <= fitted.offX + fitted.drawW &&
    localY >= fitted.offY &&
    localY <= fitted.offY + fitted.drawH;
  return onBitmap ? "bitmap" : "blank";
}

/** 打开的图片默认圆角（像素）。贴在原图或缩小后的位图上，不是整块舞台。 */
const VIEWER_IMAGE_RADIUS_PX = 10;

/**
 * 主图铺满舞台并用 `object-fit: scale-down` 时，位图的圆角裁切。
 * 直接给 `img` 写 `border-radius` 只会圆舞台四角，圆不到照片。
 * 半径不大于 0，或还不知道尺寸时返回空字符串。
 *
 * @param layoutW - 未变换的布局宽度
 * @param layoutH - 未变换的布局高度
 * @param naturalW - 图片 `naturalWidth`
 * @param naturalH - 图片 `naturalHeight`
 * @param radiusPx - 圆角半径（像素）
 * @returns `clip-path` 的 `inset(...)` 值；不裁切时为空字符串
 */
export function viewerImageClipPath(
  layoutW: number,
  layoutH: number,
  naturalW: number,
  naturalH: number,
  radiusPx: number,
): string {
  if (
    !(radiusPx > 0) || !(layoutW > 0) || !(layoutH > 0) ||
    !(naturalW > 0) || !(naturalH > 0)
  ) {
    return "";
  }
  const fitted = viewerObjectContainRect(layoutW, layoutH, naturalW, naturalH);
  const top = fitted.offY;
  const right = Math.max(0, layoutW - fitted.offX - fitted.drawW);
  const bottom = Math.max(0, layoutH - fitted.offY - fitted.drawH);
  const left = fitted.offX;
  return `inset(${top}px ${right}px ${bottom}px ${left}px round ${radiusPx}px)`;
}

/**
 * 是否应减弱动效（系统「减少动态效果」）。
 */
function viewerImagePrefersReducedMotion(): boolean {
  try {
    return globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")
      ?.matches === true;
  } catch {
    return false;
  }
}

export function ImageViewer(props: ImageViewerProps): JSXRenderable {
  const {
    onClose,
    defaultIndex: defaultIndexProp = 0,
    showThumbnails = true,
    maskClass,
    class: className,
  } = props;
  /** 合并默认中文文案与外部传入 messages */
  const m: ImageViewerMessages = {
    ...defaultImageViewerMessages,
    ...(props.messages ?? {}),
  };

  /**
   * 主图切换效果：订阅 `Signal` / getter，与 {@link ImageViewerProps.open} 用法一致。
   */
  const resolvedTransition = createMemo(() =>
    readImageViewerTransitionInput(props.transition)
  );

  /**
   * 禁止在 `open === false` 时提前 return：须无条件注册副作用（如 body overflow），
   * 否则首帧关闭后 `open` 变为 true 时无法恢复预期行为（与 Modal 相同根因）。
   */
  const isOpen = createMemo(() => readImageViewerOpenInput(props.open));

  const imageList = createMemo(() => {
    const im = props.images;
    return Array.isArray(im) ? im : [im];
  });

  const internalIndexRef = createSignal(defaultIndexProp);

  /**
   * 受控模式下从 `currentIndex` 解析出的索引；未传 `currentIndex` 时为 `undefined`（在 memo 内订阅 `Signal` / getter）。
   */
  const resolvedControlledIndex = createMemo((): number | undefined => {
    if (props.currentIndex === undefined) return undefined;
    return readImageViewerIndexInput(props.currentIndex);
  });

  /**
   * 当前展示索引：受控读 {@link resolvedControlledIndex}，否则读内部 signal。
   */
  const getDisplayIndex = (): number => {
    const list = imageList();
    if (list.length === 0) return 0;
    const ci = resolvedControlledIndex();
    if (ci !== undefined) {
      return Math.max(0, Math.min(ci, list.length - 1));
    }
    return Math.max(0, Math.min(internalIndexRef.value, list.length - 1));
  };

  /**
   * 设置当前索引：非受控时写内部 signal，并始终通知 `onIndexChange`。
   *
   * @param i - 目标下标
   */
  const setDisplayIndex = (i: number) => {
    const list = imageList();
    if (list.length === 0) return;
    const next = Math.max(0, Math.min(i, list.length - 1));
    if (props.currentIndex === undefined) internalIndexRef.value = next;
    props.onIndexChange?.(next);
  };

  const scaleRef = createSignal(1);
  /**
   * 累积旋转角度（度），**不对 360 取模**：`transition-transform` 在线性插值 `rotate(a)`→`rotate(b)` 时按数值差过渡；
   * 若用 `[0,360)` 存角（如 0→270 表示逆时针 90°），浏览器会动画 270° 大圈。用 ±90 累加则首次逆时针为 0→-90，过渡正确。
   */
  const rotationRef = createSignal(0);
  const positionRef = createSignal({ x: 0, y: 0 });

  /**
   * 外层：仅 `translate`，与拖动平移绑定，**不设 transition**，避免拖拽跟手变「橡皮筋」。
   */
  const transformLayerRef = createRef<HTMLDivElement>(null);
  /** 全屏对话框，滚轮监听绑在这里，避免被动监听无法 `preventDefault`。 */
  const dialogRef = createRef<HTMLDivElement>(null);
  /**
   * 内层：仅 `scale` + `rotate`，带 CSS transition，工具栏放大/缩小/旋转有过渡；`pointer-events-none` 使点击穿透到外层以便拖移。
   */
  const transformInnerRef = createRef<HTMLDivElement>(null);

  /**
   * 是否多图：仅依赖列表长度；切索引时不变，避免根渲染 getter 因「当前张」变化而重算整壳。
   */
  const hasMultipleImages = createMemo(() => imageList().length > 1);

  /**
   * 主图 / 缩略条 / 顶栏张数 的占位节点：缩略条用 **JSX 函数子** 注入；主图由 ref + effect 写双缓冲，与外壳 DOM 解耦。
   */
  const mainImageMountRef = createRef<HTMLDivElement>(null);
  /** 主图双缓冲：预载到「隐藏」层，`decode` 后再切 `opacity/z-index`，避免单 `img` 改 `src` 时浏览器先清空旧位图 → 闪一下。 */
  const mainImg0Ref = createRef<HTMLImageElement>(null);
  const mainImg1Ref = createRef<HTMLImageElement>(null);
  const thumbnailStripMountRef = createRef<HTMLDivElement>(null);
  const viewerCounterMountRef = createRef<HTMLDivElement>(null);

  /**
   * 与「换图重置 transform」createEffect 配合：仅当 {@link displayImageSrc} 字符串变化时才重置，
   * 避免 effect 误重跑把 scale 每帧写回 1（工具栏只会闪一下）。
   */
  let lastTransformResetDisplaySrc: string | null = null;

  /**
   * 当前哪一层 `img` 为「顶」层；用对象盒持久化，避免在会重复执行的运行时里用 `let` 导致叠层状态丢失（与 Preact 版 `useRef` 对齐）。
   */
  const mainViewTopSlotRef = { current: 0 as 0 | 1 };
  /** 换图代次，与异步回调比较以作废过时代次。 */
  const mainSwapGenRef = { current: 0 };
  /**
   * 上一次主图切换**完成**后的索引；用于 `slide` 在环形列表上算最短滑动方向。
   */
  const lastCommittedDisplayIndexRef = { current: null as number | null };
  /**
   * 主图缓冲同步函数。Portal 在本次 flush 里后挂上，写 `src` 的 effect 可能已经对着旧节点返回；
   * 挂载后再通过这里踢一次，让地址落到当前仍连接的 `img`。
   */
  const mainBufferSyncRef: { current: () => void } = { current: () => {} };

  /**
   * 当前应展示的主图地址：打开且列表非空时取 {@link getDisplayIndex} 对应项，否则空串（不渲染 `img`）。
   */
  const displayImageSrc = createMemo(() => {
    if (!isOpen()) return "";
    const list = imageList();
    if (list.length === 0) return "";
    const idx = getDisplayIndex();
    return list[idx] ?? "";
  });

  /**
   * 外层平移样式：对齐 `view/examples/src/views/gallery` 的 `previewStyle`（memo + `style`），避免 `createRenderEffect` 写 `ref.style` 参与同步重入。
   */
  const viewerTranslateStyle = createMemo((): Record<string, string> => {
    if (!isOpen()) return {};
    const p = positionRef.value;
    return { transform: `translate(${p.x}px, ${p.y}px)` };
  });

  /**
   * 内层缩放/旋转样式；过渡由 class 上的 `transition-transform` 负责。
   */
  const viewerInnerTransformStyle = createMemo((): Record<string, string> => {
    if (!isOpen()) return {};
    const s = scaleRef.value;
    const r = rotationRef.value;
    return { transform: `scale(${s}) rotate(${r}deg)` };
  });

  /**
   * 顶栏「当前张 / 总张数」文案（多图时）；与相册示例一致走声明式文本，不用 `createRenderEffect` 写 `textContent`。
   */
  const viewerCounterText = createMemo(() => {
    if (!isOpen()) return "";
    const list = imageList();
    if (list.length <= 1) return "";
    return `${getDisplayIndex() + 1} / ${list.length}`;
  });

  /**
   * 打开期间，**仅当当前主图 URL 变化**（换图、列表项更新）时重置缩放/旋转/平移，避免上一张的变换套在新图上。
   * 若当前非默认变换，先关掉内层 transition 再写回 1/0，避免换图时从旧缩放「动画弹回」。
   *
   * **勿在「URL 未变」时重置**：否则 effect 误重跑时会把 `scaleRef` 写回 1，工具栏放大/旋转只会闪一下。
   *
   * **死循环防范**：若在追踪上下文中读取 `scaleRef` / `rotationRef` / `positionRef` 随后又写入
   * （尤其 `positionRef` 每次 `={ x:0, y:0 }` 为新对象），effect 会订阅自身写入的 signal 而无限重跑。
   * 因此仅在外层订阅 `isOpen` 与 `displayImageSrc`，变换的读写在 {@link untrack} 内完成。
   */
  createEffect(() => {
    const open = isOpen();
    const srcNow = open ? displayImageSrc() : "";
    if (open && lastTransformResetDisplaySrc === srcNow) {
      return;
    }

    untrack(() => {
      if (!open) {
        lastTransformResetDisplaySrc = null;
        scaleRef.value = 1;
        rotationRef.value = 0;
        positionRef.value = { x: 0, y: 0 };
        return;
      }

      lastTransformResetDisplaySrc = srcNow;

      const inner = transformInnerRef.current;
      const pos = positionRef.value;
      const needInstantReset = scaleRef.value !== 1 ||
        rotationRef.value !== 0 ||
        pos.x !== 0 ||
        pos.y !== 0;
      if (inner != null && needInstantReset) {
        inner.style.transition = "none";
        void inner.offsetWidth;
      }
      scaleRef.value = 1;
      rotationRef.value = 0;
      positionRef.value = { x: 0, y: 0 };
      if (inner != null && needInstantReset) {
        globalThis.queueMicrotask(() => {
          const el = transformInnerRef.current;
          if (el != null) el.style.removeProperty("transition");
        });
      }
    });
  });

  /**
   * 打开时锁定 `document.body` 滚动；关闭或卸载时恢复。
   */
  createEffect(() => {
    if (!isOpen()) {
      trySetDocumentBodyOverflow("");
      return;
    }
    trySetDocumentBodyOverflow("hidden");
    onCleanup(() => {
      trySetDocumentBodyOverflow("");
    });
  });

  /**
   * 上一张：首张时跳到末张（环形）。
   */
  const handlePrev = () => {
    const list = imageList();
    const len = list.length;
    if (len <= 1) return;
    setDisplayIndex(wrapImageListIndex(getDisplayIndex() - 1, len));
  };

  /**
   * 下一张：末张时跳回首张（环形）。
   */
  const handleNext = () => {
    const list = imageList();
    const len = list.length;
    if (len <= 1) return;
    setDisplayIndex(wrapImageListIndex(getDisplayIndex() + 1, len));
  };

  /** 函数式更新须用 `sig(fn)`：`Signal` 的 `.value` 在类型上仅为 `T`，与 setter 对齐 */
  const handleZoomIn = () =>
    scaleRef((s) => Math.min(MAX_SCALE, s + SCALE_STEP));
  const handleZoomOut = () =>
    scaleRef((s) => Math.max(MIN_SCALE, s - SCALE_STEP));
  /** 顺时针：累加角度，避免 `% 360` 导致与上一帧差值过大、过渡「甩圈」。 */
  const handleRotateCw = () => rotationRef((r) => r + ROTATE_STEP);
  /** 逆时针：同上，用减法保持每步仅 ±90° 的插值。 */
  const handleRotateCcw = () => rotationRef((r) => r - ROTATE_STEP);
  const handleResetTransform = () => {
    scaleRef.value = 1;
    rotationRef.value = 0;
    positionRef.value = { x: 0, y: 0 };
  };

  const panImage = useImagePan(
    () => positionRef.value,
    (v) => {
      positionRef.value = v;
    },
  );

  /** 当前叠在上面、且还在文档里的那张主图。 */
  const shownMainImage = (): HTMLImageElement | null => {
    const list = [mainImg0Ref.current, mainImg1Ref.current].filter((
      img,
    ): img is HTMLImageElement => img != null && img.isConnected);
    if (list.length === 0) return null;
    let best = list[0];
    let bestOpacity = -1;
    for (const img of list) {
      const opacity = Number.parseFloat(img.style.opacity || "1");
      const score = Number.isFinite(opacity) ? opacity : 1;
      if (score >= bestOpacity) {
        best = img;
        bestOpacity = score;
      }
    }
    return best;
  };

  /**
   * 点在位图外的空白时关闭。尺寸还不知道时不关，避免图还没解码就把整片舞台当成空白。
   *
   * @returns 已经因此关闭
   */
  const closeIfBlankPointer = (e: PointerEvent): boolean => {
    if (props.maskClosable === false) return false;
    if (e.pointerType === "mouse" && e.button !== 0) return false;
    if (viewerWheelHitsChrome(e.target)) return false;
    const img = shownMainImage();
    if (img == null) return false;
    const rect = img.getBoundingClientRect();
    const hit = viewerContainHit(
      img.offsetWidth,
      img.offsetHeight,
      img.naturalWidth,
      img.naturalHeight,
      scaleRef.value,
      rotationRef.value,
      rect.left + rect.width / 2,
      rect.top + rect.height / 2,
      e.clientX,
      e.clientY,
    );
    if (hit !== "blank") return false;
    e.preventDefault();
    onClose?.();
    return true;
  };

  const handleImagePointerDown = (e: PointerEvent) => {
    if (closeIfBlankPointer(e)) return;
    panImage(e);
  };

  /** 舞台内边距，或放大后伸到平移层外面的区域。子节点上的事件留给主图自己判断。 */
  const handleStagePointerDown = (e: PointerEvent) => {
    if (e.target !== e.currentTarget) return;
    closeIfBlankPointer(e);
  };

  const handleMaskClick = (e: Event) => {
    if (e.target === e.currentTarget && (props.maskClosable ?? true)) {
      onClose?.();
    }
  };

  /**
   * 打开时在 document 上绑定键盘事件；依赖 {@link isOpen} 订阅。
   * **须用 {@link onCleanup} 解绑**：`@dreamer/view` 的 `createEffect` 不会执行回调的 `return` 清理，否则每关开一次就多一层监听，左右键一次会连跳多张。
   */
  createEffect(() => {
    if (!isOpen()) return;
    const doc = globalThis.document;
    if (!doc) return;
    const handler = (e: KeyboardEvent) => {
      if (!(props.keyboard ?? true)) return;
      if (e.key === "Escape") {
        e.preventDefault();
        onClose?.();
      }
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        handlePrev();
      }
      if (e.key === "ArrowRight") {
        e.preventDefault();
        handleNext();
      }
    };
    doc.addEventListener("keydown", handler as EventListener);
    onCleanup(() => {
      doc.removeEventListener("keydown", handler as EventListener);
    });
  });

  /**
   * 缩略条 DOM：**勿**在 getter 内读 {@link getDisplayIndex}，否则换张会整段重挂载、小图也会闪。
   * 高亮边框由单独的 `createEffect`（`queueMicrotask`）写 `className`，不随索引重挂载节点。
   */
  const renderThumbnailStripBody = () => {
    if (!showThumbnails) return null;
    const list = imageList();
    if (list.length <= 1) return null;
    return (
      <div class="flex justify-center gap-1.5 py-2 px-4 overflow-x-auto max-h-20 contain-layout">
        {list.map((src, i) => (
          <button
            type="button"
            key={`${src}-${i}`}
            data-idx={String(i)}
            aria-label={uiViewText(
              `第 ${i + 1} 张`,
              `第 ${i + 1} 張`,
              `Image ${i + 1}`,
            )}
            class="shrink-0 w-12 h-12 rounded overflow-hidden border-2 border-transparent opacity-60 pointer-events-auto"
            onClick={() => setDisplayIndex(i)}
          >
            <img
              src={src}
              alt=""
              class="w-full h-full object-cover"
              draggable={false}
            />
          </button>
        ))}
      </div>
    );
  };

  /**
   * 根据当前索引更新缩略按钮样式。
   * 外层挂载点会先于 `{() => …}` 里的按钮出现；那时选不到按钮不能算成功，否则当前张会一直停在 0.6。
   */
  createEffect(() => {
    if (!isOpen()) return;
    const list = imageList();
    if (list.length <= 1) return;
    const idx = getDisplayIndex();
    let cancelled = false;
    const applyThumbHighlight = (): boolean => {
      if (cancelled) return true;
      const mount = thumbnailStripMountRef.current;
      if (mount == null || !mount.isConnected) return false;
      const buttons = mount.querySelectorAll<HTMLButtonElement>(
        "button[data-idx]",
      );
      if (buttons.length === 0) return false;
      buttons.forEach((btn) => {
        const i = Number(btn.dataset.idx);
        if (!Number.isFinite(i)) return;
        btn.className = twMerge(
          "shrink-0 w-12 h-12 rounded overflow-hidden border-2 pointer-events-auto transition-[opacity,border-color] duration-200 ease-out",
          i === idx
            ? "border-teal-400 dark:border-teal-400 opacity-100"
            : "border-transparent opacity-60 hover:opacity-90",
        );
      });
      return true;
    };
    if (!applyThumbHighlight()) {
      globalThis.queueMicrotask(() => {
        if (cancelled || applyThumbHighlight()) return;
        const raf = globalThis.requestAnimationFrame;
        if (typeof raf !== "function") return;
        raf(() => {
          applyThumbHighlight();
        });
      });
    }
    onCleanup(() => {
      cancelled = true;
    });
  });

  /**
   * 打开后预取列表 URL（离屏 Image），与缩略条小图同源时常已在缓存，主图 hidden 层赋 `src` 后更快触发 `load`、与缩略高亮同步感更好。
   */
  createEffect(() => {
    if (!isOpen()) return;
    const list = imageList();
    if (list.length === 0) return;
    const slice = list.slice(0, VIEWER_PREFETCH_MAX);
    globalThis.queueMicrotask(() => {
      if (!isOpen()) return;
      for (let i = 0; i < slice.length; i++) {
        const url = slice[i];
        if (url == null || url === "") continue;
        const img = new Image();
        img.decoding = "async";
        img.src = url;
      }
    });
  });

  /**
   * 把 10px 圆角裁到 scale-down 后的位图上。尺寸还没有时不改已有裁切，避免布局未完成时把圆角清掉。
   */
  const applyMainImageClips = () => {
    const mount = mainImageMountRef.current;
    if (mount == null || !mount.isConnected) return;
    const layoutW = mount.clientWidth;
    const layoutH = mount.clientHeight;
    const radius = props.rounded === false ? 0 : VIEWER_IMAGE_RADIUS_PX;
    for (const img of [mainImg0Ref.current, mainImg1Ref.current]) {
      if (img == null || !img.isConnected) continue;
      if (radius === 0) {
        img.style.clipPath = "";
        continue;
      }
      if (!(layoutW > 0) || !(layoutH > 0)) continue;
      if (!(img.naturalWidth > 0) || !(img.naturalHeight > 0)) continue;
      img.style.clipPath = viewerImageClipPath(
        layoutW,
        layoutH,
        img.naturalWidth,
        img.naturalHeight,
        radius,
      );
    }
  };

  /**
   * 主图双缓冲：下一 URL 先写在「底」层 `img` 上解码，完成后再切换叠放，避免单图改 `src` 的中间空白帧。
   */
  createEffect(() => {
    if (!isOpen()) {
      mainSwapGenRef.current += 1;
      mainViewTopSlotRef.current = 0;
      lastCommittedDisplayIndexRef.current = null;
      const a = mainImg0Ref.current;
      const b = mainImg1Ref.current;
      if (a != null) {
        a.removeAttribute("src");
        a.style.transition = "none";
        a.style.transform = "";
        a.style.filter = "";
        a.style.opacity = "1";
        a.style.zIndex = "2";
      }
      if (b != null) {
        b.removeAttribute("src");
        b.style.transition = "none";
        b.style.transform = "";
        b.style.filter = "";
        b.style.opacity = "0";
        b.style.zIndex = "1";
      }
      return;
    }

    const next = displayImageSrc();
    /**
     * 须显式订阅当前下标：`displayImageSrc` 的 memo 在「末张 → 首张」与首张 URL 相同时可能输出同一字符串，
     * Solid 下游会认为依赖未变而不重跑，环形最后一步无叠化/马赛克等；读 `getDisplayIndex()` 保证索引变化必触发。
     */
    void getDisplayIndex();
    /** 订阅 {@link resolvedTransition}，避免仅改 `transition` 时本 effect 不重跑。 */
    void resolvedTransition();

    /**
     * 首次打开时副作用可能早于 `<img>` 的 ref 回调。关闭后再打开时，对象 ref 仍指着已卸载的 img
     * （`insert` 不清 ref），而本 effect 比 Portal 先跑：若把 `src` 写进这些脱离文档的节点就 return，
     * 新 Portal 里的 img 会一直空着。`null` 或未连接都视为还没就绪，用微任务有限重试。
     */
    let mainBufferSwapRetries = 0;
    const MAIN_BUFFER_SWAP_MAX_RETRIES = 64;
    const runMainBufferSwap = () => {
      if (!isOpen()) return;
      const a = mainImg0Ref.current;
      const b = mainImg1Ref.current;
      if (
        a == null || b == null || !a.isConnected || !b.isConnected
      ) {
        if (mainBufferSwapRetries < MAIN_BUFFER_SWAP_MAX_RETRIES) {
          mainBufferSwapRetries++;
          globalThis.queueMicrotask(runMainBufferSwap);
        }
        return;
      }

      if (next === "") {
        mainSwapGenRef.current += 1;
        a.removeAttribute("src");
        b.removeAttribute("src");
        a.style.transition = "none";
        b.style.transition = "none";
        a.style.transform = "";
        b.style.transform = "";
        a.style.filter = "";
        b.style.filter = "";
        return;
      }

      const visible = mainViewTopSlotRef.current === 0 ? a : b;
      const hidden = mainViewTopSlotRef.current === 0 ? b : a;
      /**
       * 顶图当前 URL：`currentSrc` 为实际绘制资源；仅依赖 `getAttribute("src")` 可能滞后或为空，导致误判早退、马赛克只首切正常。
       */
      const vSrc = (visible.currentSrc || visible.getAttribute("src") || "")
        .trim();

      /**
       * 顶图已是目标 URL且叠层锚点与当前索引一致时才早退；避免锚点未更新时误跳过预载与马赛克。
       */
      if (
        vSrc !== "" &&
        viewerUrlsMatch(vSrc, next) &&
        lastCommittedDisplayIndexRef.current === getDisplayIndex()
      ) {
        visible.style.transition = "none";
        hidden.style.transition = "none";
        visible.style.transform = "";
        hidden.style.transform = "";
        visible.style.filter = "";
        hidden.style.filter = "";
        visible.style.opacity = "1";
        visible.style.zIndex = "2";
        hidden.style.opacity = "0";
        hidden.style.zIndex = "1";
        lastCommittedDisplayIndexRef.current = getDisplayIndex();
        applyMainImageClips();
        return;
      }

      /**
       * 首帧尚无像素：直接写在顶图，不走预载（否则用户只看到底图空窗）。
       */
      if (vSrc === "") {
        visible.src = next;
        visible.style.transition = "none";
        hidden.style.transition = "none";
        visible.style.transform = "";
        hidden.style.transform = "";
        visible.style.filter = "";
        hidden.style.filter = "";
        visible.style.opacity = "1";
        visible.style.zIndex = "2";
        hidden.style.opacity = "0";
        hidden.style.zIndex = "1";
        lastCommittedDisplayIndexRef.current = getDisplayIndex();
        applyMainImageClips();
        return;
      }

      const listLen = imageList().length;
      const currentIdx = getDisplayIndex();
      const prevIdx = lastCommittedDisplayIndexRef.current ?? currentIdx;
      /** 与 {@link viewerSlideDirection} 配合，首尾相接时按最短弧决定新图从左侧还是右侧进入。 */
      const slideDir = viewerSlideDirection(
        prevIdx,
        currentIdx,
        Math.max(1, listLen),
      );
      const mode = resolvedTransition();
      mainSwapGenRef.current += 1;
      const g = mainSwapGenRef.current;

      /**
       * 无动画：直接对调层级（`none`、减弱动效、或未知模式兜底）。
       */
      const finishSwapInstant = () => {
        if (g !== mainSwapGenRef.current) return;
        viewerRemoveMosaicOverlays(mainImageMountRef.current);
        visible.style.transition = "none";
        hidden.style.transition = "none";
        visible.style.transform = "";
        hidden.style.transform = "";
        visible.style.filter = "";
        hidden.style.filter = "";
        visible.style.opacity = "0";
        visible.style.zIndex = "1";
        hidden.style.opacity = "1";
        hidden.style.zIndex = "2";
        mainViewTopSlotRef.current = mainViewTopSlotRef.current === 0 ? 1 : 0;
        lastCommittedDisplayIndexRef.current = getDisplayIndex();
      };

      /**
       * 新图已解码：**新图层在上**且从 opacity 0 淡入，**旧图层在下**全程 opacity 1，中间不会出现「双透明 → 黑底」。
       */
      const finishSwapCrossfade = () => {
        if (g !== mainSwapGenRef.current) return;
        if (viewerImagePrefersReducedMotion()) {
          finishSwapInstant();
          return;
        }

        let finalized = false;
        /** 用对象承载 `setTimeout` id，满足 `finalize` 与定时器互相引用且符合 lint。 */
        const fallbackTimerRef: {
          id?: ReturnType<typeof globalThis.setTimeout>;
        } = {};

        const finalize = () => {
          if (finalized || g !== mainSwapGenRef.current) return;
          finalized = true;
          if (fallbackTimerRef.id !== undefined) {
            globalThis.clearTimeout(fallbackTimerRef.id);
          }
          hidden.removeEventListener("transitionend", onEnd);
          visible.style.transition = "none";
          visible.style.transform = "";
          visible.style.filter = "";
          visible.style.opacity = "0";
          visible.style.zIndex = "1";
          hidden.style.transition = "none";
          hidden.style.transform = "";
          hidden.style.filter = "";
          hidden.style.opacity = "1";
          hidden.style.zIndex = "2";
          mainViewTopSlotRef.current = mainViewTopSlotRef.current === 0 ? 1 : 0;
          lastCommittedDisplayIndexRef.current = getDisplayIndex();
        };

        const onEnd = (ev: TransitionEvent) => {
          if (ev.target !== hidden || ev.propertyName !== "opacity") return;
          finalize();
        };

        hidden.style.transition = "none";
        hidden.style.transform = "";
        hidden.style.filter = "";
        hidden.style.opacity = "0";
        hidden.style.zIndex = "3";
        visible.style.zIndex = "2";
        visible.style.opacity = "1";
        visible.style.transition = "none";
        visible.style.transform = "";
        visible.style.filter = "";
        void hidden.offsetWidth;

        const ms = VIEWER_MAIN_CROSSFADE_MS;
        /** 缓入缓出，中间段叠化更明显（对比偏快的 standard 曲线） */
        const ease = "cubic-bezier(0.45, 0, 0.55, 1)";
        hidden.addEventListener("transitionend", onEnd, { once: true });
        fallbackTimerRef.id = globalThis.setTimeout(() => finalize(), ms + 160);

        hidden.style.transition = `opacity ${ms}ms ${ease}`;
        hidden.style.opacity = "1";
      };

      /**
       * 横向滑动：新图在上、全程不透明平移入，旧图在下反向移出（与 `blur` 的滤镜过渡完全不同）。
       */
      const finishSwapSlide = () => {
        if (g !== mainSwapGenRef.current) return;
        if (viewerImagePrefersReducedMotion()) {
          finishSwapInstant();
          return;
        }

        let finalized = false;
        const fallbackTimerRef: {
          id?: ReturnType<typeof globalThis.setTimeout>;
        } = {};

        const finalize = () => {
          if (finalized || g !== mainSwapGenRef.current) return;
          finalized = true;
          if (fallbackTimerRef.id !== undefined) {
            globalThis.clearTimeout(fallbackTimerRef.id);
          }
          visible.style.transition = "none";
          visible.style.transform = "";
          visible.style.filter = "";
          visible.style.opacity = "0";
          visible.style.zIndex = "1";
          hidden.style.transition = "none";
          hidden.style.transform = "";
          hidden.style.filter = "";
          hidden.style.opacity = "1";
          hidden.style.zIndex = "2";
          mainViewTopSlotRef.current = mainViewTopSlotRef.current === 0 ? 1 : 0;
          lastCommittedDisplayIndexRef.current = getDisplayIndex();
        };

        const mount = mainImageMountRef.current;
        const w = mount?.clientWidth ?? 480;
        const enter = slideDir >= 0 ? w : -w;
        const exit = slideDir >= 0 ? -w : w;
        const ms = VIEWER_MAIN_SLIDE_MS;
        const easeMove = "cubic-bezier(0.4, 0, 0.2, 1)";

        hidden.style.transition = "none";
        visible.style.transition = "none";
        hidden.style.filter = "";
        visible.style.filter = "";
        hidden.style.zIndex = "3";
        visible.style.zIndex = "2";
        hidden.style.opacity = "1";
        hidden.style.transform = `translateX(${enter}px)`;
        visible.style.opacity = "1";
        visible.style.transform = "translateX(0)";
        void hidden.offsetWidth;
        hidden.style.transition = `transform ${ms}ms ${easeMove}`;
        visible.style.transition = `transform ${ms}ms ${easeMove}`;
        hidden.style.transform = "translateX(0)";
        visible.style.transform = `translateX(${exit}px)`;

        fallbackTimerRef.id = globalThis.setTimeout(() => finalize(), ms + 140);
      };

      /**
       * 模糊渐入：新图叠在旧图之上，自 **高斯模糊 + 全透明** 过渡到清晰，无平移，与 `slide` 区分度大。
       */
      const finishSwapBlur = () => {
        if (g !== mainSwapGenRef.current) return;
        if (viewerImagePrefersReducedMotion()) {
          finishSwapInstant();
          return;
        }

        let finalized = false;
        const fallbackTimerRef: {
          id?: ReturnType<typeof globalThis.setTimeout>;
        } = {};

        const finalize = () => {
          if (finalized || g !== mainSwapGenRef.current) return;
          finalized = true;
          if (fallbackTimerRef.id !== undefined) {
            globalThis.clearTimeout(fallbackTimerRef.id);
          }
          visible.style.transition = "none";
          visible.style.transform = "";
          visible.style.filter = "";
          visible.style.opacity = "0";
          visible.style.zIndex = "1";
          hidden.style.transition = "none";
          hidden.style.transform = "";
          hidden.style.filter = "";
          hidden.style.opacity = "1";
          hidden.style.zIndex = "2";
          mainViewTopSlotRef.current = mainViewTopSlotRef.current === 0 ? 1 : 0;
          lastCommittedDisplayIndexRef.current = getDisplayIndex();
        };

        const blurStart = `blur(${VIEWER_BLUR_START_PX}px)`;
        const ms = VIEWER_MAIN_BLUR_MS;
        const ease = "cubic-bezier(0.45, 0, 0.55, 1)";

        hidden.style.transition = "none";
        visible.style.transition = "none";
        hidden.style.transform = "";
        visible.style.transform = "";
        hidden.style.zIndex = "3";
        visible.style.zIndex = "2";
        hidden.style.opacity = "0";
        hidden.style.filter = blurStart;
        visible.style.opacity = "1";
        visible.style.filter = "";
        void hidden.offsetWidth;

        hidden.style.transition =
          `opacity ${ms}ms ${ease}, filter ${ms}ms ${ease}`;
        hidden.style.opacity = "1";
        hidden.style.filter = "blur(0px)";

        fallbackTimerRef.id = globalThis.setTimeout(() => finalize(), ms + 160);
      };

      /**
       * 新图自略小放大并渐入（顶图叠在旧图之上）。
       */
      const finishSwapZoom = () => {
        if (g !== mainSwapGenRef.current) return;
        if (viewerImagePrefersReducedMotion()) {
          finishSwapInstant();
          return;
        }

        let finalized = false;
        const fallbackTimerRef: {
          id?: ReturnType<typeof globalThis.setTimeout>;
        } = {};

        const finalize = () => {
          if (finalized || g !== mainSwapGenRef.current) return;
          finalized = true;
          if (fallbackTimerRef.id !== undefined) {
            globalThis.clearTimeout(fallbackTimerRef.id);
          }
          visible.style.transition = "none";
          visible.style.transform = "";
          visible.style.transformOrigin = "";
          visible.style.filter = "";
          visible.style.opacity = "0";
          visible.style.zIndex = "1";
          hidden.style.transition = "none";
          hidden.style.transform = "";
          hidden.style.transformOrigin = "";
          hidden.style.filter = "";
          hidden.style.opacity = "1";
          hidden.style.zIndex = "2";
          mainViewTopSlotRef.current = mainViewTopSlotRef.current === 0 ? 1 : 0;
          lastCommittedDisplayIndexRef.current = getDisplayIndex();
        };

        hidden.style.transition = "none";
        hidden.style.transform = "scale(0.88)";
        hidden.style.transformOrigin = "center center";
        hidden.style.filter = "";
        hidden.style.opacity = "0";
        hidden.style.zIndex = "3";
        visible.style.zIndex = "2";
        visible.style.opacity = "1";
        visible.style.transition = "none";
        visible.style.transform = "";
        visible.style.filter = "";
        void hidden.offsetWidth;

        const ms = VIEWER_MAIN_ZOOM_MS;
        const ease = "cubic-bezier(0.4, 0, 0.2, 1)";
        fallbackTimerRef.id = globalThis.setTimeout(() => finalize(), ms + 120);

        hidden.style.transition =
          `opacity ${ms}ms ${ease}, transform ${ms}ms ${ease}`;
        hidden.style.opacity = "1";
        hidden.style.transform = "scale(1)";
      };

      /**
       * 小方格（马赛克）渐入。主图元素铺满舞台，位图按原始尺寸居中，比舞台大才缩小。
       * 格子盖住位图；用 `offsetWidth` 会把格子铺进留白。
       */
      const finishSwapMosaic = () => {
        if (g !== mainSwapGenRef.current) return;
        if (viewerImagePrefersReducedMotion()) {
          finishSwapInstant();
          return;
        }
        const mount = mainImageMountRef.current;
        const doc = globalThis.document;
        if (mount == null || doc == null) {
          finishSwapInstant();
          return;
        }

        let finalized = false;
        const fallbackTimerRef: {
          id?: ReturnType<typeof globalThis.setTimeout>;
        } = {};

        const finalize = () => {
          if (finalized || g !== mainSwapGenRef.current) return;
          finalized = true;
          if (fallbackTimerRef.id !== undefined) {
            globalThis.clearTimeout(fallbackTimerRef.id);
          }
          viewerRemoveMosaicOverlays(mount);
          visible.style.transition = "none";
          visible.style.transform = "";
          visible.style.filter = "";
          visible.style.opacity = "0";
          visible.style.zIndex = "1";
          hidden.style.transition = "none";
          hidden.style.transform = "";
          hidden.style.filter = "";
          hidden.style.opacity = "1";
          hidden.style.zIndex = "2";
          mainViewTopSlotRef.current = mainViewTopSlotRef.current === 0 ? 1 : 0;
          lastCommittedDisplayIndexRef.current = getDisplayIndex();
        };

        const mw = mount.clientWidth;
        const mh = mount.clientHeight;
        if (mw < 4 || mh < 4) {
          finishSwapInstant();
          return;
        }

        viewerRemoveMosaicOverlays(mount);

        const cols = VIEWER_MOSAIC_COLS;
        const rows = VIEWER_MOSAIC_ROWS;
        const nw = hidden.naturalWidth;
        const nh = hidden.naturalHeight;
        let offX: number;
        let offY: number;
        let drawW: number;
        let drawH: number;
        if (nw > 0 && nh > 0) {
          const fitted = viewerObjectContainRect(mw, mh, nw, nh);
          offX = fitted.offX;
          offY = fitted.offY;
          drawW = fitted.drawW;
          drawH = fitted.drawH;
        } else {
          offX = hidden.offsetLeft;
          offY = hidden.offsetTop;
          drawW = hidden.offsetWidth;
          drawH = hidden.offsetHeight;
        }
        if (drawW < 2 || drawH < 2) {
          finishSwapInstant();
          return;
        }
        const cellW = drawW / cols;
        const cellH = drawH / rows;

        const overlay = doc.createElement("div");
        overlay.setAttribute("data-dreamer-image-viewer-mosaic", "");
        overlay.setAttribute("aria-hidden", "true");
        overlay.style.position = "absolute";
        overlay.style.left = `${offX}px`;
        overlay.style.top = `${offY}px`;
        overlay.style.width = `${drawW}px`;
        overlay.style.height = `${drawH}px`;
        overlay.style.zIndex = "4";
        overlay.style.display = "grid";
        overlay.style.gridTemplateColumns = `repeat(${cols}, 1fr)`;
        overlay.style.gridTemplateRows = `repeat(${rows}, 1fr)`;
        overlay.style.pointerEvents = "none";
        overlay.style.overflow = "hidden";
        if (props.rounded !== false) {
          overlay.style.borderRadius = `${VIEWER_IMAGE_RADIUS_PX}px`;
        }

        const totalCells = rows * cols;
        const order = Array.from({ length: totalCells }, (_, i) => i);
        for (let i = order.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          const tmp = order[i]!;
          order[i] = order[j]!;
          order[j] = tmp;
        }

        const bgUrl = `url(${JSON.stringify(next)})`;
        let k = 0;
        for (let row = 0; row < rows; row++) {
          for (let col = 0; col < cols; col++) {
            const cell = doc.createElement("div");
            cell.style.backgroundImage = bgUrl;
            cell.style.backgroundSize = `${drawW}px ${drawH}px`;
            cell.style.backgroundPosition = `-${col * cellW}px -${
              row * cellH
            }px`;
            cell.style.backgroundRepeat = "no-repeat";
            cell.style.opacity = "0";
            cell.style.transition =
              `opacity ${VIEWER_MOSAIC_CELL_MS}ms cubic-bezier(0.4, 0, 0.2, 1)`;
            cell.style.transitionDelay = `${
              order[k]! * VIEWER_MOSAIC_STAGGER_MS
            }ms`;
            overlay.appendChild(cell);
            k++;
          }
        }

        mount.appendChild(overlay);
        void overlay.offsetWidth;
        globalThis.requestAnimationFrame(() => {
          /**
           * 作废代次仅 return：勿 `viewerRemoveMosaicOverlays`，否则会删掉新一轮叠层（第二次起马赛克消失）。
           */
          if (g !== mainSwapGenRef.current) return;
          for (let c = 0; c < overlay.children.length; c++) {
            const el = overlay.children[c] as HTMLElement;
            el.style.opacity = "1";
          }
        });

        const totalMs = (totalCells - 1) * VIEWER_MOSAIC_STAGGER_MS +
          VIEWER_MOSAIC_CELL_MS +
          140;
        fallbackTimerRef.id = globalThis.setTimeout(() => finalize(), totalMs);
      };

      /**
       * @param instant - `true`：仅 `error` 等须立刻换层；`false`：像素就绪后仍按 `transition` 播动画（含缓存命中，勿传 `true` 否则马赛克/叠化全灭）。
       */
      const tryDecodeAndSwap = (instant: boolean) => {
        if (g !== mainSwapGenRef.current) return;
        /**
         * 不在开过渡前等待 `decode()`：`load` 后位图已可用，再等 decode 会让主图明显晚于缩略高亮。
         * `decode()` 仅后台触发，利于合成器但不阻塞叠化/滑动。
         */
        if (typeof hidden.decode === "function") {
          void hidden.decode().catch(() => {});
        }
        const reduceMotion = viewerImagePrefersReducedMotion();
        if (reduceMotion || mode === "none" || instant) {
          finishSwapInstant();
        } else if (mode === "fade") {
          finishSwapCrossfade();
        } else if (mode === "slide") {
          finishSwapSlide();
        } else if (mode === "blur") {
          finishSwapBlur();
        } else if (mode === "zoom") {
          finishSwapZoom();
        } else if (mode === "mosaic") {
          finishSwapMosaic();
        } else {
          finishSwapInstant();
        }
      };

      /** 缓存命中时 `load` 与 `complete` 可能同帧触发两次，须只 swap 一次。 */
      let decodedOnce = false;
      /**
       * @param instantSwap - `true` 仅用于 `load` 失败兜底；`complete` 同步命中须传 `false` 才能播马赛克等。
       */
      const onReady = (instantSwap: boolean) => {
        if (decodedOnce) return;
        decodedOnce = true;
        applyMainImageClips();
        tryDecodeAndSwap(instantSwap);
      };

      hidden.addEventListener(
        "error",
        () => {
          if (g !== mainSwapGenRef.current) return;
          onReady(true);
        },
        { once: true },
      );
      hidden.addEventListener(
        "load",
        () => {
          if (g !== mainSwapGenRef.current) return;
          onReady(false);
        },
        { once: true },
      );
      /** 打断上一轮未结束的 `opacity` 过渡，避免叠化监听器与 `src` 竞态。 */
      hidden.style.transition = "none";
      hidden.style.filter = "";
      viewerRemoveMosaicOverlays(mainImageMountRef.current);
      hidden.src = next;
      /**
       * 与 Preact 版一致：同步 `complete` 仍走 `onReady(false)`，否则 `tryDecodeAndSwap(true)` 会强制瞬时换层，
       * 缓存命中时从第二张起马赛克/叠化等全部消失。
       */
      if (hidden.complete && hidden.naturalWidth > 0) {
        onReady(false);
      }
    };

    mainBufferSyncRef.current = runMainBufferSwap;
    runMainBufferSwap();
  });

  /**
   * 全屏壳层：`fixed` 根节点；**不在此函数内读** `displayImageSrc` / `getDisplayIndex`，仅读 `hasMultipleImages` 与静态 props。
   */
  const buildImageViewerShell = () => {
    return (
      <div
        ref={dialogRef}
        class={twMerge(
          "fixed inset-0 flex flex-col bg-transparent",
          className,
        )}
        style={{
          position: "fixed",
          top: "0",
          right: "0",
          bottom: "0",
          left: "0",
          zIndex: IMAGE_VIEWER_Z,
        }}
        role="dialog"
        aria-modal="true"
        aria-label={m.dialog}
        tabIndex={-1}
      >
        {/* 全屏遮罩：默认约 85% 黑，背后页面隐约可见；`maskClass` 可覆盖 */}
        <div
          class={twMerge(
            "absolute inset-0 z-0",
            maskClass ? maskClass : "bg-black/85",
          )}
          style={maskClass ? { position: "absolute", inset: "0", zIndex: 0 } : {
            position: "absolute",
            top: "0",
            right: "0",
            bottom: "0",
            left: "0",
            zIndex: 0,
            backgroundColor: "rgba(0, 0, 0, 0.85)",
          }}
          onClick={handleMaskClick as unknown as (e: Event) => void}
          aria-hidden
        />

        <div class="relative z-10 flex items-center justify-end gap-2 p-3">
          <button
            type="button"
            aria-label={m.close}
            class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg p-0 leading-none text-white/80 hover:bg-white/10 hover:text-white transition-colors"
            onClick={() => onClose?.()}
          >
            <IconClose class="h-5 w-5" />
          </button>
        </div>

        {hasMultipleImages() && (
          <button
            type="button"
            aria-label={m.prev}
            class="absolute left-4 top-1/2 z-10 inline-flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/50 p-0 leading-none text-white/90 hover:bg-black/70 hover:text-white transition-colors"
            onClick={handlePrev}
          >
            <IconChevronLeft class="h-6 w-6" />
          </button>
        )}

        {hasMultipleImages() && (
          <button
            type="button"
            aria-label={m.next}
            class="absolute right-4 top-1/2 z-10 inline-flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/50 p-0 leading-none text-white/90 hover:bg-black/70 hover:text-white transition-colors"
            onClick={handleNext}
          >
            <IconChevronRight class="h-6 w-6" />
          </button>
        )}

        <div
          class="absolute inset-0 z-[1] flex h-full w-full min-h-0 min-w-0 items-center justify-center p-4 pt-14 pb-24 overflow-hidden"
          style={{
            position: "absolute",
            top: "0",
            right: "0",
            bottom: "0",
            left: "0",
            zIndex: 1,
          }}
          onPointerDown={handleStagePointerDown as unknown as (
            e: Event,
          ) => void}
        >
          <div
            ref={transformLayerRef}
            style={viewerTranslateStyle}
            class="flex h-full w-full min-h-0 min-w-0 max-w-full items-center justify-center cursor-grab active:cursor-grabbing select-none touch-none will-change-transform"
            onPointerDown={handleImagePointerDown as unknown as (
              e: Event,
            ) => void}
            role="presentation"
          >
            {/* 内层：scale/rotate + transition（240ms）；样式由 memo 驱动，同 gallery previewStyle */}
            <div
              ref={transformInnerRef}
              style={viewerInnerTransformStyle}
              class={twMerge(
                "flex h-full w-full min-h-0 min-w-0 max-w-full items-center justify-center origin-center pointer-events-none select-none touch-none will-change-transform",
                viewerImagePrefersReducedMotion()
                  ? "transition-none"
                  : "transition-transform duration-240 ease-in-out motion-reduce:transition-none",
              )}
            >
              {/* 双 `img` 铺满舞台。scale-down：放得下就用原始尺寸，比舞台大才缩小，避免被裁切 */}
              <div
                ref={mainImageMountRef}
                class="relative h-full w-full min-h-0 min-w-0 max-w-full overflow-hidden flex items-center justify-center pointer-events-none"
              >
                <img
                  ref={mainImg0Ref}
                  alt=""
                  class="absolute inset-0 h-full w-full max-h-full max-w-full object-scale-down pointer-events-none select-none"
                  draggable={false}
                  loading="eager"
                  decoding="async"
                  style={{
                    opacity: 1,
                    zIndex: 2,
                  }}
                />
                <img
                  ref={mainImg1Ref}
                  alt=""
                  class="absolute inset-0 h-full w-full max-h-full max-w-full object-scale-down pointer-events-none select-none"
                  draggable={false}
                  loading="eager"
                  decoding="async"
                  style={{
                    opacity: 0,
                    zIndex: 1,
                  }}
                />
              </div>
            </div>
          </div>
        </div>

        <div
          data-image-viewer-chrome=""
          class="absolute bottom-0 left-0 right-0 z-20 flex items-center justify-center gap-2 py-3 px-4 bg-black/60 backdrop-blur-sm"
        >
          <button
            type="button"
            aria-label={m.zoomIn}
            class="p-2 rounded-lg text-white/80 hover:bg-white/10 hover:text-white transition-colors"
            onClick={(e: Event) => {
              e.stopPropagation();
              handleZoomIn();
            }}
          >
            <IconZoomIn class="w-5 h-5" />
          </button>
          <button
            type="button"
            aria-label={m.zoomOut}
            class="p-2 rounded-lg text-white/80 hover:bg-white/10 hover:text-white transition-colors"
            onClick={(e: Event) => {
              e.stopPropagation();
              handleZoomOut();
            }}
          >
            <IconZoomOut class="w-5 h-5" />
          </button>
          <button
            type="button"
            aria-label={m.rotateCcw}
            class="p-2 rounded-lg text-white/80 hover:bg-white/10 hover:text-white transition-colors"
            onClick={(e: Event) => {
              e.stopPropagation();
              handleRotateCcw();
            }}
          >
            <IconRotateCcw class="w-5 h-5" />
          </button>
          <button
            type="button"
            aria-label={m.rotateCw}
            class="p-2 rounded-lg text-white/80 hover:bg-white/10 hover:text-white transition-colors"
            onClick={(e: Event) => {
              e.stopPropagation();
              handleRotateCw();
            }}
          >
            <IconRotateCw class="w-5 h-5" />
          </button>
          <button
            type="button"
            aria-label={m.resetAriaLabel}
            class="px-3 py-1.5 rounded-lg text-sm text-white/80 hover:bg-white/10 hover:text-white transition-colors"
            onClick={(e: Event) => {
              e.stopPropagation();
              handleResetTransform();
            }}
          >
            {m.reset}
          </button>
        </div>

        {hasMultipleImages() && (
          <div
            ref={thumbnailStripMountRef}
            data-image-viewer-chrome=""
            class="absolute bottom-14 left-0 right-0 z-10 min-h-0 pointer-events-auto flex justify-center"
            aria-hidden={!showThumbnails}
          >
            {/* 仅随列表 / showThumbnails 变；勿在子 getter 内读当前索引，避免整行重挂载 */}
            {() => renderThumbnailStripBody()}
          </div>
        )}

        {hasMultipleImages() && (
          <div
            ref={viewerCounterMountRef}
            class="absolute inset-0 z-5 min-h-0 pointer-events-none"
          >
            <span class="absolute top-4 left-1/2 -translate-x-1/2 z-10 px-3 py-1.5 rounded-full bg-black/50 text-white/90 text-sm">
              {() => viewerCounterText()}
            </span>
          </div>
        )}
      </div>
    );
  };

  /**
   * **必须**无条件注册：`open` 从 false→true 时父级未必重跑本组件，
   * 若首帧因 `!isOpen` 跳过则永远无法挂 Portal。
   * 有 `document.body` 时把全屏壳挂到 `body`，以逃出文档主栏 `relative z-10` 叠层。
   */
  createRenderEffect(() => {
    const openNow = isOpen();
    const portalHost = getBrowserBodyPortalHost();
    if (!openNow || portalHost == null) return;
    const root = createPortal(() => buildImageViewerShell(), portalHost);
    onCleanup(() => {
      viewerRemoveMosaicOverlays(mainImageMountRef.current);
      root.unmount();
      /**
       * 对象 ref 不会随 Portal 卸载清空。留着旧节点的话，下次打开写 src 的 effect
       * 会先于新 Portal 执行，把地址写进已脱离文档的 img。
       */
      mainSwapGenRef.current += 1;
      mainViewTopSlotRef.current = 0;
      lastCommittedDisplayIndexRef.current = null;
      mainImg0Ref.current = null;
      mainImg1Ref.current = null;
      mainImageMountRef.current = null;
      dialogRef.current = null;
    });
    globalThis.queueMicrotask(() => {
      mainBufferSyncRef.current();
    });
  });

  /**
   * 打开后把圆角裁到当前位图上，并在图片解码或舞台尺寸变化时重算。
   * 注册在 Portal 之后，节点还没插上时用微任务重试。
   */
  createEffect(() => {
    if (!isOpen()) return;
    let detach = () => {};
    let cancelled = false;
    let tries = 0;
    const arm = () => {
      if (cancelled) return;
      const mount = mainImageMountRef.current;
      const a = mainImg0Ref.current;
      const b = mainImg1Ref.current;
      if (
        mount == null || !mount.isConnected || a == null || !a.isConnected ||
        b == null || !b.isConnected
      ) {
        if (tries++ < 8) globalThis.queueMicrotask(arm);
        return;
      }
      applyMainImageClips();
      const onLoad = () => applyMainImageClips();
      a.addEventListener("load", onLoad);
      b.addEventListener("load", onLoad);
      const win = globalThis.window;
      const onResize = () => applyMainImageClips();
      win?.addEventListener("resize", onResize);
      let observer: ResizeObserver | undefined;
      if (typeof ResizeObserver !== "undefined") {
        observer = new ResizeObserver(() => applyMainImageClips());
        observer.observe(mount);
      }
      detach = () => {
        a.removeEventListener("load", onLoad);
        b.removeEventListener("load", onLoad);
        win?.removeEventListener("resize", onResize);
        observer?.disconnect();
      };
    };
    arm();
    onCleanup(() => {
      cancelled = true;
      detach();
    });
  });

  /**
   * 打开时在对话框上听滚轮：向上放大、向下缩小，并以光标为中心。
   * 必须 `{ passive: false }`，否则页面或浏览器会把滚轮收走。
   * 注册在 Portal 之后，这样同一次打开时节点已经插上。
   */
  createEffect(() => {
    if (!isOpen()) return;
    let detach = () => {};
    let cancelled = false;
    let tries = 0;
    const arm = () => {
      if (cancelled) return;
      const dialog = dialogRef.current;
      if (dialog == null || !dialog.isConnected) {
        if (tries++ < 8) globalThis.queueMicrotask(arm);
        return;
      }
      let timer: ReturnType<typeof globalThis.setTimeout> | undefined;
      const onWheel = (e: WheelEvent) => {
        if (viewerWheelHitsChrome(e.target)) return;
        const scale = untrack(() => scaleRef.value);
        const next = viewerScaleAfterWheel(scale, e.deltaY, e.deltaMode);
        e.preventDefault();
        if (next === scale) return;
        const inner = transformInnerRef.current;
        if (inner != null) inner.style.transition = "none";
        const rect = inner?.getBoundingClientRect();
        const originX = rect == null ? e.clientX : rect.left + rect.width / 2;
        const originY = rect == null ? e.clientY : rect.top + rect.height / 2;
        const pan = untrack(() => positionRef.value);
        positionRef.value = viewerPanForWheelZoom(
          pan,
          scale,
          next,
          e.clientX,
          e.clientY,
          originX,
          originY,
        );
        scaleRef.value = next;
        if (timer !== undefined) globalThis.clearTimeout(timer);
        timer = globalThis.setTimeout(() => {
          timer = undefined;
          const el = transformInnerRef.current;
          if (el != null) el.style.removeProperty("transition");
        }, 120);
      };
      dialog.addEventListener("wheel", onWheel, { passive: false });
      detach = () => {
        dialog.removeEventListener("wheel", onWheel);
        if (timer !== undefined) globalThis.clearTimeout(timer);
      };
    };
    arm();
    onCleanup(() => {
      cancelled = true;
      detach();
    });
  });

  /**
   * 客户端：真实弹层仅由上方 Portal 挂到 `body`，此处返回隐藏占位（勿 `null`，以免 Hybrid 更新链异常）。
   * 无 `body`（纯 SSR）时内联 {@link Show}。
   */
  const imageViewerPortalAnchor = (
    <span
      style="display:none;width:0;height:0;overflow:hidden;position:absolute;clip:rect(0,0,0,0)"
      aria-hidden="true"
      data-dreamer-image-viewer-anchor=""
    />
  );

  if (getBrowserBodyPortalHost() != null) {
    return imageViewerPortalAnchor;
  }

  return (
    <Show when={isOpen} fallback={null}>
      {() => buildImageViewerShell()}
    </Show>
  );
}
