/** @jsxImportSource @dreamer/view */
/**
 * 富文本全屏要离开正文的层叠上下文，否则顶栏 flex + z-index 会挡住工具栏。
 */
import "./happy-dom-setup.ts";
import { describe, expect, it } from "@dreamer/test";
import { mount } from "@dreamer/view";
import { Modal } from "../../src/desktop/feedback/Modal.tsx";
import { RichTextEditor } from "../../src/shared/form/RichTextEditor.tsx";

function turn(): Promise<void> {
  return new Promise((resolve) => {
    queueMicrotask(() => resolve());
  });
}

describe("RichTextEditor fullscreen", () => {
  it("全屏挂到 body，退出后回到原位", async () => {
    const shell = document.createElement("div");
    const header = document.createElement("div");
    header.style.zIndex = "50";
    const slot = document.createElement("div");
    shell.append(header, slot);
    document.body.appendChild(shell);
    const stop = mount(
      () => <RichTextEditor toolbarPreset="simple" />,
      slot,
    );
    try {
      await turn();
      const root = slot.querySelector("[id$='-root']") as HTMLElement | null;
      if (!root) throw new Error("editor root missing");
      const button = root.querySelector(
        'button[aria-label="全屏"]',
      ) as HTMLButtonElement | null;
      if (!button) throw new Error("fullscreen button missing");
      button.click();
      await turn();
      expect(root.classList.contains("rte-fullscreen")).toBe(true);
      expect(root.parentNode).toBe(document.body);
      expect(root.style.zIndex).toBe("200");
      expect(Number.parseFloat(root.style.borderRadius)).toBe(0);
      const exit = document.body.querySelector(
        'button[aria-label="退出全屏"]',
      ) as HTMLButtonElement | null;
      if (!exit) throw new Error("exit button missing");
      exit.click();
      await turn();
      expect(root.classList.contains("rte-fullscreen")).toBe(false);
      expect(root.parentNode).toBe(slot);
      expect(root.style.zIndex).toBe("");
      expect(root.style.borderRadius).toBe("");
    } finally {
      stop();
      shell.remove();
    }
  });

  it("在弹窗里全屏时盖住遮罩", async () => {
    const modal = document.createElement("div");
    modal.setAttribute("data-ui-modal-panel", "");
    modal.style.zIndex = "300";
    const slot = document.createElement("div");
    modal.append(slot);
    document.body.appendChild(modal);
    const stop = mount(
      () => <RichTextEditor toolbarPreset="simple" />,
      slot,
    );
    try {
      await turn();
      const root = slot.querySelector("[id$='-root']") as HTMLElement | null;
      if (!root) throw new Error("editor root missing");
      const button = root.querySelector(
        'button[aria-label="全屏"]',
      ) as HTMLButtonElement | null;
      if (!button) throw new Error("fullscreen button missing");
      button.click();
      await turn();
      expect(root.parentNode).toBe(document.body);
      expect(root.style.zIndex).toBe("320");
      const exit = document.body.querySelector(
        'button[aria-label="退出全屏"]',
      ) as HTMLButtonElement | null;
      if (!exit) throw new Error("exit button missing");
      exit.click();
      await turn();
      expect(root.parentNode).toBe(slot);
      expect(root.style.zIndex).toBe("");
    } finally {
      stop();
      modal.remove();
    }
  });

  it("真实弹窗里全屏盖住遮罩", async () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const stop = mount(
      () => (
        <Modal open title="编辑公司信息">
          <RichTextEditor toolbarPreset="simple" />
        </Modal>
      ),
      host,
    );
    try {
      await turn();
      await turn();
      const panel = document.querySelector(
        "[data-ui-modal-panel]",
      ) as HTMLElement | null;
      if (!panel) throw new Error("modal panel missing");
      const root = panel.querySelector("[id$='-root']") as HTMLElement | null;
      if (!root) throw new Error("editor root missing");
      const button = root.querySelector(
        'button[aria-label="全屏"]',
      ) as HTMLButtonElement | null;
      if (!button) throw new Error("fullscreen button missing");
      const panelZ = Number.parseInt(panel.style.zIndex, 10);
      button.click();
      await turn();
      expect(root.parentNode).toBe(document.body);
      const editorZ = Number.parseInt(root.style.zIndex, 10);
      expect(editorZ).toBeGreaterThan(panelZ);
      expect(editorZ).toBe(panelZ + 20);
    } finally {
      stop();
      host.remove();
    }
  });
});
