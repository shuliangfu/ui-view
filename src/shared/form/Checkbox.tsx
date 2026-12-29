/**
 * Checkbox 多选勾选（View）。
 * 支持 disabled、checked，light/dark 主题。
 * `checked` 为 `createSignal` 返回值时，变更会先写入 Signal，可不写 `onChange` 仅做同步。
 */

import { type JSXRenderable } from "@dreamer/view";
import { twMerge } from "tailwind-merge";
import {
  resolveFormControlDisabled,
  resolveFormControlSize,
} from "./form-control-context.ts";
import { controlBlueFocusRing } from "./input-focus-ring.ts";
import { createOptionalValueState, type MaybeSignal } from "./maybe-signal.ts";
import type { SizeVariant } from "../types.ts";
import { localizedDefaults } from "../../locale.ts";

export interface CheckboxMessages {
  /**
   * 预留扩展键（可见文案走 children）。
   * 保留空默认对象以便与其它表单控件同形传 `messages`。
   */
  _reserved?: string;
}

export const defaultCheckboxMessages: CheckboxMessages =
  /* @__PURE__ */ localizedDefaults(
    {},
    {},
    {},
  );

export interface CheckboxProps {
  /** 尺寸，与 {@link import("./Input.tsx").Input} 相同：xs、sm、md、lg */
  size?: SizeVariant;
  /** 是否选中；见 {@link MaybeSignal} */
  checked?: MaybeSignal<boolean>;
  /** 是否禁用 */
  disabled?: boolean;
  /** 额外 class（作用于包裹的 label） */
  class?: string;
  /**
   * 变更回调。`checked` 为 Signal 时组件会先自动写入，无需仅为同步状态再传；仍可传以做其它副作用。
   */
  onChange?: (e: Event) => void;
  /** 失焦回调 */
  onBlur?: (e: Event) => void;
  /** 聚焦回调 */
  onFocus?: (e: Event) => void;
  /** 键盘按下 */
  onKeyDown?: (e: Event) => void;
  /** 键盘抬起 */
  onKeyUp?: (e: Event) => void;
  /** 点击控件 */
  onClick?: (e: Event) => void;
  /** 粘贴 */
  onPaste?: (e: Event) => void;
  /** 原生 name */
  name?: string;
  /** 原生 value */
  value?: string;
  /** 原生 id */
  id?: string;
  /** 错误状态（红框/红字） */
  error?: boolean;
  /** 文案或子节点 */
  children?: unknown;
  /** 为 true 时隐藏聚焦激活态边框；默认 false 显示 ring */
  hideFocusRing?: boolean;
  /** 多语言／自定义文案；未传字段走 {@link defaultCheckboxMessages}；标签请用 children */
  messages?: Partial<CheckboxMessages>;
  /**
   * 半选态（只写 DOM 的 `indeterminate` 属性，不是 HTML 属性）。
   * 与 `checked` 独立：半选时仍可保留 checked 以表示“部分选中”。
   */
  indeterminate?: boolean;
}

/** 勾选框本体底纹（不含 ring）。
 * `appearance-none` 让禁用态的灰色底真正画到原生 input 上；
 * 禁用只比启用加深一档灰，浅色用 slate-300，深色用 slate-600，不用全黑，也不画斜线。
 */
export const checkboxInputSurface =
  "appearance-none rounded border border-slate-300 dark:border-slate-500 text-blue-600 focus:outline-hidden bg-white bg-no-repeat bg-center bg-[length:70%_70%] shadow-inner dark:shadow-[inset_0_2px_5px_rgb(0_0_0_/_0.55),inset_0_-1px_0_rgb(255_255_255_/_0.06)] dark:bg-slate-800 cursor-pointer checked:bg-blue-600 checked:border-blue-600 dark:checked:bg-blue-500 dark:checked:border-blue-500 checked:bg-[url('data:image/svg+xml,%3Csvg%20xmlns=%27http://www.w3.org/2000/svg%27%20viewBox=%270%200%2016%2016%27%20fill=%27none%27%3E%3Cpath%20stroke=%27%23fff%27%20stroke-width=%272.2%27%20stroke-linecap=%27round%27%20stroke-linejoin=%27round%27%20d=%27M3.5%208.5%206.5%2011.5%2012.5%204.5%27/%3E%3C/svg%3E')] disabled:cursor-not-allowed disabled:shadow-none disabled:opacity-100 disabled:bg-slate-300 disabled:border-slate-300 dark:disabled:bg-slate-600 dark:disabled:border-slate-500 dark:disabled:checked:bg-slate-600";
const labelCls =
  "inline-flex items-center cursor-pointer text-slate-700 dark:text-slate-300";

const checkboxSizeClasses: Record<SizeVariant, string> = {
  xs: "h-3 w-3",
  sm: "h-3.5 w-3.5",
  md: "h-4 w-4",
  lg: "h-5 w-5",
};
const checkboxLabelSize: Record<SizeVariant, string> = {
  xs: "gap-1.5 text-xs",
  sm: "gap-2 text-sm",
  md: "gap-2 text-sm",
  lg: "gap-2 text-base",
};

const errorCls = "[&_input]:border-red-500 text-red-600 dark:text-red-400";

export function Checkbox(props: CheckboxProps): JSXRenderable {
  const _m: CheckboxMessages = {
    ...defaultCheckboxMessages,
    ...(props.messages ?? {}),
  };
  void _m;
  const {
    size: sizeProp,
    checked: checkedMaybe,

    error = false,
    hideFocusRing = false,
    class: className,
    onChange: onChangeProp,
    onBlur,
    onFocus,
    onKeyDown,
    onKeyUp,
    onClick,
    onPaste,
    name,
    value,
    id,
    children,
    indeterminate = false,
  } = props;
  const disabled = resolveFormControlDisabled(props.disabled);
  const size = resolveFormControlSize(sizeProp);
  const selected = createOptionalValueState(checkedMaybe, false);

  /**
   * 用户切换时写回受控 Signal / 非受控内部状态，再调用外部 `onChange`。
   *
   * @param e - 原生 change 事件
   */
  const handleChange = (e: Event) => {
    const el = e.target as HTMLInputElement;
    selected.commit(el.checked);
    onChangeProp?.(e);
  };

  const checkedForInput = selected.bind;

  return (
    <label
      class={twMerge(
        labelCls,
        checkboxLabelSize[size],
        error && errorCls,
        className,
      )}
    >
      <input
        type="checkbox"
        ref={(el: HTMLInputElement | null) => {
          if (el) el.indeterminate = indeterminate;
        }}
        id={id}
        name={name}
        value={value}
        checked={checkedForInput}
        disabled={disabled}
        aria-invalid={error}
        class={twMerge(
          checkboxInputSurface,
          checkboxSizeClasses[size],
          controlBlueFocusRing(!hideFocusRing),
        )}
        onChange={handleChange}
        onBlur={onBlur}
        onFocus={onFocus}
        onKeyDown={onKeyDown}
        onKeyUp={onKeyUp}
        onClick={onClick}
        onPaste={onPaste}
      />
      {children}
    </label>
  );
}
