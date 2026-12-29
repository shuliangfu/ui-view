/**
 * Input 单行输入（View）。
 * 支持 size、disabled、placeholder、allowClear（右侧清除），light/dark 主题。
 * prefix / suffix 渲染在输入框 DOM 外侧，与中间 input 同一外壳 flex 连成一体（统一边框与圆角）。
 */

import {
  type JSXRenderable,
  useContext,
  type ViewRefObject,
} from "@dreamer/view";
import { twMerge } from "tailwind-merge";
import {
  resolveFormControlDisabled,
  resolveFormControlSize,
} from "./form-control-context.ts";
import { FormItemControlIdContext } from "./form-item-control-id.ts";
import {
  outlinedControlClass,
  OutlinedField,
  resolveOutlinedLabel,
} from "./outlined-field.tsx";
import type { SizeVariant } from "../types.ts";
import {
  compositeShellFocusRingFromInput,
  controlBlueFocusRing,
  controlErrorBorder,
  controlErrorFocusRing,
} from "./input-focus-ring.ts";
import {
  autofillVisualClass,
  inputNativeAutoComplete,
} from "./input-autofill-classes.ts";
import {
  createOptionalValueState,
  type MaybeSignal,
  readMaybeSignal,
} from "./maybe-signal.ts";
import { autoFocusAttr, bindAutoFocusRef } from "./auto-focus.ts";
import { localizedDefaults } from "../../locale.ts";

/**
 * Input 内置文案。
 */
export interface InputMessages {
  /** 清除按钮 `aria-label`（`allowClear` 时显示） */
  clear: string;
}

/** 默认中文文案 */
export const defaultInputMessages: InputMessages =
  /* @__PURE__ */ localizedDefaults(
    {
      clear: "清除",
    },
    { clear: "Clear" },
    {
      clear: "清除",
    },
  );

export interface InputProps {
  /** 尺寸 */
  size?: SizeVariant;
  /** 是否禁用 */
  disabled?: boolean;
  /** 为 true 时隐藏聚焦激活态边框；默认 false 显示 ring */
  hideFocusRing?: boolean;
  /** 占位文案 */
  placeholder?: string;
  /**
   * 描边内嵌标签：文字坐在边框左上缺口中（真缺口，不靠底色遮挡）。
   * 空且未聚焦时显示在框内；聚焦或有值后上浮到边框。
   * 也可由 FormItem 的 `labelPosition="outline"` 下传，不必两边都写。
   */
  label?: string;
  /**
   * 为 true 且未设 `label` 时，用 `placeholder` 作为描边内嵌标签（输入后提示上到边框）。
   * 已设 `label` 时本项无效。
   */
  floatingLabel?: boolean;
  /** 输入值（受控可选）；见 {@link MaybeSignal}，`value={sig}` 与 `value={() => sig()}` 均可 */
  value?: MaybeSignal<string>;
  /** 原生 type，如 text、password、email */
  type?: string;
  /** 是否只读 */
  readOnly?: boolean;
  /** 是否必填（设置 aria-required） */
  required?: boolean;
  /** 错误状态（红框 + aria-invalid） */
  error?: boolean;
  /** 前缀：在输入框左侧、与框体相连（同一外边框） */
  prefix?: unknown;
  /** 后缀：在输入框右侧、与框体相连 */
  suffix?: unknown;
  /** 是否显示右侧清除按钮（有内容且非 disabled/readOnly 时显示） */
  allowClear?: boolean;
  /** 额外 class（作用于最外层：无 addon 时为 input 本身，有 addon 时为组合外壳） */
  class?: string;
  /** 输入回调 */
  onInput?: (e: Event) => void;
  /** 变更回调 */
  onChange?: (e: Event) => void;
  /** 失焦回调 */
  onBlur?: (e: Event) => void;
  /** 聚焦回调 */
  onFocus?: (e: Event) => void;
  /** 键盘按下 */
  onKeyDown?: (e: Event) => void;
  /** 键盘抬起 */
  onKeyUp?: (e: Event) => void;
  /** 点击输入区域 */
  onClick?: (e: Event) => void;
  /** 粘贴 */
  onPaste?: (e: Event) => void;
  /** 原生 name */
  name?: string;
  /** 原生 id */
  id?: string;
  /** 原生 accept（常用于 `type="file"`） */
  accept?: string;
  /** 原生 multiple（常用于 `type="file"`） */
  multiple?: boolean;
  /** 内部 input ref，便于旧表单在迁移到 Input 后继续读取 DOM 值 */
  inputRef?: ViewRefObject<HTMLInputElement>;
  /**
   * 挂载后自动聚焦。会写出原生 `autofocus`，并在插入 DOM 时调用 `focus()`，
   * 以便登录后才出现的输入框也能聚焦。
   */
  autoFocus?: boolean;
  /**
   * 自动完成与暗色 `:-webkit-autofill` 长 class：`true` 时合并长 class，并按 `type` 写原生 `autocomplete`（如 `email`→`email`）；`string` 时原样写出并（在非 `off`/`nope` 时）合并长 class；`false`/不传则二者皆无。
   */
  autoComplete?: boolean | string;
  /** 多语言/自定义文案；未传字段走 {@link defaultInputMessages} */
  messages?: Partial<InputMessages>;
}

const sizeClasses: Record<SizeVariant, string> = {
  xs: "px-2.5 py-1 text-xs rounded-md",
  sm: "px-3 py-1.5 text-sm rounded-md",
  md: "px-3 py-2 text-sm rounded-lg",
  lg: "px-4 py-2.5 text-base rounded-lg",
};

/** 组合框圆角（与 {@link sizeClasses} 一致） */
const sizeRoundedClasses: Record<SizeVariant, string> = {
  xs: "rounded-md",
  sm: "rounded-md",
  md: "rounded-lg",
  lg: "rounded-lg",
};

/** 组合框中间 input 的纵向与字号（与 {@link sizeClasses} 一致） */
const sizePadYClasses: Record<SizeVariant, string> = {
  xs: "py-1 text-xs",
  sm: "py-1.5 text-sm",
  md: "py-2 text-sm",
  lg: "py-2.5 text-base",
};

const sizeTextClasses: Record<SizeVariant, string> = {
  xs: "text-xs",
  sm: "text-sm",
  md: "text-sm",
  lg: "text-base",
};

/** 底纹：不含 `:-webkit-autofill` 长类；autofill 见 {@link autofillVisualClass}（仅当设了 `autoComplete` 时合并） */
/** 深色底用 slate-900，相对 Modal（slate-800）形成凹槽对比，避免控件与弹层同色发灰 */
const inputSurfaceBase =
  "border bg-slate-100 shadow-inner dark:bg-slate-900/70 dark:shadow-[inset_0_2px_5px_rgb(0_0_0_/_0.55),inset_0_-1px_0_rgb(255_255_255_/_0.06)] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 border-slate-300 dark:border-slate-600 focus:outline-hidden disabled:opacity-50 disabled:cursor-not-allowed transition-colors";
const readOnlyCls =
  "bg-slate-50 shadow-inner dark:shadow-[inset_0_2px_5px_rgb(0_0_0_/_0.55),inset_0_-1px_0_rgb(255_255_255_/_0.06)] dark:bg-slate-900/80 cursor-default";

/** 左右缀：与中间输入区分隔线、略浅底，仍在同一外框内 */
const addonBaseCls =
  "shrink-0 flex items-center border-slate-300 bg-slate-100 shadow-inner dark:bg-slate-900/70 dark:shadow-[inset_0_2px_5px_rgb(0_0_0_/_0.55),inset_0_-1px_0_rgb(255_255_255_/_0.06)] text-slate-500 dark:border-slate-600 dark:text-slate-400";
const addonPrefixCls = twMerge(addonBaseCls, "border-r px-3");
const addonSuffixCls = twMerge(addonBaseCls, "border-l px-3");

/** 清除按钮用的 X 图标（内联 SVG，避免 form 依赖 icons） */
const ClearIcon = () => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
    class="h-4 w-4"
    aria-hidden
  >
    <path d="M18 6L6 18M6 6l12 12" />
  </svg>
);

/**
 * 仅尾部插槽读 `value`：清除钮 / suffix 显隐随 Signal 更新，
 * **不得**包住中间 `<input>`，否则每次键入会整段重建并失焦（与 {@link Search} / {@link InputNumber} 同策略）。
 */
function InputClearOrSuffix(props: {
  size: SizeVariant;
  value: MaybeSignal<string> | undefined;
  allowClear: boolean;
  disabled: boolean;
  readOnly: boolean;
  suffix?: unknown;
  onClear: () => void;
  clearLabel: string;
}): JSXRenderable {
  return () => {
    const val = readMaybeSignal(props.value) ?? "";
    const showClear = Boolean(
      props.allowClear && val && !props.disabled && !props.readOnly,
    );
    if (showClear) {
      return (
        <button
          type="button"
          class={twMerge(
            "inline-flex shrink-0 items-center border-l border-slate-300 px-2 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600 dark:border-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-300",
            sizePadYClasses[props.size],
          )}
          onClick={props.onClear}
          aria-label={props.clearLabel}
        >
          <ClearIcon />
        </button>
      );
    }
    if (props.suffix != null && props.suffix !== false) {
      return (
        <div
          class={twMerge(
            addonSuffixCls,
            "pointer-events-none",
            sizeTextClasses[props.size],
          )}
        >
          {props.suffix}
        </div>
      );
    }
    return null;
  };
}

/**
 * 组合输入：prefix | input | suffix/clear，共用一层 border + 圆角。
 * 外壳与 `<input>` 为稳定 VNode；清除/后缀见 {@link InputClearOrSuffix}。
 */
function InputGroupShell(props: {
  size: SizeVariant;
  shellCls: string;
  prefix?: unknown;
  suffix?: unknown;
  allowClear: boolean;
  type: string;
  id: string | undefined;
  name: string | undefined;
  inputRef:
    | ViewRefObject<HTMLInputElement>
    | ((el: HTMLInputElement | null) => void)
    | undefined;
  autoFocus?: boolean;
  placeholder: string | undefined;
  disabled: boolean;
  readOnly: boolean;
  required: boolean;
  error: boolean;
  value: MaybeSignal<string> | undefined;
  /** 写入 DOM 的 `autocomplete` 字符串，已由 {@link inputNativeAutoComplete} 解析 */
  nativeAutoComplete: string | undefined;
  /** 原始 `autoComplete`（含 `true`），供 {@link autofillVisualClass} */
  autoCompleteHint: boolean | string | undefined;
  onInput: InputProps["onInput"];
  onChange: InputProps["onChange"];
  onBlur: InputProps["onBlur"];
  onFocus: InputProps["onFocus"];
  onKeyDown: InputProps["onKeyDown"];
  onKeyUp: InputProps["onKeyUp"];
  onClick: InputProps["onClick"];
  onPaste: InputProps["onPaste"];
  onClear: () => void;
  /** 清除按钮 `aria-label` */
  clearLabel: string;
  /** 原生 accept */
  accept?: string;
  /** 原生 multiple */
  multiple?: boolean;
}) {
  const {
    size,
    shellCls,
    prefix,
    suffix,
    allowClear,
    type,
    id,
    name,
    inputRef,
    autoFocus,
    placeholder,
    disabled,
    readOnly,
    required,
    error,
    value,
    nativeAutoComplete,
    autoCompleteHint,
    onInput,
    onChange,
    onBlur,
    onFocus,
    onKeyDown,
    onKeyUp,
    onClick,
    onPaste,
    onClear,
    clearLabel,
    accept,
    multiple,
  } = props;

  const innerInputCls = twMerge(
    "min-w-0 flex-1 border-0 bg-transparent shadow-none outline-hidden focus:ring-0",
    "text-inherit placeholder:text-slate-400 dark:placeholder:text-slate-500",
    "disabled:cursor-not-allowed",
    autofillVisualClass(autoCompleteHint),
    sizePadYClasses[size],
    "px-3",
  );

  const trailing = allowClear || (suffix != null && suffix !== false)
    ? (
      <InputClearOrSuffix
        size={size}
        value={value}
        allowClear={allowClear}
        disabled={disabled}
        readOnly={readOnly}
        suffix={suffix}
        onClear={onClear}
        clearLabel={clearLabel}
      />
    )
    : null;

  return (
    <div class={shellCls}>
      {prefix != null && prefix !== false && (
        <div class={twMerge(addonPrefixCls, sizeTextClasses[size])}>
          {prefix}
        </div>
      )}
      <input
        type={type}
        ref={inputRef}
        id={id}
        name={name}
        autoComplete={nativeAutoComplete}
        placeholder={placeholder}
        {...(disabled ? { disabled: true } : {})}
        {...(readOnly ? { readOnly: true } : {})}
        {...autoFocusAttr(autoFocus)}
        aria-required={required}
        aria-invalid={error}
        {...(type !== "file" ? { value } : {})}
        {...(accept ? { accept } : {})}
        {...(multiple ? { multiple: true } : {})}
        class={innerInputCls}
        onInput={onInput}
        onChange={onChange}
        onBlur={onBlur}
        onFocus={onFocus}
        onKeyDown={onKeyDown}
        onKeyUp={onKeyUp}
        onClick={onClick}
        onPaste={onPaste}
      />
      {trailing}
    </div>
  );
}

export function Input(props: InputProps): JSXRenderable {
  const {
    size: sizeProp,

    placeholder,
    value,
    type = "text",
    readOnly = false,
    required = false,
    error = false,
    prefix,
    suffix,
    allowClear = false,
    hideFocusRing = false,
    label,
    floatingLabel = false,
    class: className,
    onInput,
    onChange,
    onBlur,
    onFocus,
    onKeyDown,
    onKeyUp,
    onClick,
    onPaste,
    name,
    id,
    inputRef,
    autoFocus = false,
    autoComplete,
    messages,
    accept,
    multiple,
  } = props;
  const disabled = resolveFormControlDisabled(props.disabled);
  const selected = createOptionalValueState(value, "");
  const m = { ...defaultInputMessages, ...messages };
  const size = resolveFormControlSize(sizeProp);

  /** 在 {@link import("./FormItem.tsx").FormItem} 下且未显式 `id` 时，与 `label[for]` 自动对齐 */
  const fromFormItem = useContext(FormItemControlIdContext);
  const resolvedId = id ?? fromFormItem;

  const sizeCls = sizeClasses[size];
  const nativeAutoComplete = inputNativeAutoComplete(autoComplete, type);
  const resolvedRef = bindAutoFocusRef(inputRef, autoFocus);

  /**
   * 受控 `value` 为 Signal 时由组件写回，再调用外部 `onInput`。
   *
   * @param e - 原生 input 事件
   */
  const handleInput = (e: Event) => {
    if (type !== "file") {
      selected.commit((e.target as HTMLInputElement).value);
    }
    onInput?.(e);
  };

  /**
   * 受控 `value` 为 Signal 时由组件写回，再调用外部 `onChange`。
   *
   * @param e - 原生 change 事件
   */
  const handleChange = (e: Event) => {
    if (type !== "file") {
      selected.commit((e.target as HTMLInputElement).value);
    }
    onChange?.(e);
  };

  const handleClear = () => {
    if (type === "file") return;
    selected.commit("");
    const doc = globalThis.document;
    if (!doc?.createElement) return;
    const el = doc.createElement("input");
    el.value = "";
    handleInput({ target: el } as unknown as Event);
  };

  const hasAddon = prefix != null && prefix !== false ||
    suffix != null && suffix !== false ||
    allowClear;

  const outlined = type !== "file"
    ? resolveOutlinedLabel({
      label,
      floatingLabel,
      placeholder,
      required,
      useInnerLabel: !hasAddon,
    })
    : undefined;

  const inputSpreadProps = {
    type,
    ref: resolvedRef,
    id: resolvedId,
    name,
    autoComplete: nativeAutoComplete,
    placeholder: outlined?.nativePlaceholder ?? placeholder,
    // 布尔属性仅为 true 时输出：SSR 会把 false 序列化成 disabled="false" / readonly="false"，
    // 而 HTML 里只要写了该属性就为真（水合前输入框会被锁成只读 / 禁用）
    ...(disabled ? { disabled: true } : {}),
    ...(readOnly ? { readOnly: true } : {}),
    ...autoFocusAttr(autoFocus),
    "aria-required": required,
    "aria-invalid": error,
    ...(outlined ? { "aria-label": outlined.text } : {}),
    class: twMerge(
      inputSurfaceBase,
      autofillVisualClass(autoComplete),
      controlBlueFocusRing(!hideFocusRing && !outlined),
      sizeCls,
      !hasAddon ? "w-full min-w-0" : undefined,
      error && !outlined && controlErrorBorder,
      error && !hideFocusRing && !outlined && controlErrorFocusRing(true),
      readOnly && !outlined && readOnlyCls,
      outlined && outlinedControlClass,
      !hasAddon && !outlined ? className : undefined,
    ),
    onInput: handleInput,
    onChange: handleChange,
    onBlur,
    onFocus,
    onKeyDown,
    onKeyUp,
    onClick,
    onPaste,
    ...(accept ? { accept } : {}),
    ...(multiple ? { multiple: true as boolean } : {}),
  };

  const inputNode = type === "file"
    ? <input {...inputSpreadProps} />
    : <input {...inputSpreadProps} value={selected.bind} />;

  if (!hasAddon) {
    /**
     * 勿再包一层 `() => <input />`：`@dreamer/view` 的 `insert` 会把「函数子」挂进 effect，
     * 与受控 `value` 的细粒度 `createRenderEffect` 叠在一起时，部分场景会在每次键入后整段重建 input DOM，表现为立刻失焦。
     * Preact 版 `@dreamer/ui-preact` 的 `Input` 此处已直接返回 VNode，本包与之对齐。
     * 描边外壳是稳定 fieldset，不包 `() =>`。
     */
    if (outlined) {
      return (
        <OutlinedField
          label={outlined.text}
          requiredMark={outlined.requiredMark}
          size={size}
          error={error}
          disabled={disabled}
          readOnly={readOnly}
          hideFocusRing={hideFocusRing}
          class={className}
        >
          {inputNode}
        </OutlinedField>
      );
    }
    return inputNode;
  }

  const shellCls = twMerge(
    "relative flex w-full min-w-0 items-stretch overflow-hidden",
    inputSurfaceBase,
    sizeRoundedClasses[size],
    sizeTextClasses[size],
    !outlined && !hideFocusRing &&
      (error
        ? "has-[input:focus]:ring-2 has-[input:focus]:ring-red-500 dark:has-[input:focus]:ring-red-500 has-[input:focus]:border-transparent dark:has-[input:focus]:border-transparent"
        : compositeShellFocusRingFromInput(true)),
    error && !outlined && controlErrorBorder,
    readOnly && !outlined && readOnlyCls,
    disabled && !outlined && "opacity-50",
    outlined && outlinedControlClass,
    !outlined ? className : undefined,
  );

  /**
   * 与无 addon / {@link InputNumber} 一致：直接返回稳定外壳，**勿** `return () => { value(); ... }`。
   * 清除钮显隐由 {@link InputClearOrSuffix} 局部订阅，键入时不替换中间 input DOM。
   */
  const shell = (
    <InputGroupShell
      size={size}
      shellCls={shellCls}
      prefix={prefix}
      suffix={suffix}
      allowClear={allowClear}
      type={type}
      inputRef={resolvedRef}
      autoFocus={autoFocus}
      id={resolvedId}
      name={name}
      nativeAutoComplete={nativeAutoComplete}
      autoCompleteHint={autoComplete}
      placeholder={outlined?.nativePlaceholder ?? placeholder}
      disabled={disabled}
      readOnly={readOnly}
      required={required}
      error={error}
      value={selected.bind}
      onInput={handleInput}
      onChange={handleChange}
      onBlur={onBlur}
      onFocus={onFocus}
      onKeyDown={onKeyDown}
      onKeyUp={onKeyUp}
      onClick={onClick}
      onPaste={onPaste}
      onClear={handleClear}
      clearLabel={m.clear}
      accept={accept}
      multiple={multiple}
    />
  );
  if (outlined) {
    return (
      <OutlinedField
        label={outlined.text}
        requiredMark={outlined.requiredMark}
        size={size}
        error={error}
        disabled={disabled}
        readOnly={readOnly}
        hideFocusRing={hideFocusRing}
        hideInnerLabel
        class={className}
      >
        {shell}
      </OutlinedField>
    );
  }
  return shell;
}
