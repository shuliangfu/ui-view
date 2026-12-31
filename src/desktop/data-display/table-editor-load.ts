/**
 * 表格单元格里的数字、日期、时间编辑器。
 * 只读表格不加载它们；双击进入对应列之前再 `await ensureTableEditor`。
 * 本文件只有 `import()`，静态图里没有这些控件。
 */

type InputNumberCmp = typeof import("../form/InputNumber.tsx").InputNumber;
type DatePickerCmp = typeof import("../form/DatePicker.tsx").DatePicker;
type TimePickerCmp = typeof import("../form/TimePicker.tsx").TimePicker;

export type TableEditorKind = "number" | "date" | "time";

export const tableEditors: {
  InputNumber?: InputNumberCmp;
  DatePicker?: DatePickerCmp;
  TimePicker?: TimePickerCmp;
} = {};

const inflight = new Map<TableEditorKind, Promise<void>>();

function ready(kind: TableEditorKind): boolean {
  if (kind === "number") return tableEditors.InputNumber != null;
  if (kind === "date") return tableEditors.DatePicker != null;
  return tableEditors.TimePicker != null;
}

async function loadKind(kind: TableEditorKind): Promise<void> {
  if (kind === "number") {
    const m = await import("../form/InputNumber.tsx");
    tableEditors.InputNumber = m.InputNumber;
    return;
  }
  if (kind === "date") {
    const m = await import("../form/DatePicker.tsx");
    tableEditors.DatePicker = m.DatePicker;
    return;
  }
  const m = await import("../form/TimePicker.tsx");
  tableEditors.TimePicker = m.TimePicker;
}

/** 按列类型加载一个编辑器。已经在缓存里时立刻结束。 */
export function ensureTableEditor(kind: TableEditorKind): Promise<void> {
  if (ready(kind)) return Promise.resolve();
  const existing = inflight.get(kind);
  if (existing) return existing;
  const task = loadKind(kind).finally(() => {
    inflight.delete(kind);
  });
  inflight.set(kind, task);
  return task;
}
