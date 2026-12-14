/**
 * VirtualList 虚拟列表（View）。
 * 仅渲染可视区附近行；支持定高 `itemHeight` 或按行 `getItemHeight` 动态行高。
 *
 * 滚动容器须稳定（勿放进整段 `return () =>`），否则每次 scrollTop 更新会换 DOM、丢滚动位置并出现空滚／过头。
 */

import {
  createEffect,
  createRenderEffect,
  createSignal,
  type JSXRenderable,
  onCleanup,
} from "@dreamer/view";
import { twMerge } from "tailwind-merge";
import { isHtmlElement } from "../dom-guards.ts";
import { uiViewText } from "../../locale.ts";

export interface VirtualListProps<T = unknown> {
  /** 数据源 */
  data: T[];
  /**
   * 定高（px）。与 `getItemHeight` 二选一；二者都传时以 `getItemHeight` 为准。
   */
  itemHeight?: number;
  /**
   * 动态行高（px）。适合多行文案；内部会缓存 offsets 以二分定位。
   */
  getItemHeight?: (item: T, index: number) => number;
  /** 可视容器高度（px），默认 320 */
  height?: number;
  /** 额外上下缓冲行数，默认 4 */
  overscan?: number;
  /** 行渲染 */
  renderItem: (item: T, index: number) => unknown;
  /** 行 key；默认 index */
  rowKey?: (item: T, index: number) => string | number;
  class?: string;
  /** 空态 */
  empty?: unknown;
}

function buildOffsets(
  data: unknown[],
  heightAt: (i: number) => number,
): { offsets: number[]; total: number } {
  const offsets = new Array<number>(data.length + 1);
  offsets[0] = 0;
  for (let i = 0; i < data.length; i++) {
    offsets[i + 1] = offsets[i]! + Math.max(1, heightAt(i));
  }
  return { offsets, total: offsets[data.length]! };
}

/** 在 offsets 中找最后一个 <= scrollTop 的行下标 */
function lowerBound(offsets: number[], scrollTop: number): number {
  let lo = 0;
  let hi = offsets.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (offsets[mid]! <= scrollTop) lo = mid;
    else hi = mid - 1;
  }
  return Math.min(lo, Math.max(0, offsets.length - 2));
}

export function VirtualList<T = unknown>(
  props: VirtualListProps<T>,
): JSXRenderable {
  const {
    height = 320,
    overscan = 4,
    renderItem,
    rowKey,
    class: className,
    empty,
  } = props;

  const scrollTop = createSignal(0);
  const scrollerEl = createSignal<HTMLElement | null>(null);

  const setRef = (el: unknown) => {
    const node = isHtmlElement(el) ? el : null;
    scrollerEl.set(node);
    // 【Why】docs SSG/hydrate 下 JSX `style`（对象或字符串）可能落不到 DOM，
    // 容器无固定高度则 scrollHeight===clientHeight，无法滚动（E2E UI·大列表失败）。
    if (node) {
      node.style.height = `${height}px`;
      node.style.overflowY = "auto";
      node.style.position = "relative";
    }
  };

  createEffect(() => {
    const el = scrollerEl.value;
    if (!el) return;
    const onScroll = () => {
      scrollTop.set(el.scrollTop);
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    onCleanup(() => el.removeEventListener("scroll", onScroll));
  });

  /** hydrate 后 ref 可能晚于首帧；同步再刷一次容器高，避免 scrollHeight===clientHeight */
  createRenderEffect(() => {
    const el = scrollerEl.value;
    if (!el) return;
    el.style.height = `${height}px`;
    el.style.overflowY = "auto";
    el.style.position = "relative";
  });

  return (
    <div
      ref={setRef}
      class={twMerge("virtual-list overflow-auto relative", className)}
      data-dreamer-virtual-list=""
    >
      {() => {
        const data = props.data ?? [];
        const totalCount = data.length;
        if (totalCount === 0) {
          return (
            empty ?? (
              <div class="p-6 text-center text-sm text-slate-400">
                {uiViewText("暂无数据", "暫無資料", "No data")}
              </div>
            )
          );
        }

        const fixed = props.itemHeight;
        const dyn = props.getItemHeight;
        if (fixed == null && dyn == null) {
          return (
            <div class="p-4 text-sm text-red-500">
              {uiViewText(
                "VirtualList 需要 `itemHeight` 或 `getItemHeight`",
                "VirtualList 需要 `itemHeight` 或 `getItemHeight`",
                "VirtualList requires `itemHeight` or `getItemHeight`",
              )}
            </div>
          );
        }

        const heightAt = (i: number) =>
          dyn ? Math.max(1, dyn(data[i]!, i)) : Math.max(1, fixed!);

        let start: number;
        let end: number;
        let offsetY: number;
        let totalHeight: number;
        let rowHeightAt: (i: number) => number = heightAt;
        const st = scrollTop.value;

        if (dyn) {
          const { offsets, total } = buildOffsets(data, heightAt);
          totalHeight = total;
          start = Math.max(0, lowerBound(offsets, st) - overscan);
          let e = start;
          const limit = st + height;
          while (e < totalCount && offsets[e]! < limit) e++;
          end = Math.min(totalCount, e + overscan);
          offsetY = offsets[start]!;
          rowHeightAt = (i) => offsets[i + 1]! - offsets[i]!;
        } else {
          const ih = fixed!;
          totalHeight = totalCount * ih;
          start = Math.max(0, Math.floor(st / ih) - overscan);
          const visibleCount = Math.ceil(height / ih) + overscan * 2;
          end = Math.min(totalCount, start + visibleCount);
          offsetY = start * ih;
          rowHeightAt = () => ih;
        }

        const applySpacer = (el: unknown) => {
          if (!isHtmlElement(el)) return;
          el.style.height = `${totalHeight}px`;
          el.style.position = "relative";
        };
        const applyOffset = (el: unknown) => {
          if (!isHtmlElement(el)) return;
          el.style.transform = `translateY(${offsetY}px)`;
        };

        const items: unknown[] = [];
        for (let i = start; i < end; i++) {
          const item = data[i]!;
          const key = rowKey ? rowKey(item, i) : i;
          const h = rowHeightAt(i);
          items.push(
            <div
              key={key}
              class="virtual-list-item box-border"
              ref={(el: unknown) => {
                if (isHtmlElement(el)) el.style.height = `${h}px`;
              }}
              data-index={String(i)}
            >
              {renderItem(item, i)}
            </div>,
          );
        }

        return (
          <div
            ref={applySpacer}
            data-dreamer-virtual-list-spacer=""
            data-total={String(totalCount)}
            data-start={String(start)}
            data-end={String(end)}
          >
            <div ref={applyOffset}>
              {items}
            </div>
          </div>
        );
      }}
    </div>
  );
}
