/**
 * ContextMenu 右键菜单（View）。
 * 在触发区 `contextmenu` 时弹出；经 {@link Portal} 挂 `document.body` + `fixed` + 行内高 z-index，
 * 避免祖先 `overflow`／层叠上下文裁切（docs `main` 为 `overflow-y-auto`）。
 * 默认按点击坐标向右下展开；右边或下边被视口或裁切容器挡住则向左、向上（与 {@link resolvePointFixedPosition} 同规则）。
 * 旧实现用无效 Tailwind `z-400`（未进 CSS）+ 命令式 `createPortal` 时机不稳，菜单常落在触发区内被裁切。
 */

import {
  createEffect,
  createSignal,
  type JSXRenderable,
  onCleanup,
  Portal,
  Show,
} from "@dreamer/view";
import { twMerge } from "tailwind-merge";
import type { PopSize } from "./popFixedStyle.ts";
import {
  ensurePopFixedStyle,
  loadedPopFixed,
} from "../../shared/feedback/pop-fixed-load.ts";
import { localizedDefaults } from "../../locale.ts";

/** 高于文档站 sticky 顶栏／main `z-10`、与 Dropdown 浮层同级 */
const CONTEXT_MENU_Z_INDEX = "99999";

export interface ContextMenuItem {
  key: string;
  label: unknown;
  disabled?: boolean;
  danger?: boolean;
  onClick?: () => void;
  divider?: boolean;
  /** 可选图标（VNode，显示在 label 左侧；对齐 ActionSheetAction.icon） */
  icon?: unknown;
}

export interface ContextMenuMessages {
  /** 菜单面板 aria-label */
  menu: string;
}

export const defaultContextMenuMessages: ContextMenuMessages =
  /* @__PURE__ */ localizedDefaults(
    {
      menu: "上下文菜单",
    },
    { menu: "Context menu" },
    {
      menu: "上下文選單",
    },
  );

export interface ContextMenuProps {
  /** 菜单项 */
  items: ContextMenuItem[];
  /** 触发区域（包一层）；在其上监听 contextmenu */
  children?: unknown;
  class?: string;
  /** 菜单面板 class */
  menuClass?: string;
  /** 多语言／自定义文案；未传字段走 {@link defaultContextMenuMessages} */
  messages?: Partial<ContextMenuMessages>;
}

export function ContextMenu(props: ContextMenuProps): JSXRenderable {
  const { items, children, class: className, menuClass } = props;
  const m: ContextMenuMessages = {
    ...defaultContextMenuMessages,
    ...(props.messages ?? {}),
  };
  const open = createSignal(false);
  const pos = createSignal({ x: 0, y: 0 });
  const menuSize = createSignal<PopSize>({ width: 0, height: 0 });
  let menuEl: HTMLElement | null = null;
  let clickPoint = { x: 0, y: 0 };
  let pointAnchor: Element | null = null;

  const applyPointPosition = (size: PopSize) => {
    if (typeof globalThis.window === "undefined") {
      pos.value = { ...clickPoint };
      return;
    }
    const viewport = {
      width: globalThis.window.innerWidth,
      height: globalThis.window.innerHeight,
    };
    const next = loadedPopFixed().resolvePointFixedPosition(
      clickPoint.x,
      clickPoint.y,
      size,
      viewport,
      0,
      loadedPopFixed().visiblePopBounds(pointAnchor, 0, viewport),
    );
    pos.value = { x: next.x, y: next.y };
  };

  const onContext = (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    pointAnchor = e.currentTarget instanceof Element ? e.currentTarget : null;
    clickPoint = { x: e.clientX, y: e.clientY };
    menuSize.value = { width: 0, height: 0 };
    void ensurePopFixedStyle().then(() => {
      applyPointPosition({ width: 0, height: 0 });
      open.value = true;
    });
  };

  createEffect(() => {
    if (!open.value) return;
    // Ignore mousedown inside the menu so item onClick can fire.
    // Document listener is capture-phase; stopPropagation on the menu cannot help.
    const close = (e?: Event) => {
      if (e) {
        const t = e.target as Element | null;
        if (
          t && typeof t.closest === "function" &&
          t.closest("[data-dreamer-context-menu]")
        ) {
          return;
        }
      }
      open.value = false;
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    // 下一宏任务再听 mousedown，避免本次右键事件链立刻关掉
    const t = globalThis.setTimeout?.(() => {
      globalThis.addEventListener?.("mousedown", close as EventListener, true);
    }, 0);
    globalThis.addEventListener?.("keydown", onKey);
    onCleanup(() => {
      if (t != null) globalThis.clearTimeout?.(t);
      globalThis.removeEventListener?.(
        "mousedown",
        close as EventListener,
        true,
      );
      globalThis.removeEventListener?.("keydown", onKey);
    });
  });

  createEffect(() => {
    if (!open.value || typeof globalThis.window === "undefined") return;
    const run = () => {
      if (!menuEl) return;
      const fr = menuEl.getBoundingClientRect();
      if (!(fr.width > 0 && fr.height > 0)) return;
      const prev = menuSize.value;
      if (prev.width !== fr.width || prev.height !== fr.height) {
        menuSize.value = { width: fr.width, height: fr.height };
      }
      applyPointPosition({ width: fr.width, height: fr.height });
    };
    run();
    const raf = globalThis.requestAnimationFrame(run);
    onCleanup(() => globalThis.cancelAnimationFrame(raf));
  });

  const menu = (
    <div
      ref={(el: HTMLElement) => {
        menuEl = el;
      }}
      class={twMerge(
        "fixed min-w-40 rounded-lg border border-slate-200 dark:border-slate-600",
        "bg-white dark:bg-slate-800 py-1 shadow-xl text-sm",
        menuClass,
      )}
      style={() => ({
        left: `${pos.value.x}px`,
        top: `${pos.value.y}px`,
        zIndex: CONTEXT_MENU_Z_INDEX,
      })}
      role="menu"
      aria-label={m.menu}
      data-dreamer-context-menu=""
      data-dreamer-placement={() => {
        const s = menuSize.value;
        if (
          !(s.width > 0 && s.height > 0) ||
          typeof globalThis.window === "undefined"
        ) {
          return "bottomLeft";
        }
        const viewport = {
          width: globalThis.window.innerWidth,
          height: globalThis.window.innerHeight,
        };
        const resolved = loadedPopFixed().resolvePointFixedPosition(
          clickPoint.x,
          clickPoint.y,
          s,
          viewport,
          0,
          loadedPopFixed().visiblePopBounds(pointAnchor, 0, viewport),
        );
        const y = resolved.flippedY ? "top" : "bottom";
        // 相对点击点：未翻转时向右下展开，左上角对齐点击坐标
        return `${y}${resolved.flippedX ? "Left" : "Right"}`;
      }}
      onMouseDown={(e: Event) => e.stopPropagation()}
    >
      {items.map((it) =>
        it.divider
          ? (
            <div
              key={it.key}
              class="my-1 border-t border-slate-100 dark:border-slate-700"
              role="separator"
            />
          )
          : (
            <button
              type="button"
              key={it.key}
              role="menuitem"
              disabled={it.disabled}
              class={twMerge(
                "w-full text-left px-3 py-1.5 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-40",
                "flex items-center gap-2",
                it.danger && "text-red-600 dark:text-red-400",
              )}
              onClick={() => {
                if (it.disabled) return;
                it.onClick?.();
                open.value = false;
              }}
            >
              {it.icon != null && (
                <span class="shrink-0 flex items-center justify-center [&>svg]:w-4 [&>svg]:h-4">
                  {it.icon}
                </span>
              )}
              <span class="flex-1 min-w-0">{it.label}</span>
            </button>
          )
      )}
    </div>
  );

  const body = typeof globalThis.document !== "undefined"
    ? globalThis.document.body
    : null;

  return (
    <div
      class={twMerge("block", className)}
      onContextMenu={(e: Event) => onContext(e as MouseEvent)}
    >
      {children}
      <Show when={() => open.value}>
        {body ? <Portal mount={body}>{menu}</Portal> : menu}
      </Show>
    </div>
  );
}
