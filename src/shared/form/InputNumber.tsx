/**
 * InputNumber 数字输入（View）。
 * 对齐带前后缀的 {@link Input}：`value` 可为 getter、组件同步体不读 `value()`；外壳用**普通 VNode**（勿 `return () => <span>`），
 * 避免整段被外层 **函数子响应式插入** 包住后与 input 受控 `value` 的 effect 争用导致不显示数字；步进区仅由 {@link InputNumberButtons} 的 getter 细粒度更新。
 */

import { twMerge } from "tailwind-merge";
import {
  createSignal,
  type JSXRenderable,
  useContext,
  type ViewRefObject,
} from "@dreamer/view";
import type { SizeVariant } from "../types.ts";
import {
  resolveFormControlDisabled,
  resolveFormControlSize,
} from "./form-control-context.ts";
import { FieldClearSlot } from "./field-clear-button.tsx";
import { FormItemControlIdContext } from "./form-item-control-id.ts";
import {
  compositeShellFocusRingFromInput,
  controlErrorBorder,
} from "./input-focus-ring.ts";
import { createOptionalValueState, type MaybeSignal } from "./maybe-signal.ts";
import { autoFocusAttr, bindAutoFocusRef } from "./auto-focus.ts";
import { bindNativeFocusEvents } from "./native-focus-events.ts";
import { localizedDefaults } from "../../locale.ts";

/**
 * InputNumber 内置文案。
 */
export interface InputNumberMessages {
  /** 减少按钮 `aria-label` */
  decrease: string;
  /** 增加按钮 `aria-label` */
  increase: string;
  /** 清除按钮 `aria-label` */
  clear: string;
}

/** 默认中文文案 */
export const defaultInputNumberMessages: InputNumberMessages =
  /* @__PURE__ */ localizedDefaults(
    {
      decrease: "减少",
      increase: "增加",
      clear: "清除",
    },
    { decrease: "Decrease", increase: "Increase", clear: "Clear" },
    {
      decrease: "減少",
      increase: "增加",
      clear: "清除",
    },
  );

export interface InputNumberProps {
  /** 尺寸 */
  size?: SizeVariant;
  /** 是否禁用 */
  disabled?: boolean;
  /** 为 true 时隐藏聚焦激活态边框（仅 input 聚焦时外壳高亮）；默认 false 显示 */
  hideFocusRing?: boolean;
  /** 占位文案 */
  placeholder?: string;
  /** 当前值（受控可选）；见 {@link MaybeSignal}（`number | string` 联合） */
  value?: MaybeSignal<number | string>;
  /** 错误状态（外壳红框 + aria-invalid）；可与 FormItem / createForm bind 联用 */
  error?: boolean;
  /** 步进 */
  step?: number;
  /** 最小值 */
  min?: number;
  /** 最大值 */
  max?: number;
  /** 额外 class */
  class?: string;
  /** 变更回调 */
  onChange?: (e: Event) => void;
  /** 输入过程回调（与原生 input 一致） */
  onInput?: (e: Event) => void;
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
  /** 内部 input ref，便于旧表单迁移后继续读取 DOM 值 */
  inputRef?: ViewRefObject<HTMLInputElement>;
  /**
   * 挂载后自动聚焦。会写出原生 `autofocus`，并在插入 DOM 时调用 `focus()`，
   * 以便动态出现的输入框也能聚焦。
   */
  autoFocus?: boolean;
  /** 多语言/自定义文案；未传字段走 {@link defaultInputNumberMessages} */
  messages?: Partial<InputNumberMessages>;
  /** 输入框前缀（外壳内、输入左侧） */
  prefix?: unknown;
  /** 输入框后缀（外壳内、步进按钮左侧） */
  suffix?: unknown;
  /** 失焦后保留的小数位数 */
  precision?: number;
  /** 未聚焦时的展示格式化（聚焦时仍显示原始数字） */
  formatter?: (value: number) => string;
  /** 有值时显示清除按钮 */
  allowClear?: boolean;
  /**
   * 步进按钮摆放。
   * `right`：减号和加号都在输入框右侧。
   * `split`：减号在左，加号在右。按钮颜色与默认步进按钮相同。
   */
  controls?: "right" | "split";
  /**
   * 数字在输入框里的对齐。
   * `left` 靠左，`center` 居中，`right` 靠右。
   */
  align?: "left" | "center" | "right";
}

/**
 * 从 step 推断应保留的小数位数（支持普通小数；科学计数法按指数折算）。
 * 用于步进加减后舍入，避免 0.1 累加出现 1.199999… 等二进制浮点误差。
 *
 * @param step - 步进值，如 0.1、0.25、1
 * @returns 小数位数，整数 step 返回 0
 */
export function decimalPlacesFromStep(step: number): number {
  if (!Number.isFinite(step) || step === 0) return 0;
  const s = step.toString().toLowerCase();
  if (s.includes("e")) {
    const parts = s.split("e");
    const mantissa = parts[0] ?? "";
    const exp = parseInt(parts[1] ?? "0", 10);
    const mantissaDec = mantissa.includes(".")
      ? (mantissa.split(".")[1]?.length ?? 0)
      : 0;
    const p = mantissaDec - exp;
    return p > 0 ? p : 0;
  }
  const dot = s.indexOf(".");
  return dot < 0 ? 0 : s.length - dot - 1;
}

/**
 * 按 step 对应的小数精度做十进制舍入（先放大再 Math.round，再缩回）。
 *
 * @param num - 原始数值
 * @param step - 与 {@link InputNumberProps.step} 一致
 */
export function roundByStepPrecision(num: number, step: number): number {
  if (!Number.isFinite(num)) return num;
  const d = decimalPlacesFromStep(step);
  const factor = 10 ** d;
  return Math.round(num * factor) / factor;
}

/**
 * 输入过程中可接受的数字草稿：空、正负号、小数点、完整或部分数字。
 * 用于 text input 过滤，替代 `type="number"` 对非数字的限制。
 */
export function isPartialNumber(s: string): boolean {
  return /^[+-]?(?:\d+\.?\d*|\.\d*)?$/.test(s);
}

/**
 * 按 step 计算加减后的下一个值（与自定义 +/- 按钮、方向键共用）。
 * 当前为空或无法解析时：减少落到 `min ?? 0`，增加落到 `step`。
 *
 * @param current - 当前字符串或数字
 * @param direction - 1 增加，-1 减少
 * @param step - 步进
 * @param min - 最小值（可选）
 * @param max - 最大值（可选）
 */
export function stepInputNumberValue(
  current: number | string | undefined,
  direction: 1 | -1,
  step: number,
  min?: number,
  max?: number,
): number {
  const val = current === undefined || current === "" ? "" : String(current);
  const num = val === "" ? NaN : Number(val);
  if (Number.isNaN(num)) {
    return direction < 0
      ? roundByStepPrecision(min ?? 0, step)
      : roundByStepPrecision(step, step);
  }
  const snapped = roundByStepPrecision(num, step);
  const raw = direction < 0
    ? Math.max(min ?? -Infinity, snapped - step)
    : Math.min(max ?? Infinity, snapped + step);
  return roundByStepPrecision(raw, step);
}

/** 内层 input 仅 padding / 字号；圆角由外壳 {@link wrapRounded} 统一 */
const sizeClasses: Record<SizeVariant, string> = {
  xs: "px-2.5 py-1 text-xs",
  sm: "px-3 py-1.5 text-sm",
  md: "px-3 py-2 text-sm",
  lg: "px-4 py-2.5 text-base",
};

/** 与尺寸一致的外壳圆角（与原先各 size 的 rounded-* 对齐） */
const wrapRounded: Record<SizeVariant, string> = {
  xs: "rounded-md",
  sm: "rounded-md",
  md: "rounded-lg",
  lg: "rounded-lg",
};

/** 输入框本体：自身不画 ring；整圈高亮由外壳用 `:has(input:focus)` 控制，避免 +/- 获焦时误亮 */
const inputBase =
  "min-w-0 flex-1 border-0 bg-slate-100 shadow-inner dark:bg-slate-900/70 dark:shadow-[inset_0_2px_5px_rgb(0_0_0_/_0.55),inset_0_-1px_0_rgb(255_255_255_/_0.06)] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-hidden focus:ring-0 disabled:opacity-50 disabled:cursor-not-allowed transition-colors";

/** 外壳底纹；ring 由 {@link compositeShellFocusRingFromInput}(`!hideFocusRing`) 拼接 */
const wrapShellCls =
  "inline-flex items-stretch overflow-hidden border border-slate-300 dark:border-slate-600";

/**
 * 加减按钮。`both` 时两颗并排在输入框右侧；`decrease` / `increase` 各一颗，分列两侧。
 * 与输入区同高，避免纵向堆叠撑高表单。
 *
 * **须返回零参 getter `() => VNode`，勿在组件同步体内读 `value()`**：否则会把包裹整棵 InputNumber 的外层
 * **函数子响应式插入** 订阅到 signal，与 input 上受控 `value` 的 effect 争用，表现为初值不显示、点击无数字等。
 * 与 {@link Input} 的 `InputClearOrSuffix` 写法一致：仅在 getter 内读 `value()`，细粒度只更新步进区。
 */
function InputNumberButtons(props: {
  value?: MaybeSignal<number | string>;
  step: number;
  min?: number;
  max?: number;
  disabled: boolean;
  onTriggerChange: (newVal: number) => void;
  /** 由父组件合并默认值后传入 */
  decreaseLabel: string;
  increaseLabel: string;
  /** both：右侧两颗。decrease / increase：单独一颗。 */
  side?: "both" | "decrease" | "increase";
}) {
  const {
    value,
    step,
    min,
    max,
    disabled,
    onTriggerChange,
    decreaseLabel,
    increaseLabel,
    side = "both",
  } = props;

  /** 步进钮横向较窄，用较小 px 避免 +/− 被挤换行 */
  const stepperBtnCls =
    "min-w-0 px-0.5 bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-600 disabled:opacity-50 disabled:cursor-not-allowed focus:outline-hidden flex items-center justify-center text-sm font-medium";
  const btnWidth = side === "both" ? "flex-1" : "w-full";

  return () => {
    const raw = typeof value === "function" ? value() : value;
    const val = value === undefined || raw === undefined || raw === ""
      ? ""
      : String(raw);
    const num = val === "" ? NaN : Number(val);
    /** 与显示/步进同一精度，避免边界比较受浮点噪声影响 */
    const snapped = Number.isNaN(num) ? num : roundByStepPrecision(num, step);
    const canDecrease = !disabled &&
      (Number.isNaN(snapped) || min == null || snapped > min);
    const canIncrease = !disabled &&
      (Number.isNaN(snapped) || max == null || snapped < max);
    const edge = side === "decrease"
      ? "border-r border-slate-300 dark:border-slate-600"
      : "border-l border-slate-300 dark:border-slate-600";
    const width = side === "both" ? "min-w-15 w-15" : "w-8";

    return (
      <span
        class={twMerge(
          "flex flex-row items-stretch shrink-0",
          width,
          edge,
        )}
      >
        {side !== "increase" && (
          <button
            type="button"
            class={twMerge(
              stepperBtnCls,
              btnWidth,
              side === "both" &&
                "border-r border-slate-300 dark:border-slate-600",
            )}
            disabled={!canDecrease}
            aria-label={decreaseLabel}
            onClick={() => {
              onTriggerChange(stepInputNumberValue(val, -1, step, min, max));
            }}
          >
            −
          </button>
        )}
        {side !== "decrease" && (
          <button
            type="button"
            class={twMerge(stepperBtnCls, btnWidth)}
            disabled={!canIncrease}
            aria-label={increaseLabel}
            onClick={() => {
              onTriggerChange(stepInputNumberValue(val, 1, step, min, max));
            }}
          >
            +
          </button>
        )}
      </span>
    );
  };
}

export function InputNumber(props: InputNumberProps): JSXRenderable {
  const {
    size: sizeProp,

    placeholder,
    value,
    step = 1,
    min,
    max,
    class: className,
    onChange,
    onInput,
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
    error = false,
    hideFocusRing = false,
    messages,
    prefix,
    suffix,
    precision,
    formatter,
    allowClear = false,
    controls = "right",
    align = "left",
  } = props;
  const disabled = resolveFormControlDisabled(props.disabled);
  const selected = createOptionalValueState(value, "" as number | string);
  const m = { ...defaultInputNumberMessages, ...messages };
  const size = resolveFormControlSize(sizeProp);
  const focused = createSignal(false);
  const fromFormItem = useContext(FormItemControlIdContext);
  const resolvedId = id ?? fromFormItem;

  const sizeCls = sizeClasses[size];
  // 禁止在组件体内读 value()：会订阅 signal，导致整树重跑、input 失焦。value 透传给 <input value={value} />。

  const onTriggerChange = (newVal: number) => {
    const normalized = roundByStepPrecision(newVal, step);
    const str = String(normalized);
    selected.commit(str);
    const synthetic = {
      target: { value: str },
    } as unknown as Event;
    onChange?.(synthetic);
  };

  /**
   * 非数字草稿一律回退，避免 text input 写入字母；合法草稿再写回受控 `value` 并转调外部回调。
   *
   * @param e - 原生 input / change 事件
   * @param notify - 外部 `onInput` 或 `onChange`
   */
  const commitTypedValue = (e: Event, notify?: (e: Event) => void) => {
    const el = e.target as HTMLInputElement;
    if (!isPartialNumber(el.value)) {
      const raw = selected.read();
      el.value = raw === undefined || raw === "" ? "" : String(raw);
      return;
    }
    selected.commit(el.value);
    notify?.(e);
  };

  /**
   * 受控 `value` 为 Signal 时由组件写回，再调用外部 `onInput`。
   *
   * @param e - 原生 input 事件
   */
  const handleInput = (e: Event) => {
    commitTypedValue(e, onInput);
  };

  /**
   * 受控 `value` 为 Signal 时由组件写回，再调用外部 `onChange`。
   *
   * @param e - 原生 change 事件
   */
  const handleChange = (e: Event) => {
    commitTypedValue(e, onChange);
  };

  const readRaw = (): number | string | undefined => selected.read();

  /**
   * 未聚焦时按 precision / formatter 展示；聚焦时显示原始数字，避免格式化串写回 input 干扰输入。
   */
  const displayValue = () => {
    const raw = readRaw();
    if (focused.value) {
      return raw === undefined || raw === "" ? "" : String(raw);
    }
    if (raw === undefined || raw === "") return "";
    const n = typeof raw === "number" ? raw : Number(raw);
    if (!Number.isFinite(n)) return String(raw);
    const rounded = precision != null ? Number(n.toFixed(precision)) : n;
    if (formatter) return formatter(rounded);
    if (precision != null) return rounded.toFixed(precision);
    return String(raw);
  };

  const handleFocus = (e: Event) => {
    focused.value = true;
    onFocus?.(e);
  };

  const handleBlur = (e: Event) => {
    const el = e.target as HTMLInputElement;
    const typed = el.value;
    if (
      typed !== "" &&
      isPartialNumber(typed) &&
      typed !== "+" &&
      typed !== "-" &&
      typed !== "." &&
      typed !== "-." &&
      typed !== "+."
    ) {
      let n = Number(typed);
      if (Number.isFinite(n)) {
        if (precision != null) n = Number(n.toFixed(precision));
        if (min != null) n = Math.max(min, n);
        if (max != null) n = Math.min(max, n);
        selected.commit(String(n));
      }
    }
    focused.value = false;
    onBlur?.(e);
  };

  const handleClear = () => {
    if (disabled) return;
    selected.commit("");
    const synthetic = { target: { value: "" } } as unknown as Event;
    onChange?.(synthetic);
    onInput?.(synthetic);
  };

  /**
   * 方向键步进（替代 `type="number"` 的原生上下键）。外部 `onKeyDown` 先执行；
   * 若已 `preventDefault` 则不再步进。
   *
   * @param e - 原生键盘事件
   */
  const handleKeyDown = (e: Event) => {
    onKeyDown?.(e);
    const ke = e as KeyboardEvent;
    if (ke.defaultPrevented || disabled) return;
    if (ke.key !== "ArrowUp" && ke.key !== "ArrowDown") return;
    ke.preventDefault();
    const el = e.target as HTMLInputElement;
    onTriggerChange(
      stepInputNumberValue(
        el.value,
        ke.key === "ArrowUp" ? 1 : -1,
        step,
        min,
        max,
      ),
    );
  };

  /**
   * 不含 `value`：若把 `value`（getter）只放在 `{...spread}` 里，经 compileSource 编译后会变成 `spreadIntrinsicProps`，
   * 该函数会跳过函数类型属性，受控 value 永远不会绑定；须单独写 `value={value}` 让编译器生成 `createEffect` 同步 `el.value`。
   */
  const inputSpreadProps = {
    type: "text" as const,
    inputMode: "decimal" as const,
    ref: bindNativeFocusEvents(
      bindAutoFocusRef(inputRef, autoFocus),
      handleFocus,
      handleBlur,
    ),
    id: resolvedId,
    ...autoFocusAttr(autoFocus),
    name,
    placeholder,
    disabled,
    "aria-invalid": error,
    class: twMerge(
      inputBase,
      sizeCls,
      align === "center"
        ? "text-center"
        : align === "right"
        ? "text-right"
        : "text-left",
    ),
    onChange: handleChange,
    onInput: handleInput,
    onKeyDown: handleKeyDown,
    onKeyUp,
    onClick,
    onPaste,
  };

  /**
   * 必须直接返回 `<span>`，不可包成 `() => <span>`：后者会使整棵 InputNumber 落入 **函数子响应式插入**，
   * 与 `<input value={getter}>` 的 `bindIntrinsicReactiveDomProps` 叠加后易出现初值/输入不显示（与仅让步进子树用 getter 的策略一致）。
   */
  return (
    <span
      class={twMerge(
        wrapShellCls,
        compositeShellFocusRingFromInput(!hideFocusRing && !error),
        error && controlErrorBorder,
        wrapRounded[size],
        className,
      )}
    >
      {controls === "split" && (
        <InputNumberButtons
          value={selected.bind}
          step={step}
          min={min}
          max={max}
          disabled={disabled}
          onTriggerChange={onTriggerChange}
          decreaseLabel={m.decrease}
          increaseLabel={m.increase}
          side="decrease"
        />
      )}
      {prefix != null && prefix !== false && (
        <span class="inline-flex shrink-0 items-center px-2 text-slate-500 dark:text-slate-400">
          {prefix}
        </span>
      )}
      <input
        {...inputSpreadProps}
        value={displayValue}
      />
      {allowClear && !disabled && (
        <FieldClearSlot
          class="pr-1"
          visible={() => {
            const raw = readRaw();
            return raw !== undefined && raw !== "";
          }}
          label={m.clear}
          onClear={handleClear}
        />
      )}
      {suffix != null && suffix !== false && (
        <span class="inline-flex shrink-0 items-center px-2 text-slate-500 dark:text-slate-400">
          {suffix}
        </span>
      )}
      <InputNumberButtons
        value={selected.bind}
        step={step}
        min={min}
        max={max}
        disabled={disabled}
        onTriggerChange={onTriggerChange}
        decreaseLabel={m.decrease}
        increaseLabel={m.increase}
        side={controls === "split" ? "increase" : "both"}
      />
    </span>
  );
}
