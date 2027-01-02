/**
 * Message 全局提示容器（View）。
 * 需在应用根节点挂载 <MessageContainer />，通过 message.success/error/info/warning 触发。
 * 比 Toast 重：带类型图标、卡片式边框与阴影，固定顶部居中；结构参考 Toast 保证响应式更新。
 * 有 `document.body` 时用 {@link createPortal} 挂到 `body`。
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
/** 按需：单文件图标，避免经 icons/mod 拉入全表 */
import { IconAlertCircle } from "../basic/icons/AlertCircle.tsx";
import { IconCheckCircle } from "../basic/icons/CheckCircle.tsx";
import { IconInfo } from "../basic/icons/Info.tsx";
import { IconXCircle } from "../basic/icons/XCircle.tsx";
import type {
  MessageItem,
  MessagePlacement,
  MessageType,
} from "./message-store.ts";
import { messageList } from "./message-store.ts";
import { layer } from "../../layer.ts";
import { getBrowserBodyPortalHost } from "./portal-host.ts";
import { localizedDefaults } from "../../locale.ts";

/** 按 placement 分组：top、center（结构参考 Toast） */
const MESSAGE_PLACEMENTS: MessagePlacement[] = ["top", "center"];

/** 各类型图标颜色（白底卡片上深色图标） */
const messageIconClasses: Record<MessageType, string> = {
  success: "text-green-600 dark:text-green-400",
  error: "text-red-600 dark:text-red-400",
  info: "text-blue-600 dark:text-blue-400",
  warning: "text-amber-600 dark:text-amber-400",
};

/** 按 type 渲染图标 */
function MessageIcon({ type }: { type: MessageType }) {
  const iconCls = messageIconClasses[type];
  const base = "shrink-0 w-5 h-5";
  if (type === "success") {
    return <IconCheckCircle class={twMerge(base, iconCls)} />;
  }
  if (type === "error") return <IconXCircle class={twMerge(base, iconCls)} />;
  if (type === "warning") {
    return <IconAlertCircle class={twMerge(base, iconCls)} />;
  }
  return <IconInfo class={twMerge(base, iconCls)} />;
}

/** 单条 Message 项：带图标、卡片式（边框+阴影），比 Toast 重 */
function MessageItemEl({ item }: { item: MessageItem }) {
  return (
    <div
      role="alert"
      class="flex items-center gap-3 px-4 py-3 rounded-lg shadow-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 w-max min-w-0 max-w-md text-sm"
    >
      <MessageIcon type={item.type} />
      <span class="min-w-0">{item.content}</span>
    </div>
  );
}

/** 见 {@link layer.message} */
const MESSAGE_Z_INDEX = layer.message;

export interface MessageMessages {
  /** 有待展示条目时容器 live region 的 aria-label */
  liveRegion: string;
}

export const defaultMessageMessages: MessageMessages =
  /* @__PURE__ */ localizedDefaults(
    {
      liveRegion: "消息提示",
    },
    { liveRegion: "Message" },
    {
      liveRegion: "訊息提示",
    },
  );

export interface MessageContainerProps {
  /** 多语言／自定义文案；正文仍由 message.success/error/… 的 content 传入 */
  messages?: Partial<MessageMessages>;
}

/**
 * 同一 placement 的条目。`For` 按 id 复用已有节点，新提示只插在后面。
 */
function MessagePlacementList(props: {
  placement: MessagePlacement;
}): JSXRenderable {
  const placement = props.placement;
  const items = () =>
    messageList().filter((item) => (item.placement ?? "top") === placement);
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
    : {
      top: "3rem",
      bottom: "auto",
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
        class="absolute flex flex-col gap-2 px-4 pointer-events-none items-center"
        style={placementStyle}
      >
        <div class="flex flex-col gap-2 items-center min-w-0 pointer-events-auto">
          <For each={items} key={(item) => item.id}>
            {(item) => <MessageItemEl item={item} />}
          </For>
        </div>
      </div>
    </Show>
  );
}

/** 外壳只建一次。列表变化由各组 `For` 订阅，不把整层 Portal 换掉。 */
function MessageStack(props: { label: string }): JSXRenderable {
  return (
    <div
      class="fixed inset-0 pointer-events-none flex flex-col"
      style={{ zIndex: MESSAGE_Z_INDEX }}
      aria-live="polite"
      aria-label={props.label}
    >
      {MESSAGE_PLACEMENTS.map((placement) => (
        <MessagePlacementList placement={placement} />
      ))}
    </div>
  );
}

/**
 * Message 容器：有 `body` 时 Portal 挂 `body`；无 `body` 时回退根内 getter。
 */
export function MessageContainer(
  props: MessageContainerProps = {},
): JSXRenderable {
  const m: MessageMessages = {
    ...defaultMessageMessages,
    ...(props.messages ?? {}),
  };
  /**
   * 只跟「有没有条目」走。追加或关掉其中一条时布尔值不变，Portal 不拆。
   * 空列表不建 Portal，避免 `body` 下残留空 `view-portal`。
   */
  const hasMessage = createMemo(() => messageList().length > 0);
  // 必须用 createEffect。createRenderEffect 在上游 memo 值未变时仍会重跑，
  // 追加一条就会拆掉整层 Portal。
  createEffect(() => {
    const host = getBrowserBodyPortalHost();
    if (host == null || !hasMessage()) return;
    const root = createPortal(
      () => <MessageStack label={m.liveRegion} />,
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
        data-dreamer-message-portal-anchor=""
      />
    );
  }
  return () => (hasMessage() ? <MessageStack label={m.liveRegion} /> : null);
}
