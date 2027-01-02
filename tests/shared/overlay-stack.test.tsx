/** @jsxImportSource @dreamer/view */
/**
 * 全屏和底部浮层不要被顶栏或弹窗遮罩盖住，页面小浮层也不要盖住弹窗。
 */
import "./happy-dom-setup.ts";
import { describe, expect, it } from "@dreamer/test";
import { mount } from "@dreamer/view";
import { DataPanel } from "../../src/desktop/data-display/DataPanel.tsx";
import { DataView } from "../../src/desktop/data-display/DataView.tsx";
import { Modal } from "../../src/desktop/feedback/Modal.tsx";
import { FloatButton } from "../../src/shared/basic/FloatButton.tsx";
import { MarkdownEditor } from "../../src/shared/form/MarkdownEditor.tsx";
import { FloatingPanel } from "../../src/mobile/feedback/FloatingPanel.tsx";
import { ShareSheet } from "../../src/mobile/feedback/ShareSheet.tsx";
import { NumberKeyboard } from "../../src/mobile/form/NumberKeyboard.tsx";

function turn(): Promise<void> {
  return new Promise((resolve) => {
    queueMicrotask(() => resolve());
  });
}

function click(selector: string): HTMLElement {
  const el = document.querySelector(selector);
  if (!(el instanceof HTMLElement)) throw new Error(`missing ${selector}`);
  el.click();
  return el;
}

describe("overlay stack", () => {
  it("Markdown 全屏挂到 body，弹窗里盖住遮罩", async () => {
    const shell = document.createElement("div");
    const header = document.createElement("div");
    header.style.zIndex = "50";
    const slot = document.createElement("div");
    shell.append(header, slot);
    document.body.appendChild(shell);
    const stop = mount(
      () => <MarkdownEditor id="md-stack" allowFullscreen preview="off" />,
      slot,
    );
    try {
      await turn();
      const root = slot.querySelector("[id$='-md-editor-root']") as
        | HTMLElement
        | null;
      if (!root) throw new Error("markdown root missing");
      click('button[aria-label="全屏编辑"]');
      await turn();
      expect(root.classList.contains("md-editor-fullscreen")).toBe(true);
      expect(root.parentNode).toBe(document.body);
      expect(root.style.zIndex).toBe("200");
      expect(Number.parseFloat(root.style.borderRadius)).toBe(0);
      click('button[aria-label="退出全屏"]');
      await turn();
      expect(root.parentNode).toBe(slot);
      expect(root.style.zIndex).toBe("");
      expect(root.classList.contains("md-editor-fullscreen")).toBe(false);
    } finally {
      stop();
      shell.remove();
    }
  });

  it("Markdown 在真实弹窗里全屏盖住遮罩", async () => {
    const stop = mount(
      () => (
        <Modal open title="编辑">
          <MarkdownEditor id="md-modal" allowFullscreen preview="off" />
        </Modal>
      ),
      document.body,
    );
    try {
      await turn();
      await turn();
      const root = document.querySelector("[id$='-md-editor-root']") as
        | HTMLElement
        | null;
      const panel = document.querySelector("[data-ui-modal-panel]") as
        | HTMLElement
        | null;
      if (!root || !panel) throw new Error("markdown modal missing");
      const panelZ = Number.parseInt(panel.style.zIndex, 10);
      click('button[aria-label="全屏编辑"]');
      await turn();
      expect(root.parentNode).toBe(document.body);
      expect(Number.parseInt(root.style.zIndex, 10)).toBe(panelZ + 20);
    } finally {
      stop();
    }
  });

  it("DataView 全屏挂到 body，自己的弹窗仍在全屏壳上面", async () => {
    const slot = document.createElement("div");
    document.body.appendChild(slot);
    const stop = mount(
      () => (
        <DataView
          panelKey="stack-dv-page"
          title="用户"
          data={{ id: "1", name: "Ada" }}
          view={{ props: [{ prop: "name", label: "姓名" }] }}
          form={{ props: [{ prop: "name", label: "姓名" }] }}
        />
      ),
      slot,
    );
    try {
      await turn();
      await turn();
      const shell = document.querySelector(
        "[data-testid='dv-shell']",
      ) as HTMLElement | null;
      if (!shell) throw new Error("dv shell missing");
      click("[data-testid='dv-fullscreen']");
      await turn();
      expect(shell.parentNode).toBe(document.body);
      expect(shell.style.zIndex).toBe("200");
      expect(shell.className.includes("dp-fs")).toBe(true);
      click("[data-testid='dv-update']");
      await turn();
      await turn();
      const dialog = document.querySelector(
        "[role='dialog'][data-ui-modal-panel]",
      ) as HTMLElement | null;
      if (!dialog) throw new Error("form modal missing");
      expect(Number.parseInt(dialog.style.zIndex, 10)).toBeGreaterThan(200);
      click("[data-testid='dv-fullscreen']");
      await turn();
      expect(shell.parentNode).not.toBe(document.body);
      expect(shell.style.zIndex).toBe("");
    } finally {
      stop();
      slot.remove();
    }
  });

  it("DataView 在浮层里全屏盖住遮罩，编辑弹窗再高一档", async () => {
    const host = document.createElement("div");
    host.setAttribute("data-ui-modal-panel", "");
    host.style.zIndex = "300";
    document.body.appendChild(host);
    const stop = mount(
      () => (
        <DataView
          panelKey="stack-dv-host"
          title="用户"
          data={{ id: "1", name: "Ada" }}
          view={{ props: [{ prop: "name", label: "姓名" }] }}
          form={{ props: [{ prop: "name", label: "姓名" }] }}
        />
      ),
      host,
    );
    try {
      await turn();
      await turn();
      const shell = document.querySelector(
        "[data-testid='dv-shell']",
      ) as HTMLElement | null;
      if (!shell) throw new Error("dv shell missing");
      click("[data-testid='dv-fullscreen']");
      await turn();
      expect(shell.parentNode).toBe(document.body);
      expect(shell.style.zIndex).toBe("320");
      click("[data-testid='dv-update']");
      await turn();
      await turn();
      const dialogs = [
        ...document.querySelectorAll("[role='dialog'][data-ui-modal-panel]"),
      ];
      const dialog = dialogs.find((el) => el !== host) as
        | HTMLElement
        | undefined;
      if (!dialog) throw new Error("form modal missing");
      expect(Number.parseInt(dialog.style.zIndex, 10)).toBe(340);
    } finally {
      stop();
      host.remove();
    }
  });

  it("DataPanel 全屏挂到 body，不再用会压过弹窗的 !z-[9999]", async () => {
    const slot = document.createElement("div");
    document.body.appendChild(slot);
    const stop = mount(
      () => (
        <DataPanel
          panelKey="stack-dp-page"
          title="用户"
          columns={[{ prop: "name", label: "姓名" }]}
          data={[{ id: "1", name: "Ada" }]}
          form={{ props: [{ prop: "name", label: "姓名" }] }}
        />
      ),
      slot,
    );
    try {
      await turn();
      await turn();
      const shell = document.querySelector(
        "[data-testid='dp-shell']",
      ) as HTMLElement | null;
      if (!shell) throw new Error("dp shell missing");
      click("[data-testid='dp-fullscreen']");
      await turn();
      expect(shell.parentNode).toBe(document.body);
      expect(shell.style.zIndex).toBe("200");
      expect(shell.className.includes("!z-[9999]")).toBe(false);
    } finally {
      stop();
      slot.remove();
    }
  });

  it("底部浮层写行内 z-index 300，悬浮按钮低于全屏", async () => {
    const stop = mount(
      () => (
        <div>
          <FloatingPanel open>面板</FloatingPanel>
          <ShareSheet
            open
            options={[{ key: "copy", label: "复制" }]}
          />
          <NumberKeyboard open />
          <FloatButton />
        </div>
      ),
      document.body,
    );
    try {
      await turn();
      const panel = document.querySelector(
        "[data-ui-layer='floating-panel']",
      ) as HTMLElement | null;
      const share = document.querySelector(
        "[data-ui-layer='share-sheet']",
      ) as HTMLElement | null;
      const keyboard = document.querySelector(
        "[data-ui-layer='number-keyboard']",
      ) as HTMLElement | null;
      const fab = document.querySelector(
        "button[aria-label='悬浮按钮']",
      )?.parentElement as HTMLElement | null;
      if (!panel || !share || !keyboard || !fab) {
        throw new Error("overlay missing");
      }
      expect(panel.style.zIndex).toBe("300");
      expect(share.style.zIndex).toBe("300");
      expect(keyboard.style.zIndex).toBe("300");
      expect(fab.style.zIndex).toBe("160");
    } finally {
      stop();
    }
  });
});
