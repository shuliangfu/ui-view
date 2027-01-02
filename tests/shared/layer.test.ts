/**
 * 视口浮层层级表：数字从低到高，富文本在弹窗里要抬过遮罩，自己的弹层还要再高一档。
 */
import "./happy-dom-setup.ts";
import { describe, expect, it } from "@dreamer/test";
import {
  layer,
  layerGap,
  rteDialogZ,
  rteFullscreenZ,
} from "../../src/layer.ts";
import { pickerPortalZClass } from "../../src/shared/form/picker-portal-attach.ts";
import { FS_CLS } from "../../src/desktop/data-display/data-panel-chrome.tsx";

describe("layer", () => {
  it("从页面到消息，档位依次升高", () => {
    expect(layer.backTop).toBeLessThan(layer.mobilePortalHost);
    expect(layer.mobilePortalHost).toBeLessThan(layer.dropdownMenu);
    expect(layer.dropdownMenu).toBeLessThan(layer.rteFullscreen);
    expect(layer.rteFullscreen).toBeLessThan(layer.modal);
    expect(layer.modal).toBe(layer.drawer);
    expect(layer.modal).toBe(layer.sheet);
    expect(layer.modal).toBeLessThan(layer.affix);
    expect(layer.affix).toBeLessThan(layer.picker);
    expect(layer.picker).toBeLessThan(layer.tour);
    expect(layer.tour).toBeLessThan(layer.modalFullscreen);
    expect(layer.modalFullscreen).toBe(layer.dataPanelFullscreen);
    expect(layer.modalFullscreen).toBe(layer.markdownFullscreen);
    expect(layer.modalFullscreen).toBeLessThan(layer.dropdown);
    expect(layer.dropdown).toBe(layer.contextMenu);
    expect(layer.dropdown).toBeLessThan(layer.popover);
    expect(layer.popover).toBe(layer.pickerOverlay);
    expect(layer.popover).toBeLessThan(layer.message);
    expect(layer.message).toBe(layer.toast);
    expect(layer.message).toBe(layer.imageViewer);
  });

  it("Tailwind 字面量与配置数字一致", () => {
    expect(pickerPortalZClass).toBe(`z-${layer.picker}`);
    expect(FS_CLS.includes(`z-[${layer.dataPanelFullscreen}]`)).toBe(true);
  });

  it("页面里全屏低于弹窗，弹窗里全屏高于遮罩", () => {
    const page = document.createElement("div");
    document.body.append(page);
    expect(rteFullscreenZ(page)).toBe(layer.rteFullscreen);

    const host = document.createElement("div");
    host.setAttribute("data-ui-layer", "drawer");
    host.style.zIndex = String(layer.drawer);
    const inner = document.createElement("div");
    host.append(inner);
    document.body.append(host);
    const raised = layer.drawer + layerGap.rteFullscreenAboveHost;
    expect(rteFullscreenZ(inner)).toBe(raised);
    expect(rteDialogZ(layer.rteFullscreen)).toBe(layer.modal);
    expect(rteDialogZ(raised)).toBe(raised + layerGap.rteDialogAboveFullscreen);
    expect(rteDialogZ(raised)).toBeLessThan(layer.popover);

    const fullscreenModal = document.createElement("div");
    fullscreenModal.setAttribute("data-ui-modal-panel", "");
    fullscreenModal.style.zIndex = String(layer.modalFullscreen);
    const editor = document.createElement("div");
    fullscreenModal.append(editor);
    document.body.append(fullscreenModal);
    const overFullscreen = layer.modalFullscreen +
      layerGap.rteFullscreenAboveHost;
    expect(rteFullscreenZ(editor)).toBe(overFullscreen);
    expect(rteDialogZ(overFullscreen)).toBeLessThan(layer.popover);

    page.remove();
    host.remove();
    fullscreenModal.remove();
  });
});
