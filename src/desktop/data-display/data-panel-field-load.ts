/**
 * 列表搜索、表单、行内编辑里平时不出现的控件。
 * 调用方在打开对应界面之前 `await ensureFields`，再渲染，避免空控件闪一下。
 * 本文件只有 `import()`，静态图里没有这些控件。
 */
import { createSignal } from "@dreamer/view";

type SelectCmp = typeof import("../form/Select.tsx").Select;
type MultiSelectCmp = typeof import("../form/MultiSelect.tsx").MultiSelect;
type InputNumberCmp = typeof import("../form/InputNumber.tsx").InputNumber;
type DatePickerCmp = typeof import("../form/DatePicker.tsx").DatePicker;
type DateTimePickerCmp =
  typeof import("../form/DateTimePicker.tsx").DateTimePicker;
type SwitchCmp = typeof import("../form/Switch.tsx").Switch;
type TextareaCmp = typeof import("../form/Textarea.tsx").Textarea;

/** 数据列表面板首屏用不到、可以等到打开编辑器再加载的字段 */
export const PANEL_LAZY_KINDS: ReadonlySet<string> = new Set([
  "textarea",
  "multiselect",
  "number",
  "date",
  "datetime",
]);

/** 详情页表单不在首屏，选择和开关也可以等到打开再加载 */
export const VIEW_LAZY_KINDS: ReadonlySet<string> = new Set([
  ...PANEL_LAZY_KINDS,
  "select",
  "switch",
]);

export interface LoadedFields {
  Select?: SelectCmp;
  MultiSelect?: MultiSelectCmp;
  InputNumber?: InputNumberCmp;
  DatePicker?: DatePickerCmp;
  DateTimePicker?: DateTimePickerCmp;
  Switch?: SwitchCmp;
  Textarea?: TextareaCmp;
}

const cache: LoadedFields = {};
const version = createSignal(0);
const inflight = new Map<string, Promise<void>>();

function ready(kind: string): boolean {
  switch (kind) {
    case "select":
      return cache.Select != null;
    case "multiselect":
      return cache.MultiSelect != null;
    case "number":
      return cache.InputNumber != null;
    case "date":
      return cache.DatePicker != null;
    case "datetime":
      return cache.DateTimePicker != null;
    case "switch":
      return cache.Switch != null;
    case "textarea":
      return cache.Textarea != null;
    default:
      return true;
  }
}

async function loadKind(kind: string): Promise<void> {
  switch (kind) {
    case "select": {
      const m = await import("../form/Select.tsx");
      cache.Select = m.Select;
      return;
    }
    case "multiselect": {
      const m = await import("../form/MultiSelect.tsx");
      cache.MultiSelect = m.MultiSelect;
      return;
    }
    case "number": {
      const m = await import("../form/InputNumber.tsx");
      cache.InputNumber = m.InputNumber;
      return;
    }
    case "date": {
      const m = await import("../form/DatePicker.tsx");
      cache.DatePicker = m.DatePicker;
      return;
    }
    case "datetime": {
      const m = await import("../form/DateTimePicker.tsx");
      cache.DateTimePicker = m.DateTimePicker;
      return;
    }
    case "switch": {
      const m = await import("../form/Switch.tsx");
      cache.Switch = m.Switch;
      return;
    }
    case "textarea": {
      const m = await import("../form/Textarea.tsx");
      cache.Textarea = m.Textarea;
      return;
    }
    default:
      return;
  }
}

/** 读一次版本号，加载完成后会让当前渲染重新走一遍 */
export function useLoadedFields(): LoadedFields {
  version.value;
  return cache;
}

/** 这些字段对应的控件是否都已经进缓存 */
export function fieldsReady(kinds: readonly string[]): boolean {
  version.value;
  return kinds.every(ready);
}

/** 字段类型里，允许延迟加载的那一部分（去重，保持出现顺序） */
export function lazyKinds(
  types: Iterable<string | undefined>,
  allow: ReadonlySet<string>,
): string[] {
  const out: string[] = [];
  for (const t of types) {
    if (t && allow.has(t) && !out.includes(t)) out.push(t);
  }
  return out;
}

/** 加载缺的控件。已经在缓存里的立即完成。 */
export function ensureFields(kinds: readonly string[]): Promise<void> {
  const jobs: Promise<void>[] = [];
  for (const kind of kinds) {
    if (ready(kind)) continue;
    let job = inflight.get(kind);
    if (!job) {
      job = loadKind(kind).finally(() => inflight.delete(kind));
      inflight.set(kind, job);
    }
    jobs.push(job);
  }
  if (jobs.length === 0) return Promise.resolve();
  return Promise.all(jobs).then(() => {
    version.value++;
  });
}
