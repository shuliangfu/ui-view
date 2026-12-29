/**
 * Anchor 锚点导航（View）。
 * 链接列表 + 滚动高亮（scroll spy）；links(key/href/title)、activeKey、onChange。
 */

import { twMerge } from "tailwind-merge";
import type { JSXRenderable } from "@dreamer/view";
import { type MaybeSignal, readMaybeSignal } from "../form/maybe-signal.ts";
import { localizedDefaults } from "../../locale.ts";

export interface AnchorLink {
  /** 唯一 key，与 activeKey 对应 */
  key: string;
  /** 目标元素 id（如 #section-1） */
  href: string;
  /** 显示标题 */
  title: string | unknown;
}

export interface AnchorProps {
  /** 锚点项 */
  links: AnchorLink[];
  /** 当前高亮的 key（受控）。请传 Signal 或 getter，勿传 `activeKey={sig.value}` 快照 */
  activeKey?: MaybeSignal<string>;
  /** 点击或滚动导致高亮变化时回调 */
  onChange?: (key: string) => void;
  /** 额外 class */
  class?: string;
  /** 多语言/自定义文案；未传字段走 {@link defaultAnchorMessages} */
  messages?: Partial<AnchorMessages>;
}

/** Anchor 内置文案 */
export interface AnchorMessages {
  /** `nav` `aria-label` */
  navAriaLabel: string;
}

/** 默认中文文案 */
export const defaultAnchorMessages: AnchorMessages =
  /* @__PURE__ */ localizedDefaults(
    {
      navAriaLabel: "锚点导航",
    },
    { navAriaLabel: "Anchor navigation" },
    {
      navAriaLabel: "錨點導航",
    },
  );

/** 客户端用「当前路径 + hash」作为 href，避免 SPA 路由把仅 hash 的链接解析成根路径导致跳到首页 */
function getAnchorHref(hashHref: string): string {
  if (typeof globalThis.location === "undefined") return hashHref;
  const pathname = globalThis.location.pathname ?? "/";
  return pathname + (hashHref.startsWith("#") ? hashHref : `#${hashHref}`);
}

export function Anchor(props: AnchorProps): JSXRenderable {
  const { links, onChange, class: className } = props;
  /** 合并默认中文文案与外部传入 messages */
  const m: AnchorMessages = {
    ...defaultAnchorMessages,
    ...(props.messages ?? {}),
  };

  const handleClick = (e: Event, key: string, href: string) => {
    e.preventDefault();
    const selector = href.startsWith("#") ? href : `#${href}`;
    const el = typeof globalThis.document !== "undefined"
      ? globalThis.document.querySelector(selector)
      : null;
    if (el) {
      (el as HTMLElement).scrollIntoView({ behavior: "smooth" });
    }
    onChange?.(key);
  };

  return (
    <nav
      class={twMerge("flex flex-col gap-1 text-sm", className)}
      aria-label={m.navAriaLabel}
    >
      {links.map((link) => (
        <a
          key={link.key}
          href={getAnchorHref(link.href)}
          class={() =>
            twMerge(
              "py-1 px-2 rounded truncate",
              readMaybeSignal(props.activeKey) === link.key
                ? "text-blue-600 dark:text-blue-400 font-medium bg-blue-50 dark:bg-blue-900/30"
                : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100",
            )}
          onClick={(e: Event) => handleClick(e, link.key, link.href)}
        >
          {link.title}
        </a>
      ))}
    </nav>
  );
}

/** initAnchorSpy 的配置：仅监听 links 中的锚点、偏移量、滚动容器 */
export interface AnchorSpyOptions {
  /** 仅根据这些链接的 href 对应 id 高亮，避免与页面其它 id 冲突 */
  links: AnchorLink[];
  /** 滚动偏移（px），默认 100；视口顶往上 offset 内进入即算当前 */
  offset?: number;
  /** 滚动容器元素；不传则使用 window 滚动 */
  target?: Element | (() => Element | null);
}

/**
 * 在客户端根据滚动位置更新当前高亮（scroll spy）。
 * 需由父级持有 activeKey 状态并传入 onChange，在挂载后调用此函数并传入 setState。
 * 若传 options.links，仅根据这些链接的 href（#id）对应元素计算 current，并设 activeKey 为 link.key。
 * 传 options.target 时监听该容器内滚动。
 */
export function initAnchorSpy(
  setActiveKey: (key: string) => void,
  options?: AnchorSpyOptions,
): (() => void) | undefined {
  if (typeof globalThis.document === "undefined") return;
  const offset = options?.offset ?? 100;
  const getTarget = (): Element | null => {
    if (!options?.target) return null;
    return typeof options.target === "function"
      ? options.target()
      : options.target;
  };
  const linkIds = options?.links
    ? options.links.map((l) => ({
      key: l.key,
      id: l.href.replace(/^#/, ""),
    }))
    : null;

  const onScroll = () => {
    const target = getTarget();
    let scrollTop: number;
    let viewportTop: number;
    if (target && "scrollTop" in target) {
      scrollTop = (target as HTMLElement).scrollTop;
      const tr = target.getBoundingClientRect();
      viewportTop = tr.top;
    } else {
      scrollTop = globalThis.scrollY ?? globalThis.pageYOffset;
      viewportTop = 0;
    }
    let currentKey: string | null = null;
    const check = (el: Element, _id: string, key?: string) => {
      const rect = (el as HTMLElement).getBoundingClientRect();
      const top = rect.top - viewportTop + scrollTop;
      if (scrollTop >= top - offset) currentKey = key ?? (el as HTMLElement).id;
    };
    if (linkIds?.length) {
      linkIds.forEach(({ key, id }) => {
        const el = globalThis.document.getElementById(id);
        if (el) check(el, id, key);
      });
    } else {
      globalThis.document.querySelectorAll("[id]").forEach((el) => {
        const id = (el as HTMLElement).id;
        if (id) check(el, id);
      });
    }
    if (currentKey) setActiveKey(currentKey);
  };
  const target = getTarget();
  if (target) target.addEventListener("scroll", onScroll, { passive: true });
  else globalThis.addEventListener("scroll", onScroll, { passive: true });
  onScroll();
  return () => {
    const t = getTarget();
    if (t) t.removeEventListener("scroll", onScroll);
    else globalThis.removeEventListener("scroll", onScroll);
  };
}
