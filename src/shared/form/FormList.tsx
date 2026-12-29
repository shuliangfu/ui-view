/**
 * FormList 动态表单项（View）。
 * 用于动态增减表单项（如多条联系人）；由父组件持有列表数据，通过 items + onAdd + onRemove 受控。
 *
 * 使用 `renderRow` 且需要删除与输入**同一水平线**时：将第二参数里的 `removeButton` 赋给 {@link FormItemProps.trailing}，
 * 勿把删除放在表单项外侧（标签在上时外侧 flex 无法与仅输入区对齐）。
 */

import { twMerge } from "tailwind-merge";
import type { JSXRenderable } from "@dreamer/view";
import { type MaybeSignal, readMaybeSignal } from "./maybe-signal.ts";
import { localizedDefaults } from "../../locale.ts";

/**
 * FormList 内置文案。
 */
export interface FormListMessages {
  /** 新增按钮默认文案；与 {@link FormListProps.addButtonText} 同义，后者优先 */
  addButton: string;
  /** 行尾删除按钮的可见文字 */
  remove: string;
  /** 删除按钮 `aria-label`，参数为该行序号（1-based） */
  removeRow: (index: number) => string;
  /** 整个 FormList 容器 `aria-label` */
  list: string;
}

/** 默认中文文案 */
export const defaultFormListMessages: FormListMessages =
  /* @__PURE__ */ localizedDefaults({
    addButton: "添加一项",
    remove: "删除",
    removeRow: (index) => `删除第 ${index} 项`,
    list: "动态列表",
  }, {
    addButton: "Add item",
    remove: "Delete",
    removeRow: (index) => `Delete item ${index}`,
    list: "Dynamic list",
  }, {
    addButton: "新增一項",
    remove: "刪除",
    removeRow: (index) => `刪除第 ${index} 項`,
    list: "動態列表",
  });

/** `renderRow` 第二参数：由 FormList 注入，供与输入同行展示 */
export interface FormListRenderRowContext {
  /**
   * 在传了 `onRemove` 时为删除按钮；否则为 `null`。
   * 应赋给 FormItem 的 `trailing`，与 `children`（如 Input）同一 flex 行、`items-center`。
   */
  removeButton: unknown | null;
}

export interface FormListProps {
  /**
   * 当前列表项数量或项列表（用于渲染行数）；若为 number 则仅用于长度，每行用 index 区分。
   * 与全库表单一致为 {@link MaybeSignal}：请传 signal 或 `() => n`，勿写 `items={count.value}`（首轮数字快照，增删无效）。
   */
  items: MaybeSignal<unknown[] | number>;
  /** 新增一项时回调 */
  onAdd?: () => void;
  /** 移除指定索引项时回调 */
  onRemove?: (index: number) => void;
  /** 新增按钮文案 */
  addButtonText?: string;
  /** 额外 class（作用于容器） */
  class?: string;
  /**
   * 按行索引渲染内容（如每行不同 FormItem + Input）。
   * 须用**属性**传入：View JSX 会把**子节点**编成单参挂载函数 `(parent)=>void`，与 `(index)=>` 形冲突；
   * 若写在子节点里会被当成挂载父节点调用，行内表单不会显示。
   *
   * 第二参数始终传入；有 `onRemove` 时 `removeButton` 为删除控件，请赋给 FormItem `trailing` 与输入同一水平线。
   */
  renderRow?: (index: number, ctx: FormListRenderRowContext) => unknown;
  /**
   * 无 `renderRow` 时：每行挂载同一套子树（编译产物为 `(parent)=>void`，由运行时挂到该行容器）。
   * 需要按 `index` 变化内容时请用 {@link FormListProps.renderRow}，勿在子节点写 `(index)=>...`。
   */
  children?: unknown;
  /** 多语言/自定义文案；未传字段走 {@link defaultFormListMessages} */
  messages?: Partial<FormListMessages>;
}

const wrapCls = "flex flex-col gap-3";
/** 仅无 `renderRow`、删除挂在行尾时使用：`items-end` 与表单项底边对齐（无法与输入区单独同一水平线） */
const rowCls = "flex flex-row flex-wrap items-end justify-start gap-2";
/** 不占满剩余宽度 */
const rowMainCls = "min-w-0 w-fit max-w-full";
/** `renderRow` 时每行外层 */
const renderRowWrapCls = "min-w-0 max-w-full";

const removeBtnCls =
  "inline-flex shrink-0 items-center px-2 py-1 text-sm leading-5 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-slate-700 rounded focus:outline-hidden focus:ring-2 focus:ring-red-500 disabled:opacity-50";

/**
 * 构建单行删除按钮。
 *
 * @param index 行索引（从 0 起）
 * @param onRemove 删除回调
 * @param messages 已合并默认值的文案
 */
function removeButtonForRow(
  index: number,
  onRemove: (i: number) => void,
  messages: FormListMessages,
): unknown {
  return (
    <button
      type="button"
      class={removeBtnCls}
      onClick={() => onRemove(index)}
      aria-label={messages.removeRow(index + 1)}
    >
      {messages.remove}
    </button>
  );
}

/**
 * compileSource 下父级本征 patch 会 merge `liveProps` 而不再次调用本函数。
 * 须在内层 getter 每次执行时从 `props` 读取 `items`，否则增删行后行数停在首轮快照。
 */
export function FormList(props: FormListProps): JSXRenderable {
  return () => {
    const {
      items,
      onAdd,
      onRemove,
      class: className,
      children,
      renderRow: renderRowProp,
      messages,
    } = props;
    const m = { ...defaultFormListMessages, ...messages };
    const addButtonText = props.addButtonText ?? m.addButton;

    const list = readMaybeSignal(items) ?? items;
    const length = typeof list === "number" ? list : list.length;

    return (
      <div class={twMerge(wrapCls, className)} role="group" aria-label={m.list}>
        {Array.from({ length }, (_, index) => {
          const removeButton: unknown | null = onRemove != null
            ? removeButtonForRow(index, onRemove, m)
            : null;

          if (renderRowProp != null) {
            return (
              <div key={index} class={renderRowWrapCls}>
                {renderRowProp(index, { removeButton })}
              </div>
            );
          }

          return (
            <div key={index} class={rowCls}>
              <div class={rowMainCls}>{children}</div>
              {removeButton}
            </div>
          );
        })}
        {onAdd != null && (
          <button
            type="button"
            class="text-sm text-blue-600 dark:text-blue-400 hover:underline focus:outline-hidden focus:ring-2 focus:ring-blue-500 rounded px-0"
            onClick={onAdd}
          >
            {addButtonText}
          </button>
        )}
      </div>
    );
  };
}
