/**
 * Dialog 确认对话框（View）。
 * 可视为 Modal 简化版：标题、内容、确定/取消按钮（**默认定钮在左、取消在右**）；支持警告（橙色确定）、危险操作（红色确定）、加载态。
 *
 * **`open` / `title`**：与 {@link Modal} 一致；`open` 请传 **`createSignal` 返回值** `open={sig}`，勿传 `open={sig.value}` 快照；`title` 支持零参 getter，与 Modal 相同。
 * **`danger` / `warning` / `confirmText`**：亦可传零参 getter；父级仅 `open` 走 Signal、自身不重跑时，快照布尔会卡在首帧，导致危险/警告底栏与按钮语义不更新。
 *
 * **变体**：`variant` 控制宽度与 `actionSheet` 落位等；`mobileLayout` 默认横排，仅当传 `auto`/`stack` 时窄屏或全断点纵排。自定义 `footer` 时由业务自行布局，不受 `mobileLayout` 影响；默认定/取底栏窄屏在 foot 内居中成组、`sm+` 仍右对齐。
 */

import { Button } from "../../shared/basic/Button.tsx";
import { createMemo, type JSXRenderable } from "@dreamer/view";
import { twMerge } from "tailwind-merge";
import { Modal } from "./Modal.tsx";
import type { ModalMessages, ModalPlacement, ModalProps } from "./Modal.tsx";
import { localizedDefaults } from "../../locale.ts";

/**
 * Dialog 内置文案；继承 {@link ModalMessages}（关闭、全屏等），并新增确定/取消默认文案。
 */
export interface DialogMessages extends ModalMessages {
  /** 确定按钮默认文案；与 {@link DialogProps.confirmText} 同义，后者优先 */
  confirm: string;
  /** 取消按钮默认文案；与 {@link DialogProps.cancelText} 同义，后者优先 */
  cancel: string;
}

/** 默认中文文案 */
export const defaultDialogMessages: DialogMessages =
  /* @__PURE__ */ localizedDefaults({
    close: "关闭",
    enterFullscreen: "全屏",
    exitFullscreen: "退出全屏",
    mask: "遮罩",
    confirm: "确定",
    cancel: "取消",
  }, {
    close: "Close",
    enterFullscreen: "Fullscreen",
    exitFullscreen: "Exit fullscreen",
    mask: "Mask",
    confirm: "OK",
    cancel: "Cancel",
  }, {
    close: "關閉",
    enterFullscreen: "全螢幕",
    exitFullscreen: "退出全螢幕",
    mask: "遮罩",
    confirm: "確定",
    cancel: "取消",
  });

/**
 * 类系统确认框：小屏左右留白；`actionSheet` 自底部上滑；`default` 为原仅桌面 520 横排。默认定/取为横排，与旧版一致。
 */
export type DialogVariant = "default" | "alert" | "actionSheet";

/**
 * 库默认定/取栏布局（自定义 `footer` 时不生效）。
 * - `row`（默认）：两钮横排，窄屏在底栏内居中成组；`sm+` 与原先一致靠右
 * - `auto`：窄屏纵排全宽；`sm+` 横排靠右
 * - `stack`：各断点均纵排
 */
export type DialogMobileLayout = "row" | "auto" | "stack";

/** 与系统弹窗类似：不贴满视口，上沿与 sm 预设一致 */
const DIALOG_ALERT_WIDTH = "min(calc(100vw - 2rem), 520px)";

export interface DialogProps extends
  Omit<
    ModalProps,
    "footer" | "children" | "messages"
  > {
  /** 关闭回调 */
  onClose?: () => void;
  /** 正文内容（与 children 二选一，若都传则 content 优先） */
  content?: string | unknown;
  /** 弹层内容（与 content 二选一） */
  children?: unknown;
  /**
   * 布局变体。`alert`（默认）：小屏边距为类系统宽；`actionSheet`：自底部上滑；`default`：原 Modal 固定宽。
   */
  variant?: DialogVariant;
  /**
   * 仅作用于**库默认**确定/取底栏。默认 `row`（两钮横排，与旧版一致）；`auto`/`stack` 为需纵排时使用。
   */
  mobileLayout?: DialogMobileLayout;
  /** 自定义底部（覆盖默认确定/取消）；传 null 不显示 footer */
  footer?: unknown;
  /** 确定按钮文案，默认 "确定"；支持 `() => string` */
  confirmText?: string | (() => string);
  /** 取消按钮文案，默认 "取消"；传 null 或空则不显示取消按钮 */
  cancelText?: string | null;
  /** 确定回调；不传则不显示确定按钮（仅当 footer 也未传时生效） */
  onConfirm?: () => void | Promise<void>;
  /** 取消回调，默认 onClose */
  onCancel?: () => void;
  /** 是否为危险操作（确定按钮 danger 样式），默认 false；支持 `() => boolean` */
  danger?: boolean | (() => boolean);
  /**
   * 是否为警告类确认（确定按钮 warning 橙色样式），默认 false。
   * 与 {@link danger} 同时为 true 时以 danger 为准。支持 `() => boolean`。
   */
  warning?: boolean | (() => boolean);
  /**
   * 确定按钮 loading：走 Button 的 `loading`（转圈 + 主色保持）；
   * 为 true 时**确定与取消**均禁用，避免提交过程中重复操作或中途取消（完成后由业务将本项置回 false）。
   * 若仍允许点遮罩/标题栏/Esc 关闭，请自行控制 Modal 的 `closable`、`maskClosable`、`keyboard` 等透传属性。
   */
  confirmLoading?: boolean;
  /** 是否显示底部（确定/取消）；传 false 则完全不显示 footer */
  showFooter?: boolean;
  /** 多语言/自定义文案；未传字段走 {@link defaultDialogMessages} */
  messages?: Partial<DialogMessages>;
}

/**
 * 按 `mobileLayout` 与按钮语义构造默认定/取区：横排、或带窄屏纵排/全断点堆叠的包裹层。
 */
function buildDialogDefaultFooter(
  options: {
    hasConfirm: boolean;
    hasCancel: boolean;
    layout: DialogMobileLayout;
    confirmVariant: "primary" | "warning" | "danger";
    confirmText: string;
    cancelText: string;
    confirmLoading: boolean;
    onConfirm?: () => void | Promise<void>;
    onCancel: (() => void) | undefined;
    onClose: (() => void) | undefined;
  },
): JSXRenderable {
  const {
    hasConfirm,
    hasCancel,
    layout,
    confirmVariant,
    confirmText,
    cancelText,
    confirmLoading,
    onConfirm,
    onCancel,
    onClose,
  } = options;

  /** 横排不加尺寸类；`auto` 为窄屏全宽、`sm+` 与原先横排一致；`stack` 为各断点全宽 */
  const btnClass = layout === "row"
    ? ""
    : (layout === "stack"
      ? "w-full min-h-10"
      : "w-full min-h-10 sm:min-h-0 sm:w-auto");
  const btnClassProp = btnClass || undefined;
  /** 非 `row` 时必有包裹层，便于窄屏纵排与 `sm+` 右对齐横排 */
  const wrapForNonRow = layout === "stack"
    ? "flex w-full flex-col gap-2.5 self-stretch"
    : "flex w-full flex-col gap-2.5 self-stretch sm:w-auto sm:flex-row sm:justify-end sm:gap-2 sm:self-center";

  /** 脚序固定：确定在前（左）、取消在后（右）；纵排时同样先确定后取消 */
  const nodes = (
    <>
      {hasConfirm && (
        <Button
          type="button"
          class={btnClassProp}
          variant={confirmVariant}
          loading={confirmLoading}
          onClick={(_e: Event) => onConfirm?.()}
        >
          {confirmText}
        </Button>
      )}
      {hasCancel && (
        <Button
          type="button"
          class={btnClassProp}
          variant="default"
          disabled={confirmLoading}
          onClick={(_e: Event) => (onCancel ?? onClose)?.()}
        >
          {cancelText}
        </Button>
      )}
    </>
  );

  if (layout === "row") {
    return nodes;
  }
  return <div class={wrapForNonRow}>{nodes}</div>;
}

/**
 * 读取布尔类 Dialog prop：支持快照或零参 getter（与 Modal `title` getter 一致）。
 *
 * @param v `danger` / `warning`
 */
function readDialogBooleanProp(
  v: boolean | undefined | (() => boolean),
): boolean {
  if (v === undefined) return false;
  if (typeof v === "function" && (v as () => unknown).length === 0) {
    return Boolean((v as () => unknown)());
  }
  return Boolean(v);
}

/**
 * 读取确定按钮文案：支持快照或零参 getter。
 *
 * @param v `confirmText`
 * @param fallback 未传或空串时的默认文案
 */
function readDialogConfirmTextProp(
  v: string | undefined | (() => string),
  fallback: string,
): string {
  if (v === undefined) return fallback;
  if (typeof v === "function" && (v as () => unknown).length === 0) {
    const t = (v as () => string)();
    return t === "" ? fallback : String(t);
  }
  if (typeof v === "string") return v === "" ? fallback : v;
  return String(v);
}

export function Dialog(props: DialogProps): JSXRenderable {
  const {
    open,
    onClose,
    title,
    content,
    children,
    variant = "alert",
    mobileLayout: mobileLayoutIn,
    /** 从 spread 中剔除，避免 `{...restModal}` 覆盖下方 `footer={modalFooter()}` */
    footer: _dialogFooterSlot,
    footerClass: footerClassIn,
    confirmText: _confirmTextSlot,
    cancelText: cancelTextIn,
    onConfirm: _onConfirmSlot,
    onCancel,
    danger: _dangerSlot,
    warning: _warningSlot,
    confirmLoading: _confirmLoadingSlot,
    showFooter = true,
    width: widthIn,
    class: classIn,
    wrapClass: wrapIn,
    placement: placementIn,
    messages,
    ...restModal
  } = props;
  const m = { ...defaultDialogMessages, ...messages };
  /** `cancelText === null` 表示不显示取消按钮；其余情况未传走 messages.cancel */
  const cancelText = cancelTextIn !== undefined ? cancelTextIn : m.cancel;

  const body = content !== undefined ? content : children;

  const layout: DialogMobileLayout = mobileLayoutIn != null
    ? mobileLayoutIn
    : "row";

  /**
   * 默认定/取栏须在 memo 内读 `props.danger` / `props.warning` 等：
   * 否则父级只把 `open` 交给 Modal（Signal）、不重跑 Dialog 时，首帧解构的快照永远是默认 primary。
   */
  const modalFooter = createMemo(() => {
    const cancelTextRaw = props.cancelText ?? cancelText;
    const hasCancel = cancelTextRaw != null && cancelTextRaw !== "";
    const hasConfirm = props.onConfirm != null;
    const useBuiltInFooter = showFooter && (hasConfirm || hasCancel) &&
      props.footer === undefined;
    if (!useBuiltInFooter) {
      return props.footer;
    }
    const danger = readDialogBooleanProp(props.danger);
    const warning = readDialogBooleanProp(props.warning);
    const confirmTextResolved = readDialogConfirmTextProp(
      props.confirmText,
      m.confirm,
    );
    /** 确定钮语义：危险 > 警告 > 主色 */
    const confirmVariant = danger ? "danger" : warning ? "warning" : "primary";
    return buildDialogDefaultFooter({
      hasConfirm,
      hasCancel,
      layout,
      confirmVariant,
      confirmText: confirmTextResolved,
      cancelText: cancelTextRaw as string,
      confirmLoading: props.confirmLoading ?? false,
      onConfirm: props.onConfirm,
      onCancel,
      onClose,
    });
  });

  const footerClassMerged = createMemo(() => {
    const cancelTextRaw = props.cancelText ?? cancelText;
    const hasCancel = cancelTextRaw != null && cancelTextRaw !== "";
    const hasConfirm = props.onConfirm != null;
    const useBuiltInFooter = showFooter && (hasConfirm || hasCancel) &&
      props.footer === undefined;
    return useBuiltInFooter
      ? twMerge("max-sm:justify-center sm:justify-end", footerClassIn)
      : footerClassIn;
  });

  const resolvedWidth = widthIn != null
    ? widthIn
    : (variant === "default"
      ? undefined
      : (variant === "actionSheet" ? "100%" : DIALOG_ALERT_WIDTH));

  const placement: ModalPlacement | undefined = variant === "actionSheet"
    ? "bottom"
    : (placementIn === "bottom" ? "bottom" : undefined);

  const classFromVariant = variant === "actionSheet"
    ? twMerge(
      "w-full sm:mb-2 sm:mx-auto sm:max-w-[min(calc(100vw-2rem),520px)] sm:rounded-xl",
      "rounded-b-none rounded-t-2xl border-x-0 sm:border-x",
    )
    : (variant === "alert" ? "w-full" : undefined);

  const classMerged = twMerge(classFromVariant, classIn);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      keyboard
      width={resolvedWidth}
      class={classMerged}
      wrapClass={wrapIn}
      placement={placement}
      footerClass={footerClassMerged()}
      messages={m}
      {...restModal}
      footer={modalFooter()}
    >
      {body}
    </Modal>
  );
}
