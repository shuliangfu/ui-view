/**
 * IndexBar 索引导航（View）。
 * 右侧字母／索引条 + 分组锚点；点击滚动，列表滚动时反标当前索引。
 */

import { createSignal, type JSXRenderable, onCleanup } from "@dreamer/view";
import { twMerge } from "tailwind-merge";
import { isHtmlElement } from "../../shared/dom-guards.ts";
import { localizedDefaults } from "../../locale.ts";

export interface IndexBarItem {
  /** 索引键（如 A、#） */
  index: string;
  /** 分组标题，默认等于 index */
  title?: unknown;
  children?: unknown;
}

export interface IndexBarMessages {
  /** 索引条 nav aria-label */
  nav: string;
}

export const defaultIndexBarMessages: IndexBarMessages =
  /* @__PURE__ */ localizedDefaults(
    {
      nav: "索引",
    },
    { nav: "Index" },
    {
      nav: "索引",
    },
  );

export interface IndexBarProps {
  items: IndexBarItem[];
  class?: string;
  /** 索引条 class */
  sidebarClass?: string;
  /** 点击索引／滚动联动时回调 */
  onSelect?: (index: string) => void;
  messages?: Partial<IndexBarMessages>;
}

export function IndexBar(props: IndexBarProps): JSXRenderable {
  const { items, class: className, sidebarClass, onSelect } = props;
  const m: IndexBarMessages = {
    ...defaultIndexBarMessages,
    ...(props.messages ?? {}),
  };
  const active = createSignal(items[0]?.index ?? "");
  const panelRefs = new Map<string, HTMLElement>();
  let listEl: HTMLElement | null = null;
  /** 点击触发的程序化滚动期间，跳过 scroll spy 以免抢焦点 */
  let suppressSpyUntil = 0;

  let removeListScroll: (() => void) | null = null;
  const setListRef = (el: unknown) => {
    removeListScroll?.();
    removeListScroll = null;
    listEl = isHtmlElement(el) ? el : null;
    const root = listEl;
    if (!root) return;
    const onScroll = () => {
      if (Date.now() < suppressSpyUntil) return;
      let current = items[0]?.index ?? "";
      for (const it of items) {
        const sec = panelRefs.get(it.index);
        if (!sec) continue;
        if (sec.offsetTop - root.offsetTop - 8 <= root.scrollTop) {
          current = it.index;
        } else break;
      }
      if (current && current !== active.value) {
        active.value = current;
        onSelect?.(current);
      }
    };
    root.addEventListener("scroll", onScroll, { passive: true });
    removeListScroll = () => root.removeEventListener("scroll", onScroll);
  };
  onCleanup(() => removeListScroll?.());

  const setPanelRef = (index: string) => (el: unknown) => {
    if (isHtmlElement(el)) panelRefs.set(index, el);
    else panelRefs.delete(index);
  };

  const scrollTo = (index: string) => {
    active.value = index;
    onSelect?.(index);
    const el = panelRefs.get(index);
    const root = listEl;
    if (!el || !root) {
      el?.scrollIntoView?.({ behavior: "smooth", block: "start" });
      return;
    }
    suppressSpyUntil = Date.now() + 450;
    const top = el.offsetTop - root.offsetTop;
    root.scrollTo?.({ top, behavior: "smooth" });
  };

  /**
   * 外层直接返回稳定容器，侧栏高亮放在子节点 `{() => ...}`。
   * 若整段 `return () =>` 作为组件返回值，点击字母会重建 `active`，表现为点了没反应。
   */
  return (
    <div class={twMerge("index-bar relative flex min-h-0 flex-1", className)}>
      <div
        ref={setListRef}
        class="min-w-0 flex-1 overflow-auto"
        data-ui-index-bar-list=""
      >
        {items.map((it) => (
          <section
            key={it.index}
            ref={setPanelRef(it.index)}
            data-index={it.index}
          >
            <div class="sticky top-0 z-10 bg-slate-100/95 dark:bg-slate-800/95 px-3 py-1 text-xs font-semibold text-slate-500">
              {it.title ?? it.index}
            </div>
            <div>{it.children}</div>
          </section>
        ))}
      </div>
      <div
        class={twMerge(
          "absolute z-20 right-1 top-1/2 -translate-y-1/2 flex flex-col items-center gap-0.5 py-2 px-1 rounded-full",
          "bg-slate-100/80 dark:bg-slate-800/80 text-[10px] leading-none select-none",
          sidebarClass,
        )}
        role="navigation"
        aria-label={m.nav}
      >
        {items.map((it) => (
          <button
            type="button"
            key={it.index}
            class={() =>
              twMerge(
                "size-4 flex items-center justify-center rounded-full",
                active.value === it.index && "bg-blue-600 text-white",
              )}
            aria-current={() => active.value === it.index ? "true" : undefined}
            onClick={() =>
              scrollTo(it.index)}
          >
            {it.index}
          </button>
        ))}
      </div>
    </div>
  );
}
