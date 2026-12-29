/**
 * Password 密码输入（View）。
 * 对齐 Input：value 可为 getter、主体不在同步体内读 value()；显隐按钮与强度提示在包裹层内用独立 `insert` 槽读 `value()`，避免整段重插导致失焦。
 * prefix 与 Input 相同：在输入框左侧、与框体相连（同一外边框）。
 * light/dark 主题。
 */

import { type JSXRenderable, useContext } from "@dreamer/view";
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
  autofillVisualClass,
  passwordNativeAutoComplete,
} from "./input-autofill-classes.ts";
import {
  compositeShellFocusRingFromInput,
  controlBlueFocusRing,
  controlErrorBorder,
  controlErrorFocusRing,
} from "./input-focus-ring.ts";
import {
  createOptionalValueState,
  type MaybeSignal,
  readMaybeSignal,
} from "./maybe-signal.ts";
import { autoFocusAttr, bindAutoFocusRef } from "./auto-focus.ts";
import { localizedDefaults } from "../../locale.ts";

/**
 * Password 内置文案。
 */
export interface PasswordMessages {
  /** 显示密码按钮 `aria-label`（密码隐藏时） */
  show: string;
  /** 隐藏密码按钮 `aria-label`（密码可见时） */
  hide: string;
  /** 强度文案；参数为强度等级（已本地化） */
  strengthText: (level: string) => string;
  /** 强度等级：弱 */
  strengthWeak: string;
  /** 强度等级：中 */
  strengthMedium: string;
  /** 强度等级：强 */
  strengthStrong: string;
}

/** 默认中文文案 */
export const defaultPasswordMessages: PasswordMessages =
  /* @__PURE__ */ localizedDefaults({
    show: "显示密码",
    hide: "隐藏密码",
    strengthText: (level) => `强度：${level}`,
    strengthWeak: "弱",
    strengthMedium: "中",
    strengthStrong: "强",
  }, {
    show: "Show password",
    hide: "Hide password",
    strengthText: (level) => `Strength: ${level}`,
    strengthWeak: "Weak",
    strengthMedium: "Medium",
    strengthStrong: "Strong",
  }, {
    show: "顯示密碼",
    hide: "隱藏密碼",
    strengthText: (level) => `強度：${level}`,
    strengthWeak: "弱",
    strengthMedium: "中",
    strengthStrong: "強",
  });

export interface PasswordProps {
  /** 尺寸 */
  size?: SizeVariant;
  /** 是否禁用 */
  disabled?: boolean;
  /** 为 true 时隐藏聚焦激活态边框（输入框与显隐按钮）；默认 false 显示 */
  hideFocusRing?: boolean;
  /** 占位文案 */
  placeholder?: string;
  /**
   * 描边内嵌标签；也可用 FormItem 的 `labelPosition="outline"`。
   * 空且未聚焦时在框内，聚焦或有值后上到边框左上缺口。
   */
  label?: string;
  /** 为 true 且未设 `label` 时，用 `placeholder` 作为描边内嵌标签 */
  floatingLabel?: boolean;
  /** 输入值（受控可选）；见 {@link MaybeSignal} */
  value?: MaybeSignal<string>;
  /** 错误状态（红框 + aria-invalid）；可与 FormItem / createForm bind 联用 */
  error?: boolean;
  /** 是否显示明文（由父组件控制，用于显隐切换） */
  showPassword?: MaybeSignal<boolean>;
  /** 点击显隐按钮时回调，父组件切换 showPassword */
  onToggleShow?: () => void;
  /** 额外 class（作用于包裹容器） */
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
  /**
   * 挂载后自动聚焦。会写出原生 `autofocus`，并在插入 DOM 时调用 `focus()`，
   * 以便动态出现的输入框也能聚焦。
   */
  autoFocus?: boolean;
  /** 前缀：在输入框左侧、与框体相连（同一外边框） */
  prefix?: unknown;
  /**
   * 自动完成与暗色 autofill 长 class：`true` 时合并，并写 `current-password` 或（`newPassword` 时）`new-password`；`string` 时原样；`false`/不传则不加。
   */
  autoComplete?: boolean | string;
  /**
   * 与 `autoComplete={true}` 联用：注册/设新密码场景写原生 `autocomplete="new-password"`，否则为 `current-password`。
   */
  newPassword?: boolean;
  /** 是否显示强度提示（弱/中/强）；由子组件内读 value()，仅该槽位重跑 */
  showStrength?: boolean;
  /** 多语言/自定义文案；未传字段走 {@link defaultPasswordMessages} */
  messages?: Partial<PasswordMessages>;
}

const sizeClasses: Record<SizeVariant, string> = {
  xs: "px-2.5 py-1 pr-8 text-xs rounded-md",
  sm: "px-3 py-1.5 pr-9 text-sm rounded-md",
  md: "px-3 py-2 pr-10 text-sm rounded-lg",
  lg: "px-4 py-2.5 pr-11 text-base rounded-lg",
};

/** 组合框圆角（与 {@link Input} 一致） */
const sizeRoundedClasses: Record<SizeVariant, string> = {
  xs: "rounded-md",
  sm: "rounded-md",
  md: "rounded-lg",
  lg: "rounded-lg",
};

/** 组合框中间 input 的纵向与字号（与 {@link Input} 一致） */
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

/** 左缀：与中间输入区分隔线、略浅底，仍在同一外框内 */
const addonBaseCls =
  "shrink-0 flex items-center border-slate-300 bg-slate-100 shadow-inner dark:bg-slate-900/70 dark:shadow-[inset_0_2px_5px_rgb(0_0_0_/_0.55),inset_0_-1px_0_rgb(255_255_255_/_0.06)] text-slate-500 dark:border-slate-600 dark:text-slate-400";
const addonPrefixCls = twMerge(addonBaseCls, "border-r px-3");

/**
 * 输入区底纹（不含 ring、不含 autofill 长类），与 {@link Input} 的 `inputSurfaceBase` 一致。
 */
const inputSurfaceBase =
  "border bg-slate-100 shadow-inner dark:bg-slate-900/70 dark:shadow-[inset_0_2px_5px_rgb(0_0_0_/_0.55),inset_0_-1px_0_rgb(255_255_255_/_0.06)] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 border-slate-300 dark:border-slate-600 focus:outline-hidden disabled:opacity-50 disabled:cursor-not-allowed transition-colors";

/**
 * 根据密码字符串计算强度等级与展示用 Tailwind 文本色类。
 *
 * @param s 当前密码
 * @param messages 已合并默认值的文案，用于决定弱/中/强本地化文本
 */
function passwordStrengthMeta(
  s: string,
  messages: PasswordMessages,
): { level: string; cls: string } {
  let score = 0;
  if (s.length >= 6) score++;
  if (s.length >= 10) score++;
  if (/[0-9]/.test(s)) score++;
  if (/[a-zA-Z]/.test(s)) score++;
  if (/[^a-zA-Z0-9]/.test(s)) score++;
  if (score <= 2) {
    return {
      level: messages.strengthWeak,
      cls: "text-red-600 dark:text-red-400",
    };
  }
  if (score <= 4) {
    return {
      level: messages.strengthMedium,
      cls: "text-amber-600 dark:text-amber-400",
    };
  }
  return {
    level: messages.strengthStrong,
    cls: "text-green-600 dark:text-green-400",
  };
}

export function Password(props: PasswordProps): JSXRenderable {
  const {
    size: sizeProp,

    placeholder,
    value,
    showPassword = false,
    onToggleShow,
    showStrength = false,
    hideFocusRing = false,
    label,
    floatingLabel = false,
    error = false,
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
    autoFocus = false,
    autoComplete,
    newPassword = false,
    messages,
    prefix,
  } = props;
  const disabled = resolveFormControlDisabled(props.disabled);
  const selected = createOptionalValueState(value, "");
  const m = { ...defaultPasswordMessages, ...messages };
  const size = resolveFormControlSize(sizeProp);

  /** 在 {@link import("./FormItem.tsx").FormItem} 下且未显式 `id` 时，与 `label[for]` 自动对齐 */
  const fromFormItem = useContext(FormItemControlIdContext);
  const resolvedId = id ?? fromFormItem;

  const sizeCls = sizeClasses[size];
  const nativeAutoComplete = passwordNativeAutoComplete(
    autoComplete,
    newPassword,
  );
  // 禁止在组件体内读 value()：会订阅 signal，导致根 effect 重跑、整树重建、input 被替换失焦。
  // value 透传给 <input value={value} />，由 View applyProps 对 getter 做 createEffect 仅更新 .value。

  /**
   * 受控 `value` 为 Signal 时由组件写回，再调用外部 `onInput`。
   *
   * @param e - 原生 input 事件
   */
  const handleInput = (e: Event) => {
    selected.commit((e.target as HTMLInputElement).value);
    onInput?.(e);
  };

  /**
   * 受控 `value` 为 Signal 时由组件写回，再调用外部 `onChange`。
   *
   * @param e - 原生 change 事件
   */
  const handleChange = (e: Event) => {
    selected.commit((e.target as HTMLInputElement).value);
    onChange?.(e);
  };

  const hasPrefix = prefix != null && prefix !== false;

  const outlined = resolveOutlinedLabel({
    label,
    floatingLabel,
    placeholder,
    useInnerLabel: !hasPrefix,
  });

  const inputProps = {
    type: () => readMaybeSignal(showPassword) ? "text" : "password",
    ref: bindAutoFocusRef(undefined, autoFocus),
    id: resolvedId,
    ...autoFocusAttr(autoFocus),
    name,
    autoComplete: nativeAutoComplete,
    value: selected.bind,
    placeholder: outlined?.nativePlaceholder ?? placeholder,
    disabled,
    "aria-invalid": error,
    ...(outlined ? { "aria-label": outlined.text } : {}),
    class: twMerge(
      hasPrefix
        ? [
          "min-w-0 w-full flex-1 border-0 bg-transparent shadow-none outline-hidden focus:ring-0",
          "text-inherit placeholder:text-slate-400 dark:placeholder:text-slate-500",
          "disabled:cursor-not-allowed",
          autofillVisualClass(autoComplete),
          sizePadYClasses[size],
          "px-3",
        ]
        : [
          inputSurfaceBase,
          autofillVisualClass(autoComplete),
          controlBlueFocusRing(!hideFocusRing && !outlined && !error),
          error && !outlined && controlErrorBorder,
          error && !hideFocusRing && !outlined && controlErrorFocusRing(true),
          sizeCls,
          outlined && outlinedControlClass,
          !onToggleShow && !showStrength && !outlined ? className : undefined,
        ],
      onToggleShow || showStrength ? "pr-10" : undefined,
    ),
    onInput: handleInput,
    onChange: handleChange,
    onBlur,
    onFocus,
    onKeyDown,
    onKeyUp,
    onClick,
    onPaste,
  };

  const wrapField = (inner: JSXRenderable, hideInnerLabel = false) =>
    outlined
      ? (
        <OutlinedField
          label={outlined.text}
          requiredMark={outlined.requiredMark}
          size={size}
          disabled={disabled}
          hideFocusRing={hideFocusRing}
          hideInnerLabel={hideInnerLabel}
          error={error}
          class={!onToggleShow && !showStrength ? className : undefined}
        >
          {inner}
        </OutlinedField>
      )
      : inner;

  const toggleButton = onToggleShow
    ? (
      <button
        type="button"
        class={twMerge(
          "absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 focus:outline-hidden",
          controlBlueFocusRing(!hideFocusRing),
        )}
        onClick={onToggleShow}
        aria-label={() => readMaybeSignal(showPassword) ? m.hide : m.show}
        tabIndex={-1}
      >
        {() =>
          readMaybeSignal(showPassword)
            ? (
              <svg
                class="size-4"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  stroke-width="2"
                  d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l3.59 3.59m0 0A9.953 9.953 0 0112 5c4.478 0 8.268 2.943 9.543 7a10.025 10.025 0 01-4.132 5.411m0 0L21 21"
                />
              </svg>
            )
            : (
              <svg
                class="size-4"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  stroke-width="2"
                  d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"
                />
                <path
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  stroke-width="2"
                  d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"
                />
              </svg>
            )}
      </button>
    )
    : null;

  if (hasPrefix) {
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
      disabled && !outlined && "opacity-50",
      outlined && outlinedControlClass,
      !onToggleShow && !showStrength && !outlined ? className : undefined,
    );
    const shell = (
      <div class={shellCls}>
        <div class={twMerge(addonPrefixCls, sizeTextClasses[size])}>
          {prefix}
        </div>
        <div class="relative min-w-0 flex-1">
          <input {...inputProps} class={twMerge("w-full", inputProps.class)} />
          {toggleButton}
        </div>
      </div>
    );
    if (!onToggleShow && !showStrength) return wrapField(shell);
    return (
      <div class={className}>
        {wrapField(shell)}
        {showStrength
          ? () => {
            const s = selected.read();
            if (s.length === 0) return null;
            const { level, cls } = passwordStrengthMeta(s, m);
            return (
              <span
                class={twMerge("block mt-1 text-xs", cls)}
                aria-live="polite"
              >
                {m.strengthText(level)}
              </span>
            );
          }
          : null}
      </div>
    );
  }

  if (!onToggleShow && !showStrength) {
    /**
     * 与 {@link Input} 无 addon 分支一致：勿 `() => <input />`，避免与受控 value 的
     * createRenderEffect 叠用导致键入重建 DOM、立刻失焦。
     */
    return wrapField(<input {...inputProps} />);
  }

  /**
   * 外壳稳定；显隐按钮不依赖 value。强度文案用函数子局部读 value()，不替换 input。
   * （`showPassword` 为父级传入的布尔 prop；切换时本函数整体重跑属预期。）
   */
  return (
    <div class={className}>
      {wrapField(
        <div class="relative">
          <input {...inputProps} class={twMerge("w-full", inputProps.class)} />
          {toggleButton}
        </div>,
      )}
      {
        /**
         * 强度提示必须作为 **包裹 div 的函数子** 插入（与 Sidebar 侧栏内层槽位同理）：
         * 独立子组件若 `return () =>` 再套一层 jsx 函数组件，会形成双层 thunk，在部分嵌套 insert 路径下子树未稳定挂载或订阅不到 `value()`。
         * 此处单函数子内读 `value()`，仅该 `insert` effect 随 Signal 重跑，不替换 input 节点。
         */
        showStrength
          ? () => {
            const s = selected.read();
            if (s.length === 0) return null;
            const { level, cls } = passwordStrengthMeta(s, m);
            return (
              <span
                class={twMerge("block mt-1 text-xs", cls)}
                aria-live="polite"
              >
                {m.strengthText(level)}
              </span>
            );
          }
          : null
      }
    </div>
  );
}
