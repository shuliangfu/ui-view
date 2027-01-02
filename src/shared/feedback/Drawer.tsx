/**
 * Drawer 侧边抽屉（View）。
 *
 * **@dreamer/view 无独立 Drawer 组件**；用主包 **`createPortal`** 将浮层挂到 `body`（与声明式 {@link Portal} 互补）。
 * 本组件在 **`createPortal` + `createRenderEffect`** 上与 {@link Modal} 对齐，保证 `open={createSignal}` 时子 effect 订阅 `open`，避免 compileSource MountFn 只跑首帧导致「点不开」。
 *
 * 左/右拉出；支持标题（字符串或自定义 TSX）、`titleAlign`、底部、遮罩、Esc、宽度；客户端有真实 `document.body` 时走 Portal，SSR/无 body 时内联快照。
 */

import {
  createEffect,
  createMemo,
  createPortal,
  createRenderEffect,
  type JSXRenderable,
  onCleanup,
  type Signal,
} from "@dreamer/view";
import { readSignalValue, safeIsSignal } from "../safe-signal.ts";
import { twMerge } from "tailwind-merge";
/** 按需：单文件图标，避免经 icons/mod 拉入全表 */
import { IconClose } from "../basic/icons/Close.tsx";
import { layer } from "../../layer.ts";
import { Overlay } from "./Overlay.tsx";
import {
  createRestoreFocusScheduler,
  resolveRestoreFocusTarget,
  retainOutsideFocusListener,
} from "./restore-focus.ts";
import { localizedDefaults } from "../../locale.ts";

export type DrawerPlacement = "left" | "right";

/** 标题栏主文案相对抽屉头的水平对齐；关闭按钮仍贴右，`center` 时与 Modal 同向绝对定位 */
export type DrawerTitleAlign = "left" | "center";

/**
 * 标题：字符串/数字、`null`/`false`/空串不显示标题栏；可传 VNode（TSX）；可传零参 getter 订阅更新。
 */
export type DrawerTitleInput =
  | string
  | number
  | null
  | false
  | unknown
  | (() => DrawerTitleInput | undefined);

/** `open`：布尔快照、`Signal<boolean>`（`createSignal` 返回值）或零参 getter（嵌套 state 用 getter） */
export type DrawerOpenInput = boolean | (() => boolean) | Signal<boolean>;

/** 解析后的标题：无栏 / 纯文本 / 自定义节点 */
type DrawerTitleResolved =
  | { kind: "hidden" }
  | { kind: "text"; text: string }
  | { kind: "custom"; content: unknown };

export interface DrawerProps {
  /** 是否打开（受控）；推荐 `open={createSignal 返回值}` */
  open?: DrawerOpenInput;
  /** 关闭回调 */
  onClose?: () => void;
  /** 从左侧或右侧滑出，默认 "right" */
  placement?: DrawerPlacement;
  /** 抽屉宽度（CSS），默认 "360px" */
  width?: string | number;
  /**
   * 标题；`null`/`false`/空串不显示标题栏；可传 TSX；可传 `() => …` 与 signal 同步。
   */
  title?: DrawerTitleInput;
  /**
   * 标题区对齐：`left` 为两端排布（默认）；`center` 为文案居中、关闭钮绝对贴右（对齐 Modal）。
   */
  titleAlign?: DrawerTitleAlign;
  /** 抽屉内容 */
  children?: unknown;
  /** 底部区域（如按钮组）；传 null 不显示 */
  footer?: unknown;
  /** 是否显示关闭按钮，默认 true */
  closable?: boolean;
  /** 点击遮罩是否关闭，默认 true */
  maskClosable?: boolean;
  /** 关闭后是否销毁子节点，默认 false */
  destroyOnClose?: boolean;
  /** 是否支持 Esc 关闭，默认 true */
  keyboard?: boolean;
  /** 额外 class（作用于抽屉面板） */
  class?: string;
  /**
   * 标题栏容器 class（默认含 px-6 py-4）；全屏导航等可改为 `px-3 py-3` 等收紧留白。
   */
  titleBarClass?: string;
  /**
   * 包裹 `children` 的滚动区内层 class（默认 `flex-1 overflow-auto min-h-0 px-6 py-4`）；
   * 铺满背景的导航可传 `p-0 min-h-0 flex-1 overflow-hidden flex flex-col` 等去掉内边距。
   */
  contentClass?: string;
  /** 多语言/自定义文案；未传字段走 {@link defaultDrawerMessages} */
  messages?: Partial<DrawerMessages>;
}

/** Drawer 内置文案 */
export interface DrawerMessages {
  /** 关闭按钮 `aria-label` */
  close: string;
  /** 遮罩 `aria-label` */
  mask: string;
}

/** 默认中文文案 */
export const defaultDrawerMessages: DrawerMessages =
  /* @__PURE__ */ localizedDefaults(
    {
      close: "关闭",
      mask: "遮罩",
    },
    { close: "Close", mask: "Mask" },
    {
      close: "關閉",
      mask: "遮罩",
    },
  );

const defaultWidth = "360px";

/**
 * 解析 `open`；在 {@link createMemo} 内调用以订阅 `Signal` / 零参 getter。
 *
 * @param v - `DrawerProps.open`
 * @returns 当前是否视为打开
 */
function readDrawerOpenInput(v: DrawerOpenInput | undefined): boolean {
  if (v === undefined) return false;
  if (safeIsSignal(v)) return !!readSignalValue(v as Signal<boolean>);
  if (typeof v === "function") {
    if ((v as () => unknown).length !== 0) return false;
    return !!(v as () => boolean)();
  }
  return !!v;
}

/**
 * 将 {@link DrawerProps.title} 规范为是否显示标题栏及内容形态（纯文本或自定义 VNode）。
 * 在 {@link createMemo} 内调用以订阅零参 getter。
 *
 * @param v - 原始 `title` prop
 * @returns 解析结果
 */
function readDrawerTitleInput(
  v: DrawerTitleInput | undefined,
): DrawerTitleResolved {
  if (v === undefined || v === null || v === false) return { kind: "hidden" };
  if (typeof v === "function") {
    /** 仅零参 getter；带参函数勿当作标题，避免误绑事件 */
    if ((v as () => unknown).length !== 0) return { kind: "hidden" };
    return readDrawerTitleInput((v as () => DrawerTitleInput | undefined)());
  }
  if (typeof v === "boolean") return { kind: "hidden" };
  if (typeof v === "string") {
    return v === "" ? { kind: "hidden" } : { kind: "text", text: v };
  }
  if (typeof v === "number" && !Number.isNaN(v)) {
    return { kind: "text", text: String(v) };
  }
  return { kind: "custom", content: v };
}

/**
 * 仅当存在真实 `document.body` 时设置 `overflow`，与 Modal 同向。
 *
 * @param overflow - 写入 `body.style.overflow` 的值
 */
function trySetDocumentBodyOverflow(overflow: string): void {
  try {
    if (typeof globalThis.document === "undefined") return;
    const b = globalThis.document.body;
    if (b == null || b.nodeType !== 1) return;
    const st = b.style;
    if (st == null) return;
    st.overflow = overflow;
  } catch {
    /* 非浏览器或受限环境 */
  }
}

/**
 * 是否可将 Portal 挂到页面 `body`（SSR 字符串渲染时常无 `body`）。
 *
 * @returns 可作为 Portal 容器的 `body` 元素，否则 `null`
 */
function getBrowserBodyPortalHost(): HTMLElement | null {
  try {
    if (typeof globalThis.document === "undefined") return null;
    const b = globalThis.document.body;
    if (b == null || b.nodeType !== 1) return null;
    return b as HTMLElement;
  } catch {
    return null;
  }
}

/** 抽屉内可聚焦选择器（与 Modal 对齐） */
const DRAWER_FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * 收集容器内可见可聚焦元素。
 */
function listDrawerFocusable(root: HTMLElement): HTMLElement[] {
  return Array.from(
    root.querySelectorAll<HTMLElement>(DRAWER_FOCUSABLE_SELECTOR),
  )
    .filter((el) => {
      if (el.getAttribute("aria-hidden") === "true") return false;
      const style = globalThis.getComputedStyle?.(el);
      if (
        style && (style.visibility === "hidden" || style.display === "none")
      ) {
        return false;
      }
      return true;
    });
}

export function Drawer(props: DrawerProps): JSXRenderable {
  const {
    onClose,
    placement = "right",
    width = defaultWidth,
    children,
    footer = null,
    closable = true,
    maskClosable = true,
    destroyOnClose = false,
    keyboard = true,
    titleAlign = "left",
    class: className,
    titleBarClass,
    contentClass,
  } = props;
  /** 合并默认中文文案与外部传入 messages */
  const m: DrawerMessages = {
    ...defaultDrawerMessages,
    ...(props.messages ?? {}),
  };

  /**
   * 须无条件调用：`createRenderEffect` 内读 {@link isOpen}，订阅 `open` 的 `Signal`。
   */
  const isOpen = createMemo(() => readDrawerOpenInput(props.open));

  /**
   * 打开时：记住触发焦点 → 聚焦抽屉首个可聚焦控件；Tab 循环陷阱；
   * 关闭／卸载时恢复先前焦点（与 Modal 相同：触发器不能被打开后的 effect 重跑冲掉，
   * 还焦须排在浏览器把焦点收到 body 之后）。
   */
  retainOutsideFocusListener(
    typeof globalThis.document !== "undefined" ? globalThis.document : null,
  );
  const restoreFocus = createRestoreFocusScheduler();
  let previouslyFocused: HTMLElement | null = null;

  createEffect(() => {
    const open = isOpen();
    const doc = typeof globalThis.document !== "undefined"
      ? globalThis.document
      : null;
    if (!doc) return;

    if (!open) {
      const target = previouslyFocused;
      previouslyFocused = null;
      restoreFocus.schedule(doc, target);
      return;
    }

    restoreFocus.cancel();
    const captured = resolveRestoreFocusTarget(doc);
    if (captured) previouslyFocused = captured;

    const focusFirst = () => {
      const panel = doc.querySelector<HTMLElement>("[data-ui-drawer-panel]");
      if (!panel) return;
      const list = listDrawerFocusable(panel);
      (list[0] ?? panel).focus?.({ preventScroll: true });
    };
    const raf = globalThis.requestAnimationFrame?.(focusFirst);
    if (raf == null) Promise.resolve().then(focusFirst);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Tab") return;
      const panel = doc.querySelector<HTMLElement>("[data-ui-drawer-panel]");
      if (!panel) return;
      const list = listDrawerFocusable(panel);
      if (list.length === 0) {
        e.preventDefault();
        panel.focus?.({ preventScroll: true });
        return;
      }
      const first = list[0]!;
      const last = list[list.length - 1]!;
      const active = doc.activeElement as HTMLElement | null;
      if (e.shiftKey) {
        if (active === first || !panel.contains(active)) {
          e.preventDefault();
          last.focus({ preventScroll: true });
        }
      } else if (active === last) {
        e.preventDefault();
        first.focus({ preventScroll: true });
      }
    };
    doc.addEventListener("keydown", onKeyDown as EventListener);
    return () => {
      doc.removeEventListener("keydown", onKeyDown as EventListener);
      if (raf != null) globalThis.cancelAnimationFrame?.(raf);
    };
  });

  /**
   * 订阅 `title` 的零参 getter，并与纯字符串 / 自定义 TSX 同步刷新标题栏。
   */
  const resolvedTitle = createMemo(() => readDrawerTitleInput(props.title));

  /** 面板 `width` CSS 值（数字则补 `px`） */
  const widthStyle = typeof width === "number" ? `${width}px` : String(width);
  /**
   * compileSource 下 `style={\`width:…\`}` 会误生成 `Object.assign(el.style, string)`，
   * 浏览器抛「Indexed property setter is not supported」；须用驼峰对象，与 `Modal` 组件（`desktop/feedback/Modal.tsx`）一致。
   */
  const drawerPanelStyle: Record<string, string> = {
    width: widthStyle,
    maxWidth: "100vw",
    /** 与 Tailwind `max-h-dvh` 一致，限制面板不超过动态视口（移动浏览器地址栏） */
    height: "100%",
    maxHeight: "100dvh",
  };
  const isLeft = placement === "left";

  /**
   * ref：首挂时做滑入动画；Portal 每次卸载会建新节点，可重复触发。
   */
  const setDrawerRef = (el: unknown) => {
    if (el == null || typeof el !== "object") return;
    const st = (el as HTMLElement).style;
    if (st == null) return;
    const elWithFlag = el as HTMLElement & { _drawerAnimated?: boolean };
    if (elWithFlag._drawerAnimated) return;
    elWithFlag._drawerAnimated = true;
    const reduceMotion = globalThis.matchMedia?.(
      "(prefers-reduced-motion: reduce)",
    )?.matches;
    st.transition = reduceMotion ? "none" : "transform 0.2s ease-out";
    st.transform = isLeft ? "translateX(-100%)" : "translateX(100%)";
    const raf = (globalThis as unknown as {
      requestAnimationFrame?: (cb: () => void) => number;
    }).requestAnimationFrame;
    if (raf) {
      raf(() => {
        st.transform = "translateX(0)";
      });
    } else st.transform = "translateX(0)";
  };

  /**
   * 抽屉 DOM：由 `createPortal(() => …)` 的 getter 重跑时与依赖同步。
   * 层级见 {@link layer.drawer}，与弹窗同档。
   */
  const buildDrawerMarkup = () => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (keyboard && e.key === "Escape") onClose?.();
    };

    const t = resolvedTitle();
    const showTitleBar = t.kind !== "hidden";

    return (
      <div
        class={twMerge(
          "fixed inset-0 flex min-h-0",
          isLeft ? "justify-start" : "justify-end",
        )}
        style={{ zIndex: layer.drawer }}
        data-ui-layer="drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby={showTitleBar ? "drawer-title" : undefined}
        tabindex={-1}
        onKeyDown={(e: Event) => handleKeyDown(e as KeyboardEvent)}
      >
        {/** 遮罩：消费 {@link Overlay}（内联 absolute，视觉同文档站顶栏灰罩） */}
        <Overlay
          open
          portal={false}
          lockScroll={false}
          position="absolute"
          class="bg-slate-900/35"
          clickable={maskClosable}
          onClick={() => onClose?.()}
          aria-label={m.mask}
        />
        <div
          ref={setDrawerRef}
          data-ui-drawer-panel
          tabindex={-1}
          class={twMerge(
            "relative z-10 flex min-h-0 flex-col h-full max-h-dvh bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xl",
            isLeft ? "ml-0" : "ml-auto",
            className,
          )}
          style={drawerPanelStyle}
          onClick={(e: Event) => e.stopPropagation()}
        >
          {showTitleBar && (
            <div
              class={twMerge(
                "shrink-0 border-b border-slate-200 px-6 py-4 dark:border-slate-600",
                titleAlign === "center"
                  ? "relative flex min-h-14 items-center justify-center"
                  : "flex items-center justify-between gap-2",
                titleBarClass,
              )}
            >
              {t.kind === "text"
                ? (
                  <h2
                    id="drawer-title"
                    class={twMerge(
                      "text-lg font-semibold min-w-0 truncate box-border",
                      titleAlign === "center"
                        ? closable
                          ? "w-full text-center px-14 sm:px-16"
                          : "w-full text-center px-1"
                        : "flex-1 pr-2 text-left",
                    )}
                  >
                    {t.text}
                  </h2>
                )
                : (
                  <div
                    id="drawer-title"
                    class={twMerge(
                      "min-w-0 box-border",
                      titleAlign === "center"
                        ? closable
                          ? "w-full flex justify-center px-14 sm:px-16"
                          : "w-full flex justify-center px-1"
                        : "flex-1 min-w-0 pr-2 text-left",
                    )}
                  >
                    {t.content}
                  </div>
                )}
              {closable && (
                <button
                  type="button"
                  aria-label={m.close}
                  class={twMerge(
                    "p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-400 shrink-0",
                    titleAlign === "center" &&
                      "absolute right-4 top-1/2 -translate-y-1/2",
                  )}
                  onClick={() => onClose?.()}
                >
                  <IconClose class="w-5 h-5" />
                </button>
              )}
            </div>
          )}
          {!showTitleBar && closable && (
            <div class="absolute top-4 right-4 z-10">
              <button
                type="button"
                aria-label={m.close}
                class="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-400"
                onClick={() => onClose?.()}
              >
                <IconClose class="w-5 h-5" />
              </button>
            </div>
          )}
          <div
            class={twMerge(
              "min-h-0 flex-1 overflow-auto px-6 py-4",
              contentClass,
            )}
          >
            {children}
          </div>
          {footer != null && (
            <div class="shrink-0 flex items-center justify-end gap-2 px-6 py-4 border-t border-slate-200 dark:border-slate-600">
              {footer}
            </div>
          )}
        </div>
      </div>
    );
  };

  /**
   * **必须**每实例无条件注册：`open` 从 false→true 时父级未必重跑 `Drawer()`，
   * 若跳过本 effect 则永远无法挂 Portal（与 Modal 一致）。
   */
  createRenderEffect(() => {
    const openNow = isOpen();
    const showShell = openNow || !destroyOnClose;
    if (!showShell) {
      trySetDocumentBodyOverflow("");
      return;
    }
    const portalHost = getBrowserBodyPortalHost();
    if (openNow && portalHost != null) {
      trySetDocumentBodyOverflow("hidden");
      const root = createPortal(() => buildDrawerMarkup(), portalHost);
      onCleanup(() => {
        root.unmount();
        trySetDocumentBodyOverflow("");
      });
      return;
    }
    if (!openNow) {
      trySetDocumentBodyOverflow("");
    }
  });

  const hostSync = getBrowserBodyPortalHost();
  if (hostSync != null) {
    if (destroyOnClose && !readDrawerOpenInput(props.open)) {
      return null;
    }
    return (
      <span
        style="display:none;width:0;height:0;overflow:hidden;position:absolute;clip:rect(0,0,0,0)"
        aria-hidden="true"
        data-dreamer-drawer-portal-anchor=""
      />
    );
  }
  if (!readDrawerOpenInput(props.open)) {
    return null;
  }
  trySetDocumentBodyOverflow("hidden");
  return buildDrawerMarkup();
}
