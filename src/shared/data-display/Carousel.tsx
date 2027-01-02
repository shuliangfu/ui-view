/**
 * Carousel 轮播图/幻灯片（View）。
 * 多张内容横向/纵向轮播；自动播放、指示点、箭头、一屏多图、循环（`slide` 为 CSS `transform` 轨道平移，非 overflow 手指滑动）。
 *
 * **SSR / 无 document：** 浏览器下根节点为静态 `div`，仅**内部**用函数子渲染轨道与控件，避免「整组件返回 `() => tree`」时与 `insert` 的 effect 同层订阅 `current`，重跑会再次执行 `Carousel(props)`、重复 `createSignal` 导致切页空白或乱跳。
 * {@link getDocument} 为 `null` 时同步展开内层，不注册 autoplay 定时器。
 * **autoplay：** 指针悬停在轮播区域内时暂停，移出后重新等满一个 interval。
 *
 * **受控与父级结构：** `current` 请传 `() => sig.value` 等 getter 即可；勿在父级本征节点下再包一层
 * `{() => <Carousel …/>}`，否则子列表含动态 getter 时 View 无法 canPatch，轮播根会被整块重挂，切换动画失效。
 *
 * **`effect="slide"`：** 轨道用 `transform: translateX/Y` + 行内 `transition` 平移；切页在 `requestAnimationFrame` 后再提交索引。不用 `scrollTo(smooth)`（易与 patch、snap 冲突，表现为闪切或邻页露边）。
 * **`infinite` + `slide` + `slidesToShow===1`（≥2 张）：** 轨道首尾各克隆一页，末→首继续同向平移后再无过渡对齐真首帧，避免环形时整轨百分比从「最后一格」跳回「第一格」产生反向滑动感（与 ui-preact 一致）。
 *
 * **`images` + `lazySlides=false`：** 幻灯片内用原生 `<img>`（`loading="eager"`），不用 {@link Image}，避免其 loading 时 `opacity-0` 与卸载清空 `src` 在切页重绘时出现长时间黑块。
 * **`compatImages`：** 与 `images` 下标对齐。主图 `error` 后先换这一张，再失败才写入内置占位，规则同 Image 的 `compatSrc`。
 *
 * **层叠效果（fade / zoom / flip / mosaic）**：与图片查看器（`ImageViewer`）相同思路——切页时上一张垫底；`mosaic` 为小方格随机渐入（仅 `images` 模式），`children` 模式下降级为 `fade`。
 * **`effect="random"`**：每次切页在 slide / fade / zoom / flip / mosaic 中随机择一（仅 `children` 时不含 mosaic）；首帧固定按 slide 布局以兼顾 SSR。
 *
 * **勿把轨道与箭头、指示点放进同一函数子返回的数组**：`insert` 对数组子整段替换（尾锚 `view:array-end`），会导致轨道 DOM 每次切页重建，过渡无效；应轨道、指示点分函数子，箭头静态 + `goRef`。
 *
 * **`arrows` / `swipe`：** `arrows` 控制是否显示左右切换按钮；`swipe` 控制是否在轮播区域用鼠标拖移或手指滑动切页（与 `touch-action` 配合，横向轮播保留纵向滚动手势）。二者独立，例如移动端可 `arrows={false} swipe` 仅手势切换。
 *
 * **滑动跟手：** `effect="slide"` 时在轨道百分比平移上叠加像素偏移；层叠效果（`fade` / `zoom` / `flip` / `mosaic`）无横向长条轨道，跟手阶段对**整轨容器**做同向 `translate`，松手后仍走各自 CSS 过渡切页；非 `infinite` 时在首尾阻尼为单向位移。
 */

import {
  createEffect,
  createSignal,
  getDocument,
  type JSXRenderable,
  onCleanup,
  untrack,
} from "@dreamer/view";
import { twMerge } from "tailwind-merge";
/** 按需：单文件图标，避免经 icons/mod 拉入全表 */
import { IconChevronLeft } from "../basic/icons/ChevronLeft.tsx";
import { IconChevronRight } from "../basic/icons/ChevronRight.tsx";
import { IMAGE_BUILTIN_FALLBACK_SRC } from "./image-fallback-src.ts";

import type {
  CarouselConcreteTransitionEffect,
  CarouselMessages,
  CarouselProps,
} from "./carousel-types.ts";
import {
  carouselSlidesInfo,
  defaultCarouselMessages,
} from "./carousel-types.ts";
import type { CarouselStackedKind } from "./carousel-effects.ts";
import {
  CAROUSEL_MOSAIC_CELL_MS,
  CAROUSEL_MOSAIC_COLS,
  CAROUSEL_MOSAIC_ROWS,
  CAROUSEL_MOSAIC_STAGGER_MS,
  carouselIsStackedEffect,
  carouselMosaicInnerContentBoxInTrack,
  carouselNativeImgClass,
  carouselObjectFitDrawRect,
  carouselPickRandomConcreteEffect,
  carouselPrefersReducedMotion,
  carouselRemoveMosaicOverlays,
  carouselResolveRenderEffect,
  carouselSameResourceUrl,
  carouselStackedSlideLayoutStyle,
  carouselStackedSlideStyle,
} from "./carousel-effects.ts";
import { uiViewText } from "../../locale.ts";

export type {
  CarouselConcreteTransitionEffect,
  CarouselMessages,
  CarouselProps,
  CarouselTransitionEffect,
} from "./carousel-types.ts";
export { defaultCarouselMessages } from "./carousel-types.ts";

/**
 * 将原始索引归一化到 `[0, count)`。
 *
 * @param raw - 原始下标
 * @param count - 张数
 */
/**
 * 用户兼容图是否可写入 `img.src`。与 Image 的 fallback 检查一致：
 * 拒绝 `javascript:` / `vbscript:`，`data:` 只留栅格图。
 */
function carouselSafeImageUrl(url: string): boolean {
  if (!url) return false;
  const lower = url.toLowerCase();
  if (lower.startsWith("javascript:") || lower.startsWith("vbscript:")) {
    return false;
  }
  if (lower.startsWith("data:")) {
    return /^data:image\/(png|jpeg|jpg|gif|webp|bmp|avif|x-icon|vnd\.microsoft\.icon)[;,]/
      .test(lower);
  }
  return true;
}

/** 这一张主图失败后要试的兼容地址。无效、空白或与主图相同则不启用。 */
function carouselCompatCandidate(
  primary: string,
  compat: string | undefined,
): string {
  if (typeof compat !== "string") return "";
  const trimmed = compat.trim();
  if (!trimmed || carouselSameResourceUrl(trimmed, primary)) return "";
  return carouselSafeImageUrl(trimmed) ? trimmed : "";
}

/**
 * 主图失败先换 `compatImages` 里同一下标的地址，再失败才换内置占位。
 * `data-carousel-fb="compat"` 表示已经换过兼容图；`"1"` 表示已经是占位，避免 onError 打转。
 * 懒加载把 `src` 清成空串时不当成失败。
 */
function onCarouselImageError(
  primary: string,
  compat: string | undefined,
): (ev: Event) => void {
  const candidate = carouselCompatCandidate(primary, compat);
  /**
   * `error` 不冒泡，JSX `onError` 的 document 委托收不到。
   * 这里挂在 img 自己身上。换 src 时浏览器可能同步再派发一次 error，
   * 这一轮只前进一级，微任务后再放开。
   */
  let handling = false;
  return (ev: Event) => {
    const el = ev.currentTarget as HTMLImageElement | null;
    if (!el || handling || el.dataset.carouselFb === "1") return;
    const current = el.getAttribute("src") || "";
    if (!current) return;
    handling = true;
    queueMicrotask(() => {
      handling = false;
    });
    if (
      candidate &&
      el.dataset.carouselFb !== "compat" &&
      !carouselSameResourceUrl(current, candidate)
    ) {
      el.dataset.carouselFb = "compat";
      el.src = candidate;
      return;
    }
    el.dataset.carouselFb = "1";
    el.src = IMAGE_BUILTIN_FALLBACK_SRC;
  };
}

/** 把失败回退直接绑到这张 img 上。同一元素重复 ref 时先摘掉旧监听。 */
function bindCarouselImgError(primary: string, compat: string | undefined) {
  const handler = onCarouselImageError(primary, compat);
  return (el: HTMLImageElement | null) => {
    if (!el) return;
    const bag = el as HTMLImageElement & {
      __carouselImgError?: (ev: Event) => void;
    };
    const prev = bag.__carouselImgError;
    if (prev === handler) return;
    if (prev) el.removeEventListener("error", prev);
    bag.__carouselImgError = handler;
    el.addEventListener("error", handler);
  };
}

function carouselNormalizeIndex(raw: number, count: number): number {
  if (count === 0) return 0;
  const n = Math.trunc(raw);
  if (!Number.isFinite(n)) return 0;
  return ((n % count) + count) % count;
}

/**
 * 层叠垫底与马赛克 `createEffect` 使用的「已提交到轮播内部的页码」：仅对内部页码 signal 归一化。
 *
 * **勿在 `createEffect` 内用 {@link carouselResolveCurrentIndex} 取 `cur`：** 受控时会读 `current()`，
 * 从而追踪外层 store；父级每次写同一索引都会重跑 effect，cleanup 打断马赛克定时器，表现为 arm/finalize 刷屏。
 * **`go` / autoplay** 的相对位移也应以此函数（已提交 internal）为基准，勿单独用 `carouselResolveCurrentIndex`。
 *
 * @param internalVal - 组件内 `createSignal` 保存的当前页（与 commit 写入同步）
 * @param count - 张数
 */
function carouselEffectCommittedSlideIndex(
  internalVal: number,
  count: number,
): number {
  if (count === 0) return 0;
  return carouselNormalizeIndex(internalVal, count);
}

/**
 * 解析当前页（受控 getter 或 `internalVal`），供轨道、指示点、手势等共用；层叠垫底与马赛克 `createEffect` 请用
 * {@link carouselEffectCommittedSlideIndex}，避免在 effect 内追踪受控 `current()`。
 *
 * @param p - 轮播 props
 * @param internalVal - 非受控时内部 signal 的 `.value`
 * @param count - 张数
 */
function carouselResolveCurrentIndex(
  p: CarouselProps,
  internalVal: number,
  count: number,
): number {
  if (count === 0) return 0;
  if (p.current === undefined) {
    return carouselNormalizeIndex(internalVal, count);
  }
  const v = typeof p.current === "function" ? p.current() : p.current;
  const num = typeof v === "number" ? v : Number(v);
  return carouselNormalizeIndex(num, count);
}

/**
 * 轨道布局、指示点、跟手首尾钳制用的逻辑页下标。
 *
 * **层叠（含 mosaic）** 与 **slide 平移轨** 均与 {@link commitCarouselIndex} 写入的 internal 对齐（与 ui-preact 一致），
 * 避免无限末→首收尾后受控 `current()` 滞后导致轨道反向扫过中间张。
 *
 * @param p - 轮播 props
 * @param internalVal - 内部 signal 当前值
 * @param count - 张数
 * @param effectResolved - 当前帧解析后的具体过渡
 */
function carouselTrackDisplaySlideIndex(
  p: CarouselProps,
  internalVal: number,
  count: number,
  effectResolved: CarouselConcreteTransitionEffect,
): number {
  if (count === 0) return 0;
  if (carouselIsStackedEffect(effectResolved)) {
    return carouselEffectCommittedSlideIndex(internalVal, count);
  }
  if (effectResolved === "slide") {
    return carouselEffectCommittedSlideIndex(internalVal, count);
  }
  return carouselResolveCurrentIndex(p, internalVal, count);
}

/**
 * 指示点高亮：`mosaic` 播放中 active 真节点透明，主画面为垫底上一张；高亮应与该可见页一致（见 ui-preact 同源注释）。
 */
function carouselDotsActiveSlideIndex(
  p: CarouselProps,
  internalVal: number,
  count: number,
  effectResolved: CarouselConcreteTransitionEffect,
  mosaicSuppress: boolean,
  underIdx: number | null,
): number {
  if (count === 0) return 0;
  if (
    effectResolved === "mosaic" &&
    mosaicSuppress &&
    underIdx !== null
  ) {
    return carouselEffectCommittedSlideIndex(underIdx, count);
  }
  return carouselTrackDisplaySlideIndex(
    p,
    internalVal,
    count,
    effectResolved,
  );
}

export function Carousel(props: CarouselProps): JSXRenderable {
  /** 合并默认中文文案与外部传入 messages */
  const m: CarouselMessages = {
    ...defaultCarouselMessages,
    ...(props.messages ?? {}),
  };
  /** 非受控（未传 `current`）时的内部当前页 */
  const internalIndexRef = createSignal(0);
  /**
   * `effect="random"` 时当前这一次切页使用的具体效果；首帧固定为 slide，便于 SSR 与客户端首屏一致，首次切页起才抽签。
   */
  const randomEffectPickRef = createSignal<CarouselConcreteTransitionEffect>(
    "slide",
  );
  /** 与 `resolveCurrent` 同步，供定时器 tick 读取 */
  const currentRef = { current: 0 };
  /**
   * `setInterval` 内调用最新 `go`；若闭包捕获初次挂载的 `go`，受控下 `onChange` 已更新但 `currentRef` 不前进，会反复请求同一页。
   */
  const goRef: { current: (delta: number) => void } = { current: () => {} };

  /** 轨道根 DOM，供 `mosaic` 叠层 `appendChild` */
  const carouselTrackMountRef: { current: HTMLElement | null } = {
    current: null,
  };
  /** `mosaic` 播放中方格叠层替代当前页，避免与下层 `img` 叠画 */
  const mosaicSuppressActiveRef = createSignal(false);
  /** 防止快速连点时旧马赛克 `finalize` 误清状态 */
  let carouselMosaicRunId = 0;

  /** 最外层轮播容器：挂载滑动切换的指针监听 */
  const carouselRootRef: { current: HTMLElement | null } = { current: null };
  /**
   * ref 每次写入时 bump，使滑动 `createEffect` 在 DOM 就绪或容器替换后重新 `addEventListener`。
   */
  const carouselRootMountTick = createSignal(0);

  /**
   * 滑动跟手：沿主方向（横为 `clientX` 差、纵为 `clientY` 差）的像素偏移。
   * - `slide`：写入 `translate(calc(-索引% + 偏移))`；
   * - 层叠效果：整轨 `translate`，仅预览位移，切页仍由层叠 opacity/transform 动画承担。
   */
  const carouselSwipeDragPxRef = createSignal(0);
  /**
   * 指针按下后是否已产生跟手位移会话；为真时轨道 `transform` 关闭 transition，避免逐帧与 CSS 过渡打架。
   */
  const carouselSwipeDraggingRef = createSignal(false);

  /**
   * `infinite` + 平移 `slide` + `slidesToShow===1`：轨道首尾各克隆一页；视觉索引驱动 transform（0..count+1），
   * 末张→首张同向滑入尾克隆后再于 RAF 内无过渡对齐真首（与 ui-preact 同源实现）。
   */
  const carouselSlideVisualIdxRef = createSignal(1);
  const carouselSlideWrapLockRef = createSignal(false);
  const carouselSlideSnapNoTransRef = createSignal(false);
  const carouselSlideWrapGenRef = { current: 0 };
  const carouselSlideWrapTimerRef: {
    current: ReturnType<typeof globalThis.setTimeout> | undefined;
  } = { current: undefined };

  /**
   * 自动播放链式 `setTimeout` 的代次：effect 清理时递增，使已排队回调失效（与 ui-preact 行为对齐）。
   */
  const autoplayLaneGenRef = { current: 0 };
  const autoplayNextTimerRef: {
    current: ReturnType<typeof globalThis.setTimeout> | undefined;
  } = { current: undefined };

  /**
   * 手动切换时 bump `.value`，让 autoplay 的 effect 重跑并清除旧定时器、重新计时，
   * 避免与 setInterval 叠加导致乱跳。
   */
  const resetAutoplayTokenRef = createSignal(0);
  const resetAutoplay = () => {
    resetAutoplayTokenRef((t) => t + 1);
  };
  /** 指针在轮播内时暂停自动播放，移出后重新等满一个 interval。 */
  const autoplayHoverPausedRef = createSignal(false);
  const onAutoplayHoverEnter = () => {
    autoplayHoverPausedRef.value = true;
  };
  const onAutoplayHoverLeave = () => {
    autoplayHoverPausedRef.value = false;
  };

  /**
   * 提交页码：在浏览器端延后到下一 animation frame 再写入 signal / onChange，
   * 让上一帧 paint 后再 patch 轨道的 `transform` 或层叠 `opacity`，CSS `transition` 才能从旧值插值。
   */
  const commitCarouselIndex = (next: number) => {
    const { count } = carouselSlidesInfo(props);
    const normalized = count === 0 ? 0 : carouselNormalizeIndex(next, count);
    if (
      count > 0 && (props.effect ?? "slide") === "random"
    ) {
      /** 与 `go` 一致：用已提交 internal，避免受控 `current()` 滞后导致 random 抽签误判 */
      const prevCur = carouselEffectCommittedSlideIndex(
        internalIndexRef.value,
        count,
      );
      if (carouselNormalizeIndex(prevCur, count) !== normalized) {
        randomEffectPickRef.value = carouselPickRandomConcreteEffect(props);
      }
    }
    /** 受控与非受控均写回 internal，与层叠/马赛克及 `go` 的 committed 基准一致（对齐 ui-preact） */
    props.onChange?.(normalized);
    internalIndexRef.value = normalized;
    currentRef.current = normalized;
  };

  const scheduleCarouselIndexCommit = (next: number) => {
    if (
      getDocument() != null &&
      typeof globalThis.requestAnimationFrame === "function"
    ) {
      globalThis.requestAnimationFrame(() => commitCarouselIndex(next));
    } else {
      commitCarouselIndex(next);
    }
  };

  /**
   * 清除环形平移 wrap 的延时收尾，避免与下一次切页叠用。
   */
  const clearCarouselSlideWrapTimer = () => {
    const t = carouselSlideWrapTimerRef.current;
    if (t !== undefined) {
      globalThis.clearTimeout(t);
      carouselSlideWrapTimerRef.current = undefined;
    }
  };

  /**
   * 中断进行中的 infinite-slide 克隆过渡，把视觉索引拉回与当前逻辑页一致。
   */
  const abortInfiniteSlideWrapAnim = () => {
    clearCarouselSlideWrapTimer();
    if (!carouselSlideWrapLockRef.value) return;
    carouselSlideWrapLockRef.value = false;
    carouselSlideSnapNoTransRef.value = false;
    const { count: n } = carouselSlidesInfo(props);
    if (n < 2) {
      carouselSlideVisualIdxRef.value = 1;
      return;
    }
    /** 与 {@link go} 一致：wrap 中断时须对齐已提交 internal，勿读滞后 `current()` 误设视觉格 */
    const L = carouselEffectCommittedSlideIndex(
      internalIndexRef.value,
      n,
    );
    carouselSlideVisualIdxRef.value = L + 1;
  };

  /**
   * 尾克隆滑完后：无过渡对齐到真首屏索引 1，并提交逻辑页 0。
   * `setTimeout` 与绘制帧不同步时，同一宏任务内立刻改 translate 仍可能带 transition 插值；先 RAF 再对齐（与 ui-preact 一致）。
   */
  const finishSlideForwardWrap = () => {
    clearCarouselSlideWrapTimer();
    globalThis.requestAnimationFrame(() => {
      carouselSlideSnapNoTransRef.value = true;
      carouselSlideVisualIdxRef.value = 1;
      commitCarouselIndex(0);
      globalThis.requestAnimationFrame(() => {
        carouselSlideSnapNoTransRef.value = false;
        carouselSlideWrapLockRef.value = false;
      });
    });
  };

  /**
   * 首克隆滑完后：无过渡对齐到真末屏，并提交逻辑页 count-1。
   *
   * @param count - 真实张数
   */
  const finishSlideBackwardWrap = (count: number) => {
    clearCarouselSlideWrapTimer();
    globalThis.requestAnimationFrame(() => {
      carouselSlideSnapNoTransRef.value = true;
      carouselSlideVisualIdxRef.value = count;
      commitCarouselIndex(count - 1);
      globalThis.requestAnimationFrame(() => {
        carouselSlideSnapNoTransRef.value = false;
        carouselSlideWrapLockRef.value = false;
      });
    });
  };

  /**
   * 切换页码（供箭头、autoplay、指示点调用）；每次读取最新 `count` / `current`，无需依赖函数子重挂。
   *
   * @param delta - 相对当前页的位移（±1）
   */
  const go = (delta: number) => {
    const { count } = carouselSlidesInfo(props);
    if (count === 0) return;
    /** 箭头 / autoplay 切页时丢弃跟手位移，避免 `calc(% + px)` 与逻辑页错位（受控 `current` 下同理）。 */
    carouselSwipeDraggingRef.value = false;
    carouselSwipeDragPxRef.value = 0;
    /**
     * 克隆首尾过渡中：仅判断 timer 会漏掉「timer 已空、锁仍在」的窗口；叠用 `go` 会叠 RAF/视觉与下一次切页。
     */
    if (
      carouselSlideWrapTimerRef.current !== undefined ||
      carouselSlideWrapLockRef.value
    ) {
      abortInfiniteSlideWrapAnim();
    }
    const infinite = props.infinite !== false;
    /**
     * 相对位移的「当前页」以已向内部提交的 {@link internalIndexRef} 为准，避免受控 `current()` 与 internal 短暂错位。
     */
    const c = carouselEffectCommittedSlideIndex(
      internalIndexRef.value,
      count,
    );
    let next = c + delta;
    if (infinite) next = ((next % count) + count) % count;
    else next = Math.max(0, Math.min(count - 1, next));

    const eff = carouselResolveRenderEffect(props, randomEffectPickRef.value);
    const slidesToShow = props.slidesToShow ?? 1;
    const slideInfiniteStrip = count >= 2 &&
      infinite &&
      !carouselIsStackedEffect(eff) &&
      eff === "slide" &&
      slidesToShow === 1;

    if (slideInfiniteStrip && delta === 1 && c === count - 1 && next === 0) {
      const g = ++carouselSlideWrapGenRef.current;
      carouselSlideWrapLockRef.value = true;
      carouselSlideVisualIdxRef.value = count + 1;
      const ms = props.speed ?? 300;
      carouselSlideWrapTimerRef.current = globalThis.setTimeout(() => {
        carouselSlideWrapTimerRef.current = undefined;
        if (g !== carouselSlideWrapGenRef.current) return;
        finishSlideForwardWrap();
      }, ms);
      return;
    }
    if (slideInfiniteStrip && delta === -1 && c === 0 && next === count - 1) {
      const g = ++carouselSlideWrapGenRef.current;
      carouselSlideWrapLockRef.value = true;
      carouselSlideVisualIdxRef.value = 0;
      const ms = props.speed ?? 300;
      carouselSlideWrapTimerRef.current = globalThis.setTimeout(() => {
        carouselSlideWrapTimerRef.current = undefined;
        if (g !== carouselSlideWrapGenRef.current) return;
        finishSlideBackwardWrap(count);
      }, ms);
      return;
    }

    scheduleCarouselIndexCommit(next);
  };

  goRef.current = go;

  /**
   * 卸载或重挂时取消 wrap 定时器；须用 {@link onCleanup}（View 的 `createEffect` 返回值不会当作 dispose）。
   */
  createEffect(() => {
    onCleanup(() => clearCarouselSlideWrapTimer());
  });

  /**
   * 在根容器上注册拖移/滑动切页：水平轮播以横向位移为主判据，纵向轮播以纵向为主；忽略从 `button` 开始的指针。
   * `document` 捕获阶段监听 `pointermove` / `pointerup` / `pointercancel`，避免在 `<img>` 上拖移结束时指针落在根节点外导致收不到抬起；轮播内 `img` 另设 `draggable={false}` 防止浏览器默认拖图抢走指针。
   */
  createEffect(() => {
    void carouselRootMountTick.value;
    if (getDocument() == null) return;
    /** 仅依赖是否关闭滑动手势；张数、方向在 untrack 内读，避免父级每次新 props 引用导致反复卸挂 document 监听 */
    if (props.swipe === false) return;
    const root = carouselRootRef.current;
    if (root == null) return;
    const { count: countAtMount } = untrack(() => carouselSlidesInfo(props));
    if (countAtMount <= 1) return;

    const doc = globalThis.document;
    const horizontal = untrack(() =>
      (props.direction ?? "horizontal") === "horizontal"
    );
    /** 超过该位移（px）且为主方向分量时记为一次切换 */
    const thresholdPx = 48;

    let tracking = false;
    let pointerId = -1;
    let startX = 0;
    let startY = 0;

    /**
     * 立即清零跟手偏移（切页或无需回弹动画时调用，避免与下一帧索引动画叠化冲突）。
     */
    const clearSwipeDragInstant = () => {
      carouselSwipeDraggingRef.value = false;
      carouselSwipeDragPxRef.value = 0;
    };

    /**
     * 松手未切页时：先结束 dragging 态以恢复 transition，再在下一帧把位移归零，触发轨道回弹动画。
     */
    const clearSwipeDragAnimated = () => {
      carouselSwipeDraggingRef.value = false;
      if (
        getDocument() != null &&
        typeof globalThis.requestAnimationFrame === "function"
      ) {
        globalThis.requestAnimationFrame(() => {
          carouselSwipeDragPxRef.value = 0;
        });
      } else {
        carouselSwipeDragPxRef.value = 0;
      }
    };

    /**
     * 结束跟手：移除 document 监听并释放 capture。
     */
    const stopTracking = () => {
      if (!tracking) return;
      tracking = false;
      doc.removeEventListener("pointermove", onDocumentPointerMove, true);
      doc.removeEventListener("pointerup", onDocumentPointerUp, true);
      doc.removeEventListener("pointercancel", onDocumentPointerCancel, true);
      try {
        root.releasePointerCapture(pointerId);
      } catch {
        /* ignore */
      }
      pointerId = -1;
    };

    /**
     * document 捕获阶段 `pointermove`：更新跟手像素；非循环时在首尾钳制单向预览，避免拉出空白。
     */
    const onDocumentPointerMove = (ev: PointerEvent) => {
      if (!tracking || ev.pointerId !== pointerId) return;
      /** 事件回调内读最新配置与张数，勿依赖 effect 闭包里的旧 count */
      const { count: cNow } = untrack(() => carouselSlidesInfo(props));
      const infinite = untrack(() => props.infinite !== false);
      const cur = carouselTrackDisplaySlideIndex(
        props,
        internalIndexRef.value,
        cNow,
        carouselResolveRenderEffect(props, randomEffectPickRef.value),
      );
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      let primary = horizontal ? dx : dy;
      if (!infinite) {
        if (cur <= 0) primary = Math.min(0, primary);
        if (cur >= cNow - 1) primary = Math.max(0, primary);
      }
      carouselSwipeDraggingRef.value = true;
      carouselSwipeDragPxRef.value = primary;
    };

    /**
     * 在 document 上收到抬起/取消：统一在这里算位移并切页。
     */
    const onDocumentPointerUp = (ev: PointerEvent) => {
      if (!tracking || ev.pointerId !== pointerId) return;
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      stopTracking();
      const movedEnough = horizontal
        ? Math.abs(dx) > 2 || Math.abs(dy) > 2
        : Math.abs(dy) > 2 || Math.abs(dx) > 2;
      if (horizontal) {
        if (Math.abs(dx) < thresholdPx || Math.abs(dx) <= Math.abs(dy)) {
          if (movedEnough) clearSwipeDragAnimated();
          else clearSwipeDragInstant();
          return;
        }
        clearSwipeDragInstant();
        resetAutoplay();
        if (dx < 0) goRef.current(1);
        else goRef.current(-1);
      } else {
        if (Math.abs(dy) < thresholdPx || Math.abs(dy) <= Math.abs(dx)) {
          if (movedEnough) clearSwipeDragAnimated();
          else clearSwipeDragInstant();
          return;
        }
        clearSwipeDragInstant();
        resetAutoplay();
        if (dy < 0) goRef.current(1);
        else goRef.current(-1);
      }
    };

    const onDocumentPointerCancel = (ev: PointerEvent) => {
      if (!tracking || ev.pointerId !== pointerId) return;
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      stopTracking();
      const movedEnough = horizontal
        ? Math.abs(dx) > 2 || Math.abs(dy) > 2
        : Math.abs(dy) > 2 || Math.abs(dx) > 2;
      if (movedEnough) clearSwipeDragAnimated();
      else clearSwipeDragInstant();
    };

    /**
     * 仅主键；从按钮起手的不当滑动；按下后在 document 上捕获抬起。
     */
    const onPointerDown = (ev: PointerEvent) => {
      if (ev.button !== 0) return;
      const el = ev.target;
      if (
        el instanceof globalThis.Element &&
        el.closest("button") != null
      ) {
        return;
      }
      if (tracking) return;
      tracking = true;
      pointerId = ev.pointerId;
      startX = ev.clientX;
      startY = ev.clientY;
      doc.addEventListener("pointermove", onDocumentPointerMove, true);
      doc.addEventListener("pointerup", onDocumentPointerUp, true);
      doc.addEventListener("pointercancel", onDocumentPointerCancel, true);
      try {
        root.setPointerCapture(ev.pointerId);
      } catch {
        /* 无 capture 时仍依赖 document 冒泡捕获 */
      }
    };

    root.addEventListener("pointerdown", onPointerDown);

    onCleanup(() => {
      stopTracking();
      clearSwipeDragInstant();
      root.removeEventListener("pointerdown", onPointerDown);
      doc.removeEventListener("pointermove", onDocumentPointerMove, true);
      doc.removeEventListener("pointerup", onDocumentPointerUp, true);
      doc.removeEventListener("pointercancel", onDocumentPointerCancel, true);
    });
  });

  /**
   * 跳到指定索引（指示点）。
   *
   * @param i - 目标下标
   */
  const goToIndex = (i: number) => {
    const { count } = carouselSlidesInfo(props);
    if (count === 0) return;
    scheduleCarouselIndexCommit(carouselNormalizeIndex(i, count));
  };

  /**
   * 自动播放：链式 `setTimeout`，从启动或手动切页后重新等满一个 interval；wrap 或层叠过渡中短延迟重试，避免与 `go` 内 abort 叠用。
   *
   * **勿在 effect 内直接追踪整条 `props`：** 父级每次渲染常传入新对象引用，会订阅到「整 props」导致本 effect
   * 每帧重跑、反复 `clearAutoplayTimer`，表现为自动播永不触发、子树反复 clean 连手动切页也失灵。
   * 仅追踪 {@link resetAutoplayTokenRef}；`autoplay` / `interval` / `speed` / 张数在 `untrack` 内读取。
   */
  createEffect(() => {
    if (getDocument() == null) return;
    /** 手动切页 bump，用于重排计时；须保留订阅 */
    void resetAutoplayTokenRef.value;
    void autoplayHoverPausedRef.value;

    const autoplayOn = untrack(() => props.autoplay === true);
    if (!autoplayOn) return;
    if (autoplayHoverPausedRef.value) return;

    const { count } = untrack(() => carouselSlidesInfo(props));
    if (count <= 1) return;

    const intervalMs = untrack(() => props.interval ?? 5000);
    const speedMs = untrack(() => props.speed ?? 300);
    const ms = Math.max(400, intervalMs, speedMs + 160);
    const lane = ++autoplayLaneGenRef.current;

    /**
     * 撤掉当前 lane 上挂起的单次延时，避免链式 setTimeout 与 effect 清理打架。
     */
    const clearAutoplayTimer = () => {
      const t = autoplayNextTimerRef.current;
      if (t !== undefined) {
        globalThis.clearTimeout(t);
        autoplayNextTimerRef.current = undefined;
      }
    };

    /**
     * 在 `delay` 后执行 `fn`（仅当 lane 仍为当前代次）；先清旧定时器，保证任意时刻最多一个挂起。
     *
     * @param delay - 毫秒
     * @param fn - 回调
     */
    const armAutoplay = (delay: number, fn: () => void) => {
      clearAutoplayTimer();
      if (lane !== autoplayLaneGenRef.current) return;
      autoplayNextTimerRef.current = globalThis.setTimeout(() => {
        autoplayNextTimerRef.current = undefined;
        if (lane !== autoplayLaneGenRef.current) return;
        fn();
      }, delay);
    };

    /**
     * 单次自动切页并在间隔后排队下一次；wrap 进行中则短延迟重试。
     */
    const autoplayStep = () => {
      if (lane !== autoplayLaneGenRef.current) return;
      if (
        carouselSlideWrapTimerRef.current !== undefined ||
        carouselSlideWrapLockRef.value
      ) {
        armAutoplay(40, autoplayStep);
        return;
      }
      const apEff = carouselResolveRenderEffect(
        props,
        randomEffectPickRef.value,
      );
      if (
        carouselIsStackedEffect(apEff) &&
        stackedUnderlayIdxRef.value !== null
      ) {
        armAutoplay(40, autoplayStep);
        return;
      }
      goRef.current(1);
      armAutoplay(
        ms,
        autoplayStep,
      );
    };

    armAutoplay(ms, autoplayStep);

    onCleanup(() => {
      autoplayLaneGenRef.current += 1;
      clearAutoplayTimer();
    });
  });

  /**
   * 层叠 fade/zoom/flip：`current` 变化时把**上一索引**记入垫底层，在 `speed` 毫秒内保持不透明，
   * 再清空（与 `ImageViewer` 新层淡入、旧层暂留的思路一致）。
   */
  const stackedUnderlayIdxRef = createSignal<number | null>(null);
  let stackedPrevCommittedCur = -1;
  let stackedUnderlayClearTimer:
    | ReturnType<typeof globalThis.setTimeout>
    | undefined;

  createEffect(() => {
    /** 追踪抽签；具体 `effect` 字符串在 untrack 内解析，减轻父级 props 引用抖动 */
    const pick = randomEffectPickRef.value;
    const eff = untrack(() => carouselResolveRenderEffect(props, pick));
    if (!carouselIsStackedEffect(eff)) {
      stackedUnderlayIdxRef.value = null;
      stackedPrevCommittedCur = -1;
      if (stackedUnderlayClearTimer !== undefined) {
        globalThis.clearTimeout(stackedUnderlayClearTimer);
        stackedUnderlayClearTimer = undefined;
      }
      return;
    }
    const { count } = untrack(() => carouselSlidesInfo(props));
    if (count <= 1) return;
    /** 仅用 internal，避免 `createEffect` 内读受控 `current()` 追踪外层 store 导致反复垫底 / 马赛克重入 */
    const cur = carouselEffectCommittedSlideIndex(
      internalIndexRef.value,
      count,
    );
    const speedMs = untrack(() => props.speed ?? 300);

    if (stackedPrevCommittedCur < 0) {
      stackedPrevCommittedCur = cur;
      return;
    }
    if (stackedPrevCommittedCur === cur) return;

    /** 同值不写回，减少无意义 notify，避免仅依赖 `under` 的马赛克 effect 被二次触发 */
    const nextUnderIdx = stackedPrevCommittedCur;
    if (stackedUnderlayIdxRef.value !== nextUnderIdx) {
      stackedUnderlayIdxRef.value = nextUnderIdx;
    }
    stackedPrevCommittedCur = cur;
    if (stackedUnderlayClearTimer !== undefined) {
      globalThis.clearTimeout(stackedUnderlayClearTimer);
    }
    const slidesMeta = untrack(() => carouselSlidesInfo(props));
    const mosaicUsesDom = eff === "mosaic" &&
      slidesMeta.useImages &&
      getDocument() != null &&
      !carouselPrefersReducedMotion();
    // mosaic 由方格动画结束回调清空垫底层，不用 `speed` 定时器
    if (mosaicUsesDom) {
      stackedUnderlayClearTimer = undefined;
    } else {
      stackedUnderlayClearTimer = globalThis.setTimeout(() => {
        stackedUnderlayIdxRef.value = null;
        stackedUnderlayClearTimer = undefined;
      }, speedMs);
    }
  });

  /**
   * `effect="mosaic"`：在轨道内叠小方格网格（与 {@link ImageViewer} 同参），旧页垫底、新图分块渐入。
   */
  createEffect(() => {
    let fallbackTimer: ReturnType<typeof globalThis.setTimeout> | undefined;
    /** 取消挂起的 `runMosaic` 双 RAF，避免 HMR / effect 重跑后旧回调与新的 `runId` 交错 */
    let armMosaicRaf0: number | undefined;
    let armMosaicRaf1: number | undefined;
    onCleanup(() => {
      if (fallbackTimer !== undefined) {
        globalThis.clearTimeout(fallbackTimer);
      }
      if (
        armMosaicRaf0 !== undefined &&
        typeof globalThis.cancelAnimationFrame === "function"
      ) {
        globalThis.cancelAnimationFrame(armMosaicRaf0);
        armMosaicRaf0 = undefined;
      }
      if (
        armMosaicRaf1 !== undefined &&
        typeof globalThis.cancelAnimationFrame === "function"
      ) {
        globalThis.cancelAnimationFrame(armMosaicRaf1);
        armMosaicRaf1 = undefined;
      }
      carouselRemoveMosaicOverlays(carouselTrackMountRef.current);
      mosaicSuppressActiveRef.value = false;
    });

    /** 马赛克 createEffect 仅追踪 `under`；random / internal 在 `untrack` 内读，避免 arm/finalize 死循环 */
    const under = stackedUnderlayIdxRef.value;

    if (getDocument() == null) return;
    const eff = untrack(() =>
      carouselResolveRenderEffect(props, randomEffectPickRef.value)
    );
    const info = untrack(() => carouselSlidesInfo(props));
    if (eff !== "mosaic" || !info.useImages || info.count <= 1) {
      return;
    }

    /** 已提交页码在 `untrack` 内读 internal，勿 `void internalIndexRef.value` 订阅 internal */
    const cur = untrack(() =>
      carouselEffectCommittedSlideIndex(internalIndexRef.value, info.count)
    );
    const contentFit = untrack(() => props.contentFit ?? "cover");

    if (under === null) {
      mosaicSuppressActiveRef.value = false;
      carouselRemoveMosaicOverlays(carouselTrackMountRef.current);
      return;
    }

    const nextSrc = info.images![cur];
    if (nextSrc === undefined || nextSrc === "") {
      mosaicSuppressActiveRef.value = false;
      stackedUnderlayIdxRef.value = null;
      return;
    }

    if (carouselPrefersReducedMotion()) {
      mosaicSuppressActiveRef.value = false;
      stackedUnderlayIdxRef.value = null;
      return;
    }

    const runId = ++carouselMosaicRunId;
    mosaicSuppressActiveRef.value = true;

    const totalMs = (CAROUSEL_MOSAIC_COLS * CAROUSEL_MOSAIC_ROWS - 1) *
        CAROUSEL_MOSAIC_STAGGER_MS +
      CAROUSEL_MOSAIC_CELL_MS +
      140;

    /**
     * 叠层结束：同一同步块内撤方格、清垫底、关 suppress（与 ui-preact 一致，避免 suppress/under 跨帧错位）。
     */
    const finalize = () => {
      if (runId !== carouselMosaicRunId) return;
      if (fallbackTimer !== undefined) {
        globalThis.clearTimeout(fallbackTimer);
        fallbackTimer = undefined;
      }
      carouselRemoveMosaicOverlays(carouselTrackMountRef.current);
      stackedUnderlayIdxRef.value = null;
      mosaicSuppressActiveRef.value = false;
    };

    /**
     * 挂载马赛克：绘制框**只用** `data-carousel-slide-inner` 的 client 尺寸 + {@link carouselObjectFitDrawRect}，
     * 与 `img` 的 `object-fit` 一致；natural 尺寸来自已解码的 DOM `img` 或 `Image()` 预载（切换瞬间勿用 `img` 的 `getBoundingClientRect()` 作主路径，易残留上一张的布局尺寸）。
     */
    const runMosaic = () => {
      if (runId !== carouselMosaicRunId) return;
      const doc = globalThis.document;
      if (doc == null) {
        finalize();
        return;
      }

      const mount0 = carouselTrackMountRef.current;
      if (mount0 == null) {
        finalize();
        return;
      }

      carouselRemoveMosaicOverlays(mount0);

      const slideStart = mount0.querySelector(
        `[data-carousel-slide="${String(cur)}"]`,
      ) as HTMLElement | null;
      const imgStart = slideStart?.querySelector("img") as
        | HTMLImageElement
        | null;
      const innerStart = slideStart?.querySelector(
        "[data-carousel-slide-inner]",
      ) as HTMLElement | null;
      if (slideStart == null || imgStart == null || innerStart == null) {
        finalize();
        return;
      }

      if (mount0.clientWidth < 4 || mount0.clientHeight < 4) {
        finalize();
        return;
      }

      /**
       * 在已知位图宽高后挂网；异步回调内重新查询 slide/inner，保证与 DOM `img` 换图后位置一致。
       *
       * @param naturalW - 目标图 naturalWidth
       * @param naturalH - 目标图 naturalHeight
       */
      const appendMosaic = (naturalW: number, naturalH: number) => {
        if (runId !== carouselMosaicRunId) return;
        const mount = carouselTrackMountRef.current;
        if (mount == null) {
          finalize();
          return;
        }
        carouselRemoveMosaicOverlays(mount);

        const slideEl = mount.querySelector(
          `[data-carousel-slide="${String(cur)}"]`,
        ) as HTMLElement | null;
        const innerNow = slideEl?.querySelector(
          "[data-carousel-slide-inner]",
        ) as HTMLElement | null;
        if (slideEl == null || innerNow == null) {
          finalize();
          return;
        }

        const box = carouselMosaicInnerContentBoxInTrack(mount, innerNow);
        if (box.cw < 2 || box.ch < 2) {
          finalize();
          return;
        }

        const fb = carouselObjectFitDrawRect(
          box.cw,
          box.ch,
          naturalW,
          naturalH,
          contentFit,
        );
        const offX = box.left + fb.offX;
        const offY = box.top + fb.offY;
        const drawW = fb.drawW;
        const drawH = fb.drawH;
        if (drawW < 2 || drawH < 2) {
          finalize();
          return;
        }

        const cols = CAROUSEL_MOSAIC_COLS;
        const rows = CAROUSEL_MOSAIC_ROWS;
        const cellW = drawW / cols;
        const cellH = drawH / rows;

        const overlay = doc.createElement("div");
        overlay.setAttribute("data-dreamer-carousel-mosaic", "");
        overlay.setAttribute("aria-hidden", "true");
        overlay.style.position = "absolute";
        overlay.style.left = `${offX}px`;
        overlay.style.top = `${offY}px`;
        overlay.style.width = `${drawW}px`;
        overlay.style.height = `${drawH}px`;
        overlay.style.zIndex = "25";
        overlay.style.display = "grid";
        overlay.style.gridTemplateColumns = `repeat(${cols}, 1fr)`;
        overlay.style.gridTemplateRows = `repeat(${rows}, 1fr)`;
        overlay.style.pointerEvents = "none";
        overlay.style.overflow = "hidden";

        const totalCells = rows * cols;
        const order = Array.from({ length: totalCells }, (_, idx) => idx);
        for (let oi = order.length - 1; oi > 0; oi--) {
          const j = Math.floor(Math.random() * (oi + 1));
          const tmp = order[oi]!;
          order[oi] = order[j]!;
          order[j] = tmp;
        }

        const bgUrl = `url(${JSON.stringify(nextSrc)})`;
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
              `opacity ${CAROUSEL_MOSAIC_CELL_MS}ms cubic-bezier(0.4, 0, 0.2, 1)`;
            cell.style.transitionDelay = `${
              order[k]! * CAROUSEL_MOSAIC_STAGGER_MS
            }ms`;
            overlay.appendChild(cell);
            k++;
          }
        }

        mount.appendChild(overlay);
        void overlay.offsetWidth;
        globalThis.requestAnimationFrame(() => {
          if (runId !== carouselMosaicRunId) {
            carouselRemoveMosaicOverlays(mount);
            return;
          }
          for (let c = 0; c < overlay.children.length; c++) {
            const el = overlay.children[c] as HTMLElement;
            el.style.opacity = "1";
          }
        });

        fallbackTimer = globalThis.setTimeout(() => finalize(), totalMs);
      };

      const domReady = imgStart.naturalWidth > 0 &&
        imgStart.naturalHeight > 0 &&
        carouselSameResourceUrl(
          imgStart.currentSrc || imgStart.src,
          nextSrc,
        );

      if (domReady) {
        appendMosaic(imgStart.naturalWidth, imgStart.naturalHeight);
        return;
      }

      const probeBox = carouselMosaicInnerContentBoxInTrack(
        mount0,
        innerStart,
      );
      const cwFb = Math.max(1, probeBox.cw);
      const chFb = Math.max(1, probeBox.ch);

      const probe = new Image();
      probe.referrerPolicy = "no-referrer";
      probe.onload = () => {
        if (runId !== carouselMosaicRunId) return;
        appendMosaic(
          probe.naturalWidth > 0 ? probe.naturalWidth : cwFb,
          probe.naturalHeight > 0 ? probe.naturalHeight : chFb,
        );
      };
      probe.onerror = () => {
        if (runId !== carouselMosaicRunId) return;
        appendMosaic(cwFb, chFb);
      };
      probe.src = nextSrc;
    };

    armMosaicRaf0 = globalThis.requestAnimationFrame(() => {
      armMosaicRaf0 = undefined;
      armMosaicRaf1 = globalThis.requestAnimationFrame(() => {
        armMosaicRaf1 = undefined;
        runMosaic();
      });
    });
  });

  /**
   * 构建轨道：在 **Carousel 首次执行** 时调用一次。浏览器下 `style` / `class` / `data-*` 传**零参函数**，
   * 由 `jsx-runtime` 对原生节点挂 `createRenderEffect` **只改属性**；切勿用 `{() => <div>…整棵新树…</div>}`，
   * 否则每次解包都会 `createElement` + `replaceChild`，轨道与图片 DOM 全换，CSS transition 永远不连续。
   *
   * @param reactiveBrowser - `true` 为浏览器（函数型 prop）；`false` 为 SSR 快照
   */
  const buildCarouselTrackElement = (reactiveBrowser: boolean) => {
    const {
      direction = "horizontal",
      slidesToShow = 1,
      contentFit = "cover",
      slideClass,
      lazySlides = false,
    } = props;

    const { useImages, images: imagesList, slides, count } = carouselSlidesInfo(
      props,
    );

    if (count === 0) return null;

    const infinite = props.infinite !== false;
    const speed = props.speed ?? 300;
    const isHorizontal = direction === "horizontal";

    /**
     * 读取当前帧用于布局的具体效果（订阅 `randomEffectPickRef` 以便 `effect="random"` 时轨道在 slide/层叠间切换）。
     */
    const readEffectResolved = (): CarouselConcreteTransitionEffect =>
      carouselResolveRenderEffect(props, randomEffectPickRef.value);

    const readLayoutStacked = (): boolean =>
      carouselIsStackedEffect(readEffectResolved());

    const readCur = () =>
      carouselTrackDisplaySlideIndex(
        props,
        internalIndexRef.value,
        count,
        readEffectResolved(),
      );

    const readUnderlay = (): number | null =>
      readLayoutStacked() ? stackedUnderlayIdxRef.value : null;

    const contentFitClass = contentFit === "contain"
      ? "[&>img]:object-contain [&>img]:w-full [&>img]:h-full"
      : contentFit === "cover"
      ? "[&>img]:object-cover [&>img]:w-full [&>img]:h-full"
      : "[&>img]:object-fill [&>img]:w-full [&>img]:h-full [&>img]:min-w-full [&>img]:min-h-full";

    /**
     * 扩展轨道下标 `ext`（0 = 左侧末张克隆，1..count = 真实页，count+1 = 右侧首张克隆）映射到逻辑页下标。
     *
     * @param ext - 扩展轨道单元下标（0..count+1）
     * @param n - 真实张数
     */
    const logicalFromExtIdx = (ext: number, n: number): number => {
      if (ext === 0) return n - 1;
      if (ext <= n) return ext - 1;
      return 0;
    };

    /**
     * 是否启用「首尾克隆 + 视觉索引」的 infinite 平移条（仅 `slide` 且一屏一张且至少两张，与 ui-preact 一致）。
     *
     * @param eff - 已解析的具体切换效果
     */
    const readSlideInfiniteStrip = (
      eff: CarouselConcreteTransitionEffect,
    ): boolean =>
      count >= 2 &&
      infinite &&
      !carouselIsStackedEffect(eff) &&
      eff === "slide" &&
      slidesToShow === 1;

    /**
     * @param eff - 已解析的具体效果
     */
    const extCountFor = (eff: CarouselConcreteTransitionEffect): number =>
      readSlideInfiniteStrip(eff) ? count + 2 : count;

    /**
     * 每个轨道单元占整条轨道的百分比（100 / 单元数）。
     *
     * @param eff - 已解析的具体效果
     */
    const cellPercentFor = (eff: CarouselConcreteTransitionEffect): number =>
      100 / extCountFor(eff);

    const slideStyleSlideModeFor = (
      eff: CarouselConcreteTransitionEffect,
    ): Record<string, string | number> => {
      const cp = cellPercentFor(eff);
      return isHorizontal
        ? { width: `${cp}%`, flexShrink: 0, minHeight: 0 }
        : { height: `${cp}%`, flexShrink: 0 };
    };

    /**
     * @param index - 当前轨道索引（层叠或非 infinite-strip 平移用）
     * @param stacked - 是否层叠布局（与 {@link readLayoutStacked} 一致）
     * @param extCount - 平移模式下轨道上的单元数（含克隆时为 count+2）
     */
    const trackStyleFor = (
      index: number,
      stacked: boolean,
      extCount: number,
    ) =>
      stacked
        ? {
          position: "relative" as const,
          width: "100%",
          height: "100%",
        }
        : isHorizontal
        ? {
          transform: `translateX(-${index * (100 / extCount)}%)`,
          display: "flex",
          width: `${extCount * (100 / slidesToShow)}%`,
          minHeight: "100%",
        }
        : {
          transform: `translateY(-${index * (100 / extCount)}%)`,
          display: "flex",
          flexDirection: "column" as const,
          height: `${extCount * 100}%`,
        };

    const isSlideActiveFor = (activeIndex: number, i: number) => {
      if (!lazySlides || !useImages) return true;
      if (i === activeIndex) return true;
      if (!infinite || count <= 2) return false;
      const prev = (activeIndex - 1 + count) % count;
      const next = (activeIndex + 1) % count;
      return i === prev || i === next;
    };

    /**
     * `lazySlides` 下扩展轨道某一格是否应加载图片（按逻辑页及其环形邻页）。
     *
     * @param activeLogical - 当前逻辑页
     * @param ext - 扩展轨道下标
     * @param n - 真实张数
     */
    const isSlideActiveForExtended = (
      activeLogical: number,
      ext: number,
      n: number,
    ): boolean => {
      const logical = logicalFromExtIdx(ext, n);
      return isSlideActiveFor(activeLogical, logical);
    };

    /** 层叠模式下松手回弹：与 `speed` 对齐上限，避免比切页动画慢太多 */
    const stackedSwipeSnapTransition: Record<string, string> = {
      transitionProperty: "transform",
      transitionDuration: `${Math.min(240, speed)}ms`,
      transitionTimingFunction: "cubic-bezier(0.4, 0, 0.2, 1)",
    };

    const swipeDragTransitionNone: Record<string, string> = {
      transitionProperty: "none",
      transitionDuration: "0ms",
    };

    /**
     * 合并轨道根行内样式：读 `carouselSwipeDragPxRef` / `carouselSwipeDraggingRef` 供浏览器端 `style={() => …}` 订阅。
     * - 平移 `slide`：`calc(-百分比 + 像素)`；infinite strip 时用视觉索引与无过渡 snap（与 ui-preact 一致）；
     * - 层叠：整轨额外 `translate`，与单页 fade/zoom/flip 的 transform 叠加在父子层，互不覆盖。
     *
     * @param curIdx - 当前页索引
     */
    const mergeTrackStyle = (
      curIdx: number,
    ): Record<string, string | number | undefined> => {
      void randomEffectPickRef.value;
      void carouselSlideSnapNoTransRef.value;
      void carouselSlideWrapLockRef.value;
      const wrapLocked = carouselSlideWrapLockRef.value;
      const dragPx = carouselSwipeDragPxRef.value;
      const dragging = carouselSwipeDraggingRef.value;
      const effectResolved = readEffectResolved();
      const stacked = carouselIsStackedEffect(effectResolved);
      const extCount = extCountFor(effectResolved);
      const strip = readSlideInfiniteStrip(effectResolved);
      const trackBase = trackStyleFor(curIdx, stacked, extCount);
      const slideTrackTransition: Record<string, string> = !stacked
        ? {
          transitionProperty: "transform",
          transitionDuration: `${speed}ms`,
          transitionTimingFunction: "cubic-bezier(0.4, 0, 0.2, 1)",
        }
        : {};

      if (!stacked) {
        if (strip) void carouselSlideVisualIdxRef.value;
        const visualIdx = strip
          ? (wrapLocked ? carouselSlideVisualIdxRef.value : curIdx + 1)
          : curIdx;
        const cellPct = 100 / extCount;
        const pct = visualIdx * cellPct;
        const trans = isHorizontal
          ? `translateX(calc(-${pct}% + ${dragPx}px))`
          : `translateY(calc(-${pct}% + ${dragPx}px))`;
        const snapNoTrans = strip && carouselSlideSnapNoTransRef.value;
        return {
          ...trackBase,
          transform: trans,
          ...(
            dragging || snapNoTrans
              ? swipeDragTransitionNone
              : slideTrackTransition
          ),
        };
      }

      const dragActive = dragPx !== 0 || dragging;
      const dragTransform = isHorizontal
        ? `translateX(${dragPx}px)`
        : `translateY(${dragPx}px)`;
      const stackedDragBlock = dragActive
        ? {
          transform: dragTransform,
          ...(dragging ? swipeDragTransitionNone : stackedSwipeSnapTransition),
        }
        : {};

      if (effectResolved === "flip") {
        return {
          ...trackBase,
          isolation: "isolate",
          perspective: "1000px",
          transformStyle: "preserve-3d",
          ...stackedDragBlock,
        };
      }
      return {
        ...trackBase,
        isolation: "isolate",
        ...stackedDragBlock,
      };
    };

    const slideImgOuterSlideModeClass = twMerge(
      "overflow-hidden bg-slate-200 dark:bg-slate-700 flex",
      "relative",
      isHorizontal && "h-full",
      slideClass,
    );

    const stackedZClass = (i: number, curIdx: number, under: number | null) =>
      i === curIdx
        ? "z-3"
        : under !== null && i === under
        ? "z-2"
        : "z-0 pointer-events-none";

    const slideChildSlideModeClass = twMerge(
      "flex items-center justify-center overflow-hidden",
      contentFitClass,
      "relative",
      isHorizontal && "h-full",
      slideClass,
    );

    /**
     * 层叠模式下行内样式；`effect` 为 slide 时不应调用（由 slide 模式 width/轨道负责）。
     *
     * @param i - slide 下标
     * @param curIdx - 当前页
     * @param under - 垫底层索引
     * @param hideMosaicActive - mosaic 播放中是否隐藏当前页真节点
     */
    const slideStackedStyle = (
      i: number,
      curIdx: number,
      under: number | null,
      hideMosaicActive: boolean,
    ) => {
      const er = readEffectResolved();
      const stackedKindForCss: CarouselStackedKind =
        er === "mosaic" && !useImages
          ? "fade"
          : carouselIsStackedEffect(er)
          ? er
          : "fade";
      if (!carouselIsStackedEffect(er)) {
        return {
          ...carouselStackedSlideLayoutStyle,
        };
      }
      return {
        ...carouselStackedSlideLayoutStyle,
        ...carouselStackedSlideStyle(
          stackedKindForCss,
          i,
          curIdx,
          under,
          speed,
          stackedKindForCss === "mosaic" && hideMosaicActive,
        ),
      };
    };

    if (reactiveBrowser) {
      /**
       * 禁止在此处 `void internalIndexRef` 等：本树在 `insert` 的外层 effect 里同步展开，
       * 误订阅会把整条轨道子树绑到索引/垫底/视觉索引上，索引一变就整段 clean+insert，
       * 自动播定时器与手势监听被反复拆掉，表现为无法自动或手动切页。
       * 各依赖改由子节点上 `class/style` 的函数子与 {@link mergeTrackStyle} 内按需订阅。
       */
      return (
        <div
          key="@dreamer/carousel-track"
          ref={(el: HTMLElement | null) => {
            carouselTrackMountRef.current = el;
          }}
          data-carousel-track-root=""
          class={() => {
            void randomEffectPickRef.value;
            const st = readLayoutStacked();
            return twMerge(
              !st &&
                (isHorizontal ? "flex h-full min-h-0" : "flex flex-col h-full"),
              st && "h-full w-full relative",
              !st && "will-change-transform",
            );
          }}
          style={() => mergeTrackStyle(readCur())}
          data-current={() => String(readCur())}
          data-effect={() => {
            void randomEffectPickRef.value;
            return readEffectResolved();
          }}
        >
          {() => {
            /**
             * 浏览器端用函数子挂 `insert` 的独立 effect：`effect="random"` 首帧抽签为 slide 时会建「无限条」克隆子树，
             * 抽签改为 fade/zoom 等层叠后若仍保留旧子树，层叠 z-index 与多份同逻辑页 DOM 会错乱，表现为永远不离开第一张。
             * 此处订阅 {@link randomEffectPickRef}，在 strip / 普通两种结构间整段重建（与 ui-preact 每帧重算 stripR 一致）。
             */
            void randomEffectPickRef.value;
            const effResolvedBranch = carouselResolveRenderEffect(
              props,
              randomEffectPickRef.value,
            );
            const stripBranch = readSlideInfiniteStrip(effResolvedBranch);
            const extLenBranch = extCountFor(effResolvedBranch);
            if (useImages) {
              if (stripBranch) {
                return Array.from({ length: extLenBranch }, (_, ext) => {
                  void randomEffectPickRef.value;
                  void mosaicSuppressActiveRef.value;
                  const logical = logicalFromExtIdx(ext, count);
                  const src = imagesList![logical]!;
                  const stableKey = ext === 0
                    ? `__carousel_clone_tail_${logical}`
                    : ext === count + 1
                    ? `__carousel_clone_head_${logical}`
                    : src;
                  return (
                    <div
                      key={stableKey}
                      data-carousel-slide={String(logical)}
                      data-carousel-slide-ext={String(ext)}
                      class={() => {
                        void randomEffectPickRef.value;
                        const st2 = readLayoutStacked();
                        const cur2 = readCur();
                        const under2 = readUnderlay();
                        if (st2) {
                          return twMerge(
                            "overflow-hidden bg-slate-200 dark:bg-slate-700 flex",
                            isHorizontal && "h-full",
                            stackedZClass(logical, cur2, under2),
                            slideClass,
                          );
                        }
                        return slideImgOuterSlideModeClass;
                      }}
                      style={() => {
                        void randomEffectPickRef.value;
                        if (readLayoutStacked()) {
                          return slideStackedStyle(
                            logical,
                            readCur(),
                            readUnderlay(),
                            readEffectResolved() === "mosaic" &&
                              mosaicSuppressActiveRef.value,
                          );
                        }
                        return slideStyleSlideModeFor(readEffectResolved());
                      }}
                      role="img"
                      aria-label={uiViewText(
                        `第 ${logical + 1} 张`,
                        `第 ${logical + 1} 張`,
                        `Slide ${logical + 1}`,
                      )}
                    >
                      <div
                        class="w-full h-full min-w-0 min-h-0 flex-1"
                        data-carousel-slide-inner=""
                      >
                        {!lazySlides
                          ? (
                            <img
                              src={src}
                              alt=""
                              draggable={false}
                              class={carouselNativeImgClass(contentFit)}
                              loading="eager"
                              referrerPolicy="no-referrer"
                              onDragStart={(e: Event) => {
                                e.preventDefault();
                              }}
                              ref={bindCarouselImgError(
                                src,
                                props.compatImages?.[logical],
                              )}
                            />
                          )
                          : (
                            <img
                              src={() =>
                                isSlideActiveForExtended(readCur(), ext, count)
                                  ? src
                                  : ""}
                              alt=""
                              draggable={false}
                              class={carouselNativeImgClass(contentFit)}
                              loading="lazy"
                              referrerPolicy="no-referrer"
                              aria-hidden={() =>
                                !isSlideActiveForExtended(
                                  readCur(),
                                  ext,
                                  count,
                                )}
                              onDragStart={(e: Event) => {
                                e.preventDefault();
                              }}
                              ref={bindCarouselImgError(
                                src,
                                props.compatImages?.[logical],
                              )}
                            />
                          )}
                      </div>
                    </div>
                  );
                });
              }
              return imagesList!.map((src, i) => (
                <div
                  key={src}
                  data-carousel-slide={String(i)}
                  class={() => {
                    void randomEffectPickRef.value;
                    const st = readLayoutStacked();
                    const cur = readCur();
                    const under = readUnderlay();
                    if (st) {
                      return twMerge(
                        "overflow-hidden bg-slate-200 dark:bg-slate-700 flex",
                        isHorizontal && "h-full",
                        stackedZClass(i, cur, under),
                        slideClass,
                      );
                    }
                    return slideImgOuterSlideModeClass;
                  }}
                  style={() => {
                    void randomEffectPickRef.value;
                    if (readLayoutStacked()) {
                      return slideStackedStyle(
                        i,
                        readCur(),
                        readUnderlay(),
                        readEffectResolved() === "mosaic" &&
                          mosaicSuppressActiveRef.value,
                      );
                    }
                    return slideStyleSlideModeFor(readEffectResolved());
                  }}
                  role="img"
                  aria-label={uiViewText(
                    `第 ${i + 1} 张`,
                    `第 ${i + 1} 張`,
                    `Slide ${i + 1}`,
                  )}
                >
                  <div
                    class="w-full h-full min-w-0 min-h-0 flex-1"
                    data-carousel-slide-inner=""
                  >
                    {
                      /*
                       * lazySlides：禁止 `{() => 占位 | <Image/>}` 二选一子树——`insert` 会在切换时用 replaceChild 换掉节点，
                       * 与层叠 fade 的 opacity 过渡冲突。改为**同一 `<img>`**，仅用 `src` 零参函数在「可加载邻页」时赋真实 URL，其余为空串不请求。
                       */
                    }
                    {!lazySlides
                      ? (
                        <img
                          src={src}
                          alt=""
                          draggable={false}
                          class={carouselNativeImgClass(contentFit)}
                          loading="eager"
                          referrerPolicy="no-referrer"
                          onDragStart={(e: Event) => {
                            e.preventDefault();
                          }}
                          ref={bindCarouselImgError(
                            src,
                            props.compatImages?.[i],
                          )}
                        />
                      )
                      : (
                        <img
                          src={() => isSlideActiveFor(readCur(), i) ? src : ""}
                          alt=""
                          draggable={false}
                          class={carouselNativeImgClass(contentFit)}
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          aria-hidden={() => !isSlideActiveFor(readCur(), i)}
                          onDragStart={(e: Event) => {
                            e.preventDefault();
                          }}
                          ref={bindCarouselImgError(
                            src,
                            props.compatImages?.[i],
                          )}
                        />
                      )}
                  </div>
                </div>
              ));
            }
            /** `children` 模式：与 images 相同，random 在 slide↔层叠间切换时须重建子树 */
            if (stripBranch) {
              return Array.from({ length: extLenBranch }, (_, ext) => {
                void randomEffectPickRef.value;
                const logical = logicalFromExtIdx(ext, count);
                const slide = slides[logical]!;
                const stableKey = ext === 0
                  ? `__carousel_clone_tail_${logical}`
                  : ext === count + 1
                  ? `__carousel_clone_head_${logical}`
                  : String(logical);
                return (
                  <div
                    key={stableKey}
                    data-carousel-slide={String(logical)}
                    data-carousel-slide-ext={String(ext)}
                    class={() => {
                      void randomEffectPickRef.value;
                      const st2 = readLayoutStacked();
                      const cur2 = readCur();
                      const under2 = readUnderlay();
                      if (st2) {
                        return twMerge(
                          "flex items-center justify-center overflow-hidden",
                          contentFitClass,
                          slideClass,
                          stackedZClass(logical, cur2, under2),
                        );
                      }
                      return slideChildSlideModeClass;
                    }}
                    style={() => {
                      void randomEffectPickRef.value;
                      if (readLayoutStacked()) {
                        return slideStackedStyle(
                          logical,
                          readCur(),
                          readUnderlay(),
                          false,
                        );
                      }
                      return slideStyleSlideModeFor(readEffectResolved());
                    }}
                  >
                    {slide}
                  </div>
                );
              });
            }
            return slides.map((slide, i) => (
              <div
                key={i}
                data-carousel-slide={String(i)}
                class={() => {
                  void randomEffectPickRef.value;
                  const st = readLayoutStacked();
                  const cur = readCur();
                  const under = readUnderlay();
                  if (st) {
                    return twMerge(
                      "flex items-center justify-center overflow-hidden",
                      contentFitClass,
                      slideClass,
                      stackedZClass(i, cur, under),
                    );
                  }
                  return slideChildSlideModeClass;
                }}
                style={() => {
                  void randomEffectPickRef.value;
                  if (readLayoutStacked()) {
                    return slideStackedStyle(
                      i,
                      readCur(),
                      readUnderlay(),
                      false,
                    );
                  }
                  return slideStyleSlideModeFor(readEffectResolved());
                }}
              >
                {slide}
              </div>
            ));
          }}
        </div>
      );
    }

    const effectForStatic = carouselResolveRenderEffect(
      props,
      randomEffectPickRef.value,
    );
    const isStackedStatic = carouselIsStackedEffect(effectForStatic);
    const stackedKindStatic: CarouselStackedKind =
      effectForStatic === "mosaic" && !useImages
        ? "fade"
        : carouselIsStackedEffect(effectForStatic)
        ? effectForStatic
        : "fade";

    const trackClassNameStatic = twMerge(
      !isStackedStatic &&
        (isHorizontal ? "flex h-full min-h-0" : "flex flex-col h-full"),
      isStackedStatic && "h-full w-full relative",
      !isStackedStatic && "will-change-transform",
    );

    const slideImgOuterStaticClass = twMerge(
      "overflow-hidden bg-slate-200 dark:bg-slate-700 flex",
      !isStackedStatic && "relative",
      isHorizontal && !isStackedStatic && "h-full",
      slideClass,
    );

    const slideChildStaticClass = twMerge(
      "flex items-center justify-center overflow-hidden",
      contentFitClass,
      !isStackedStatic && "relative",
      isHorizontal && !isStackedStatic && "h-full",
      slideClass,
    );

    /**
     * SSR 快照用层叠行内样式（无 `random` 订阅，读 signal 当前值即可）。
     */
    const slideStackedStyleStatic = (
      i: number,
      curIdx: number,
      under: number | null,
      hideMosaicActive: boolean,
    ) => {
      if (!carouselIsStackedEffect(effectForStatic)) {
        return {
          ...carouselStackedSlideLayoutStyle,
        };
      }
      return {
        ...carouselStackedSlideLayoutStyle,
        ...carouselStackedSlideStyle(
          stackedKindStatic,
          i,
          curIdx,
          under,
          speed,
          stackedKindStatic === "mosaic" && hideMosaicActive,
        ),
      };
    };

    const stripStatic = readSlideInfiniteStrip(effectForStatic);
    const slideStaticStripStyle = slideStyleSlideModeFor(effectForStatic);
    const extLenStatic = extCountFor(effectForStatic);

    const cur0 = readCur();
    const u0 = readUnderlay();
    return (
      <div
        key="@dreamer/carousel-track"
        class={trackClassNameStatic}
        style={mergeTrackStyle(cur0)}
        data-current={String(cur0)}
        data-effect={effectForStatic}
      >
        {useImages
          ? stripStatic
            ? Array.from({ length: extLenStatic }, (_, ext) => {
              const logical = logicalFromExtIdx(ext, count);
              const src = imagesList![logical]!;
              const stableKey = ext === 0
                ? `__carousel_clone_tail_${logical}`
                : ext === count + 1
                ? `__carousel_clone_head_${logical}`
                : src;
              const activeExt = isSlideActiveForExtended(cur0, ext, count);
              return (
                <div
                  key={stableKey}
                  data-carousel-slide={String(logical)}
                  data-carousel-slide-ext={String(ext)}
                  class={twMerge(
                    slideImgOuterStaticClass,
                    isStackedStatic && stackedZClass(logical, cur0, u0),
                  )}
                  style={isStackedStatic
                    ? slideStackedStyleStatic(logical, cur0, u0, false)
                    : slideStaticStripStyle}
                  role="img"
                  aria-label={uiViewText(
                    `第 ${logical + 1} 张`,
                    `第 ${logical + 1} 張`,
                    `Slide ${logical + 1}`,
                  )}
                >
                  <div
                    class="w-full h-full min-w-0 min-h-0 flex-1"
                    data-carousel-slide-inner=""
                  >
                    {!lazySlides
                      ? (
                        <img
                          src={src}
                          alt=""
                          draggable={false}
                          class={carouselNativeImgClass(contentFit)}
                          loading="eager"
                          referrerPolicy="no-referrer"
                          onDragStart={(e: Event) => {
                            e.preventDefault();
                          }}
                          ref={bindCarouselImgError(
                            src,
                            props.compatImages?.[logical],
                          )}
                        />
                      )
                      : (
                        <img
                          src={activeExt ? src : ""}
                          alt=""
                          draggable={false}
                          class={carouselNativeImgClass(contentFit)}
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          aria-hidden={!activeExt}
                          onDragStart={(e: Event) => {
                            e.preventDefault();
                          }}
                          ref={bindCarouselImgError(
                            src,
                            props.compatImages?.[logical],
                          )}
                        />
                      )}
                  </div>
                </div>
              );
            })
            : imagesList!.map((src, i) => (
              <div
                key={src}
                data-carousel-slide={String(i)}
                class={twMerge(
                  slideImgOuterStaticClass,
                  isStackedStatic && stackedZClass(i, cur0, u0),
                )}
                style={isStackedStatic
                  ? slideStackedStyleStatic(i, cur0, u0, false)
                  : slideStyleSlideModeFor(effectForStatic)}
                role="img"
                aria-label={uiViewText(
                  `第 ${i + 1} 张`,
                  `第 ${i + 1} 張`,
                  `Slide ${i + 1}`,
                )}
              >
                <div
                  class="w-full h-full min-w-0 min-h-0 flex-1"
                  data-carousel-slide-inner=""
                >
                  {!lazySlides
                    ? (
                      <img
                        src={src}
                        alt=""
                        draggable={false}
                        class={carouselNativeImgClass(contentFit)}
                        loading="eager"
                        referrerPolicy="no-referrer"
                        onDragStart={(e: Event) => {
                          e.preventDefault();
                        }}
                        ref={bindCarouselImgError(
                          src,
                          props.compatImages?.[i],
                        )}
                      />
                    )
                    : (
                      <img
                        src={isSlideActiveFor(cur0, i) ? src : ""}
                        alt=""
                        draggable={false}
                        class={carouselNativeImgClass(contentFit)}
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        aria-hidden={!isSlideActiveFor(cur0, i)}
                        onDragStart={(e: Event) => {
                          e.preventDefault();
                        }}
                        ref={bindCarouselImgError(
                          src,
                          props.compatImages?.[i],
                        )}
                      />
                    )}
                </div>
              </div>
            ))
          : stripStatic
          ? Array.from({ length: extLenStatic }, (_, ext) => {
            const logical = logicalFromExtIdx(ext, count);
            const slide = slides[logical]!;
            const stableKey = ext === 0
              ? `__carousel_clone_tail_${logical}`
              : ext === count + 1
              ? `__carousel_clone_head_${logical}`
              : String(logical);
            return (
              <div
                key={stableKey}
                data-carousel-slide={String(logical)}
                data-carousel-slide-ext={String(ext)}
                class={twMerge(
                  slideChildStaticClass,
                  isStackedStatic && stackedZClass(logical, cur0, u0),
                )}
                style={isStackedStatic
                  ? slideStackedStyleStatic(logical, cur0, u0, false)
                  : slideStaticStripStyle}
              >
                {slide}
              </div>
            );
          })
          : slides.map((slide, i) => (
            <div
              key={i}
              data-carousel-slide={String(i)}
              class={twMerge(
                slideChildStaticClass,
                isStackedStatic && stackedZClass(i, cur0, u0),
              )}
              style={isStackedStatic
                ? slideStackedStyleStatic(i, cur0, u0, false)
                : slideStyleSlideModeFor(effectForStatic)}
            >
              {slide}
            </div>
          ))}
      </div>
    );
  };

  const {
    direction: rootDirection = "horizontal",
    height: rootHeightProp,
    class: rootClassName,
  } = props;
  const rootIsHorizontal = rootDirection === "horizontal";
  const rootDefaultHeightClass = rootIsHorizontal ? "h-48" : "h-64";
  const rootContainerStyle = rootHeightProp
    ? { height: rootHeightProp }
    : undefined;
  /** 开启滑动时：横向轮播用 `pan-y` 把竖滑交给页面，横向由指针逻辑切页；纵向轮播反之 */
  const swipeOn = props.swipe !== false;
  const rootSwipeTouchClass = swipeOn
    ? (rootIsHorizontal ? "touch-pan-y select-none" : "touch-pan-x select-none")
    : "";

  const rootDivClass = twMerge(
    "carousel group relative overflow-hidden box-border shrink-0 w-full",
    rootSwipeTouchClass,
    !rootHeightProp && rootDefaultHeightClass,
    rootClassName,
  );

  const { count: rootCount } = carouselSlidesInfo(props);
  const showArrows = (props.arrows ?? true) && rootCount > 1;
  const showDots = (props.dots ?? true) && rootCount > 1;

  /**
   * 左右箭头三级透明度：默认更淡；鼠标在轮播区域内时 `group-hover` 略提亮；指在圆形按钮上、键盘聚焦或触摸时用 `!opacity` 盖过 group，保证完全不透明。
   */
  const arrowBtnClass =
    "absolute top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-black/40 hover:bg-black/60 text-white flex items-center justify-center z-20 shadow-md border border-white/20 opacity-20 group-hover:opacity-50 hover:!opacity-100 focus-visible:!opacity-100 active:!opacity-100 transition-[opacity,background-color] duration-200 ease-out";

  const dotPosition = props.dotPosition ?? "bottom";
  const dotsWrapClass = twMerge(
    "absolute flex gap-2 z-20 items-center",
    dotPosition === "bottom" && "bottom-4 left-1/2 -translate-x-1/2",
    dotPosition === "top" && "top-4 left-1/2 -translate-x-1/2",
    dotPosition === "left" &&
      "left-4 top-1/2 -translate-y-1/2 flex-col",
    dotPosition === "right" &&
      "right-4 top-1/2 -translate-y-1/2 flex-col",
  );

  /**
   * 指示点：与轨道相同策略，浏览器用 `class`/`aria-current` 的函数绑定，避免 `{() => 整段 div}` 换节点。
   *
   * @param reactiveBrowser - 是否使用函数型 prop
   */
  const buildCarouselDots = (reactiveBrowser: boolean) => {
    if (!showDots || rootCount <= 1) return null;
    if (reactiveBrowser) {
      return (
        <div key="@dreamer/carousel-dots" class={dotsWrapClass}>
          {Array.from({ length: rootCount }, (_, i) => (
            <button
              key={i}
              type="button"
              class={() => {
                const effD = carouselResolveRenderEffect(
                  props,
                  randomEffectPickRef.value,
                );
                const cur = carouselDotsActiveSlideIndex(
                  props,
                  internalIndexRef.value,
                  rootCount,
                  effD,
                  mosaicSuppressActiveRef.value,
                  stackedUnderlayIdxRef.value,
                );
                return twMerge(
                  "rounded-full transition-all duration-200 shrink-0",
                  i === cur
                    ? "w-6 h-2 bg-white dark:bg-white/90 shadow"
                    : "w-2 h-2 bg-white/50 hover:bg-white/70 dark:bg-white/40 dark:hover:bg-white/60",
                );
              }}
              onClick={() => {
                resetAutoplay();
                goToIndex(i);
              }}
              aria-label={uiViewText(
                `第 ${i + 1} 张`,
                `第 ${i + 1} 張`,
                `Slide ${i + 1}`,
              )}
              aria-current={() => {
                const effD = carouselResolveRenderEffect(
                  props,
                  randomEffectPickRef.value,
                );
                const cur = carouselDotsActiveSlideIndex(
                  props,
                  internalIndexRef.value,
                  rootCount,
                  effD,
                  mosaicSuppressActiveRef.value,
                  stackedUnderlayIdxRef.value,
                );
                return i === cur ? "true" : undefined;
              }}
            />
          ))}
        </div>
      );
    }
    const effD0 = carouselResolveRenderEffect(
      props,
      randomEffectPickRef.value,
    );
    const cur0 = carouselDotsActiveSlideIndex(
      props,
      internalIndexRef.value,
      rootCount,
      effD0,
      mosaicSuppressActiveRef.value,
      stackedUnderlayIdxRef.value,
    );
    return (
      <div key="@dreamer/carousel-dots" class={dotsWrapClass}>
        {Array.from({ length: rootCount }, (_, i) => (
          <button
            key={i}
            type="button"
            class={twMerge(
              "rounded-full transition-all duration-200 shrink-0",
              i === cur0
                ? "w-6 h-2 bg-white dark:bg-white/90 shadow"
                : "w-2 h-2 bg-white/50 hover:bg-white/70 dark:bg-white/40 dark:hover:bg-white/60",
            )}
            onClick={() => {
              resetAutoplay();
              goToIndex(i);
            }}
            aria-label={uiViewText(
              `第 ${i + 1} 张`,
              `第 ${i + 1} 張`,
              `Slide ${i + 1}`,
            )}
            aria-current={i === cur0 ? "true" : undefined}
          />
        ))}
      </div>
    );
  };

  /**
   * 根容器 ref：供滑动 `createEffect` 绑定；浏览器下挂载后 bump `carouselRootMountTick`。
   */
  const setCarouselRootRef = (el: HTMLElement | null) => {
    carouselRootRef.current = el;
    if (getDocument() != null) {
      carouselRootMountTick((t) => t + 1);
    }
  };

  if (getDocument() != null) {
    return (
      <div
        class={rootDivClass}
        style={rootContainerStyle}
        ref={setCarouselRootRef}
        onMouseEnter={onAutoplayHoverEnter}
        onMouseLeave={onAutoplayHoverLeave}
      >
        {buildCarouselTrackElement(true)}
        {showArrows
          ? (
            <button
              type="button"
              key="@dreamer/carousel-prev"
              class={twMerge(arrowBtnClass, "left-2")}
              onClick={() => {
                resetAutoplay();
                goRef.current(-1);
              }}
              aria-label={m.prev}
            >
              <IconChevronLeft class="w-5 h-5" />
            </button>
          )
          : null}
        {showArrows
          ? (
            <button
              type="button"
              key="@dreamer/carousel-next"
              class={twMerge(arrowBtnClass, "right-2")}
              onClick={() => {
                resetAutoplay();
                goRef.current(1);
              }}
              aria-label={m.next}
            >
              <IconChevronRight class="w-5 h-5" />
            </button>
          )
          : null}
        {buildCarouselDots(true)}
      </div>
    );
  }
  return (
    <div
      class={rootDivClass}
      style={rootContainerStyle}
      ref={setCarouselRootRef}
      onMouseEnter={onAutoplayHoverEnter}
      onMouseLeave={onAutoplayHoverLeave}
    >
      {buildCarouselTrackElement(false)}
      {showArrows
        ? (
          <button
            type="button"
            key="@dreamer/carousel-prev"
            class={twMerge(arrowBtnClass, "left-2")}
            onClick={() => {
              resetAutoplay();
              goRef.current(-1);
            }}
            aria-label={m.prev}
          >
            <IconChevronLeft class="w-5 h-5" />
          </button>
        )
        : null}
      {showArrows
        ? (
          <button
            type="button"
            key="@dreamer/carousel-next"
            class={twMerge(arrowBtnClass, "right-2")}
            onClick={() => {
              resetAutoplay();
              goRef.current(1);
            }}
            aria-label={m.next}
          >
            <IconChevronRight class="w-5 h-5" />
          </button>
        )
        : null}
      {buildCarouselDots(false)}
    </div>
  );
}
