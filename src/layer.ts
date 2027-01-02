/**
 * 视口浮层层级。谁压谁只改这一份。数字越大越靠上。
 *
 * 同一档里，后挂到 `document.body` 的盖住先挂的。
 * 组件内部的 `z-10`（标题、箭头、表格吸顶、轮播按钮）不是视口浮层，不在这里。
 *
 * 有几处 Tailwind 类必须写成完整字面量，扫描器才生成 CSS，数字要和这里一致：
 * 富文本页面全屏 `z-[200]`、选择器 `z-1070`、引导 `z-[1100]`、
 * 数据面板全屏 `!z-[9999]`、Markdown 全屏 `z-9999`。
 * 这些层的生效值优先用行内 `z-index`（不依赖扫描）。
 */

const modalTier = 300;
const fullscreenTier = 9999;
const menuTier = 99999;
const popoverTier = 100000;
/** 有符号 32 位上限，压过页面上其它浮层 */
const topTier = 2147483647;

export const layer = {
  /** 回到顶部 */
  backTop: 100,
  /** 移动端 Portal 宿主，叠在页面上，低于弹窗 */
  mobilePortalHost: 120,
  /** 移动端下拉菜单条（在 Portal 宿主里展开时） */
  dropdownMenu: 130,
  /**
   * 富文本在页面里全屏。
   * 低于弹窗，插入链接、图片、表格的弹层仍盖在编辑器上。
   */
  rteFullscreen: 200,
  /** 弹窗 */
  modal: modalTier,
  /** 抽屉。与弹窗同档 */
  drawer: modalTier,
  /** 底部面板 */
  sheet: modalTier,
  /** 动作面板 */
  actionSheet: modalTier,
  /** 分享面板 */
  shareSheet: modalTier,
  /** 可拖高的浮动面板 */
  floatingPanel: modalTier,
  /** 数字键盘 */
  numberKeyboard: modalTier,
  /** 固钉挂到 body */
  affix: 1030,
  /** 选择器、日期、取色面板的 Tailwind 档（`z-1070`）。挂到 body 的行内层见 `pickerOverlay` */
  picker: 1070,
  /** 漫游式引导 */
  tour: 1100,
  /** 弹窗自己的全屏 */
  modalFullscreen: fullscreenTier,
  /** 数据面板全屏 */
  dataPanelFullscreen: fullscreenTier,
  /** Markdown 编辑器全屏 */
  markdownFullscreen: fullscreenTier,
  /** 桌面下拉菜单 */
  dropdown: menuTier,
  /** 右键菜单 */
  contextMenu: menuTier,
  /** 文字提示、气泡确认、弹出框 */
  popover: popoverTier,
  /** 选择器挂到 body 后的行内层，与提示同档 */
  pickerOverlay: popoverTier,
  /** 全局提示 */
  message: topTier,
  /** 通知 */
  notification: topTier,
  /** 轻提示 */
  toast: topTier,
  /** 图片预览 */
  imageViewer: topTier,
} as const;

export type LayerName = keyof typeof layer;

/**
 * 富文本全屏相对所在浮层再抬多少。
 * 只在编辑器位于弹窗、抽屉等浮层里时使用。
 */
export const layerGap = {
  /** 全屏壳比所在浮层高这么多，才能盖住那层遮罩 */
  rteFullscreenAboveHost: 20,
  /**
   * 全屏壳已经高于弹窗时，编辑器自己的弹层再高这么多。
   * 两档加起来仍低于 {@link layer.popover}，提示和取色不会被挡住。
   */
  rteDialogAboveFullscreen: 20,
} as const;

function isOverlayHost(el: HTMLElement): boolean {
  return el.hasAttribute("data-ui-modal-panel") ||
    el.hasAttribute("data-ui-layer");
}

/** 读浮层根节点的 z-index。行内优先；没有数字时按弹窗档算。 */
function readOverlayZ(el: HTMLElement): number {
  const inline = Number.parseInt(el.style?.zIndex ?? "", 10);
  if (Number.isFinite(inline) && inline > 0) return inline;
  try {
    const computed = el.ownerDocument?.defaultView?.getComputedStyle?.(el)
      ?.zIndex ?? "";
    const n = Number.parseInt(computed, 10);
    if (Number.isFinite(n) && n > 0) return n;
  } catch {
    /* 部分测试环境没有 getComputedStyle */
  }
  return layer.modal;
}

/**
 * 富文本全屏该用的 z-index。
 * 调用时编辑器还在原父节点下。页面里用 {@link layer.rteFullscreen}；
 * 祖先里有弹窗或带 `data-ui-layer` 的浮层时，抬到那一层之上。
 *
 * @param root - 编辑器根节点
 */
export function rteFullscreenZ(root: HTMLElement): number {
  let hostZ = 0;
  let node = root.parentElement;
  while (node) {
    if (isOverlayHost(node)) hostZ = Math.max(hostZ, readOverlayZ(node));
    node = node.parentElement;
  }
  if (hostZ < layer.modal) return layer.rteFullscreen;
  const raised = hostZ + layerGap.rteFullscreenAboveHost;
  const ceiling = layer.popover - layerGap.rteDialogAboveFullscreen - 1;
  if (raised < layer.popover) return raised;
  return ceiling > hostZ ? ceiling : raised;
}

/**
 * 富文本自己的弹层（链接、图片、表格、导出）。
 * 全屏壳还低于弹窗时用弹窗档；全屏壳已经抬高时，弹层再高一档，避免被编辑器挡住。
 *
 * @param fullscreenZ - {@link rteFullscreenZ} 的结果
 */
export function rteDialogZ(fullscreenZ: number): number {
  if (fullscreenZ < layer.modal) return layer.modal;
  return fullscreenZ + layerGap.rteDialogAboveFullscreen;
}
