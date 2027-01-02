/**
 * Toast 轻提示容器（View）。
 * 需在应用根节点挂载 <ToastContainer />，通过 toast.success/error/info/warning 触发。
 * 仅简单背景色 + 文案，无左侧色条/类型图标/关闭按钮；支持 placement、duration、light/dark 主题。
 * 有 `document.body` 时用 {@link createPortal} 挂到 `body`，避免应用根 `overflow` 裁切。
 */

import {
  createEffect,
  createMemo,
  For,
  type JSXRenderable,
  onCleanup,
  Show,
} from "@dreamer/view";
import { createPortal } from "@dreamer/view";
import { twMerge } from "tailwind-merge";
import type { ToastItem, ToastType } from "./toast-store.ts";
import { toastList } from "./toast-store.ts";
import { layer } from "../../layer.ts";
import { getBrowserBodyPortalHost } from "./portal-host.ts";
import { localizedDefaults } from "../../locale.ts";

/** 按 placement 分组：上、下、居中 */
const PLACEMENTS = ["top", "bottom", "center"] as const;

const placementContainerClasses: Record<(typeof PLACEMENTS)[number], string> = {
  "top": "items-center",
  "bottom": "items-center",
  "center": "items-center justify-center",
};

/** 各类型背景色，与 Button 变体一致：success 绿、error 红、info 蓝、warning 橙 */
const toastTypeClasses: Record<ToastType, string> = {
  success: "bg-green-600 text-white dark:bg-green-500",
  error: "bg-red-600 text-white dark:bg-red-500",
  info: "bg-blue-600 text-white dark:bg-blue-500",
  warning: "bg-amber-500 text-white dark:bg-amber-500",
};

/** 单条 Toast 项：按 type 使用与按钮一致的背景色 + 文案（自动 duration 关闭） */
function ToastItemEl({ item }: { item: ToastItem }) {
  return (
    <div
      role="alert"
      class={twMerge(
        "px-4 py-3 rounded-lg text-sm shadow-md backdrop-blur-sm",
        toastTypeClasses[item.type],
      )}
    >
      {item.content}
    </div>
  );
}

export interface ToastMessages {
  /** 有待展示条目时容器 live region 的 aria-label */
  liveRegion: string;
}

export const defaultToastMessages: ToastMessages =
  /* @__PURE__ */ localizedDefaults(
    {
      liveRegion: "轻提示",
    },
    { liveRegion: "Toast" },
    {
      liveRegion: "輕提示",
    },
  );

export interface ToastContainerProps {
  /** 多语言／自定义文案；正文仍由 toast.success/error/… 的 content 传入 */
  messages?: Partial<ToastMessages>;
}

/**
 * 同一 placement 的条目。`For` 按 id 复用已有节点，新提示只插在后面。
 * 空组不挂定位层。
 */
function ToastPlacementList(props: {
  placement: (typeof PLACEMENTS)[number];
}): JSXRenderable {
  const placement = props.placement;
  const items = () =>
    toastList().filter((item) => item.placement === placement);
  const isCenter = placement === "center";
  const placementStyle = isCenter
    ? {
      top: "50%",
      left: "50%",
      right: "auto",
      bottom: "auto",
      transform: "translate(-50%, -50%)",
      width: "max-content",
      maxWidth: "24rem",
      margin: 0,
    }
    : placement === "top"
    ? {
      top: "3rem",
      bottom: "auto",
      left: 0,
      right: 0,
      marginLeft: "auto",
      marginRight: "auto",
      width: "max-content",
      maxWidth: "24rem",
    }
    : {
      top: "auto",
      bottom: "1rem",
      left: 0,
      right: 0,
      marginLeft: "auto",
      marginRight: "auto",
      width: "max-content",
      maxWidth: "24rem",
    };
  return (
    <Show when={() => items().length > 0}>
      <div
        class={twMerge(
          "absolute flex flex-col gap-2 px-4 pointer-events-none items-center",
          placementContainerClasses[placement],
        )}
        style={placementStyle}
      >
        <div class="flex flex-col gap-2 items-center min-w-0 pointer-events-auto">
          <For each={items} key={(item) => item.id}>
            {(item) => <ToastItemEl item={item} />}
          </For>
        </div>
      </div>
    </Show>
  );
}

/** 外壳只建一次。列表变化由各组 `For` 订阅，不把整层 Portal 换掉。 */
function ToastStack(props: { label: string }): JSXRenderable {
  return (
    <div
      class="fixed inset-0 pointer-events-none flex flex-col"
      style={{ zIndex: layer.toast }}
      aria-live="polite"
      aria-label={props.label}
    >
      {PLACEMENTS.map((placement) => (
        <ToastPlacementList placement={placement} />
      ))}
    </div>
  );
}

/**
 * Toast 容器：有 `body` 时内容经 Portal 挂到 `body`；纯 SSR 无 `body` 时回退为根内 getter。
 */
export function ToastContainer(props: ToastContainerProps = {}): JSXRenderable {
  const m: ToastMessages = {
    ...defaultToastMessages,
    ...(props.messages ?? {}),
  };
  /**
   * 只跟「有没有条目」走。追加或关掉其中一条时布尔值不变，Portal 不拆。
   * 空列表不建 Portal，避免 `body` 下残留空 `view-portal`。
   */
  const hasToast = createMemo(() => toastList().length > 0);
  // 必须用 createEffect。createRenderEffect 在上游 memo 值未变时仍会重跑，
  // 追加一条就会拆掉整层 Portal。
  createEffect(() => {
    const host = getBrowserBodyPortalHost();
    if (host == null || !hasToast()) return;
    const root = createPortal(
      () => <ToastStack label={m.liveRegion} />,
      host,
    );
    onCleanup(() => {
      root.unmount();
    });
  });

  const portalHostOk = getBrowserBodyPortalHost() != null;
  if (portalHostOk) {
    return (
      <span
        style="display:none;width:0;height:0;overflow:hidden;position:absolute;clip:rect(0,0,0,0)"
        aria-hidden="true"
        data-dreamer-toast-portal-anchor=""
      />
    );
  }
  return () => (hasToast() ? <ToastStack label={m.liveRegion} /> : null);
}
