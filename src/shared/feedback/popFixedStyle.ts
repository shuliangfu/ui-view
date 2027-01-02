/**
 * Portal + `position: fixed` 下 Popover / Popconfirm 等的视口定位计算。
 * 与原先在 `relative` 容器内 `absolute` + `top-full` 等类名的几何语义一致（`mt-2`/`mb-2` 等 8px 间隔）。
 *
 * 共享翻转：优选方向被浏览器视口或裁切容器挡住，就朝相反方向开（上挡→下、右挡→左）。
 * 写死方位仍是优选方向；该侧放得下就保持，放不下才翻。浮层尺寸未知时不翻。
 */

/** 与 Tailwind `m-2` 竖向/横向与触发器外缘的默认间距（px）一致 */
export const PORTAL_POP_GAP_PX = 8;

/**
 * 挂到 `document.body` 的 Popover / Popconfirm 浮层 z-index。
 * 须高于 Modal 常驻 300 与全屏 9999，否则在弹层内打开时会落到遮罩下面。
 */
export const POP_OVERLAY_Z_INDEX = "100000";

export type FullPopStylePlacement =
  | "top"
  | "topLeft"
  | "topRight"
  | "bottom"
  | "bottomLeft"
  | "bottomRight"
  | "left"
  | "leftTop"
  | "leftBottom"
  | "right"
  | "rightTop"
  | "rightBottom";

/** 在具体方位之外增加 `auto`：按 `autoPrefers`（默认 `top`）试探并在视口不够时翻转 */
export type AutoPopPlacement = FullPopStylePlacement | "auto";

/** 浮层自身尺寸（用于判断是否被视口裁切） */
export interface PopSize {
  width: number;
  height: number;
}

/** 视口宽高（通常取 `window.innerWidth/innerHeight`） */
export interface ViewportSize {
  width: number;
  height: number;
}

/**
 * 浮层允许出现的可见矩形（视口坐标）。
 * 一般是浏览器视口与触发器各裁切祖先的交集。
 */
export interface PopBounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface ResolveAutoPopPlacementOptions {
  /** 触发器 `getBoundingClientRect()` */
  trigger: DOMRect;
  /** 调用方声明的方位；`"auto"` 与写死方位在被挡住时都会翻转 */
  preferred: AutoPopPlacement;
  /** `preferred === "auto"` 时优先尝试的具体方位，默认 `"top"` */
  autoPrefers?: FullPopStylePlacement;
  /** 浮层内容尺寸；宽或高为 0 时不做翻转，原样返回优选方位 */
  popup: PopSize;
  /** 触发器与浮层间距，默认 {@link PORTAL_POP_GAP_PX} */
  gap?: number;
  /** 视口，缺省时读 `window`；无 window 则视为 1024×768 */
  viewport?: ViewportSize;
  /** 视口内边距，默认 0。已传入 {@link bounds} 时由 bounds 自行包含内边距 */
  padding?: number;
  /**
   * 可见区域。缺省时若有 {@link anchor} 则按裁切祖先计算，否则用视口。
   */
  bounds?: PopBounds;
  /**
   * 触发器节点。用来把 `overflow` 不是 `visible` 的祖先并进可见区域。
   * 从父级向上走，避免把浮层自己的 `overflow-auto` 当成裁切边界。
   */
  anchor?: Element | null;
}

/**
 * `auto` 与具体方位的对立方向：上↔下、左↔右，对齐后缀保留（`topLeft` ↔ `bottomLeft`）。
 *
 * @param placement - 具体方位
 */
export function oppositePopPlacement(
  placement: FullPopStylePlacement,
): FullPopStylePlacement {
  switch (placement) {
    case "top":
      return "bottom";
    case "topLeft":
      return "bottomLeft";
    case "topRight":
      return "bottomRight";
    case "bottom":
      return "top";
    case "bottomLeft":
      return "topLeft";
    case "bottomRight":
      return "topRight";
    case "left":
      return "right";
    case "leftTop":
      return "rightTop";
    case "leftBottom":
      return "rightBottom";
    case "right":
      return "left";
    case "rightTop":
      return "leftTop";
    case "rightBottom":
      return "leftBottom";
    default:
      return placement;
  }
}

function isVerticalPlacement(p: FullPopStylePlacement): boolean {
  return p.startsWith("top") || p.startsWith("bottom");
}

function verticalSide(p: FullPopStylePlacement): "top" | "bottom" | null {
  if (p.startsWith("top")) return "top";
  if (p.startsWith("bottom")) return "bottom";
  return null;
}

function horizontalSide(p: FullPopStylePlacement): "left" | "right" | null {
  if (p.startsWith("left")) return "left";
  if (p.startsWith("right")) return "right";
  return null;
}

function verticalAlignments(
  p: FullPopStylePlacement,
): FullPopStylePlacement[] {
  const side = verticalSide(p);
  if (!side) return [p];
  return side === "top"
    ? ["top", "topLeft", "topRight"]
    : ["bottom", "bottomLeft", "bottomRight"];
}

function horizontalAlignments(
  p: FullPopStylePlacement,
): FullPopStylePlacement[] {
  const side = horizontalSide(p);
  if (!side) return [p];
  return side === "left"
    ? ["left", "leftTop", "leftBottom"]
    : ["right", "rightTop", "rightBottom"];
}

/**
 * 按具体方位计算浮层在视口中的轴对齐矩形（未做夹取）。
 *
 * @param tr - 触发器矩形
 * @param placement - 具体方位
 * @param size - 浮层尺寸
 * @param gap - 间距
 */
export function popBoxForPlacement(
  tr: DOMRect,
  placement: FullPopStylePlacement,
  size: PopSize,
  gap: number = PORTAL_POP_GAP_PX,
): { top: number; left: number; right: number; bottom: number } {
  const w = size.width;
  const h = size.height;
  const cx = tr.left + tr.width / 2;
  const cy = tr.top + tr.height / 2;
  switch (placement) {
    case "top":
      return {
        top: tr.top - gap - h,
        left: cx - w / 2,
        right: cx + w / 2,
        bottom: tr.top - gap,
      };
    case "topLeft":
      return {
        top: tr.top - gap - h,
        left: tr.left,
        right: tr.left + w,
        bottom: tr.top - gap,
      };
    case "topRight":
      return {
        top: tr.top - gap - h,
        left: tr.right - w,
        right: tr.right,
        bottom: tr.top - gap,
      };
    case "bottom":
      return {
        top: tr.bottom + gap,
        left: cx - w / 2,
        right: cx + w / 2,
        bottom: tr.bottom + gap + h,
      };
    case "bottomLeft":
      return {
        top: tr.bottom + gap,
        left: tr.left,
        right: tr.left + w,
        bottom: tr.bottom + gap + h,
      };
    case "bottomRight":
      return {
        top: tr.bottom + gap,
        left: tr.right - w,
        right: tr.right,
        bottom: tr.bottom + gap + h,
      };
    case "left":
      return {
        top: cy - h / 2,
        left: tr.left - gap - w,
        right: tr.left - gap,
        bottom: cy + h / 2,
      };
    case "leftTop":
      return {
        top: tr.top,
        left: tr.left - gap - w,
        right: tr.left - gap,
        bottom: tr.top + h,
      };
    case "leftBottom":
      return {
        top: tr.bottom - h,
        left: tr.left - gap - w,
        right: tr.left - gap,
        bottom: tr.bottom,
      };
    case "right":
      return {
        top: cy - h / 2,
        left: tr.right + gap,
        right: tr.right + gap + w,
        bottom: cy + h / 2,
      };
    case "rightTop":
      return {
        top: tr.top,
        left: tr.right + gap,
        right: tr.right + gap + w,
        bottom: tr.top + h,
      };
    case "rightBottom":
      return {
        top: tr.bottom - h,
        left: tr.right + gap,
        right: tr.right + gap + w,
        bottom: tr.bottom,
      };
    default:
      return {
        top: tr.top - gap - h,
        left: cx - w / 2,
        right: cx + w / 2,
        bottom: tr.top - gap,
      };
  }
}

function overflowOf(
  box: { top: number; left: number; right: number; bottom: number },
  bounds: PopBounds,
): { top: number; left: number; right: number; bottom: number; total: number } {
  const left = Math.max(0, bounds.left - box.left);
  const top = Math.max(0, bounds.top - box.top);
  const right = Math.max(0, box.right - bounds.right);
  const bottom = Math.max(0, box.bottom - bounds.bottom);
  return { top, left, right, bottom, total: left + top + right + bottom };
}

/** 把视口宽高收成带内边距的可见矩形。 */
export function viewportPopBounds(
  viewport: ViewportSize,
  padding: number = 0,
): PopBounds {
  return {
    left: padding,
    top: padding,
    right: viewport.width - padding,
    bottom: viewport.height - padding,
  };
}

function fallbackViewport(): ViewportSize {
  if (typeof globalThis.window !== "undefined") {
    return {
      width: globalThis.window.innerWidth,
      height: globalThis.window.innerHeight,
    };
  }
  return { width: 1024, height: 768 };
}

function pickLeastOverflow(
  trigger: DOMRect,
  candidates: FullPopStylePlacement[],
  preferred: FullPopStylePlacement,
  popup: PopSize,
  bounds: PopBounds,
  gap: number,
  axis: "vertical" | "horizontal" | "all",
): FullPopStylePlacement {
  let best = preferred;
  let bestScore = Number.POSITIVE_INFINITY;
  for (const c of candidates) {
    const ov = overflowOf(popBoxForPlacement(trigger, c, popup, gap), bounds);
    const score = axis === "vertical"
      ? ov.top + ov.bottom
      : axis === "horizontal"
      ? ov.left + ov.right
      : ov.total;
    const tieBreak = c === preferred ? -0.5 : 0;
    if (score + tieBreak < bestScore) {
      bestScore = score + tieBreak;
      best = c;
    }
  }
  return best;
}

const POP_OVERFLOW_CLIP_VALUES = new Set([
  "hidden",
  "auto",
  "scroll",
  "clip",
  "overlay",
]);

function popOverflowValueClips(value: string): boolean {
  return POP_OVERFLOW_CLIP_VALUES.has(value);
}

function popClassNameOf(el: Element): string {
  const cls = el.className;
  if (typeof cls === "string") return cls;
  return (cls as { baseVal?: string } | null)?.baseVal ?? "";
}

function popReadComputedStyle(el: Element): CSSStyleDeclaration | null {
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

/**
 * 这个祖先会不会把内部绝对定位浮层裁掉。
 * `html` / `body` 的页面滚动不算，否则所有弹出都会被收成文档框。
 */
function elementClipsPopOverlay(el: HTMLElement): boolean {
  if (
    el.hasAttribute("data-ui-modal-panel") ||
    el.hasAttribute("data-ui-modal-body")
  ) {
    return true;
  }
  if (
    popOverflowValueClips(el.style.overflow) ||
    popOverflowValueClips(el.style.overflowX) ||
    popOverflowValueClips(el.style.overflowY)
  ) {
    return true;
  }
  const st = popReadComputedStyle(el);
  if (
    st &&
    (popOverflowValueClips(st.overflow) ||
      popOverflowValueClips(st.overflowX) ||
      popOverflowValueClips(st.overflowY))
  ) {
    return true;
  }
  return /(?:^|\s)overflow-(?:x-|y-)?(?:hidden|auto|scroll|clip)(?:\s|$)/
    .test(popClassNameOf(el));
}

function intersectPopBounds(a: PopBounds, b: PopBounds): PopBounds | null {
  const next = {
    left: Math.max(a.left, b.left),
    top: Math.max(a.top, b.top),
    right: Math.min(a.right, b.right),
    bottom: Math.min(a.bottom, b.bottom),
  };
  if (next.right <= next.left || next.bottom <= next.top) return null;
  return next;
}

/**
 * 触发器周围真正看得见的矩形：视口（含内边距）再与裁切祖先相交。
 * 没有锚点时只返回视口。页面滚动的 `html` / `body` 不参与。
 *
 * @param anchor - 触发器；从父级向上找裁切容器
 * @param padding - 视口内边距
 * @param viewport - 缺省时读 `window`
 */
export function visiblePopBounds(
  anchor: Element | null | undefined,
  padding: number = 0,
  viewport?: ViewportSize,
): PopBounds {
  let bounds = viewportPopBounds(viewport ?? fallbackViewport(), padding);
  if (anchor == null) return bounds;
  const doc = anchor.ownerDocument;
  const body = doc?.body ?? null;
  const root = doc?.documentElement ?? null;
  let cur: HTMLElement | null = anchor.parentElement;
  while (cur && cur !== body && cur !== root) {
    if (elementClipsPopOverlay(cur)) {
      const r = cur.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        const next = intersectPopBounds(bounds, {
          left: r.left,
          top: r.top,
          right: r.right,
          bottom: r.bottom,
        });
        if (next) bounds = next;
      }
    }
    cur = cur.parentElement;
  }
  return bounds;
}

/**
 * 为声明方位选择最终具体方位：主轴被挡住则翻到对侧；
 * 交叉轴被裁则改为朝内的对齐（如居中偏右溢出 → `*Right`，向左展开）。
 * 写死方位同样翻转；尺寸未知时由调用方提前返回，不进这里。
 *
 * @param options - 触发器、优选方位与浮层尺寸
 */
export function resolveAutoPopPlacement(
  options: ResolveAutoPopPlacementOptions,
): FullPopStylePlacement {
  const preferred = options.preferred;
  const autoPrefers = options.autoPrefers ?? "top";
  const concrete = preferred === "auto" ? autoPrefers : preferred;
  const popup = options.popup;
  if (!(popup.width > 0) || !(popup.height > 0)) return concrete;
  const viewport = options.viewport ?? fallbackViewport();
  const padding = options.padding ?? 0;
  const bounds = options.bounds ??
    (options.anchor != null
      ? visiblePopBounds(options.anchor, padding, viewport)
      : viewportPopBounds(viewport, padding));
  return flipPlacementToFit(
    concrete,
    options.trigger,
    popup,
    viewport,
    options.gap ?? PORTAL_POP_GAP_PX,
    padding,
    bounds,
  );
}

/**
 * 按「边挡住就朝相反方向」规则，从具体优选方位得到最终方位。
 * `bounds` 缺省时用视口加 `padding`。优选侧溢出更少（或一样）时保持原侧。
 *
 * @param preferred - 优选具体方位
 * @param trigger - 触发器矩形
 * @param popup - 浮层尺寸
 * @param viewport - 视口；传入 `bounds` 时只作缺省回退
 * @param gap - 间距
 * @param padding - 视口内边距；已传入 `bounds` 时不再叠加
 * @param bounds - 可见区域；缺省则由视口与 padding 生成
 */
export function flipPlacementToFit(
  preferred: FullPopStylePlacement,
  trigger: DOMRect,
  popup: PopSize,
  viewport: ViewportSize,
  gap: number = PORTAL_POP_GAP_PX,
  padding: number = 0,
  bounds?: PopBounds,
): FullPopStylePlacement {
  const limit = bounds ?? viewportPopBounds(viewport, padding);
  let next = preferred;
  if (isVerticalPlacement(preferred)) {
    const opp = oppositePopPlacement(preferred);
    const prefOv = overflowOf(
      popBoxForPlacement(trigger, preferred, popup, gap),
      limit,
    );
    const oppOv = overflowOf(
      popBoxForPlacement(trigger, opp, popup, gap),
      limit,
    );
    const prefMain = prefOv.top + prefOv.bottom;
    const oppMain = oppOv.top + oppOv.bottom;
    if (oppMain < prefMain) next = opp;
    next = pickLeastOverflow(
      trigger,
      verticalAlignments(next),
      next,
      popup,
      limit,
      gap,
      "horizontal",
    );
  } else {
    const opp = oppositePopPlacement(preferred);
    const prefOv = overflowOf(
      popBoxForPlacement(trigger, preferred, popup, gap),
      limit,
    );
    const oppOv = overflowOf(
      popBoxForPlacement(trigger, opp, popup, gap),
      limit,
    );
    const prefMain = prefOv.left + prefOv.right;
    const oppMain = oppOv.left + oppOv.right;
    if (oppMain < prefMain) next = opp;
    next = pickLeastOverflow(
      trigger,
      horizontalAlignments(next),
      next,
      popup,
      limit,
      gap,
      "vertical",
    );
  }
  return next;
}

/**
 * 根据触发器在视口内的外接矩形，计算挂到 `document.body` 的 `fixed` 浮层内联 style。
 * 不依赖 `absolute` 祖先，避免被 `overflow` 裁剪，便于与 rAF 同步 `getBoundingClientRect` 跟随滚动。
 *
 * @param tr - 触发器 `getBoundingClientRect()` 结果
 * @param placement - 与原先 Tailwind 方位类对应的语义（须为已解析的具体方位，不含 `auto`）
 * @returns 可直接赋给 `style` 的 plain object（`top/left/.../transform` 等）
 */
export function computePopFixedStyle(
  tr: DOMRect,
  placement: FullPopStylePlacement,
): Record<string, string> {
  if (typeof globalThis.window === "undefined") {
    return { zIndex: POP_OVERLAY_Z_INDEX };
  }
  const w = globalThis.window;
  const ih = w.innerHeight;
  const iw = w.innerWidth;
  const g = PORTAL_POP_GAP_PX;
  switch (placement) {
    case "top":
      return {
        bottom: `${ih - tr.top + g}px`,
        left: `${tr.left + tr.width / 2}px`,
        transform: "translateX(-50%)",
        zIndex: POP_OVERLAY_Z_INDEX,
      };
    case "topLeft":
      return {
        bottom: `${ih - tr.top + g}px`,
        left: `${tr.left}px`,
        zIndex: POP_OVERLAY_Z_INDEX,
      };
    case "topRight":
      return {
        bottom: `${ih - tr.top + g}px`,
        right: `${iw - tr.right}px`,
        zIndex: POP_OVERLAY_Z_INDEX,
      };
    case "bottom":
      return {
        top: `${tr.bottom + g}px`,
        left: `${tr.left + tr.width / 2}px`,
        transform: "translateX(-50%)",
        zIndex: POP_OVERLAY_Z_INDEX,
      };
    case "bottomLeft":
      return {
        top: `${tr.bottom + g}px`,
        left: `${tr.left}px`,
        zIndex: POP_OVERLAY_Z_INDEX,
      };
    case "bottomRight":
      return {
        top: `${tr.bottom + g}px`,
        right: `${iw - tr.right}px`,
        zIndex: POP_OVERLAY_Z_INDEX,
      };
    case "left":
      return {
        right: `${iw - tr.left + g}px`,
        top: `${tr.top + tr.height / 2}px`,
        transform: "translateY(-50%)",
        zIndex: POP_OVERLAY_Z_INDEX,
      };
    case "leftTop":
      return {
        right: `${iw - tr.left + g}px`,
        top: `${tr.top}px`,
        zIndex: POP_OVERLAY_Z_INDEX,
      };
    case "leftBottom":
      return {
        right: `${iw - tr.left + g}px`,
        bottom: `${ih - tr.bottom}px`,
        zIndex: POP_OVERLAY_Z_INDEX,
      };
    case "right":
      return {
        top: `${tr.top + tr.height / 2}px`,
        left: `${tr.right + g}px`,
        transform: "translateY(-50%)",
        zIndex: POP_OVERLAY_Z_INDEX,
      };
    case "rightTop":
      return {
        top: `${tr.top}px`,
        left: `${tr.right + g}px`,
        zIndex: POP_OVERLAY_Z_INDEX,
      };
    case "rightBottom":
      return {
        bottom: `${ih - tr.bottom}px`,
        left: `${tr.right + g}px`,
        zIndex: POP_OVERLAY_Z_INDEX,
      };
    default:
      return { zIndex: POP_OVERLAY_Z_INDEX };
  }
}

/**
 * 解析 `auto` 后计算 `fixed` style，并返回实际方位（供箭头跟随）。
 * 浮层尺寸未知时按 `autoPrefers`（默认 `top`）落位，不翻转。
 *
 * @param tr - 触发器矩形
 * @param preferred - 声明方位（可 `auto`）
 * @param popup - 已测得的浮层尺寸；未知时传 `{ width: 0, height: 0 }`
 * @param options - `autoPrefers` / `gap` / `viewport` / `padding` / `bounds` / `anchor`
 */
export function computeAutoPopFixedStyle(
  tr: DOMRect,
  preferred: AutoPopPlacement,
  popup: PopSize,
  options?: Pick<
    ResolveAutoPopPlacementOptions,
    "autoPrefers" | "gap" | "viewport" | "padding" | "bounds" | "anchor"
  >,
): { style: Record<string, string>; placement: FullPopStylePlacement } {
  const placement = resolveAutoPopPlacement({
    trigger: tr,
    preferred,
    popup,
    autoPrefers: options?.autoPrefers,
    gap: options?.gap,
    viewport: options?.viewport,
    padding: options?.padding,
    bounds: options?.bounds,
    anchor: options?.anchor,
  });
  return { style: computePopFixedStyle(tr, placement), placement };
}

/**
 * 右键菜单等「点坐标」浮层：默认向点击处右下展开；右边挡住则向左，下边挡住则向上；
 * 仍溢出时再夹入可见区域内边距。传入 `bounds` 时按裁切容器而不是整窗。
 *
 * @param x - 视口 X（通常是 `clientX`）
 * @param y - 视口 Y（通常是 `clientY`）
 * @param size - 菜单尺寸；未知时先落在点上且不翻转
 * @param viewport - 视口
 * @param padding - 视口内边距，默认 0
 * @param bounds - 可见区域；缺省则由视口与 padding 生成
 */
export function resolvePointFixedPosition(
  x: number,
  y: number,
  size: PopSize,
  viewport: ViewportSize,
  padding: number = 0,
  bounds?: PopBounds,
): { x: number; y: number; flippedX: boolean; flippedY: boolean } {
  const limit = bounds ?? viewportPopBounds(viewport, padding);
  const minX = limit.left;
  const minY = limit.top;
  const maxX = limit.right;
  const maxY = limit.bottom;
  let left = x;
  let top = y;
  let flippedX = false;
  let flippedY = false;
  if (size.width > 0) {
    if (x + size.width > maxX && x - size.width >= minX) {
      left = x - size.width;
      flippedX = true;
    } else if (x + size.width > maxX) {
      left = Math.max(minX, maxX - size.width);
      flippedX = true;
    }
    if (left < minX) left = minX;
  }
  if (size.height > 0) {
    if (y + size.height > maxY && y - size.height >= minY) {
      top = y - size.height;
      flippedY = true;
    } else if (y + size.height > maxY) {
      top = Math.max(minY, maxY - size.height);
      flippedY = true;
    }
    if (top < minY) top = minY;
  }
  return { x: left, y: top, flippedX, flippedY };
}

export {
  arrowAnchorOffset,
  computeArrowAnchorStyle,
  POP_ARROW_SAFE_INSET_PX,
  POP_ARROW_SIZE_PX,
  popArrowSide,
} from "./pop-arrow-style.ts";
export type { ArrowAnchorOffset, PopArrowSide } from "./pop-arrow-style.ts";
