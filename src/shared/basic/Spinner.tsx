/**
 * Spinner 加载指示器（View 细粒度渲染）。
 * Tailwind v4 + light/dark 主题。
 */

import type { SizeVariant } from "../../shared/types.ts";
import type { JSXRenderable } from "@dreamer/view";
import { twMerge } from "tailwind-merge";
import { localizedDefaults } from "../../locale.ts";

export interface SpinnerMessages {
  /** role=status 的 aria-label */
  loading: string;
}

export const defaultSpinnerMessages: SpinnerMessages =
  /* @__PURE__ */ localizedDefaults(
    {
      loading: "Loading",
    },
    { loading: "Loading" },
    {
      loading: "Loading",
    },
  );

export interface SpinnerProps {
  size?: SizeVariant;
  /** 额外 class */
  class?: string;
  /** 多语言／自定义文案；未传字段走 {@link defaultSpinnerMessages} */
  messages?: Partial<SpinnerMessages>;
}

const sizeClasses: Record<SizeVariant, string> = {
  xs: "w-4 h-4 border-2",
  sm: "w-5 h-5 border-2",
  md: "w-8 h-8 border-2",
  lg: "w-10 h-10 border-[3px]",
};

export function Spinner(props: SpinnerProps): JSXRenderable {
  const { size = "md", class: className } = props;
  const m: SpinnerMessages = {
    ...defaultSpinnerMessages,
    ...(props.messages ?? {}),
  };
  const base =
    "inline-block rounded-full border-current border-t-transparent animate-spin motion-reduce:animate-none text-blue-600 dark:text-blue-400";
  return (
    <span
      class={twMerge(base, sizeClasses[size], className)}
      role="status"
      aria-label={m.loading}
    />
  );
}
