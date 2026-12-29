/**
 * Search 搜索框（View）。
 * 基于 Input type="search"，支持占位、有内容时显示清除按钮、onSearch 时右侧搜索按钮；隐藏浏览器原生 hover 清除图标。
 * 与 {@link Input} 对齐：onBlur / onFocus / onKeyDown / onKeyUp / onClick / onPaste 透传至内部 input；Enter 仍触发 onSearch（可在 onKeyDown 里 preventDefault 取消）。
 */

import { twMerge } from "tailwind-merge";
import { type JSXRenderable, useContext } from "@dreamer/view";
/** 按需：单文件图标，避免经 icons/mod 拉入全表 */
import { IconSearch } from "../basic/icons/Search.tsx";
import type { SizeVariant } from "../types.ts";
import {
  resolveFormControlDisabled,
  resolveFormControlSize,
} from "./form-control-context.ts";
import { FormItemControlIdContext } from "./form-item-control-id.ts";
import {
  controlBlueFocusRing,
  controlErrorBorder,
  controlErrorFocusRing,
} from "./input-focus-ring.ts";
import { createOptionalValueState, type MaybeSignal } from "./maybe-signal.ts";
import { autoFocusAttr, bindAutoFocusRef } from "./auto-focus.ts";
import { bindNativeFocusEvents } from "./native-focus-events.ts";
import { localizedDefaults } from "../../locale.ts";

/**
 * Search 内置文案。
 */
export interface SearchMessages {
  /** 占位文案默认值；与 {@link SearchProps.placeholder} 同义，后者优先 */
  placeholder: string;
  /** 清除按钮 `aria-label` */
  clear: string;
  /** 搜索按钮 `aria-label`（onSearch 存在时可见） */
  search: string;
}

/** 默认中文文案 */
export const defaultSearchMessages: SearchMessages =
  /* @__PURE__ */ localizedDefaults(
    {
      placeholder: "搜索…",
      clear: "清除",
      search: "搜索",
    },
    { placeholder: "Search…", clear: "Clear", search: "Search" },
    {
      placeholder: "搜尋…",
      clear: "清除",
      search: "搜尋",
    },
  );

export interface SearchProps {
  /** 尺寸 */
  size?: SizeVariant;
  /** 是否禁用 */
  disabled?: boolean;
  /** 为 true 时隐藏聚焦激活态边框（输入框与侧栏按钮）；默认 false 显示 */
  hideFocusRing?: boolean;
  /** 占位文案 */
  placeholder?: string;
  /** 输入值（受控可选）；见 {@link MaybeSignal} */
  value?: MaybeSignal<string>;
  /** 错误状态（红框 + aria-invalid）；可与 FormItem / createForm bind 联用 */
  error?: boolean;
  /** 额外 class（作用于包裹容器） */
  class?: string;
  /** 输入回调 */
  onInput?: (e: Event) => void;
  /** 变更回调 */
  onChange?: (e: Event) => void;
  /** 失焦回调；可在此发搜索请求，避免仅在 onInput 里调接口导致请求过频 */
  onBlur?: (e: Event) => void;
  /** 聚焦回调 */
  onFocus?: (e: Event) => void;
  /** 键盘按下（在内置「回车触发 onSearch」逻辑之前调用） */
  onKeyDown?: (e: Event) => void;
  /** 键盘抬起 */
  onKeyUp?: (e: Event) => void;
  /** 点击输入区域 */
  onClick?: (e: Event) => void;
  /** 粘贴 */
  onPaste?: (e: Event) => void;
  /** 搜索回调（回车或点击搜索时） */
  onSearch?: (value: string) => void;
  /** 原生 name */
  name?: string;
  /** 原生 id */
  id?: string;
  /**
   * 挂载后自动聚焦。会写出原生 `autofocus`，并在插入 DOM 时调用 `focus()`，
   * 以便动态出现的输入框也能聚焦。
   */
  autoFocus?: boolean;
  /** 多语言/自定义文案；未传字段走 {@link defaultSearchMessages} */
  messages?: Partial<SearchMessages>;
  /**
   * 有内容时显示清除按钮；默认 true，与原先 CSS 显隐行为一致。
   * 设为 false 时隐藏清除按钮。
   */
  allowClear?: boolean;
}

const sizeClasses: Record<SizeVariant, string> = {
  xs: "px-2.5 py-1 pl-8 text-xs rounded-md",
  sm: "px-3 py-1.5 pl-9 text-sm rounded-md",
  md: "px-3 py-2 pl-9 text-sm rounded-lg",
  lg: "px-4 py-2.5 pl-10 text-base rounded-lg",
};

/** 输入区底纹（不含 ring，由 {@link controlBlueFocusRing}(`!hideFocusRing`) 控制） */
const inputSurface =
  "border bg-slate-100 shadow-inner dark:bg-slate-900/70 dark:shadow-[inset_0_2px_5px_rgb(0_0_0_/_0.55),inset_0_-1px_0_rgb(255_255_255_/_0.06)] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 border-slate-300 dark:border-slate-600 focus:outline-hidden disabled:opacity-50 disabled:cursor-not-allowed transition-colors";

/** 清除 / 搜索按钮共用底纹（不含 ring） */
const btnSurface =
  "absolute top-1/2 -translate-y-1/2 p-1 rounded text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 focus:outline-hidden disabled:opacity-50";

/** 清除按钮显隐由 CSS :has(input:not(:placeholder-shown)) 控制，不在组件内读 value()，避免订阅 signal 导致整树重跑、input 失焦。 */
const clearBtnVisibleCls =
  "search-clear-btn hidden [.search-wrapper:has(input:not(:placeholder-shown))_.search-clear-btn]:inline-flex";

export function Search(props: SearchProps): JSXRenderable {
  const {
    size: sizeProp,

    value,
    class: className,
    onInput,
    onChange,
    onBlur,
    onFocus,
    onKeyDown,
    onKeyUp,
    onClick,
    onPaste,
    onSearch,
    name,
    id,
    autoFocus = false,
    error = false,
    hideFocusRing = false,
    messages,
    allowClear = true,
  } = props;
  const disabled = resolveFormControlDisabled(props.disabled);
  const selected = createOptionalValueState(value, "");
  const m = { ...defaultSearchMessages, ...messages };
  const placeholder = props.placeholder ?? m.placeholder;
  const size = resolveFormControlSize(sizeProp);
  const fromFormItem = useContext(FormItemControlIdContext);
  const resolvedId = id ?? fromFormItem;

  const sizeCls = sizeClasses[size];
  // 禁止在组件体内读 value()：会订阅 signal，导致根 effect 重跑、整树重建、input 被替换失焦。
  // value 透传给 <input value={selected.bind} />，由 View applyProps 对 getter 做 createEffect 仅更新 .value。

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

  const handleClear = () => {
    selected.commit("");
    const synthetic = { target: { value: "" } } as unknown as Event;
    handleChange(synthetic);
    handleInput(synthetic);
  };

  return (
    <span
      class={twMerge(
        "search-wrapper relative inline-block w-full max-w-xs",
        className,
      )}
    >
      <span
        class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-500"
        aria-hidden="true"
      >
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
            d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
          />
        </svg>
      </span>
      <input
        type="search"
        ref={bindNativeFocusEvents(
          bindAutoFocusRef(undefined, autoFocus),
          onFocus,
          onBlur,
        )}
        id={resolvedId}
        {...autoFocusAttr(autoFocus)}
        name={name}
        value={selected.bind}
        placeholder={placeholder}
        disabled={disabled}
        aria-invalid={error}
        class={twMerge(
          "w-full",
          inputSurface,
          controlBlueFocusRing(!hideFocusRing && !error),
          error && controlErrorBorder,
          error && !hideFocusRing && controlErrorFocusRing(true),
          sizeCls,
          onSearch ? "pr-20" : "pr-9",
          "[&::-webkit-search-cancel-button]:appearance-none [&::-webkit-search-cancel-button]:[-webkit-appearance:none]",
        )}
        onInput={handleInput}
        onChange={handleChange}
        onKeyUp={onKeyUp}
        onClick={onClick}
        onPaste={onPaste}
        onKeyDown={(e: Event) => {
          onKeyDown?.(e);
          if (e.defaultPrevented) return;
          const ev = e as KeyboardEvent;
          if (ev.key === "Enter" && onSearch && ev.target) {
            onSearch((ev.target as HTMLInputElement).value);
          }
        }}
      />
      {allowClear && (
        <button
          type="button"
          class={twMerge(
            btnSurface,
            controlBlueFocusRing(!hideFocusRing),
            clearBtnVisibleCls,
            onSearch ? "right-10" : "right-2",
          )}
          disabled={disabled}
          aria-label={m.clear}
          onClick={handleClear}
        >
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
              d="M6 18L18 6M6 6l12 12"
            />
          </svg>
        </button>
      )}
      {onSearch && (
        <button
          type="button"
          class={twMerge(
            btnSurface,
            controlBlueFocusRing(!hideFocusRing),
            "right-2",
          )}
          disabled={disabled}
          aria-label={m.search}
          onClick={(e: Event) => {
            const input = (e.currentTarget as HTMLElement).parentElement
              ?.querySelector("input") as HTMLInputElement | null;
            if (input) onSearch(input.value);
          }}
        >
          <IconSearch size="sm" class="text-blue-600 dark:text-blue-400" />
        </button>
      )}
    </span>
  );
}
