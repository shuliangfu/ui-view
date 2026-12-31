/**
 * 富文本工具栏上的弹层和取色器。编辑区先出来，点到对应命令再加载。
 * 本文件只有 `import()`，静态图里没有 Modal / ColorPicker。
 */

type ModalCmp = typeof import("../../desktop/feedback/Modal.tsx").Modal;
type ColorPickerCmp = typeof import("./ColorPicker.tsx").ColorPicker;

export let rteModal: ModalCmp | undefined;
export let rteColorPicker: ColorPickerCmp | undefined;

let modalInflight: Promise<void> | undefined;
let colorInflight: Promise<void> | undefined;

export function ensureRteModal(): Promise<void> {
  if (rteModal) return Promise.resolve();
  modalInflight ??= import("../../desktop/feedback/Modal.tsx").then((m) => {
    rteModal = m.Modal;
  });
  return modalInflight;
}

export function ensureRteColorPicker(): Promise<void> {
  if (rteColorPicker) return Promise.resolve();
  colorInflight ??= import("./ColorPicker.tsx").then((m) => {
    rteColorPicker = m.ColorPicker;
  });
  return colorInflight;
}
