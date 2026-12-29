/**
 * Result 结果页（View）。
 * 成功/失败/信息/警告/403/404 等结果态；支持标题、副标题、自定义图标、操作区。
 */

import { twMerge } from "tailwind-merge";
import type { JSXRenderable } from "@dreamer/view";
/** 按需：单文件图标，避免经 icons/mod 拉入全表 */
import { IconAlertCircle } from "../basic/icons/AlertCircle.tsx";
import { IconCheckCircle } from "../basic/icons/CheckCircle.tsx";
import { IconHelpCircle } from "../basic/icons/HelpCircle.tsx";
import { IconInfo } from "../basic/icons/Info.tsx";
import { IconShieldAlert } from "../basic/icons/ShieldAlert.tsx";
import { IconXCircle } from "../basic/icons/XCircle.tsx";
import { localizedDefaults } from "../../locale.ts";

export type ResultStatus =
  | "success"
  | "error"
  | "info"
  | "warning"
  | "403"
  | "404";

export interface ResultMessages {
  /** status=success 且未传 title 时的默认主标题 */
  success: string;
  error: string;
  info: string;
  warning: string;
  /** status=403 */
  forbidden: string;
  /** status=404 */
  notFound: string;
}

export const defaultResultMessages: ResultMessages =
  /* @__PURE__ */ localizedDefaults({
    success: "成功",
    error: "失败",
    info: "提示",
    warning: "警告",
    forbidden: "403",
    notFound: "404",
  }, {
    success: "Success",
    error: "Error",
    info: "Info",
    warning: "Warning",
    forbidden: "403",
    notFound: "404",
  }, {
    success: "成功",
    error: "失敗",
    info: "提示",
    warning: "警告",
    forbidden: "403",
    notFound: "404",
  });

export interface ResultProps {
  /** 结果状态，决定默认图标与配色 */
  status?: ResultStatus;
  /** 主标题；缺省时用 messages 对应 status 文案 */
  title?: string;
  /** 副标题/描述 */
  subTitle?: string;
  /** 多语言／自定义文案；未传字段走 {@link defaultResultMessages} */
  messages?: Partial<ResultMessages>;
  /** 自定义图标（覆盖 status 默认图标） */
  icon?: unknown;
  /** 操作区（如按钮组），渲染在副标题下方 */
  extra?: unknown;
  /** 额外内容（如列表），渲染在 extra 下方 */
  children?: unknown;
  /** 额外 class（作用于最外层） */
  class?: string;
}

const statusIconMap = {
  success: IconCheckCircle,
  error: IconXCircle,
  warning: IconAlertCircle,
  info: IconInfo,
  "403": IconShieldAlert,
  "404": IconHelpCircle,
} as const;

const statusIconClasses: Record<ResultStatus, string> = {
  success: "text-green-600 dark:text-green-400",
  error: "text-red-600 dark:text-red-400",
  warning: "text-amber-600 dark:text-amber-400",
  info: "text-blue-600 dark:text-blue-400",
  "403": "text-slate-500 dark:text-slate-400",
  "404": "text-slate-500 dark:text-slate-400",
};

export function Result(props: ResultProps): JSXRenderable {
  const {
    status = "info",
    title,
    subTitle,
    icon: customIcon,
    extra,
    children,
    class: className,
  } = props;
  const m: ResultMessages = {
    ...defaultResultMessages,
    ...(props.messages ?? {}),
  };
  const statusTitle: Record<ResultStatus, string> = {
    success: m.success,
    error: m.error,
    info: m.info,
    warning: m.warning,
    "403": m.forbidden,
    "404": m.notFound,
  };
  const displayTitle = title != null && title !== ""
    ? title
    : statusTitle[status];

  const IconComponent = statusIconMap[status];
  const iconCls = statusIconClasses[status];

  return (
    <div
      class={twMerge(
        "flex flex-col items-center justify-center py-12 px-4 text-center",
        className,
      )}
    >
      {customIcon != null
        ? (
          <div class="mb-4 text-6xl text-slate-400 dark:text-slate-500">
            {customIcon}
          </div>
        )
        : (
          <span
            class={twMerge(
              "shrink-0 w-16 h-16 mb-4 flex items-center justify-center",
              iconCls,
            )}
          >
            <IconComponent class="w-full h-full" />
          </span>
        )}
      {displayTitle != null && displayTitle !== "" && (
        <h2 class="text-xl font-semibold text-slate-900 dark:text-slate-100 mb-2">
          {displayTitle}
        </h2>
      )}
      {subTitle != null && subTitle !== "" && (
        <p class="text-sm text-slate-600 dark:text-slate-400 max-w-md mb-6">
          {subTitle}
        </p>
      )}
      {extra != null && (
        <div class="flex flex-wrap gap-2 justify-center mb-4">{extra}</div>
      )}
      {children != null && <div class="w-full max-w-md">{children}</div>}
    </div>
  );
}
