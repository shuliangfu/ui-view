/**
 * DateTimePicker 日期时间选择（View 共用）。
 * 自研：{@link Calendar} + 时/分列表 + 底部确定/取消；不依赖浏览器 `input[type=datetime-local]`。
 * 受控值格式由 `format` 决定（默认 `YYYY-MM-DD HH:mm`，亦可 `YY-MM-DD HH` 等）；支持 mode：`single`（默认）、`range`、`multiple`。
 * `size` 与 {@link Input} 同为 `xs` | `sm` | `md` | `lg`；触发器内日历图标比 `size` 小一档（`picker-trigger-icon.ts`）。
 * 弹层默认相对根节点 **`absolute`**（`top-full left-0`），与 {@link DatePicker} 一致；锚定模式传 `fixedToViewport: false`。
 * `panelAttach="viewport"` 时为视口 **`fixed`** + 几何同步，用于表格等 `overflow` 会裁切 `absolute` 浮层的场景。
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
/** 触发器右侧用日历图标（日期+时间仍以日期为主视觉） */
import { IconCalendar } from "../basic/icons/Calendar.tsx";
import {
  calendarDayStart,
  defaultPickerDayWhenNoValue,
  yearGridPageStart,
} from "../data-display/calendar-utils.ts";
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
import type { PickerCalendarHeaderPanel } from "./picker-calendar-nav.tsx";
import {
  ensurePickerCalendarNav,
  pickerCalendarNav,
} from "./picker-calendar-load.ts";
import {
  ensurePickerPortalUtils,
  loadedPickerPortal,
} from "./picker-portal-load.ts";
import type { PickerTimeColumnDraft } from "./picker-portal-utils.ts";
import {
  DEFAULT_DATETIME_FORMAT,
  formatDateTimeWithSpec,
  getLocalTimeHourMinuteSecond,
  normalizeMinMaxDateForGranularity,
  parseDateTimePickerFormat,
  parseDateTimeStringWithSpec,
  type ParsedDateTimeFormat,
  type PickerTimeGranularity,
  pickerTimeSegmentSingleColumnHeaderLabel,
} from "./picker-format.ts";
import { pickerCalendarIconProps } from "./picker-trigger-icon.ts";
import { PickerTriggerText } from "./picker-trigger-text.tsx";
import { createOptionalValueState, type MaybeSignal } from "./maybe-signal.ts";
import { autoFocusAttr, bindAutoFocusRef } from "./auto-focus.ts";
import { localizedDefaults } from "../../locale.ts";
import { uiViewClientLogger } from "../../client-logger.ts";
import { uiViewText } from "../../locale.ts";

/** range 模式受控值（每项为 `YYYY-MM-DD HH:mm`） */
export interface DateTimePickerRangeValue {
  start?: string;
  end?: string;
}

export type DateTimePickerMode = "single" | "range" | "multiple";

/** 受控值形态（由 {@link DateTimePickerProps.mode} 决定） */
export type DateTimePickerValue = string | DateTimePickerRangeValue | string[];

/**
 * DateTimePicker 内置文案；通过 {@link DateTimePickerProps.messages} 覆盖即可本地化。
 */
export interface DateTimePickerMessages {
  /** 触发器空值占位（与 {@link DateTimePickerProps.placeholder} 同义；后者优先） */
  placeholder: string;
  /** 浮层 `aria-label` */
  dialog: string;
  /** 「确定」按钮 */
  confirm: string;
  /** 「取消」按钮 */
  cancel: string;
  /** range 模式空值占位 */
  rangePlaceholder: string;
  /** multiple 模式合并展示（>2 项） */
  multipleSummary: (count: number) => string;
  /** 列头：时 */
  hour: string;
  /** 列头：分 */
  minute: string;
  /** 列头：秒 */
  second: string;
  /** range 模式「开始」槽位 tab 默认文案（无值） */
  start: string;
  /** range 模式「结束」槽位 tab 默认文案（无值） */
  end: string;
  /** range 模式「开始」槽位 tab 含已选值时的拼接 */
  startWithValue: (value: string) => string;
  /** range 模式「结束」槽位 tab 含已选值时的拼接 */
  endWithValue: (value: string) => string;
  /** 嵌套传入 {@link PickerCalendarNav} 的本地化文案 */
  calendarNav: Partial<
    import("./picker-calendar-nav.tsx").PickerCalendarNavMessages
  >;
  /** 清除按钮 `aria-label` */
  clear: string;
}

/** 默认中文文案 */
export const defaultDateTimePickerMessages: DateTimePickerMessages =
  /* @__PURE__ */ localizedDefaults({
    placeholder: "请选择日期时间",
    dialog: "选择日期与时间",
    confirm: "确定",
    cancel: "取消",
    rangePlaceholder: "…",
    multipleSummary: (count) => `${count} 个日期时间`,
    hour: "时",
    minute: "分",
    second: "秒",
    start: "开始",
    end: "结束",
    startWithValue: (v) => `开始 · ${v}`,
    endWithValue: (v) => `结束 · ${v}`,
    calendarNav: {},
    clear: "清除",
  }, {
    placeholder: "Select date and time",
    dialog: "Select date and time",
    confirm: "OK",
    cancel: "Cancel",
    rangePlaceholder: "…",
    multipleSummary: (count) => `${count} date times`,
    hour: "Hour",
    minute: "Minute",
    second: "Second",
    start: "Start",
    end: "End",
    startWithValue: (v) => `Start · ${v}`,
    endWithValue: (v) => `End · ${v}`,
    calendarNav: {},
    clear: "Clear",
  }, {
    placeholder: "請選擇日期時間",
    dialog: "選擇日期與時間",
    confirm: "確定",
    cancel: "取消",
    rangePlaceholder: "…",
    multipleSummary: (count) => `${count} 個日期時間`,
    hour: "時",
    minute: "分",
    second: "秒",
    start: "開始",
    end: "結束",
    startWithValue: (v) => `開始 · ${v}`,
    endWithValue: (v) => `結束 · ${v}`,
    calendarNav: {},
    clear: "清除",
  });

export interface DateTimePickerProps {
  mode?: DateTimePickerMode;
  /** 见 {@link MaybeSignal} */
  value?: MaybeSignal<DateTimePickerValue>;
  /** 可选：限制可选日期的下限（仅日期部分 YYYY-MM-DD，与 {@link DatePicker} 一致） */
  min?: string;
  /** 可选：限制可选日期的上限（YYYY-MM-DD） */
  max?: string;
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
  /** 无值时的占位文案 */
  placeholder?: string;
  /** 为 true 时隐藏聚焦激活态边框；默认 false 显示 ring */
  hideFocusRing?: boolean;
  /**
   * 单串内含日期段 + 时间段：如 `YYYY-MM-DD HH:mm:ss`；`MM` 为月，`mm` 为小写分。
   * `range`/`multiple` 须为完整日 + 至少到「分」的时间；否则回退默认并 `console.warn`。
   */
  format?: string;
  /**
   * 浮层挂载方式：`anchored`（默认）相对根 `absolute`；`viewport` 为视口 `fixed` + 几何同步，避免被表格等 overflow 裁切。
   * 位于 Modal 或其它会裁切的 overflow 祖先内时，即使保持默认 `anchored` 也会自动升级为视口 `fixed`，避免被 Modal 底栏挡住。
   */
  panelAttach?: "anchored" | "viewport";
  /** 多语言/自定义文案；未传字段走 {@link defaultDateTimePickerMessages} */
  messages?: Partial<DateTimePickerMessages>;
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

const HOURS = Array.from({ length: 24 }, (_, i) => i);
const MINUTES = Array.from({ length: 60 }, (_, i) => i);
const SECONDS = Array.from({ length: 60 }, (_, i) => i);

const listBase =
  "py-1.5 px-2 text-sm text-center rounded cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-700";
const listSelected =
  "bg-blue-600 text-white dark:bg-blue-500 hover:bg-blue-700 dark:hover:bg-blue-600";

/**
 * 与 {@link DateTimePickerTimeStrip} 内列可见性一致，供浮层打开时按草稿滚动。
 *
 * @param tg - `dtFormatSpec.timeGranularity`
 */
function dateTimePickerScrollShowFlags(
  tg: PickerTimeGranularity,
): Pick<PickerTimeColumnDraft, "showHour" | "showMinute" | "showSecond"> {
  return {
    showHour: tg === "hour" || tg === "hour-minute" ||
      tg === "hour-minute-second",
    showMinute: tg === "minute" || tg === "hour-minute" ||
      tg === "hour-minute-second",
    showSecond: tg === "second" || tg === "hour-minute-second",
  };
}

/**
 * 解析 `format`；非法或与 range/multiple 冲突时回退 `YYYY-MM-DD HH:mm`。
 */
function resolveDateTimePickerFormatSpec(
  format: string | undefined,
  mode: DateTimePickerMode,
): ParsedDateTimeFormat {
  const raw = format?.trim() || DEFAULT_DATETIME_FORMAT;
  const parsed = parseDateTimePickerFormat(raw);
  if (!parsed.ok) {
    uiViewClientLogger.warn(
      uiViewText(
        `[DateTimePicker] format 无效：${parsed.error}，已使用 ${DEFAULT_DATETIME_FORMAT}`,
        `[DateTimePicker] format 無效：${parsed.error}，已使用 ${DEFAULT_DATETIME_FORMAT}`,
        `[DateTimePicker] Invalid format: ${parsed.error}; using ${DEFAULT_DATETIME_FORMAT}`,
      ),
    );
    const fb = parseDateTimePickerFormat(DEFAULT_DATETIME_FORMAT);
    if (!fb.ok) {
      throw new Error(
        uiViewText(
          "[DateTimePicker] 内置默认 format 解析失败",
          "[DateTimePicker] 內建預設 format 解析失敗",
          "[DateTimePicker] Failed to parse the built-in default format",
        ),
      );
    }
    return fb.spec;
  }
  if (mode !== "single" && parsed.spec.dateGranularity !== "day") {
    uiViewClientLogger.warn(
      uiViewText(
        "[DateTimePicker] range/multiple 须使用含「日」的完整日期，已回退默认 format",
        "[DateTimePicker] range/multiple 須使用含「日」的完整日期，已回退預設 format",
        "[DateTimePicker] range/multiple must use full dates that include the day; fell back to the default format",
      ),
    );
    const fb = parseDateTimePickerFormat(DEFAULT_DATETIME_FORMAT);
    if (!fb.ok) {
      throw new Error(
        uiViewText(
          "[DateTimePicker] 内置默认 format 解析失败",
          "[DateTimePicker] 內建預設 format 解析失敗",
          "[DateTimePicker] Failed to parse the built-in default format",
        ),
      );
    }
    return fb.spec;
  }
  if (
    mode !== "single" &&
    (parsed.spec.timeGranularity === "hour" ||
      parsed.spec.timeGranularity === "minute" ||
      parsed.spec.timeGranularity === "second")
  ) {
    uiViewClientLogger.warn(
      uiViewText(
        "[DateTimePicker] range/multiple 时间至少须到「时+分」，已回退默认 format",
        "[DateTimePicker] range/multiple 時間至少須到「時+分」，已回退預設 format",
        "[DateTimePicker] range/multiple time must include at least hour and minute; fell back to the default format",
      ),
    );
    const fb = parseDateTimePickerFormat(DEFAULT_DATETIME_FORMAT);
    if (!fb.ok) {
      throw new Error(
        uiViewText(
          "[DateTimePicker] 内置默认 format 解析失败",
          "[DateTimePicker] 內建預設 format 解析失敗",
          "[DateTimePicker] Failed to parse the built-in default format",
        ),
      );
    }
    return fb.spec;
  }
  return parsed.spec;
}

function isDateTimeRangeValue(v: unknown): v is DateTimePickerRangeValue {
  return v != null && typeof v === "object" && !Array.isArray(v);
}

function isDateTimeStringArray(v: unknown): v is string[] {
  return Array.isArray(v) && v.every((x) => typeof x === "string");
}

/** 两日是否为同一自然日 */
function sameCalendarDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function dateTimePickerDisplayText(
  mode: DateTimePickerMode,
  raw: unknown,
  placeholder: string,
  messages: DateTimePickerMessages,
): string {
  if (mode === "single") {
    const s = typeof raw === "string" ? raw : "";
    return s.trim() !== "" ? s : placeholder;
  }
  if (mode === "range") {
    const o = isDateTimeRangeValue(raw) ? raw : {};
    const st = o.start?.trim() ?? "";
    const en = o.end?.trim() ?? "";
    if (st === "" && en === "") return placeholder;
    const ph = messages.rangePlaceholder;
    return `${st || ph} ~ ${en || ph}`;
  }
  const arr = isDateTimeStringArray(raw) ? raw : [];
  if (arr.length === 0) return placeholder;
  if (arr.length <= 2) return arr.join("、");
  return messages.multipleSummary(arr.length);
}

function dateTimePickerHiddenSerialized(
  mode: DateTimePickerMode,
  raw: unknown,
): string {
  if (mode === "single") {
    const s = typeof raw === "string" ? raw : "";
    return s.trim() !== "" ? s : "";
  }
  if (mode === "range") {
    const o = isDateTimeRangeValue(raw) ? raw : {};
    return JSON.stringify({
      start: o.start?.trim() ?? "",
      end: o.end?.trim() ?? "",
    });
  }
  const arr = isDateTimeStringArray(raw) ? [...raw].sort() : [];
  return JSON.stringify(arr);
}

function dateTimePickerHasValue(
  mode: DateTimePickerMode,
  raw: unknown,
): boolean {
  if (mode === "single") {
    return typeof raw === "string" && raw.trim() !== "";
  }
  if (mode === "range") {
    const o = isDateTimeRangeValue(raw) ? raw : {};
    return (o.start?.trim() ?? "") !== "" || (o.end?.trim() ?? "") !== "";
  }
  return isDateTimeStringArray(raw) && raw.length > 0;
}

/**
 * 从**当前** `props` 派生 mode、format、min/max、`disabledDate`（与 {@link getDatePickerDerivatives} 同因：compile `liveProps` merge）。
 *
 * @param props - 与 {@link DateTimePickerProps} 相同
 */
function getDateTimePickerDerivatives(props: DateTimePickerProps) {
  const mode: DateTimePickerMode = props.mode ?? "single";
  const dtFormatSpec = resolveDateTimePickerFormatSpec(props.format, mode);
  const minDate = normalizeMinMaxDateForGranularity(
    props.min,
    dtFormatSpec.dateGranularity,
  );
  const maxDate = normalizeMinMaxDateForGranularity(
    props.max,
    dtFormatSpec.dateGranularity,
  );
  const disabledDate = (d: Date) => {
    const t = calendarDayStart(d);
    if (minDate != null && t < calendarDayStart(minDate)) return true;
    if (maxDate != null && t > calendarDayStart(maxDate)) return true;
    return false;
  };
  return { mode, dtFormatSpec, minDate, maxDate, disabledDate };
}

/** 时/分列 props：由 {@link DateTimePickerTimeStrip} 内层 getter 读各 `.value`，避免父面板 merge 后高亮不更新 */
interface DateTimePickerTimeStripProps {
  mode: DateTimePickerMode;
  dtFormatSpec: ParsedDateTimeFormat;
  editingRangeEnd: Signal<boolean>;
  draftHour: Signal<number>;
  draftMinute: Signal<number>;
  draftSecond: Signal<number>;
  draftStartHour: Signal<number>;
  draftStartMinute: Signal<number>;
  draftStartSecond: Signal<number>;
  draftEndHour: Signal<number>;
  draftEndMinute: Signal<number>;
  draftEndSecond: Signal<number>;
  /** 列头标签：时 / 分 / 秒；由父级合并 messages 后传入 */
  labels: { hour: string; minute: string; second: string };
}

/**
 * 时 / 分 / 秒滚动列表：独立 `return () =>` 子组件。
 * 与 {@link PickerCalendarNav} + {@link TimePickerTimeStrip} 同向：在 getter 顶层读 `draftHour` / `editingRangeEnd` 等得到标量，列表 `map` 内用 `selectedHourVal === h` 比较，勿在 map 内读 `.value`。
 */
function DateTimePickerTimeStrip(props: DateTimePickerTimeStripProps) {
  return () => {
    const {
      mode,
      dtFormatSpec,
      editingRangeEnd,
      draftHour,
      draftMinute,
      draftSecond,
      draftStartHour,
      draftStartMinute,
      draftStartSecond,
      draftEndHour,
      draftEndMinute,
      draftEndSecond,
      labels,
    } = props;

    const tg = dtFormatSpec.timeGranularity;
    const showHourCol = tg === "hour" || tg === "hour-minute" ||
      tg === "hour-minute-second";
    const showMinuteCol = tg === "minute" ||
      tg === "hour-minute" ||
      tg === "hour-minute-second";
    const showSecondCol = tg === "second" || tg === "hour-minute-second";
    const timeColCount = (showHourCol ? 1 : 0) + (showMinuteCol ? 1 : 0) +
      (showSecondCol ? 1 : 0);
    const timeSingleColHeader = pickerTimeSegmentSingleColumnHeaderLabel(
      dtFormatSpec.timePieces,
      labels,
    );
    const timeSingleStripClass =
      "text-xs font-medium text-slate-500 dark:text-slate-400 px-2 py-1 text-center border-b border-slate-200 dark:border-slate-600";
    const timeStripSingleCol = timeColCount === 1;
    const timeStripRowClass = timeStripSingleCol
      ? loadedPickerPortal().pickerTimeStripSingleCenterWrapClass
      : loadedPickerPortal().pickerTimeStripRowMultiClass;
    const timeColWrapClass = loadedPickerPortal().pickerTimeColumnWrapClass;
    const timeColListClass = twMerge(
      loadedPickerPortal().pickerTimeListScrollClass,
      loadedPickerPortal().pickerTimeListInnerWidthClass,
    );

    const activeHour = editingRangeEnd.value ? draftEndHour : draftStartHour;
    const activeMinute = editingRangeEnd.value
      ? draftEndMinute
      : draftStartMinute;
    const activeSecond = editingRangeEnd.value
      ? draftEndSecond
      : draftStartSecond;

    /**
     * 当前应高亮的时/分/秒（标量）：与 {@link TimePickerTimeStrip} 一致，避免列表 `map` 内读 `.value` 导致 class effect 脱节。
     */
    const atRangeEnd = editingRangeEnd.value;
    const selectedHourVal = mode === "range"
      ? (atRangeEnd ? draftEndHour.value : draftStartHour.value)
      : draftHour.value;
    const selectedMinuteVal = mode === "range"
      ? (atRangeEnd ? draftEndMinute.value : draftStartMinute.value)
      : draftMinute.value;
    const selectedSecondVal = mode === "range"
      ? (atRangeEnd ? draftEndSecond.value : draftStartSecond.value)
      : draftSecond.value;

    return (
      <div
        class={twMerge(
          "border-t border-slate-200 pt-2 sm:border-t-0 sm:border-l sm:pl-3 sm:pt-0 dark:border-slate-600",
          timeStripRowClass,
        )}
        data-picker-time-strip-scope="default"
      >
        {timeStripSingleCol
          ? (
            tg === "hour"
              ? (
                <div
                  class={loadedPickerPortal()
                    .pickerTimeStripSingleCenterWrapClass}
                >
                  <div
                    class={loadedPickerPortal().pickerTimeStripRowMultiClass}
                  >
                    <div class={timeColWrapClass}>
                      <div class={timeSingleStripClass}>
                        {timeSingleColHeader}
                      </div>
                      <div
                        class={timeColListClass}
                        data-picker-time-col
                        data-picker-time-kind="hour"
                      >
                        {HOURS.map((h) => {
                          const pick = () => {
                            if (mode === "range") activeHour.value = h;
                            else draftHour.value = h;
                          };
                          return (
                            <button
                              key={h}
                              type="button"
                              data-picker-cell-value={h}
                              data-picker-time-active={selectedHourVal === h
                                ? true
                                : undefined}
                              class={twMerge(
                                listBase,
                                "w-full",
                                selectedHourVal === h ? listSelected : "",
                              )}
                              onPointerDown={(e: PointerEvent) =>
                                loadedPickerPortal()
                                  .runTimeStripPrimaryPointerPick(e, pick)}
                              onClick={pick}
                            >
                              {String(h).padStart(2, "0")}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>
              )
              : tg === "minute"
              ? (
                <div
                  class={loadedPickerPortal()
                    .pickerTimeStripSingleCenterWrapClass}
                >
                  <div
                    class={loadedPickerPortal().pickerTimeStripRowMultiClass}
                  >
                    <div class={timeColWrapClass}>
                      <div class={timeSingleStripClass}>
                        {timeSingleColHeader}
                      </div>
                      <div
                        class={timeColListClass}
                        data-picker-time-col
                        data-picker-time-kind="minute"
                      >
                        {MINUTES.map((minVal) => {
                          const pick = () => {
                            if (mode === "range") {
                              activeMinute.value = minVal;
                            } else draftMinute.value = minVal;
                          };
                          return (
                            <button
                              key={minVal}
                              type="button"
                              data-picker-cell-value={minVal}
                              data-picker-time-active={selectedMinuteVal ===
                                  minVal
                                ? true
                                : undefined}
                              class={twMerge(
                                listBase,
                                "w-full",
                                selectedMinuteVal === minVal
                                  ? listSelected
                                  : "",
                              )}
                              onPointerDown={(e: PointerEvent) =>
                                loadedPickerPortal()
                                  .runTimeStripPrimaryPointerPick(e, pick)}
                              onClick={pick}
                            >
                              {String(minVal).padStart(2, "0")}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>
              )
              : (
                <div
                  class={loadedPickerPortal()
                    .pickerTimeStripSingleCenterWrapClass}
                >
                  <div
                    class={loadedPickerPortal().pickerTimeStripRowMultiClass}
                  >
                    <div class={timeColWrapClass}>
                      <div class={timeSingleStripClass}>
                        {timeSingleColHeader}
                      </div>
                      <div
                        class={timeColListClass}
                        data-picker-time-col
                        data-picker-time-kind="second"
                      >
                        {SECONDS.map((secVal) => {
                          const pick = () => {
                            if (mode === "range") {
                              activeSecond.value = secVal;
                            } else draftSecond.value = secVal;
                          };
                          return (
                            <button
                              key={secVal}
                              type="button"
                              data-picker-cell-value={secVal}
                              data-picker-time-active={selectedSecondVal ===
                                  secVal
                                ? true
                                : undefined}
                              class={twMerge(
                                listBase,
                                "w-full",
                                selectedSecondVal === secVal
                                  ? listSelected
                                  : "",
                              )}
                              onPointerDown={(e: PointerEvent) =>
                                loadedPickerPortal()
                                  .runTimeStripPrimaryPointerPick(e, pick)}
                              onClick={pick}
                            >
                              {String(secVal).padStart(2, "0")}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>
              )
          )
          : (
            // 单根 `div.contents`（display: contents）替代 Fragment，利于本征子树对齐与动态 class 更新
            <div class="contents">
              {showHourCol && (
                <div class={timeColWrapClass}>
                  <div class="text-xs font-medium text-slate-500 dark:text-slate-400 px-2 py-1 text-center border-b border-slate-200 dark:border-slate-600">
                    {labels.hour}
                  </div>
                  <div
                    class={timeColListClass}
                    data-picker-time-col
                    data-picker-time-kind="hour"
                  >
                    {HOURS.map((h) => {
                      const pick = () => {
                        if (mode === "range") activeHour.value = h;
                        else draftHour.value = h;
                      };
                      return (
                        <button
                          key={h}
                          type="button"
                          data-picker-cell-value={h}
                          data-picker-time-active={selectedHourVal === h
                            ? true
                            : undefined}
                          class={twMerge(
                            listBase,
                            "w-full",
                            selectedHourVal === h ? listSelected : "",
                          )}
                          onPointerDown={(e: PointerEvent) =>
                            loadedPickerPortal().runTimeStripPrimaryPointerPick(
                              e,
                              pick,
                            )}
                          onClick={pick}
                        >
                          {String(h).padStart(2, "0")}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
              {showMinuteCol && (
                <div class={timeColWrapClass}>
                  <div class="text-xs font-medium text-slate-500 dark:text-slate-400 px-2 py-1 text-center border-b border-slate-200 dark:border-slate-600">
                    {labels.minute}
                  </div>
                  <div
                    class={timeColListClass}
                    data-picker-time-col
                    data-picker-time-kind="minute"
                  >
                    {MINUTES.map((minVal) => {
                      const pick = () => {
                        if (mode === "range") activeMinute.value = minVal;
                        else draftMinute.value = minVal;
                      };
                      return (
                        <button
                          key={minVal}
                          type="button"
                          data-picker-cell-value={minVal}
                          data-picker-time-active={selectedMinuteVal === minVal
                            ? true
                            : undefined}
                          class={twMerge(
                            listBase,
                            "w-full",
                            selectedMinuteVal === minVal ? listSelected : "",
                          )}
                          onPointerDown={(e: PointerEvent) =>
                            loadedPickerPortal().runTimeStripPrimaryPointerPick(
                              e,
                              pick,
                            )}
                          onClick={pick}
                        >
                          {String(minVal).padStart(2, "0")}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
              {showSecondCol && (
                <div class={timeColWrapClass}>
                  <div class="text-xs font-medium text-slate-500 dark:text-slate-400 px-2 py-1 text-center border-b border-slate-200 dark:border-slate-600">
                    {labels.second}
                  </div>
                  <div
                    class={timeColListClass}
                    data-picker-time-col
                    data-picker-time-kind="second"
                  >
                    {SECONDS.map((secVal) => {
                      const pick = () => {
                        if (mode === "range") {
                          activeSecond.value = secVal;
                        } else draftSecond.value = secVal;
                      };
                      return (
                        <button
                          key={secVal}
                          type="button"
                          data-picker-cell-value={secVal}
                          data-picker-time-active={selectedSecondVal === secVal
                            ? true
                            : undefined}
                          class={twMerge(
                            listBase,
                            "w-full",
                            selectedSecondVal === secVal ? listSelected : "",
                          )}
                          onPointerDown={(e: PointerEvent) =>
                            loadedPickerPortal().runTimeStripPrimaryPointerPick(
                              e,
                              pick,
                            )}
                          onClick={pick}
                        >
                          {String(secVal).padStart(2, "0")}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
      </div>
    );
  };
}

export function DateTimePicker(props: DateTimePickerProps): JSXRenderable {
  const selected = createOptionalValueState<DateTimePickerValue>(
    props.value,
    "",
  );
  /** 与 {@link Input} 一致：继承 Form 注入的控件尺寸 */
  const resolvedControlSize = resolveFormControlSize(props.size);
  const fromFormItem = useContext(FormItemControlIdContext);
  /** 合并默认中文文案与外部传入 messages，缺省字段走默认值 */
  const m: DateTimePickerMessages = {
    ...defaultDateTimePickerMessages,
    ...(props.messages ?? {}),
  };
  /** 单/多列表头使用的「时/分/秒」标签 */
  const stripLabels = { hour: m.hour, minute: m.minute, second: m.second };
  const openState = createSignal(false);
  /** single */
  const draftDay = createSignal<Date | null>(null);
  const draftHour = createSignal(0);
  const draftMinute = createSignal(0);
  const draftSecond = createSignal(0);
  /** range：起止各自日期与时分秒 */
  const draftStartDay = createSignal<Date | null>(null);
  const draftStartHour = createSignal(0);
  const draftStartMinute = createSignal(0);
  const draftStartSecond = createSignal(0);
  const draftEndDay = createSignal<Date | null>(null);
  const draftEndHour = createSignal(0);
  const draftEndMinute = createSignal(0);
  const draftEndSecond = createSignal(0);
  /** false 编辑开始，true 编辑结束 */
  const editingRangeEnd = createSignal(false);
  /** multiple：完整 `YYYY-MM-DD HH:mm` 列表 */
  const draftDtList = createSignal<string[]>([]);

  const viewDate = createSignal<Date>(new Date());
  const headerPanel = createSignal<PickerCalendarHeaderPanel>("day");
  const yearPageStart = createSignal(0);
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

  /**
   * range 模式「开始 / 结束」标签按钮样式
   * @param active 当前是否为激活槽位
   */
  const rangeTabCls = (active: boolean) =>
    twMerge(
      "flex-1 px-2 py-1.5 text-xs rounded-md border transition-colors",
      active
        ? "border-blue-600 bg-blue-50 text-blue-800 dark:border-blue-500 dark:bg-blue-950/40 dark:text-blue-200"
        : "border-slate-200 dark:border-slate-600 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700/50",
    );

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
    const { mode, dtFormatSpec } = getDateTimePickerDerivatives(props);
    const { name, onChange } = props;
    if (mode === "single") {
      const day = dtFormatSpec.dateGranularity === "day"
        ? draftDay.value
        : viewDate.value;
      if (day == null) return;
      const str = formatDateTimeWithSpec(
        day,
        draftHour.value,
        draftMinute.value,
        draftSecond.value,
        dtFormatSpec,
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
      const ds = draftStartDay.value;
      const de = draftEndDay.value;
      if (ds == null || de == null) return;
      /** 槽位「开始/结束」与日历先后无关；按完整字符串序输出较早者为 start */
      const slotA = formatDateTimeWithSpec(
        ds,
        draftStartHour.value,
        draftStartMinute.value,
        draftStartSecond.value,
        dtFormatSpec,
      );
      const slotB = formatDateTimeWithSpec(
        de,
        draftEndHour.value,
        draftEndMinute.value,
        draftEndSecond.value,
        dtFormatSpec,
      );
      const [startOut, endOut] = slotA <= slotB
        ? [slotA, slotB]
        : [slotB, slotA];
      const rangeCommitted: DateTimePickerRangeValue = {
        start: startOut,
        end: endOut,
      };
      selected.commit(rangeCommitted);
      const payload = JSON.stringify({ start: startOut, end: endOut });
      const synthetic = {
        target: { name: name ?? undefined, value: payload },
      } as unknown as Event;
      onChange?.(synthetic);
      closePickerOverlay();
      return;
    }
    const multiCommitted = [...draftDtList.value].sort();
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
    const { mode } = getDateTimePickerDerivatives(props);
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
   * 浮层打开时触发器展示草稿（选日与滚动时间即时可见）；关闭后与受控 `props.value` 一致。
   * 隐藏域始终为已提交值。
   *
   * @returns 供 {@link dateTimePickerDisplayText} / {@link dateTimePickerHasValue} 使用的 raw
   */
  const rawForTriggerDisplay = (): unknown => {
    const { mode, dtFormatSpec } = getDateTimePickerDerivatives(props);
    const committed = selected.read();
    if (!openState.value) return committed;
    if (mode === "single") {
      const day = dtFormatSpec.dateGranularity === "day"
        ? draftDay.value
        : viewDate.value;
      if (day == null) return committed;
      return formatDateTimeWithSpec(
        day,
        draftHour.value,
        draftMinute.value,
        draftSecond.value,
        dtFormatSpec,
      );
    }
    if (mode === "range") {
      const ds = draftStartDay.value;
      const de = draftEndDay.value;
      if (ds == null && de == null) return committed;
      return {
        start: ds != null
          ? formatDateTimeWithSpec(
            ds,
            draftStartHour.value,
            draftStartMinute.value,
            draftStartSecond.value,
            dtFormatSpec,
          )
          : "",
        end: de != null
          ? formatDateTimeWithSpec(
            de,
            draftEndHour.value,
            draftEndMinute.value,
            draftEndSecond.value,
            dtFormatSpec,
          )
          : "",
      };
    }
    const list = draftDtList.value;
    return [...list];
  };

  /**
   * multiple：按「自然日」切换；已存在该日任一条则整日移除，否则用当前时/分追加一条。
   */
  const onSelectMultipleDay = (d: Date) => {
    const { disabledDate, dtFormatSpec } = getDateTimePickerDerivatives(props);
    if (disabledDate(d)) return;
    const hm = formatDateTimeWithSpec(
      d,
      draftHour.value,
      draftMinute.value,
      draftSecond.value,
      dtFormatSpec,
    );
    const list = draftDtList.value;
    const hasDay = list.some((s) => {
      const p = parseDateTimeStringWithSpec(s, dtFormatSpec);
      return p != null && sameCalendarDay(p.day, d);
    });
    if (hasDay) {
      draftDtList.value = list.filter((s) => {
        const p = parseDateTimeStringWithSpec(s, dtFormatSpec);
        return p == null || !sameCalendarDay(p.day, d);
      });
    } else {
      draftDtList.value = [...list, hm].sort();
    }
  };

  /**
   * 打开时按 mode 同步草稿；默认浮层在根节点内 `relative` + `absolute top-full` 锚定（与 {@link DatePicker} 一致）；
   * `panelAttach="viewport"` 时浮层为视口 `fixed` + 几何同步。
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
        await Promise.all([
          ensurePickerCalendarNav(),
          ensurePickerPortalUtils(),
        ]);
        if (resolveFormControlDisabled(props.disabled)) return;
        if (openState.value) return;
        const { mode, dtFormatSpec, disabledDate } =
          getDateTimePickerDerivatives(
            props,
          );
        const raw = selected.read();

        /** 与 DatePicker 一致：合并 signal 写入，降低打开帧与浮层同步叠加时的调度压力 */
        batch(() => {
          /** 无已解析时间部分时，时/分/秒草稿用本地此刻（与 {@link TimePicker} 行为一致） */
          const nowHms = getLocalTimeHourMinuteSecond();
          const [nH, nM, nS] = nowHms;
          if (mode === "single") {
            const rawStr = typeof raw === "string" ? raw : undefined;
            const p = parseDateTimeStringWithSpec(rawStr, dtFormatSpec);
            const base = p?.day ?? new Date();
            let vd = base;
            if (dtFormatSpec.dateGranularity === "year") {
              vd = new Date(base.getFullYear(), 0, 1);
            } else if (dtFormatSpec.dateGranularity === "year-month") {
              vd = new Date(base.getFullYear(), base.getMonth(), 1);
            }
            viewDate.value = vd;
            if (p) {
              draftDay.value = dtFormatSpec.dateGranularity === "day"
                ? p.day
                : vd;
              draftHour.value = p.hour;
              draftMinute.value = p.minute;
              draftSecond.value = p.second;
            } else {
              draftDay.value = dtFormatSpec.dateGranularity === "day"
                ? defaultPickerDayWhenNoValue(base, disabledDate)
                : vd;
              draftHour.value = nH;
              draftMinute.value = nM;
              draftSecond.value = nS;
            }
          } else if (mode === "range") {
            const o = isDateTimeRangeValue(raw) ? raw : {};
            const ps = parseDateTimeStringWithSpec(o.start, dtFormatSpec);
            const pe = parseDateTimeStringWithSpec(o.end, dtFormatSpec);
            draftStartDay.value = ps?.day ?? null;
            draftStartHour.value = ps?.hour ?? nH;
            draftStartMinute.value = ps?.minute ?? nM;
            draftStartSecond.value = ps?.second ?? nS;
            draftEndDay.value = pe?.day ?? null;
            draftEndHour.value = pe?.hour ?? nH;
            draftEndMinute.value = pe?.minute ?? nM;
            draftEndSecond.value = pe?.second ?? nS;
            editingRangeEnd.value = false;
            const view = ps?.day ?? pe?.day ?? new Date();
            viewDate.value = view;
          } else {
            draftDtList.value = isDateTimeStringArray(raw)
              ? [...raw].sort()
              : [];
            draftHour.value = nH;
            draftMinute.value = nM;
            draftSecond.value = nS;
            const first = draftDtList.value[0];
            const fp = parseDateTimeStringWithSpec(first, dtFormatSpec);
            viewDate.value = fp?.day ?? new Date();
          }

          if (dtFormatSpec.dateGranularity === "year") {
            headerPanel.value = "year";
            /** 与 {@link PickerCalendarNav} 的 openYearPanel 一致 */
            yearPageStart.value = yearGridPageStart(
              viewDate.value.getFullYear(),
            );
          } else if (dtFormatSpec.dateGranularity === "year-month") {
            headerPanel.value = "month";
          } else {
            headerPanel.value = "day";
          }
          openState.value = true;
        });
        registerDropdownEsc(closePickerOverlay);
      })();
    });
  };

  /**
   * 打开浮层或切换 range 槽位、草稿变化后：在子树提交后再调度时间列滚动（与 {@link TimePicker} 同因）。
   */
  createEffect(() => {
    if (!openState.value) return;
    const { mode, dtFormatSpec } = getDateTimePickerDerivatives(props);
    void draftHour.value;
    void draftMinute.value;
    void draftSecond.value;
    void draftStartHour.value;
    void draftStartMinute.value;
    void draftStartSecond.value;
    void draftEndHour.value;
    void draftEndMinute.value;
    void draftEndSecond.value;
    void editingRangeEnd.value;
    globalThis.queueMicrotask(() => {
      loadedPickerPortal().schedulePickerTimeDraftColumnsScroll(
        () => outsidePanelEl.current,
        () => {
          const flags = dateTimePickerScrollShowFlags(
            dtFormatSpec.timeGranularity,
          );
          if (mode === "range") {
            const atEnd = editingRangeEnd.value;
            return [
              {
                ...flags,
                hour: atEnd ? draftEndHour.value : draftStartHour.value,
                minute: atEnd ? draftEndMinute.value : draftStartMinute.value,
                second: atEnd ? draftEndSecond.value : draftStartSecond.value,
                stripScope: "default",
              },
            ];
          }
          return [
            {
              ...flags,
              hour: draftHour.value,
              minute: draftMinute.value,
              second: draftSecond.value,
              stripScope: "default",
            },
          ];
        },
      );
    });
  });

  /**
   * 勿再包一层 `return () => { ... }` 且在内层读 `openState`：与 {@link DatePicker} 相同，
   * `insert` 会为每次 getter 重算替换根节点，触发器被卸下表现为面板点不开或闪没。
   * 根 `div`/按钮保持稳定；`openState` 仅驱动 {@link Show} 与函数型 props。
   */
  return (
    <div
      class={() => twMerge("relative inline-block", props.class)}
      data-ui-datetime-picker-root=""
    >
      <input
        type="hidden"
        name={props.name}
        value={() => {
          const { mode } = getDateTimePickerDerivatives(props);
          const raw = selected.read();
          return dateTimePickerHiddenSerialized(mode, raw);
        }}
      />
      <span class="relative block w-full">
        <button
          type="button"
          id={props.id ?? fromFormItem}
          /**
           * 触发器 DOM：点外关闭与几何同步用；`compileSource` 路径须用函数 ref，勿 `ref={triggerRef}` 对象。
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
            const { mode } = getDateTimePickerDerivatives(props);
            const raw = rawForTriggerDisplay();
            const placeholder = props.placeholder ?? m.placeholder;
            return dateTimePickerDisplayText(mode, raw, placeholder, m);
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
              const { mode } = getDateTimePickerDerivatives(props);
              return dateTimePickerHasValue(mode, rawForTriggerDisplay());
            }}
            placeholder={() => props.placeholder ?? m.placeholder}
            text={() => {
              const { mode } = getDateTimePickerDerivatives(props);
              const raw = rawForTriggerDisplay();
              const placeholder = props.placeholder ?? m.placeholder;
              return dateTimePickerDisplayText(mode, raw, placeholder, m);
            }}
          />
          {() => {
            if (
              !props.allowClear || resolveFormControlDisabled(props.disabled)
            ) return null;
            const mm = { ...defaultDateTimePickerMessages, ...props.messages };
            return (
              <FieldClearSlot
                reserve
                as="span"
                visible={() => {
                  const { mode } = getDateTimePickerDerivatives(props);
                  return dateTimePickerHasValue(mode, rawForTriggerDisplay());
                }}
                label={mm.clear}
                onClear={handleClear}
              />
            );
          }}
          {/* 图标外包 span：打开态着色且不依赖整颗按钮因 openState 重建 */}
          <span
            class={() =>
              twMerge(
                "inline-flex shrink-0 items-center justify-center",
                openState.value
                  ? "text-slate-600 dark:text-slate-300"
                  : "text-slate-400 dark:text-slate-500",
              )}
          >
            <IconCalendar
              size={pickerCalendarIconProps(resolvedControlSize).size}
              class={twMerge(
                pickerCalendarIconProps(resolvedControlSize).class,
                "shrink-0",
              )}
            />
          </span>
        </button>
      </span>
      {/* 日期时间浮层：仅 Show 条件挂载，避免根树因 openState 整段 replace */}
      <Show when={openState}>
        {() => {
          const CalendarNav = pickerCalendarNav;
          if (!CalendarNav) return null;
          const { mode, dtFormatSpec, minDate, maxDate, disabledDate } =
            getDateTimePickerDerivatives(props);
          const showSecondCol = dtFormatSpec.timeGranularity === "second" ||
            dtFormatSpec.timeGranularity === "hour-minute-second";
          /** 视口浮层：避开表格等滚动容器的 overflow 裁切 */
          const useViewportPanel = loadedPickerPortal()
            .resolvePickerViewportAttach(
              props.panelAttach,
              triggerRef.current,
            );

          /**
           * 将多选稿中的每条日期时间串解析为自然日，供 {@link PickerCalendarNav} 内层订阅 `draftDtList` 更新高亮。
           *
           * @param items - 与 `draftDtList` 同构的串列表
           */
          const datetimeListToDays = (items: readonly string[]): Date[] => {
            const out: Date[] = [];
            for (const s of items) {
              const p = parseDateTimeStringWithSpec(s, dtFormatSpec);
              if (p != null) out.push(p.day);
            }
            return out;
          };

          return (
            <div
              role="dialog"
              aria-label={m.dialog}
              class={twMerge(
                "pointer-events-auto box-border w-max min-w-[288px] overflow-hidden p-2 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-800 shadow-lg",
                showSecondCol
                  ? "max-w-[min(100vw-1rem,32rem)]"
                  : "max-w-[min(100vw-1rem,28rem)]",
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
                      { panelMinWidth: showSecondCol ? 360 : 288 },
                      viewport ? undefined : { fixedToViewport: false },
                    );
                });
              }}
            >
              {mode === "range" && (
                <div class="flex gap-2 mb-2">
                  <button
                    type="button"
                    class={() => rangeTabCls(!editingRangeEnd.value)}
                    onClick={() => {
                      editingRangeEnd.value = false;
                      const d = draftStartDay.value;
                      if (d != null) viewDate.value = d;
                    }}
                  >
                    {() => {
                      const d = draftStartDay.value;
                      return d != null
                        ? m.startWithValue(
                          formatDateTimeWithSpec(
                            d,
                            draftStartHour.value,
                            draftStartMinute.value,
                            draftStartSecond.value,
                            dtFormatSpec,
                          ),
                        )
                        : m.start;
                    }}
                  </button>
                  <button
                    type="button"
                    class={() => rangeTabCls(editingRangeEnd.value)}
                    onClick={() => {
                      editingRangeEnd.value = true;
                      const d = draftEndDay.value;
                      if (d != null) {
                        viewDate.value = d;
                      }
                    }}
                  >
                    {() => {
                      const d = draftEndDay.value;
                      return d != null
                        ? m.endWithValue(
                          formatDateTimeWithSpec(
                            d,
                            draftEndHour.value,
                            draftEndMinute.value,
                            draftEndSecond.value,
                            dtFormatSpec,
                          ),
                        )
                        : m.end;
                    }}
                  </button>
                </div>
              )}

              <div class="flex flex-col sm:flex-row sm:items-start gap-3">
                <div class="w-full min-w-0 shrink-0 sm:w-[288px] sm:min-w-[288px] sm:max-w-[288px]">
                  <CalendarNav
                    viewDate={viewDate}
                    panelMode={headerPanel}
                    yearPageStart={yearPageStart}
                    minDate={minDate}
                    maxDate={maxDate}
                    dateGranularity={dtFormatSpec.dateGranularity}
                    messages={m.calendarNav}
                    selectedDate={mode === "single"
                      ? (draftDay.value ?? undefined)
                      : undefined}
                    selectedDaySignal={mode === "single" ? draftDay : undefined}
                    rangeStartSignal={mode === "range"
                      ? draftStartDay
                      : undefined}
                    rangeEndSignal={mode === "range" ? draftEndDay : undefined}
                    rangeDatetimeActiveEndSignal={mode === "range"
                      ? editingRangeEnd
                      : undefined}
                    daySelectionMode={mode === "multiple"
                      ? "multiple"
                      : "single"}
                    selectedDates={undefined}
                    multipleItemsSignal={mode === "multiple"
                      ? draftDtList
                      : undefined}
                    multipleItemsToDays={mode === "multiple"
                      ? datetimeListToDays
                      : undefined}
                    onSelectDay={(d) => {
                      if (mode === "single") draftDay.value = d;
                      else if (mode === "range") {
                        if (editingRangeEnd.value) draftEndDay.value = d;
                        else draftStartDay.value = d;
                      } else onSelectMultipleDay(d);
                    }}
                    disabledDate={disabledDate}
                  />
                </div>
                <DateTimePickerTimeStrip
                  mode={mode}
                  dtFormatSpec={dtFormatSpec}
                  editingRangeEnd={editingRangeEnd}
                  draftHour={draftHour}
                  draftMinute={draftMinute}
                  draftSecond={draftSecond}
                  draftStartHour={draftStartHour}
                  draftStartMinute={draftStartMinute}
                  draftStartSecond={draftStartSecond}
                  draftEndHour={draftEndHour}
                  draftEndMinute={draftEndMinute}
                  draftEndSecond={draftEndSecond}
                  labels={stripLabels}
                />
              </div>
              <div class="flex justify-end gap-2 mt-2 pt-2 border-t border-slate-200 dark:border-slate-600">
                <button
                  type="button"
                  disabled={() => {
                    const { mode: m, dtFormatSpec: spec } =
                      getDateTimePickerDerivatives(props);
                    if (m === "single") {
                      return spec.dateGranularity === "day"
                        ? draftDay.value == null
                        : false;
                    }
                    if (m === "range") {
                      return draftStartDay.value == null ||
                        draftEndDay.value == null;
                    }
                    return false;
                  }}
                  class={() => {
                    const { mode: m, dtFormatSpec: spec } =
                      getDateTimePickerDerivatives(props);
                    const can = m === "single"
                      ? (spec.dateGranularity === "day"
                        ? draftDay.value != null
                        : true)
                      : m === "range"
                      ? draftStartDay.value != null &&
                        draftEndDay.value != null
                      : true;
                    return twMerge(
                      "px-3 py-1.5 text-sm rounded text-white",
                      can
                        ? "bg-blue-600 hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-600"
                        : "cursor-not-allowed bg-slate-300 dark:bg-slate-600",
                    );
                  }}
                  onClick={handleConfirm}
                >
                  {m.confirm}
                </button>
                <button
                  type="button"
                  class="px-3 py-1.5 text-sm rounded border border-slate-300 dark:border-slate-600 hover:bg-slate-100 dark:hover:bg-slate-700"
                  onClick={handleCancel}
                >
                  {m.cancel}
                </button>
              </div>
            </div>
          );
        }}
      </Show>
    </div>
  );
}
