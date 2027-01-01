/**
 * Steps 步骤条（View）。
 * 流程、向导；支持水平/垂直、当前步、每步 title/description、状态。
 *
 * **current**：须传 **`current={sig}`** 或 **`current={() => sig.value}`**；勿写 `current={sig.value}`，
 * 否则手写 JSX 只快照首帧，onChange 更新后步骤条不重渲。
 */

import {
  Index,
  type JSXRenderable,
  onCleanup,
  type Signal,
} from "@dreamer/view";
import { readSignalValue, safeIsSignal } from "../safe-signal.ts";
import { readContainerWidthPx } from "../container-width.ts";
import { isHtmlElement } from "../dom-guards.ts";
import { twMerge } from "tailwind-merge";
/** 按需：单文件图标，避免经 icons/mod 拉入全表 */
import { IconCheck } from "../basic/icons/Check.tsx";
import { localizedDefaults } from "../../locale.ts";

export type StepStatus = "wait" | "process" | "finish" | "error";

export interface StepItem {
  /** 标题 */
  title: string | unknown;
  /** 描述（可选） */
  description?: string | unknown;
  /** 状态（可选，不传则根据 index 与 current 推导） */
  status?: StepStatus;
}

export interface StepsProps {
  /** 步骤项 */
  items: StepItem[];
  /**
   * 当前步骤（从 0 开始）。可传 `number`、无参 getter `() => number`，或 **`createSignal` 返回的 `Signal<number>`**；
   * 推荐 `current={stepRef}`，勿 `current={stepRef.value}`。
   */
  current?: number | (() => number) | Signal<number>;
  /**
   * 方向：水平 或 垂直，默认 "horizontal"。
   * 声明为水平时，容器宽度 ≤639.98px 会自动改为垂直，避免步骤挤成一团；显式 `vertical` 始终垂直。
   */
  direction?: "horizontal" | "vertical";
  /** 点击某步时回调（可选，用于可点击跳转的步骤条） */
  onChange?: (current: number) => void;
  /** 额外 class */
  class?: string;
  /** 多语言/自定义文案；未传字段走 {@link defaultStepsMessages} */
  messages?: Partial<StepsMessages>;
}

/** Steps 内置文案 */
export interface StepsMessages {
  /** 列表 `aria-label` */
  ariaLabel: string;
}

/** 默认中文文案 */
export const defaultStepsMessages: StepsMessages =
  /* @__PURE__ */ localizedDefaults(
    {
      ariaLabel: "步骤",
    },
    { ariaLabel: "Steps" },
    {
      ariaLabel: "步驟",
    },
  );

function getStatus(
  index: number,
  current: number,
  override?: StepStatus,
  itemsLength?: number,
): StepStatus {
  if (override != null) return override;
  /** current >= 步骤总数 表示全部完成，每一步都显示为 finish */
  if (itemsLength != null && current >= itemsLength) return "finish";
  if (index < current) return "finish";
  if (index === current) return "process";
  return "wait";
}

/**
 * 解析受控 `current`：在组件返回的 getter 内调用，以订阅 `Signal` / 零参 getter。
 *
 * @param v - props.current
 * @returns 当前步索引（从 0 起）
 */
function readStepsCurrent(
  v: number | (() => number) | Signal<number> | undefined,
): number {
  if (v === undefined) return 0;
  if (safeIsSignal(v)) return Number(readSignalValue(v as Signal<number>));
  if (typeof v === "function") {
    if ((v as () => unknown).length !== 0) return 0;
    return Number((v as () => number)());
  }
  return Number(v);
}

/** 与 DataPanel 分页相同的移动端上限（含）。 */
export const STEPS_MOBILE_MAX_PX = 639.98;

/**
 * 按容器宽度决定实际方向：显式垂直始终垂直；水平在宽度未知（SSR）时保持水平，
 * 测得 ≤639.98px 时改为垂直。
 */
export function resolveStepsDirection(
  containerWidthPx: number | undefined,
  requested: "horizontal" | "vertical" = "horizontal",
): "horizontal" | "vertical" {
  if (requested === "vertical") return "vertical";
  if (
    containerWidthPx != null &&
    Number.isFinite(containerWidthPx) &&
    containerWidthPx <= STEPS_MOBILE_MAX_PX
  ) {
    return "vertical";
  }
  return "horizontal";
}

/**
 * 把实际方向写到根节点 `data-steps-direction`，只用 DOM，不写 signal。
 * 在 ref／微任务里写宽度 signal 会让父级把步骤条整棵卸掉再挂，死循环占满主线程。
 */
function bindStepsDirectionAttr(
  getRequested: () => "horizontal" | "vertical",
): (el: unknown) => void {
  let observer: ResizeObserver | null = null;
  let observed: Element | null = null;
  const apply = (el: HTMLElement) => {
    const dir = resolveStepsDirection(readContainerWidthPx(el), getRequested());
    if (el.getAttribute("data-steps-direction") !== dir) {
      el.setAttribute("data-steps-direction", dir);
    }
  };
  onCleanup(() => {
    observer?.disconnect();
    observer = null;
    observed = null;
  });
  return (el: unknown) => {
    if (!isHtmlElement(el)) {
      observer?.disconnect();
      observer = null;
      observed = null;
      return;
    }
    if (observed === el && observer != null) {
      apply(el);
      return;
    }
    observer?.disconnect();
    observer = null;
    observed = el;
    apply(el);
    if (typeof ResizeObserver === "undefined") return;
    observer = new ResizeObserver((entries) => {
      const target = entries[0]?.target ?? el;
      if (isHtmlElement(target)) apply(target);
    });
    observer.observe(el);
  };
}

export function Steps(props: StepsProps): JSXRenderable {
  const {
    onChange,
    class: className,
  } = props;
  /** 合并默认中文文案与外部传入 messages */
  const m: StepsMessages = {
    ...defaultStepsMessages,
    ...(props.messages ?? {}),
  };

  const setRootRef = bindStepsDirectionAttr(
    () => props.direction ?? "horizontal",
  );

  /**
   * 外层直接返回稳定容器。步骤按位置用 `Index` 复用，current 只进 class / aria getter。
   * 每步直接返回 VNode，不包成 getter，避免 `data-view-dynamic` 插进 flex 子节点、水合后步骤向左靠拢。
   * 若整段 `return () =>` 作为组件返回值，current 更新会拆掉整棵步骤条再挂。
   */
  return (
    <div
      ref={setRootRef}
      data-steps-direction={props.direction ?? "horizontal"}
      class={twMerge(
        "group flex w-full min-w-0 max-w-full",
        "data-[steps-direction=horizontal]:flex-row data-[steps-direction=horizontal]:items-start",
        "data-[steps-direction=vertical]:flex-col",
        className,
      )}
      role="list"
      aria-label={m.ariaLabel}
    >
      <Index each={() => props.items}>
        {(item, index) => {
          // 下标在建行时取一次。current 不能在这里读，否则切步会拆掉已有步骤。
          const stepIndex = index();
          const isLast = stepIndex === props.items.length - 1;
          const status = () =>
            getStatus(
              stepIndex,
              readStepsCurrent(props.current),
              item.status,
              props.items.length,
            );
          const canClick = onChange != null;
          const iconCls = () => {
            const s = status();
            return twMerge(
              "relative z-10 w-8 h-8 rounded-full flex items-center justify-center text-sm font-medium border-2 shrink-0",
              s === "finish" &&
                "border-green-500 bg-green-50 text-green-600 dark:border-green-400 dark:bg-slate-800 dark:text-green-400",
              s === "process" &&
                "border-blue-600 bg-blue-50 text-blue-600 dark:border-blue-400 dark:bg-slate-800 dark:text-blue-400",
              s === "error" &&
                "border-red-500 bg-red-50 text-red-600 dark:border-red-400 dark:bg-slate-800 dark:text-red-400",
              s === "wait" &&
                "border-slate-300 bg-white text-slate-400 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-500",
            );
          };
          const titleCls = () => {
            const s = status();
            return twMerge(
              "text-sm font-medium",
              s === "process" && "text-blue-600 dark:text-blue-400",
              s === "finish" && "text-slate-700 dark:text-slate-300",
              s === "wait" && "text-slate-500 dark:text-slate-400",
              s === "error" && "text-red-600 dark:text-red-400",
            );
          };
          const connectorCls = (base: string) => () =>
            twMerge(
              base,
              status() === "finish"
                ? "bg-green-500 dark:bg-green-400"
                : "bg-slate-200 dark:bg-slate-600",
            );
          return (
            <div
              role="listitem"
              aria-current={() => status() === "process" ? "step" : undefined}
              class={twMerge(
                "flex",
                "group-data-[steps-direction=horizontal]:flex-1 group-data-[steps-direction=horizontal]:flex-col group-data-[steps-direction=horizontal]:items-center group-data-[steps-direction=horizontal]:min-w-20",
                "group-data-[steps-direction=vertical]:flex-row group-data-[steps-direction=vertical]:gap-3",
                canClick && "cursor-pointer",
              )}
              onClick={canClick ? () => onChange?.(stepIndex) : undefined}
            >
              {/* 水平模式下固定图标列高度，使有无连接线时文字块都在同一水平线 */}
              <div
                class={twMerge(
                  "flex relative",
                  "group-data-[steps-direction=horizontal]:flex-col group-data-[steps-direction=horizontal]:items-center group-data-[steps-direction=horizontal]:w-full group-data-[steps-direction=horizontal]:min-h-12.5",
                  "group-data-[steps-direction=vertical]:flex-row group-data-[steps-direction=vertical]:gap-3",
                )}
              >
                {/* 图标压在连接线之上，避免线从圆点中间穿过可见 */}
                <span class={iconCls}>
                  {() =>
                    status() === "finish"
                      ? (
                        <IconCheck class="w-4 h-4 text-green-600 dark:text-green-400" />
                      )
                      : stepIndex + 1}
                </span>
                {!isLast && (
                  <div
                    class={connectorCls(
                      "pointer-events-none absolute top-4 left-1/2 z-0 hidden h-0.5 w-full -translate-y-1/2 group-data-[steps-direction=horizontal]:block",
                    )}
                    aria-hidden
                  />
                )}
                {!isLast && (
                  <div
                    class={connectorCls(
                      "absolute left-4 top-8 z-0 hidden w-0.5 bg-slate-200 dark:bg-slate-600 group-data-[steps-direction=vertical]:block",
                    )}
                    style={{ height: "calc(100% - 2rem)" }}
                    aria-hidden
                  />
                )}
                <div class="hidden flex-1 pb-6 group-data-[steps-direction=vertical]:block">
                  <div class={titleCls}>{item.title}</div>
                  {item.description != null && (
                    <div class="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {item.description}
                    </div>
                  )}
                </div>
              </div>
              <div class="mt-2 hidden w-full text-center px-1 group-data-[steps-direction=horizontal]:block">
                <div class={titleCls}>{item.title}</div>
                {item.description != null && (
                  <div class="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {item.description}
                  </div>
                )}
              </div>
            </div>
          );
        }}
      </Index>
    </div>
  );
}
