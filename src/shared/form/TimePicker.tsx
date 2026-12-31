/**
 * TimePicker 时间选择（View 共用）。
 * 自研：触发按钮 + 时/分两列 + 底部确定/取消；不依赖浏览器 `input[type=time]`。
 * 支持 mode：`single`（默认）、`range`、`multiple`；`format` 可为单独 `HH` / `mm` / `ss` 或前缀链；默认 `HH:mm`。
 * `size` 与 {@link Input} 同为四种；触发器内时钟图标比 `size` 小一档（`picker-trigger-icon.ts`）。
 * 弹层默认相对根节点 **`absolute`**（`top-full left-0`），与 {@link DatePicker} 一致；锚定模式点外关闭传 `fixedToViewport: false`。
 * `panelAttach="viewport"` 时改为视口 **`fixed`** + 几何同步，用于表格等会裁切 `absolute` 浮层的滚动容器。
 */

import {
  batch,
  createEffect,
  createSignal,
  type JSXRenderable,
  Show,
  type Signal,
  useContext,
} from "@dreamer/view";
import { twMerge } from "tailwind-merge";
/** 触发器右侧使用时钟图标 */
import { IconClock } from "../basic/icons/Clock.tsx";
import type { SizeVariant } from "../types.ts";
import {
  resolveFormControlDisabled,
  resolveFormControlSize,
} from "./form-control-context.ts";
import { FieldClearSlot } from "./field-clear-button.tsx";
import { FormItemControlIdContext } from "./form-item-control-id.ts";
import {
  controlBlueFocusRing,
  controlErrorBorder,
  controlErrorFocusRing,
  pickerTriggerSizeClasses,
  pickerTriggerSurface,
} from "./input-focus-ring.ts";
import {
  DEFAULT_TIME_FORMAT,
  formatTimeWithSpec,
  getLocalTimeHourMinuteSecond,
  type ParsedTimeFormat,
  parseTimePickerFormat,
  parseTimeStringWithSpec,
  type PickerTimeGranularity,
  pickerTimeSegmentSingleColumnHeaderLabel,
} from "./picker-format.ts";
import {
  ensurePickerPortalUtils,
  loadedPickerPortal,
} from "./picker-portal-load.ts";
import type { PickerTimeColumnDraft } from "./picker-portal-utils.ts";
import { pickerCalendarIconProps } from "./picker-trigger-icon.ts";
import { PickerTriggerText } from "./picker-trigger-text.tsx";
import { createOptionalValueState, type MaybeSignal } from "./maybe-signal.ts";
import { autoFocusAttr, bindAutoFocusRef } from "./auto-focus.ts";
import { localizedDefaults } from "../../locale.ts";
import { uiViewClientLogger } from "../../client-logger.ts";
import { uiViewText } from "../../locale.ts";

/** range 模式受控值 */
export interface TimePickerRangeValue {
  start?: string;
  end?: string;
}

export type TimePickerMode = "single" | "range" | "multiple";

/** 受控值形态（由 {@link TimePickerProps.mode} 决定） */
export type TimePickerValue = string | TimePickerRangeValue | string[];

/**
 * TimePicker 内置文案。
 */
export interface TimePickerMessages {
  /** 占位默认文案；与 {@link TimePickerProps.placeholder} 同义，后者优先 */
  placeholder: string;
  /** 浮层 `aria-label` */
  dialog: string;
  /** 「确定」按钮 */
  confirm: string;
  /** 「取消」按钮 */
  cancel: string;
  /** range 模式空值占位 */
  rangePlaceholder: string;
  /** multiple 模式合并展示（>2 项），参数为时刻数 */
  multipleSummary: (count: number) => string;
  /** 列头：时 */
  hour: string;
  /** 列头：分 */
  minute: string;
  /** 列头：秒 */
  second: string;
  /** range 模式起始槽按钮 */
  start: string;
  /** range 模式结束槽按钮 */
  end: string;
  /** multiple 模式「加入已选」按钮 */
  add: string;
  /** multiple 模式标签的「点击移除」title */
  removeTitle: string;
  /** 清除按钮 `aria-label` */
  clear: string;
}

/** 默认中文文案 */
export const defaultTimePickerMessages: TimePickerMessages =
  /* @__PURE__ */ localizedDefaults({
    placeholder: "请选择时间",
    dialog: "选择时间",
    confirm: "确定",
    cancel: "取消",
    rangePlaceholder: "…",
    multipleSummary: (count) => `${count} 个时刻`,
    hour: "时",
    minute: "分",
    second: "秒",
    start: "开始",
    end: "结束",
    add: "加入已选",
    removeTitle: "点击移除",
    clear: "清除",
  }, {
    placeholder: "Select time",
    dialog: "Select time",
    confirm: "OK",
    cancel: "Cancel",
    rangePlaceholder: "…",
    multipleSummary: (count) => `${count} times`,
    hour: "Hour",
    minute: "Minute",
    second: "Second",
    start: "Start",
    end: "End",
    add: "Add to selection",
    removeTitle: "Click to remove",
    clear: "Clear",
  }, {
    placeholder: "請選擇時間",
    dialog: "選擇時間",
    confirm: "確定",
    cancel: "取消",
    rangePlaceholder: "…",
    multipleSummary: (count) => `${count} 個時刻`,
    hour: "時",
    minute: "分",
    second: "秒",
    start: "開始",
    end: "結束",
    add: "加入已選",
    removeTitle: "點擊移除",
    clear: "清除",
  });

export interface TimePickerProps {
  mode?: TimePickerMode;
  /** single → `HH:mm`；range → `{ start?, end? }`；multiple → `HH:mm[]`；见 {@link MaybeSignal} */
  value?: MaybeSignal<TimePickerValue>;
  size?: SizeVariant;
  disabled?: boolean;
  onChange?: (e: Event) => void;
  /** 触发器失焦（可用于 blur 校验） */
  onBlur?: (e: Event) => void;
  class?: string;
  name?: string;
  id?: string;
  /**
   * 挂载后自动聚焦触发器或可输入框。会写出原生 `autofocus`，并在插入 DOM 时调用 `focus()`，
   * 以便动态出现的控件也能聚焦。
   */
  autoFocus?: boolean;
  /** 错误状态（触发器红框）；可与 FormItem / createForm bind 联用 */
  error?: boolean;
  /** 占位文案 */
  placeholder?: string;
  /** 为 true 时隐藏聚焦激活态边框；默认 false 显示 ring */
  hideFocusRing?: boolean;
  /**
   * 展示格式（与 Day.js 一致）：可为单独 `HH`、`mm`、`ss` 或前缀链 `HH`→`mm`→`ss`（分须小写 `mm`）。
   * `range`/`multiple` 在仅单列（时/分/秒）时会回退到 `HH:mm` 并 `console.warn`。
   */
  format?: string;
  /**
   * 浮层挂载方式：`anchored`（默认）相对根 `absolute`；`viewport` 为视口 `fixed` + 几何同步，用于表格等 overflow 裁切场景。
   * 位于 Modal 或其它会裁切的 overflow 祖先内时，即使保持默认 `anchored` 也会自动升级为视口 `fixed`，避免被 Modal 底栏挡住。
   */
  panelAttach?: "anchored" | "viewport";
  /** 多语言/自定义文案；未传字段走 {@link defaultTimePickerMessages} */
  messages?: Partial<TimePickerMessages>;
  /** 显示清除按钮（无值时也保留）；点击后清空并触发 onChange */
  allowClear?: boolean;
}

const DROPDOWN_ESC_KEY = "__lastDropdownClose" as const;

/** 与 {@link DatePicker} 相同：Esc 关闭浮层 */
function registerDropdownEsc(close: () => void): void {
  if (typeof globalThis === "undefined") return;
  const g = globalThis as unknown as Record<
    string,
    (() => void) | undefined
  >;
  g[DROPDOWN_ESC_KEY] = close;
}

function clearDropdownEsc(): void {
  if (typeof globalThis === "undefined") return;
  const g = globalThis as unknown as Record<
    string,
    (() => void) | undefined
  >;
  g[DROPDOWN_ESC_KEY] = undefined;
}

/**
 * 解析 `format`；非法或 range/multiple 与仅单列（时/分/秒）冲突时回退 `HH:mm`。
 */
function resolveTimePickerFormatSpec(
  format: string | undefined,
  mode: TimePickerMode,
): ParsedTimeFormat {
  const raw = format?.trim() || DEFAULT_TIME_FORMAT;
  const parsed = parseTimePickerFormat(raw);
  if (!parsed.ok) {
    uiViewClientLogger.warn(
      uiViewText(
        `[TimePicker] format 无效：${parsed.error}，已使用 ${DEFAULT_TIME_FORMAT}`,
        `[TimePicker] format 無效：${parsed.error}，已使用 ${DEFAULT_TIME_FORMAT}`,
        `[TimePicker] Invalid format: ${parsed.error}; using ${DEFAULT_TIME_FORMAT}`,
      ),
    );
    const fb = parseTimePickerFormat(DEFAULT_TIME_FORMAT);
    if (!fb.ok) {
      throw new Error(
        uiViewText(
          "[TimePicker] 内置默认 format 解析失败",
          "[TimePicker] 內建預設 format 解析失敗",
          "[TimePicker] Failed to parse the built-in default format",
        ),
      );
    }
    return fb.spec;
  }
  if (
    mode !== "single" &&
    (parsed.spec.granularity === "hour" ||
      parsed.spec.granularity === "minute" ||
      parsed.spec.granularity === "second")
  ) {
    uiViewClientLogger.warn(
      uiViewText(
        "[TimePicker] range/multiple 需至少到「时+分」，已回退 HH:mm",
        "[TimePicker] range/multiple 需至少到「時+分」，已回退 HH:mm",
        "[TimePicker] range/multiple need at least hour and minute; fell back to HH:mm",
      ),
    );
    const fb = parseTimePickerFormat(DEFAULT_TIME_FORMAT);
    if (!fb.ok) {
      throw new Error(
        uiViewText(
          "[TimePicker] 内置默认 format 解析失败",
          "[TimePicker] 內建預設 format 解析失敗",
          "[TimePicker] Failed to parse the built-in default format",
        ),
      );
    }
    return fb.spec;
  }
  return parsed.spec;
}

function isTimeRangeValue(v: unknown): v is TimePickerRangeValue {
  return v != null && typeof v === "object" && !Array.isArray(v);
}

function isHmStringArray(v: unknown): v is string[] {
  return Array.isArray(v) && v.every((x) => typeof x === "string");
}

function timePickerDisplayText(
  mode: TimePickerMode,
  raw: unknown,
  placeholder: string,
  messages: TimePickerMessages,
): string {
  if (mode === "single") {
    const s = typeof raw === "string" ? raw : "";
    return s.trim() !== "" ? s : placeholder;
  }
  if (mode === "range") {
    const o = isTimeRangeValue(raw) ? raw : {};
    const st = o.start?.trim() ?? "";
    const en = o.end?.trim() ?? "";
    if (st === "" && en === "") return placeholder;
    const ph = messages.rangePlaceholder;
    return `${st || ph} ~ ${en || ph}`;
  }
  const arr = isHmStringArray(raw) ? raw : [];
  if (arr.length === 0) return placeholder;
  if (arr.length <= 2) return arr.join("、");
  return messages.multipleSummary(arr.length);
}

function timePickerHiddenSerialized(
  mode: TimePickerMode,
  raw: unknown,
): string {
  if (mode === "single") {
    const s = typeof raw === "string" ? raw : "";
    return s.trim() !== "" ? s : "";
  }
  if (mode === "range") {
    const o = isTimeRangeValue(raw) ? raw : {};
    return JSON.stringify({
      start: o.start?.trim() ?? "",
      end: o.end?.trim() ?? "",
    });
  }
  const arr = isHmStringArray(raw) ? [...raw].sort() : [];
  return JSON.stringify(arr);
}

function timePickerHasValue(mode: TimePickerMode, raw: unknown): boolean {
  if (mode === "single") {
    return typeof raw === "string" && raw.trim() !== "";
  }
  if (mode === "range") {
    const o = isTimeRangeValue(raw) ? raw : {};
    return (o.start?.trim() ?? "") !== "" || (o.end?.trim() ?? "") !== "";
  }
  return isHmStringArray(raw) && raw.length > 0;
}

const HOURS = Array.from({ length: 24 }, (_, i) => i);
const MINUTES = Array.from({ length: 60 }, (_, i) => i);
const SECONDS = Array.from({ length: 60 }, (_, i) => i);

/** 时间列表项未选中样式 */
const PICKER_TIME_LIST_ITEM_BASE =
  "py-1.5 px-2 text-sm text-center rounded cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-700";
/** 时间列表项选中样式 */
const PICKER_TIME_LIST_ITEM_SELECTED =
  "bg-blue-600 text-white dark:bg-blue-500 hover:bg-blue-700 dark:hover:bg-blue-600";

/**
 * 由 format 粒度推导各时间列是否参与滚动（须与 {@link TimePickerTimeStrip} 展示列一致）。
 *
 * @param g - 解析后的时间粒度
 */
function timePickerScrollShowFlags(
  g: PickerTimeGranularity,
): Pick<
  PickerTimeColumnDraft,
  "showHour" | "showMinute" | "showSecond"
> {
  return {
    showHour: g === "hour" || g === "hour-minute" || g === "hour-minute-second",
    showMinute: g === "minute" || g === "hour-minute" ||
      g === "hour-minute-second",
    showSecond: g === "second" || g === "hour-minute-second",
  };
}

/**
 * 打开浮层时构造各时间轨的滚动草稿：单轨一条、`range` 两条不同 `stripScope`。
 *
 * @param mode - 选择模式
 * @param g - 时间粒度
 * @param s - 单轨与 range 起止的时/分/秒
 */
function buildTimePickerOpenTimeScrollDrafts(
  mode: TimePickerMode,
  g: PickerTimeGranularity,
  s: {
    hour: number;
    minute: number;
    second: number;
    rsH: number;
    rsM: number;
    rsS: number;
    reH: number;
    reM: number;
    reS: number;
  },
): PickerTimeColumnDraft[] {
  const flags = timePickerScrollShowFlags(g);
  if (mode === "single") {
    return [
      {
        ...flags,
        hour: s.hour,
        minute: s.minute,
        second: s.second,
        stripScope: "default",
      },
    ];
  }
  if (mode === "range") {
    return [
      {
        ...flags,
        hour: s.rsH,
        minute: s.rsM,
        second: s.rsS,
        stripScope: "range-start",
      },
      {
        ...flags,
        hour: s.reH,
        minute: s.reM,
        second: s.reS,
        stripScope: "range-end",
      },
    ];
  }
  return [
    {
      ...flags,
      hour: s.hour,
      minute: s.minute,
      second: s.second,
      stripScope: "multiple-strip",
    },
  ];
}

/**
 * {@link TimePicker} 时/分/秒三列（或单列）的 props；
 * 由 {@link TimePickerTimeStrip} 内层 getter 读各 `.value`，避免父级大段 JSX 仅 merge 时高亮不更新。
 */
interface TimePickerTimeStripProps {
  timeFormatSpec: ParsedTimeFormat;
  hourSig: Signal<number>;
  minuteSig: Signal<number>;
  secondSig: Signal<number>;
  /** 调试用：如 `range-start` / `range-end`，区分双轨 */
  debugContext?: string;
  /** 列头标签：时 / 分 / 秒；由父级合并 messages 后传入 */
  labels: { hour: string; minute: string; second: string };
}

/**
 * 时 / 分 / 秒滚动列表：独立 `return () =>` 子组件。
 * 与 {@link DateTimePickerTimeStrip} 同源——父 `TimePicker` 面板子树若不在内层直接读 signal，列选中态会卡在首帧。
 *
 * **列表项选中态：**与 {@link PickerCalendarNav} + {@link Calendar} 同向——在**本 getter 顶层**读 `hourSig` / `minuteSig` / `secondSig` 的 `.value` 得到标量，再在 `map` 里用标量比较 `twMerge(..., selectedHour === h ? 选中 : "")`。
 * 勿在 `map` 回调内直接读 `hourSig.value`：父级本征 patch 不重复跑组件函数时，与 `attrsTouchReactive` 生成的列表项 `class` effect 易错位；DatePicker 日格高亮正常正因 `Calendar` 收到的是已解包的 `selectedDate`。
 */
function TimePickerTimeStrip(props: TimePickerTimeStripProps) {
  return () => {
    const {
      timeFormatSpec,
      hourSig,
      minuteSig,
      secondSig,
      debugContext,
      labels,
    } = props;
    /** 浮层内按草稿滚动时锁定子树，与 {@link schedulePickerTimeDraftColumnsScroll} 传入的 stripScope 一致 */
    const stripScopeAttr = debugContext ?? "default";
    const g = timeFormatSpec.granularity;
    /** 各列是否展示（单独 `mm` / `ss` 时仅一列） */
    const showHourCol = g === "hour" || g === "hour-minute" ||
      g === "hour-minute-second";
    const showMinuteCol = g === "minute" ||
      g === "hour-minute" ||
      g === "hour-minute-second";
    const showSecondCol = g === "second" || g === "hour-minute-second";
    const timeColCount = (showHourCol ? 1 : 0) + (showMinuteCol ? 1 : 0) +
      (showSecondCol ? 1 : 0);
    const singleTimeCol = timeColCount === 1;
    /** 单列表头：随 format 唯一占位为 时 / 分 / 秒 */
    const singleColHeader = pickerTimeSegmentSingleColumnHeaderLabel(
      timeFormatSpec.pieces,
      labels,
    );
    const colListClass = twMerge(
      loadedPickerPortal().pickerTimeListScrollClass,
      loadedPickerPortal().pickerTimeListInnerWidthClass,
    );

    /** 仅一列：`HH` / `mm` / `ss`；不保留第二轨占位 */
    const singleStripClass =
      "text-xs font-medium text-slate-500 dark:text-slate-400 px-2 py-1 text-center border-b border-slate-200 dark:border-slate-600";

    if (singleTimeCol) {
      if (g === "hour") {
        /** 须在本层读入稿，与 `minute` 单列及多列分支一致；缺省则 map 内 `selectedHour` 未定义，整列无法挂载 */
        const selectedHour = hourSig.value;
        return (
          <div
            class={loadedPickerPortal().pickerTimeStripSingleCenterWrapClass}
            data-picker-time-strip-scope={stripScopeAttr}
          >
            <div class={loadedPickerPortal().pickerTimeStripRowMultiClass}>
              <div class={loadedPickerPortal().pickerTimeColumnWrapClass}>
                <div class={singleStripClass}>{singleColHeader}</div>
                <div
                  class={colListClass}
                  data-picker-time-col
                  data-picker-time-kind="hour"
                >
                  {HOURS.map((h) => {
                    const pickThisHour = () => {
                      hourSig.value = h;
                    };
                    return (
                      <button
                        key={h}
                        type="button"
                        data-picker-cell-value={h}
                        data-picker-time-active={selectedHour === h
                          ? true
                          : undefined}
                        class={twMerge(
                          PICKER_TIME_LIST_ITEM_BASE,
                          "w-full",
                          selectedHour === h
                            ? PICKER_TIME_LIST_ITEM_SELECTED
                            : "",
                        )}
                        onPointerDown={(e: PointerEvent) =>
                          loadedPickerPortal().runTimeStripPrimaryPointerPick(
                            e,
                            pickThisHour,
                          )}
                        onClick={pickThisHour}
                      >
                        {String(h).padStart(2, "0")}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        );
      }
      if (g === "minute") {
        const selectedMinute = minuteSig.value;
        return (
          <div
            class={loadedPickerPortal().pickerTimeStripSingleCenterWrapClass}
            data-picker-time-strip-scope={stripScopeAttr}
          >
            <div class={loadedPickerPortal().pickerTimeStripRowMultiClass}>
              <div class={loadedPickerPortal().pickerTimeColumnWrapClass}>
                <div class={singleStripClass}>{singleColHeader}</div>
                <div
                  class={colListClass}
                  data-picker-time-col
                  data-picker-time-kind="minute"
                >
                  {MINUTES.map((m) => {
                    const pickThisMinute = () => {
                      minuteSig.value = m;
                    };
                    return (
                      <button
                        key={m}
                        type="button"
                        data-picker-cell-value={m}
                        data-picker-time-active={selectedMinute === m
                          ? true
                          : undefined}
                        class={twMerge(
                          PICKER_TIME_LIST_ITEM_BASE,
                          "w-full",
                          selectedMinute === m
                            ? PICKER_TIME_LIST_ITEM_SELECTED
                            : "",
                        )}
                        onPointerDown={(e: PointerEvent) =>
                          loadedPickerPortal().runTimeStripPrimaryPointerPick(
                            e,
                            pickThisMinute,
                          )}
                        onClick={pickThisMinute}
                      >
                        {String(m).padStart(2, "0")}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        );
      }
      /** 单列 `ss`：须先解包秒 signal，否则 `selectedSecond` 未定义与同列 hour bug 相同 */
      const selectedSecond = secondSig.value;
      return (
        <div
          class={loadedPickerPortal().pickerTimeStripSingleCenterWrapClass}
          data-picker-time-strip-scope={stripScopeAttr}
        >
          <div class={loadedPickerPortal().pickerTimeStripRowMultiClass}>
            <div class={loadedPickerPortal().pickerTimeColumnWrapClass}>
              <div class={singleStripClass}>{singleColHeader}</div>
              <div
                class={colListClass}
                data-picker-time-col
                data-picker-time-kind="second"
              >
                {SECONDS.map((s) => {
                  const pickThisSecond = () => {
                    secondSig.value = s;
                  };
                  return (
                    <button
                      key={s}
                      type="button"
                      data-picker-cell-value={s}
                      data-picker-time-active={selectedSecond === s
                        ? true
                        : undefined}
                      class={twMerge(
                        PICKER_TIME_LIST_ITEM_BASE,
                        "w-full",
                        selectedSecond === s
                          ? PICKER_TIME_LIST_ITEM_SELECTED
                          : "",
                      )}
                      onPointerDown={(e: PointerEvent) =>
                        loadedPickerPortal().runTimeStripPrimaryPointerPick(
                          e,
                          pickThisSecond,
                        )}
                      onClick={pickThisSecond}
                    >
                      {String(s).padStart(2, "0")}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      );
    }

    const colWrapClass = loadedPickerPortal().pickerTimeColumnWrapClass;
    /** 多列：一次读入稿，三列 map 内均用标量（对齐 Nav→Calendar 传值方式） */
    const selectedHour = hourSig.value;
    const selectedMinute = minuteSig.value;
    const selectedSecond = secondSig.value;
    return (
      <div
        class={loadedPickerPortal().pickerTimeStripRowMultiClass}
        data-picker-time-strip-scope={stripScopeAttr}
      >
        {showHourCol && (
          <div class={colWrapClass}>
            <div class="text-xs font-medium text-slate-500 dark:text-slate-400 px-2 py-1 text-center border-b border-slate-200 dark:border-slate-600">
              {labels.hour}
            </div>
            <div
              class={colListClass}
              data-picker-time-col
              data-picker-time-kind="hour"
            >
              {HOURS.map((h) => {
                const pickThisHour = () => {
                  hourSig.value = h;
                };
                return (
                  <button
                    key={h}
                    type="button"
                    data-picker-cell-value={h}
                    data-picker-time-active={selectedHour === h
                      ? true
                      : undefined}
                    class={twMerge(
                      PICKER_TIME_LIST_ITEM_BASE,
                      "w-full",
                      selectedHour === h ? PICKER_TIME_LIST_ITEM_SELECTED : "",
                    )}
                    onPointerDown={(e: PointerEvent) =>
                      loadedPickerPortal().runTimeStripPrimaryPointerPick(
                        e,
                        pickThisHour,
                      )}
                    onClick={pickThisHour}
                  >
                    {String(h).padStart(2, "0")}
                  </button>
                );
              })}
            </div>
          </div>
        )}
        {showMinuteCol && (
          <div class={colWrapClass}>
            <div class="text-xs font-medium text-slate-500 dark:text-slate-400 px-2 py-1 text-center border-b border-slate-200 dark:border-slate-600">
              {labels.minute}
            </div>
            <div
              class={colListClass}
              data-picker-time-col
              data-picker-time-kind="minute"
            >
              {MINUTES.map((m) => {
                const pickThisMinute = () => {
                  minuteSig.value = m;
                };
                return (
                  <button
                    key={m}
                    type="button"
                    data-picker-cell-value={m}
                    data-picker-time-active={selectedMinute === m
                      ? true
                      : undefined}
                    class={twMerge(
                      PICKER_TIME_LIST_ITEM_BASE,
                      "w-full",
                      selectedMinute === m
                        ? PICKER_TIME_LIST_ITEM_SELECTED
                        : "",
                    )}
                    onPointerDown={(e: PointerEvent) =>
                      loadedPickerPortal().runTimeStripPrimaryPointerPick(
                        e,
                        pickThisMinute,
                      )}
                    onClick={pickThisMinute}
                  >
                    {String(m).padStart(2, "0")}
                  </button>
                );
              })}
            </div>
          </div>
        )}
        {showSecondCol && (
          <div class={colWrapClass}>
            <div class="text-xs font-medium text-slate-500 dark:text-slate-400 px-2 py-1 text-center border-b border-slate-200 dark:border-slate-600">
              {labels.second}
            </div>
            <div
              class={colListClass}
              data-picker-time-col
              data-picker-time-kind="second"
            >
              {SECONDS.map((s) => {
                const pickThisSecond = () => {
                  secondSig.value = s;
                };
                return (
                  <button
                    key={s}
                    type="button"
                    data-picker-cell-value={s}
                    data-picker-time-active={selectedSecond === s
                      ? true
                      : undefined}
                    class={twMerge(
                      PICKER_TIME_LIST_ITEM_BASE,
                      "w-full",
                      selectedSecond === s
                        ? PICKER_TIME_LIST_ITEM_SELECTED
                        : "",
                    )}
                    onPointerDown={(e: PointerEvent) =>
                      loadedPickerPortal().runTimeStripPrimaryPointerPick(
                        e,
                        pickThisSecond,
                      )}
                    onClick={pickThisSecond}
                  >
                    {String(s).padStart(2, "0")}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    );
  };
}

export function TimePicker(props: TimePickerProps): JSXRenderable {
  const selected = createOptionalValueState<TimePickerValue>(props.value, "");
  /** 与 {@link Input} 一致：继承 Form 注入的控件尺寸 */
  const resolvedControlSize = resolveFormControlSize(props.size);
  const fromFormItem = useContext(FormItemControlIdContext);
  const mode: TimePickerMode = props.mode ?? "single";
  const timeFormatSpec = resolveTimePickerFormatSpec(props.format, mode);
  /** 合并默认中文文案与外部传入 messages，缺省字段走默认值 */
  const m: TimePickerMessages = {
    ...defaultTimePickerMessages,
    ...(props.messages ?? {}),
  };
  /** 单/多列表头使用的「时/分/秒」标签 */
  const stripLabels = { hour: m.hour, minute: m.minute, second: m.second };

  /** 读受控值；打开 / 展示文案时在 getter 内调用，与 {@link MaybeSignal} 一致 */
  const rawResolved = () => selected.read();

  const openState = createSignal(false);
  const draftHour = createSignal(0);
  const draftMinute = createSignal(0);
  const draftSecond = createSignal(0);
  const draftRangeStartH = createSignal(0);
  const draftRangeStartM = createSignal(0);
  const draftRangeStartS = createSignal(0);
  const draftRangeEndH = createSignal(0);
  const draftRangeEndM = createSignal(0);
  const draftRangeEndS = createSignal(0);
  const draftMultiple = createSignal<string[]>([]);

  const triggerRef: { current: HTMLButtonElement | null } = {
    current: null,
  };
  /** 点击面板外关闭：document 捕获监听，须在关闭 / 卸载时 dispose */
  const outsidePointerCleanup: { dispose: (() => void) | null } = {
    dispose: null,
  };
  const pickerAnchorScrollCleanup: { dispose: (() => void) | null } = {
    dispose: null,
  };
  /** 避免同一 DOM 节点重复 registerPointerDownOutside */
  const outsidePanelEl: { current: HTMLElement | null } = { current: null };

  /** 移除「点外部关闭」与锚点滚动同步 */
  const clearOutsidePointerDismiss = () => {
    outsidePointerCleanup.dispose?.();
    outsidePointerCleanup.dispose = null;
    pickerAnchorScrollCleanup.dispose?.();
    pickerAnchorScrollCleanup.dispose = null;
    outsidePanelEl.current = null;
  };

  const closePickerOverlay = () => {
    clearOutsidePointerDismiss();
    clearDropdownEsc();
    openState.value = false;
  };

  const handleConfirm = () => {
    const { onChange, name } = props;
    if (mode === "single") {
      const str = formatTimeWithSpec(
        draftHour.value,
        draftMinute.value,
        draftSecond.value,
        timeFormatSpec,
      );
      selected.commit(str);
      const synthetic = {
        target: { name: name ?? undefined, value: str },
      } as unknown as Event;
      onChange?.(synthetic);
      closePickerOverlay();
      return;
    }
    if (mode === "range") {
      const rangeCommitted: TimePickerRangeValue = {
        start: formatTimeWithSpec(
          draftRangeStartH.value,
          draftRangeStartM.value,
          draftRangeStartS.value,
          timeFormatSpec,
        ),
        end: formatTimeWithSpec(
          draftRangeEndH.value,
          draftRangeEndM.value,
          draftRangeEndS.value,
          timeFormatSpec,
        ),
      };
      selected.commit(rangeCommitted);
      const synthetic = {
        target: {
          name: name ?? undefined,
          value: JSON.stringify(rangeCommitted),
        },
      } as unknown as Event;
      onChange?.(synthetic);
      closePickerOverlay();
      return;
    }
    const multiCommitted = [...draftMultiple.value].sort();
    selected.commit(multiCommitted);
    const synthetic = {
      target: {
        name: name ?? undefined,
        value: JSON.stringify(multiCommitted),
      },
    } as unknown as Event;
    onChange?.(synthetic);
    closePickerOverlay();
  };

  const handleCancel = () => {
    closePickerOverlay();
  };

  const handleClear = () => {
    if (resolveFormControlDisabled(props.disabled)) return;
    const { name, onChange } = props;
    if (mode === "single") {
      selected.commit("");
      onChange?.(
        { target: { name: name ?? undefined, value: "" } } as unknown as Event,
      );
    } else if (mode === "range") {
      const empty = { start: "", end: "" };
      selected.commit(empty);
      onChange?.({
        target: { name: name ?? undefined, value: JSON.stringify(empty) },
      } as unknown as Event);
    } else {
      selected.commit([]);
      onChange?.({
        target: { name: name ?? undefined, value: "[]" },
      } as unknown as Event);
    }
    closePickerOverlay();
  };

  /**
   * 浮层打开时触发器展示草稿（滚动时/分/秒即时可见）；关闭后与受控 `props.value` 一致。
   * 隐藏域始终为已提交值。
   *
   * @returns 供 {@link timePickerDisplayText} / {@link timePickerHasValue} 使用的 raw
   */
  const rawForTriggerDisplay = (): unknown => {
    const md = props.mode ?? "single";
    const committed = rawResolved();
    if (!openState.value) return committed;
    if (md === "single") {
      return formatTimeWithSpec(
        draftHour.value,
        draftMinute.value,
        draftSecond.value,
        timeFormatSpec,
      );
    }
    if (md === "range") {
      return {
        start: formatTimeWithSpec(
          draftRangeStartH.value,
          draftRangeStartM.value,
          draftRangeStartS.value,
          timeFormatSpec,
        ),
        end: formatTimeWithSpec(
          draftRangeEndH.value,
          draftRangeEndM.value,
          draftRangeEndS.value,
          timeFormatSpec,
        ),
      };
    }
    const list = draftMultiple.value;
    return [...list];
  };

  /**
   * multiple：将当前时/分加入列表（合法且去重）。
   */
  const addCurrentToMultiple = () => {
    const hm = formatTimeWithSpec(
      draftHour.value,
      draftMinute.value,
      draftSecond.value,
      timeFormatSpec,
    );
    const cur = draftMultiple.value;
    if (cur.includes(hm)) return;
    draftMultiple.value = [...cur, hm].sort();
  };

  /**
   * multiple：从列表移除一项。
   */
  const removeFromMultiple = (hm: string) => {
    draftMultiple.value = draftMultiple.value.filter((x) => x !== hm);
  };

  /**
   * 打开时同步草稿；浮层在根节点内 `relative` + `absolute top-full` 锚定（与 {@link DatePicker} 一致）。
   *
   * **`queueMicrotask`**：`@dreamer/view` 对 `onClick` 使用 document 冒泡委托；把 `openState = true` 推到当前 click
   * 之后的微任务，可避免同一次点击里其它同步监听器在刚打开瞬间误关浮层（闪一下或像点不开）。
   */
  const handleOpen = () => {
    if (resolveFormControlDisabled(props.disabled)) return;
    // 再次激活触发器视为取消草稿并收起，不重新初始化打开态。
    if (openState.value) {
      closePickerOverlay();
      return;
    }
    globalThis.queueMicrotask(() => {
      void (async () => {
        if (resolveFormControlDisabled(props.disabled)) return;
        if (openState.value) return;
        await ensurePickerPortalUtils();
        if (resolveFormControlDisabled(props.disabled)) return;
        if (openState.value) return;
        const raw = rawResolved();

        /** 合并打开时的多次 signal 写入，避免与浮层位置同步叠加后主线程过载 */
        batch(() => {
          /** 无已选值时草稿对齐本地「此刻」，避免浮层默认停在 00:00 */
          const nowHms = getLocalTimeHourMinuteSecond();
          const [nH, nM, nS] = nowHms;
          if (mode === "single") {
            const rv = typeof raw === "string" ? raw : "";
            const p = parseTimeStringWithSpec(rv, timeFormatSpec);
            if (p) {
              draftHour.value = p[0];
              draftMinute.value = p[1];
              draftSecond.value = p[2];
            } else {
              draftHour.value = nH;
              draftMinute.value = nM;
              draftSecond.value = nS;
            }
          } else if (mode === "range") {
            const o = isTimeRangeValue(raw) ? raw : {};
            const ps = parseTimeStringWithSpec(o.start, timeFormatSpec);
            const pe = parseTimeStringWithSpec(o.end, timeFormatSpec);
            draftRangeStartH.value = ps?.[0] ?? nH;
            draftRangeStartM.value = ps?.[1] ?? nM;
            draftRangeStartS.value = ps?.[2] ?? nS;
            draftRangeEndH.value = pe?.[0] ?? nH;
            draftRangeEndM.value = pe?.[1] ?? nM;
            draftRangeEndS.value = pe?.[2] ?? nS;
          } else {
            draftMultiple.value = isHmStringArray(raw) ? [...raw].sort() : [];
            draftHour.value = nH;
            draftMinute.value = nM;
            draftSecond.value = nS;
          }
          openState.value = true;
        });
        registerDropdownEsc(closePickerOverlay);
      })();
    });
  };

  /**
   * 浮层子树往往在父 `ref` 之后才提交；在草稿 signal 更新后再调度滚动，避免首帧 `querySelector` 拿不到列。
   */
  createEffect(() => {
    if (!openState.value) return;
    void draftHour.value;
    void draftMinute.value;
    void draftSecond.value;
    void draftRangeStartH.value;
    void draftRangeStartM.value;
    void draftRangeStartS.value;
    void draftRangeEndH.value;
    void draftRangeEndM.value;
    void draftRangeEndS.value;
    globalThis.queueMicrotask(() => {
      loadedPickerPortal().schedulePickerTimeDraftColumnsScroll(
        () => outsidePanelEl.current,
        () =>
          buildTimePickerOpenTimeScrollDrafts(
            mode,
            timeFormatSpec.granularity,
            {
              hour: draftHour.value,
              minute: draftMinute.value,
              second: draftSecond.value,
              rsH: draftRangeStartH.value,
              rsM: draftRangeStartM.value,
              rsS: draftRangeStartS.value,
              reH: draftRangeEndH.value,
              reM: draftRangeEndM.value,
              reS: draftRangeEndS.value,
            },
          ),
      );
    });
  });

  /**
   * 勿再包一层 `return () => { ... }` 且在内层读 `openState`：与 {@link DatePicker} / {@link DateTimePicker} 相同，
   * 否则会替换根节点、卸下触发器，表现为面板点不开或闪没。
   */
  return (
    <div
      class={() => twMerge("relative inline-block", props.class)}
      data-ui-timepicker-root=""
    >
      <input
        type="hidden"
        name={props.name}
        value={() =>
          timePickerHiddenSerialized(
            props.mode ?? "single",
            rawResolved(),
          )}
      />
      <span class="relative block w-full">
        <button
          type="button"
          id={props.id ?? fromFormItem}
          /**
           * 触发器 DOM：点外关闭与几何同步用；须用函数 ref，勿 `ref={triggerRef}` 对象。
           */
          ref={bindAutoFocusRef((el: HTMLButtonElement | null) => {
            triggerRef.current = el;
          }, props.autoFocus)}
          {...autoFocusAttr(props.autoFocus)}
          disabled={() => resolveFormControlDisabled(props.disabled) ?? false}
          aria-invalid={() => props.error}
          aria-haspopup="dialog"
          aria-expanded={() => openState.value}
          aria-label={() => {
            const md = props.mode ?? "single";
            const raw = rawForTriggerDisplay();
            const ph = props.placeholder ?? m.placeholder;
            return timePickerDisplayText(md, raw, ph, m);
          }}
          class={() =>
            twMerge(
              pickerTriggerSurface,
              controlBlueFocusRing(!props.hideFocusRing && !props.error),
              props.error && controlErrorBorder,
              props.error && !props.hideFocusRing &&
                controlErrorFocusRing(true),
              pickerTriggerSizeClasses[resolvedControlSize],
            )}
          onBlur={props.onBlur}
          onClick={handleOpen}
        >
          <PickerTriggerText
            filled={() => {
              const md = props.mode ?? "single";
              return timePickerHasValue(md, rawForTriggerDisplay());
            }}
            placeholder={() => props.placeholder ?? m.placeholder}
            text={() => {
              const md = props.mode ?? "single";
              const raw = rawForTriggerDisplay();
              const ph = props.placeholder ?? m.placeholder;
              return timePickerDisplayText(md, raw, ph, m);
            }}
          />
          {() => {
            if (
              !props.allowClear || resolveFormControlDisabled(props.disabled)
            ) return null;
            const mm = { ...defaultTimePickerMessages, ...props.messages };
            return (
              <FieldClearSlot
                reserve
                as="span"
                visible={() => {
                  const md = props.mode ?? "single";
                  return timePickerHasValue(md, rawForTriggerDisplay());
                }}
                label={mm.clear}
                onClear={handleClear}
              />
            );
          }}
          <span
            class={() =>
              twMerge(
                "inline-flex shrink-0 items-center justify-center",
                openState.value
                  ? "text-slate-600 dark:text-slate-300"
                  : "text-slate-400 dark:text-slate-500",
              )}
          >
            <IconClock
              size={pickerCalendarIconProps(resolvedControlSize).size}
              class={twMerge(
                pickerCalendarIconProps(resolvedControlSize).class,
                "shrink-0",
              )}
            />
          </span>
        </button>
      </span>
      {/* 时间浮层：仅 Show 条件挂载，避免根树因 openState 整段 replace */}
      <Show when={openState}>
        {() => {
          /** 视口浮层：避开表格等滚动容器的 overflow 裁切 */
          const useViewportPanel = loadedPickerPortal()
            .resolvePickerViewportAttach(
              props.panelAttach,
              triggerRef.current,
            );
          return (
            <div
              role="dialog"
              aria-label={m.dialog}
              class={twMerge(
                "pointer-events-auto w-max min-w-30 max-w-[min(100vw-1rem,24rem)] p-2 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-800 shadow-lg flex flex-col gap-2",
                useViewportPanel
                  ? twMerge("fixed", loadedPickerPortal().pickerPortalZClass)
                  : "absolute left-0 top-full z-1070 mt-1",
              )}
              ref={(el: HTMLElement | null) => {
                if (el == null) {
                  clearOutsidePointerDismiss();
                  return;
                }
                if (el === outsidePanelEl.current) return;
                clearOutsidePointerDismiss();
                outsidePanelEl.current = el;
                globalThis.queueMicrotask(() => {
                  if (outsidePanelEl.current !== el) return;
                  const viewport = loadedPickerPortal()
                    .resolvePickerViewportAttach(
                      props.panelAttach,
                      triggerRef.current,
                    );
                  loadedPickerPortal()
                    .registerPickerFixedOverlayPositionAndOutsideClick(
                      el,
                      triggerRef,
                      closePickerOverlay,
                      outsidePointerCleanup,
                      pickerAnchorScrollCleanup,
                      { panelMinWidth: 288 },
                      viewport ? undefined : { fixedToViewport: false },
                    );
                });
              }}
            >
              {mode === "single" && (
                <TimePickerTimeStrip
                  timeFormatSpec={timeFormatSpec}
                  hourSig={draftHour}
                  minuteSig={draftMinute}
                  secondSig={draftSecond}
                  labels={stripLabels}
                />
              )}

              {mode === "range" && (
                <div class="flex flex-col gap-3">
                  <div>
                    <div class="text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                      {m.start}
                    </div>
                    <TimePickerTimeStrip
                      timeFormatSpec={timeFormatSpec}
                      hourSig={draftRangeStartH}
                      minuteSig={draftRangeStartM}
                      secondSig={draftRangeStartS}
                      debugContext="range-start"
                      labels={stripLabels}
                    />
                  </div>
                  <div>
                    <div class="text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                      {m.end}
                    </div>
                    <TimePickerTimeStrip
                      timeFormatSpec={timeFormatSpec}
                      hourSig={draftRangeEndH}
                      minuteSig={draftRangeEndM}
                      secondSig={draftRangeEndS}
                      debugContext="range-end"
                      labels={stripLabels}
                    />
                  </div>
                </div>
              )}

              {mode === "multiple" && (
                <div class="flex flex-col gap-2">
                  <TimePickerTimeStrip
                    timeFormatSpec={timeFormatSpec}
                    hourSig={draftHour}
                    minuteSig={draftMinute}
                    secondSig={draftSecond}
                    debugContext="multiple-strip"
                    labels={stripLabels}
                  />
                  <button
                    type="button"
                    class="px-2 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-600 hover:bg-slate-100 dark:hover:bg-slate-700"
                    onClick={addCurrentToMultiple}
                  >
                    {m.add}
                  </button>
                  {/* 函数子：订阅 draftMultiple，避免 Show 子工厂只跑一帧导致已选标签不更新 */}
                  {() => {
                    const list = draftMultiple.value;
                    if (list.length === 0) return null;
                    return (
                      <div class="flex flex-wrap gap-1 max-w-[16rem]">
                        {list.map((hm) => (
                          <button
                            key={hm}
                            type="button"
                            class="px-1.5 py-0.5 text-xs rounded bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600"
                            onClick={() => removeFromMultiple(hm)}
                            title={m.removeTitle}
                          >
                            {hm} ×
                          </button>
                        ))}
                      </div>
                    );
                  }}
                </div>
              )}

              <div class="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-600">
                <button
                  type="button"
                  class="px-3 py-1.5 text-sm rounded border border-slate-300 dark:border-slate-600 hover:bg-slate-100 dark:hover:bg-slate-700"
                  onClick={handleCancel}
                >
                  {m.cancel}
                </button>
                <button
                  type="button"
                  class="px-3 py-1.5 text-sm rounded bg-blue-600 text-white hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-600"
                  onClick={handleConfirm}
                >
                  {m.confirm}
                </button>
              </div>
            </div>
          );
        }}
      </Show>
    </div>
  );
}
