/**
 * Popconfirm 气泡确认框（View）。
 * 删除等二次确认：点击触发后显示带标题与「取消、确定」按钮（**取消在左、确定在右**）；支持危险 / 警告样式（确定钮配色）。
 * 受控：`open` + `onOpenChange`；触发器 `onClick` 里应 `onOpenChange(true)` 或写 `sig.value = true`。
 *
 * **手写 JSX**：`open={sig.value}` 会在创建 VNode 时变成快照；须传 **`open={sig}`** 或零参 getter。
 *
 * **定位**：面板经 {@link Portal} 挂到 `document.body` 且 `position: fixed`，
 * 由 {@link computeAutoPopFixedStyle} 按 `placement` 与触发器 `getBoundingClientRect` 对齐，避免被祖先 `overflow` 裁剪。`placement` 默认 `"auto"`：优选上方；写死方位在被视口或裁切容器挡住时同样翻到对侧，箭头跟随实际方位。
 * 打开期间用 rAF 循环同步视口位置（与 {@link Popover} 一致）以随滚动/窗口变化贴住触发器。
 *
 * 根层不挂全屏遮罩；点外部由 `document` 上 `click` 冒泡关闭。
 *
 * **返回值**：外层返回稳定容器，仅在子节点 `{() => …}` 里读 `isOpen()`。
 * 不要把整段组件写成 `return () => …`：会与 `insert` 同层展平，重建 signal。
 * 也不要直接 `return <span>…</span>` 且在 JSX 里写死 `isOpen()` 快照，否则 `open` 变化不会重挂子树。
 */

import {
  createEffect,
  createMemo,
  createRenderEffect,
  createSignal,
  type JSXRenderable,
  onCleanup,
  Portal,
  type Signal,
} from "@dreamer/view";
import {
  readSignalValue,
  safeIsSignal,
  writeSignalValue,
} from "../../shared/safe-signal.ts";
import { twMerge } from "tailwind-merge";
import { Button } from "../../shared/basic/Button.tsx";
import type {
  AutoPopPlacement,
  FullPopStylePlacement,
  PopSize,
} from "./popFixedStyle.ts";
import {
  computeArrowAnchorStyle,
  popArrowSide,
} from "../../shared/feedback/pop-arrow-style.ts";
import {
  ensurePopFixedStyle,
  loadedPopFixed,
  popFixedRevision,
  popFixedStyle,
} from "../../shared/feedback/pop-fixed-load.ts";
/** 按需：单文件图标，避免经 icons/mod 拉入全表 */
import { IconHelpCircle } from "../../shared/basic/icons/HelpCircle.tsx";
import { localizedDefaults } from "../../locale.ts";

/** 含 `auto`：优选上方；写死方位同样在被视口或裁切容器挡住时翻到对侧 */
export type PopconfirmPlacement = AutoPopPlacement;

/** `open`：布尔快照、`Signal<boolean>`（`createSignal` 返回值）或零参 getter（与 Modal `open` 同向） */
export type PopconfirmOpenInput =
  | boolean
  | (() => boolean)
  | Signal<boolean>;

export interface PopconfirmProps {
  /** 是否打开（受控）；推荐 `open={createSignal 返回值}`，勿 `open={sig.value}` */
  open?: PopconfirmOpenInput;
  /** 打开/关闭回调（关闭时传 false） */
  onOpenChange?: (open: boolean) => void;
  /** 确认标题/描述 */
  title: string;
  /**
   * 确定后业务回调。可返回 Promise：pending 期间确定钮 loading、取消与点外部不可关；
   * 成功后再关气泡，失败则保持打开。同步回调仍在返回后立即关闭。
   * 不必在回调里写 `open.value = false`。
   */
  onConfirm?: () => void | Promise<void>;
  /**
   * 确定按钮 loading（与 {@link Dialog} 同向）。也可不传，仅靠 `onConfirm` 返回的 Promise 自动进入 loading。
   */
  confirmLoading?: boolean;
  /** 取消后业务回调；浮层关闭由组件统一处理，不必在回调里再关 */
  onCancel?: () => void;
  /** 确定按钮文案，默认 "确定" */
  okText?: string;
  /** 取消按钮文案，默认 "取消" */
  cancelText?: string;
  /** 是否为危险操作（确定按钮红色），默认 false；与 `warning` 同时为 true 时以本项为准 */
  danger?: boolean;
  /**
   * 是否为警告类确认（确定按钮琥珀色），默认 false；与 `danger` 互斥语义上二选一，
   * 二者均为 false 时确定钮为 primary。
   */
  warning?: boolean;
  /** 是否显示问号图标，默认 true */
  showIcon?: boolean;
  /** 气泡位置，默认 `"auto"`（优选上方，边挡住则朝相反方向展开；箭头跟随实际方位） */
  placement?: PopconfirmPlacement;
  /**
   * 是否显示指向触发器的小箭头（与 {@link Popover} 同向：旋转方片 + 边框），默认 true。
   */
  arrow?: boolean;
  /** 触发元素（需在 onClick 中打开，如 `onClick={() => (sig.value = true)}`） */
  children?: unknown;
  /** 额外 class（包装器） */
  class?: string;
  /** 面板 class */
  overlayClass?: string;
  /** 多语言/自定义文案；未传字段走 {@link defaultPopconfirmMessages}；`okText`/`cancelText` 优先级高于 messages */
  messages?: Partial<PopconfirmMessages>;
}

/** Popconfirm 内置文案 */
export interface PopconfirmMessages {
  /** 「确定」按钮 */
  ok: string;
  /** 「取消」按钮 */
  cancel: string;
}

/** 默认中文文案 */
export const defaultPopconfirmMessages: PopconfirmMessages =
  /* @__PURE__ */ localizedDefaults(
    {
      ok: "确定",
      cancel: "取消",
    },
    { ok: "OK", cancel: "Cancel" },
    {
      ok: "確定",
      cancel: "取消",
    },
  );

/** 标记气泡面板根节点，供文档 `click` 与 `composedPath` 判断是否点在面板内 */
const POPCONFIRM_PANEL_ATTR = "data-dreamer-popconfirm-panel";

/**
 * 箭头外观 class（色彩、缺边）；沿边位置由 {@link computeArrowAnchorStyle} 对准触发器中线。
 *
 * @param placement - 已解析的具体气泡方位（不含 auto）
 * @returns 箭头根节点的 Tailwind 类名字符串
 */
function popconfirmArrowClass(placement: FullPopStylePlacement): string {
  const base =
    "absolute z-1 w-2 h-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-600 pointer-events-none";
  const side = popArrowSide(placement);
  if (side === "bottom") return `${base} border-t-0 border-l-0`;
  if (side === "top") return `${base} border-b-0 border-r-0`;
  if (side === "right") return `${base} border-b-0 border-l-0`;
  if (side === "left") return `${base} border-t-0 border-r-0`;
  return base;
}

/**
 * 解析受控 `open`；在 {@link createMemo} 内调用以订阅 `Signal` / 零参 getter。
 *
 * @param v - 受控打开状态
 * @returns 是否视为打开
 */
function readPopconfirmOpenInput(v: PopconfirmOpenInput | undefined): boolean {
  if (v === undefined) return false;
  if (safeIsSignal(v)) return !!readSignalValue(v as Signal<boolean>);
  if (typeof v === "function") {
    if ((v as () => unknown).length !== 0) return false;
    return !!(v as () => boolean)();
  }
  return !!v;
}

/** `onConfirm` 是否返回了 thenable，据此等待完成后再关。 */
function isConfirmThenable(v: unknown): v is PromiseLike<void> {
  return v != null && typeof (v as { then?: unknown }).then === "function";
}

/**
 * 构建 Popconfirm 根结构：`relative` 包裹触发器，打开时经 Portal 在 body 上 `fixed` 画板。
 *
 * @param props - 组件 props
 * @param openNow - 当前是否展开面板
 * @param getPortalStyle - 返回挂到 `document.body` 的 `fixed` 外层上 `style` 对象
 * @param getResolvedPlacement - 已解析的具体方位（`auto` 翻转后），箭头与 data 属性跟随它
 * @param getArrowStyle - 箭头内联位置（对准触发器中线）
 * @param okVariant - 确定按钮变体
 * @param iconToneCls - 图标颜色类
 * @param handleConfirm - 确定处理
 * @param handleCancel - 取消处理
 * @param getBusy - 确定中（confirmLoading 或 Promise pending）
 * @param setTriggerRef - 触发器容器 ref
 * @param setFloatingRef - 面板根节点 ref（供点外部关闭判断）
 */
function buildPopconfirmTree(
  props: PopconfirmProps,
  openNow: boolean,
  getPortalStyle: () => Record<string, string>,
  getResolvedPlacement: () => FullPopStylePlacement,
  getArrowStyle: () => Record<string, string>,
  okVariant: "primary" | "danger" | "warning",
  iconToneCls: string,
  handleConfirm: () => void,
  handleCancel: () => void,
  getBusy: () => boolean,
  setTriggerRef: (el: unknown) => void,
  setFloatingRef: (el: unknown) => void,
) {
  /** 合并默认中文文案与外部传入 messages，再以显式 okText/cancelText 覆盖 */
  const _msg: PopconfirmMessages = {
    ...defaultPopconfirmMessages,
    ...(props.messages ?? {}),
  };
  const {
    title,
    okText = _msg.ok,
    cancelText = _msg.cancel,
    showIcon = true,
    arrow = true,
    children,
    class: className,
    overlayClass,
  } = props;

  const arrowCls = () =>
    arrow ? popconfirmArrowClass(getResolvedPlacement()) : "";

  return (
    <span
      ref={setTriggerRef}
      class={twMerge("relative inline-flex", className)}
    >
      {children}
      {openNow && typeof globalThis.document !== "undefined" && (
        <Portal mount={globalThis.document.body}>
          <div
            class="fixed z-1080 overflow-visible pointer-events-auto"
            style={() => {
              const style = getPortalStyle();
              // 坐标还没写上时先藏住。定位模块到达后只改 style，不重建 Portal，
              // 避免已挂到 body 的节点被卸下，物理测试读到脱离文档的面板。
              if (
                style.top == null && style.bottom == null &&
                style.left == null && style.right == null
              ) {
                return { ...style, visibility: "hidden" };
              }
              return style;
            }}
          >
            <span
              ref={setFloatingRef}
              data-dreamer-popconfirm-panel=""
              data-dreamer-placement={() =>
                getResolvedPlacement()}
              class={twMerge(
                "relative z-0 block min-w-[200px] max-w-[min(24rem,calc(100vw-1rem))] rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-800 shadow-lg text-slate-900 dark:text-slate-100 p-3 box-border",
                overlayClass,
              )}
            >
              <div class="flex gap-2">
                {showIcon && (
                  <span class={twMerge("shrink-0 mt-0.5", iconToneCls)}>
                    <IconHelpCircle class="w-4 h-4" />
                  </span>
                )}
                <div class="flex-1">
                  <div class="text-sm mb-3">{title}</div>
                  {/* 脚序固定：取消在左、确定在右 */}
                  {() => (
                    <div class="flex flex-nowrap items-center justify-end gap-2">
                      <Button
                        type="button"
                        variant="default"
                        size="sm"
                        disabled={getBusy()}
                        onClick={(_e: Event) => handleCancel()}
                      >
                        {cancelText}
                      </Button>
                      <Button
                        type="button"
                        variant={okVariant}
                        size="sm"
                        loading={getBusy()}
                        onClick={(_e: Event) => handleConfirm()}
                      >
                        {okText}
                      </Button>
                    </div>
                  )}
                </div>
              </div>
              {arrow && (
                <span
                  class={arrowCls}
                  style={getArrowStyle}
                  aria-hidden="true"
                  data-dreamer-arrow=""
                />
              )}
            </span>
          </div>
        </Portal>
      )}
    </span>
  );
}

/**
 * 气泡确认：受控打开；浮层在 Portal 中 `fixed` 定位并 rAF 同步触发器视口位置。
 *
 * @param props - {@link PopconfirmProps}
 */
export function Popconfirm(props: PopconfirmProps): JSXRenderable {
  const { onOpenChange, onConfirm, onCancel, danger = false, warning = false } =
    props;

  /** 订阅 `open` 的 Signal / getter */
  const isOpen = createMemo(() => readPopconfirmOpenInput(props.open));

  let triggerEl: HTMLElement | null = null;
  let floatingEl: HTMLElement | null = null;

  /**
   * 关闭浮层：若 `open` 为 **`Signal<boolean>`**（`createSignal` 返回值）则写回 `false`（仅传 `open={sig}` 未配 `onOpenChange` 时也能关），
   * 再调用 `onOpenChange(false)`。
   */
  /** `onConfirm` 返回的 Promise 尚未结束 */
  const pending = createSignal(false);
  const isBusy = () => pending.value || !!props.confirmLoading;

  const requestClose = () => {
    pending.value = false;
    const o = props.open;
    if (safeIsSignal(o)) writeSignalValue(o as Signal<boolean>, false);
    onOpenChange?.(false);
  };

  /** 确定：同步回调立即关；Promise 等成功后再关，失败保持打开。 */
  const handleConfirm = () => {
    if (isBusy()) return;
    const result = onConfirm?.();
    if (isConfirmThenable(result)) {
      pending.value = true;
      Promise.resolve(result).then(
        () => {
          pending.value = false;
          requestClose();
        },
        () => {
          pending.value = false;
        },
      );
      return;
    }
    requestClose();
  };

  /** 取消：loading 中不可关；否则先业务回调再统一关闭 */
  const handleCancel = () => {
    if (isBusy()) return;
    onCancel?.();
    requestClose();
  };

  const okVariant = danger ? "danger" : warning ? "warning" : "primary";
  const iconToneCls = danger
    ? "text-red-500 dark:text-red-400"
    : warning
    ? "text-amber-500 dark:text-amber-400"
    : "text-slate-400 dark:text-slate-500";

  /** 与 {@link computeAutoPopFixedStyle} 同源的挂 body 的 `style` 对象，打开时 rAF 更新以贴住触发器 */
  const portalFixedStyle = createSignal<Record<string, string>>({});
  /** `auto` 翻转后的具体方位，供箭头与 data-dreamer-placement 跟随 */
  const resolvedPlacement = createSignal<FullPopStylePlacement>("top");
  const popupSize = createSignal<PopSize>({ width: 0, height: 0 });
  const arrowStyle = createSignal<Record<string, string>>({});

  /**
   * 与 Popover 一致：仅打开时 rAF 循环 + resize/VisualViewport 补一帧，避免全页/容器内滚动时浮层脱节。
   */
  createEffect(() => {
    void popFixedRevision.value;
    if (!isOpen() || typeof globalThis.window === "undefined") {
      portalFixedStyle.value = {};
      popupSize.value = { width: 0, height: 0 };
      arrowStyle.value = {};
      return;
    }
    if (!popFixedStyle) {
      void ensurePopFixedStyle();
      return;
    }
    void (props.placement);
    void popupSize.value;
    const run = () => {
      if (!triggerEl) return;
      const tr = triggerEl.getBoundingClientRect();
      const preferred = (props.placement ?? "auto") as AutoPopPlacement;
      if (floatingEl) {
        const fr = floatingEl.getBoundingClientRect();
        if (fr.width > 0 && fr.height > 0) {
          const prev = popupSize.value;
          if (prev.width !== fr.width || prev.height !== fr.height) {
            popupSize.value = { width: fr.width, height: fr.height };
          }
        }
      }
      const computed = loadedPopFixed().computeAutoPopFixedStyle(
        tr,
        preferred,
        popupSize.value,
        {
          autoPrefers: "top",
          anchor: triggerEl,
        },
      );
      portalFixedStyle.value = computed.style;
      if (resolvedPlacement.value !== computed.placement) {
        resolvedPlacement.value = computed.placement;
      }
      if (floatingEl) {
        const panel = floatingEl.getBoundingClientRect();
        if (panel.width > 0 && panel.height > 0) {
          arrowStyle.value = computeArrowAnchorStyle(
            computed.placement,
            tr,
            panel,
          );
        }
      }
    };
    run();
    let rafLoop = 0;
    let running = true;
    const keepAligned = () => {
      if (!running) return;
      run();
      rafLoop = globalThis.requestAnimationFrame(keepAligned);
    };
    rafLoop = globalThis.requestAnimationFrame(keepAligned);
    const onResize = () => run();
    globalThis.window.addEventListener("resize", onResize);
    const vv = globalThis.visualViewport;
    if (vv) {
      vv.addEventListener("resize", onResize);
    }
    return () => {
      running = false;
      globalThis.cancelAnimationFrame(rafLoop);
      globalThis.window.removeEventListener("resize", onResize);
      if (vv) {
        vv.removeEventListener("resize", onResize);
      }
    };
  });

  /**
   * 记录触发器包裹元素，供 document `click` 判断是否点在触发区域内。
   *
   * @param el - ref 回调收到的节点
   */
  const setTriggerRef = (el: unknown) => {
    // 忽略 unmount 时的 null：重挂时可能先挂新节点再卸旧节点，null 会把已写好的新引用清掉。
    if (el != null && typeof el === "object" && "getBoundingClientRect" in el) {
      triggerEl = el as HTMLElement;
    }
  };

  /**
   * 记录面板根节点，供 document `click` 与 `contains` / `composedPath` 配合判断是否点在外部。
   *
   * @param el - ref 回调收到的节点
   */
  const setFloatingRef = (el: unknown) => {
    if (el != null && typeof el === "object" && "getBoundingClientRect" in el) {
      floatingEl = el as HTMLElement;
    }
  };

  /**
   * 打开期间：文档 `click` **冒泡**阶段判断区外关闭。
   * 须在按钮 `click` 之后执行，故不用 `pointerdown` 捕获；双 rAF 后再监听，避免打开同一次点击误关。
   */
  createRenderEffect(() => {
    if (!isOpen()) return;

    const doc = globalThis.document;
    let armed = false;
    let armRaf0 = 0;
    let armRaf1 = 0;
    armRaf0 = globalThis.requestAnimationFrame(() => {
      armRaf1 = globalThis.requestAnimationFrame(() => {
        armed = true;
      });
    });

    const onDocumentClickBubble = (e: Event) => {
      if (!armed) return;
      const t = e.target;
      if (!(t instanceof globalThis.Node)) return;
      if (triggerEl != null && triggerEl.contains(t)) return;
      const path = typeof e.composedPath === "function"
        ? e.composedPath()
        : [t];
      const inPanel = path.some((n) =>
        n instanceof globalThis.Element &&
        n.hasAttribute(POPCONFIRM_PANEL_ATTR)
      );
      if (inPanel) return;
      if (floatingEl != null && floatingEl.contains(t)) return;
      if (isBusy()) return;
      requestClose();
    };

    doc?.addEventListener("click", onDocumentClickBubble, false);

    onCleanup(() => {
      globalThis.cancelAnimationFrame(armRaf0);
      globalThis.cancelAnimationFrame(armRaf1);
      doc?.removeEventListener("click", onDocumentClickBubble, false);
    });
  });

  /**
   * 零参 getter：`mountVNodeTree` 对手写函数组件在返回值为 `() => unknown` 时走
   * View 对子树 getter 的响应式包裹下，须在 getter 内调用 `isOpen()`，`open` 变化时才会重渲面板。
   */
  /**
   * 外层返回稳定容器，`isOpen()` 只在子节点 getter 里读。
   * 若整段 `return () =>` 作为组件返回值，开关会重建 pending 等 signal。
   */
  return (
    <div class="contents">
      {() => {
        if (isOpen() && !popFixedStyle) void ensurePopFixedStyle();
        // 不在这里读 popFixedRevision：模块到达后重建整棵 Portal 会把已挂到 body 的面板卸下。
        return buildPopconfirmTree(
          props,
          isOpen(),
          () => portalFixedStyle.value,
          () => resolvedPlacement.value,
          () => arrowStyle.value,
          okVariant,
          iconToneCls,
          handleConfirm,
          handleCancel,
          isBusy,
          setTriggerRef,
          setFloatingRef,
        );
      }}
    </div>
  );
}
