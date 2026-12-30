/** @jsxImportSource @dreamer/view */
/**
 * ImageViewer 保持挂载时，关闭后再打开，主图地址必须写在当前文档里的 img 上。
 *
 * 关闭会卸掉 Portal，对象 ref 仍指着已脱离文档的节点。写 src 的 effect 比新 Portal 先跑，
 * 若把地址写进旧节点，对话框还在，主图却是空的。
 * 主图还须用 object-contain 铺满舞台，不能再用超过裁切盒的 max-height。
 */
import "./happy-dom-setup.ts";
import { createSignal, mount } from "@dreamer/view";
import { describe, expect, it } from "@dreamer/test";
import { ImageViewer } from "../../src/shared/data-display/ImageViewer.tsx";

const view = document.defaultView;
if (view != null) {
  (globalThis as unknown as { Image: typeof view.Image }).Image = view.Image;
}

const SRC = "/photos/manifold.avif";

/** 排空 view 的微任务 flush，以及主图 ref 未连接时的重试。 */
async function settle(): Promise<void> {
  for (let i = 0; i < 8; i++) {
    await new Promise<void>((resolve) => {
      queueMicrotask(() => resolve());
    });
  }
}

function dialogImgs(): HTMLImageElement[] {
  const dialog = document.body.querySelector('[role="dialog"]');
  if (dialog == null) return [];
  return [...dialog.querySelectorAll("img")];
}

function shownSrc(img: HTMLImageElement): string {
  return img.getAttribute("src") || "";
}

describe("ImageViewer reopen", () => {
  it("shows the image again after close, contained in the stage", async () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const open = createSignal(false);
    const stop = mount(
      () => (
        <ImageViewer
          open={open}
          images={SRC}
          onClose={() => {
            open.value = false;
          }}
        />
      ),
      host,
    );
    try {
      open.value = true;
      await settle();
      const first = dialogImgs().find((img) =>
        shownSrc(img).includes("manifold.avif")
      );
      if (first == null) {
        throw new Error("first open did not set a connected img src");
      }
      expect(first.isConnected).toBe(true);
      const dialog = document.body.querySelector(
        '[role="dialog"]',
      ) as HTMLElement;
      expect(dialog.parentElement).toBe(document.body);
      expect(dialog.style.position).toBe("fixed");
      expect(dialog.style.zIndex).toBe("2147483647");
      const mask = dialog.firstElementChild as HTMLElement;
      expect(mask.style.backgroundColor).toBe("rgba(0, 0, 0, 0.85)");
      const klass = first.getAttribute("class") || "";
      expect(klass.includes("object-contain")).toBe(true);
      expect(klass.includes("h-full")).toBe(true);
      expect(klass.includes("w-full")).toBe(true);
      expect(first.style.maxHeight).toBe("");
      const stage = first.parentElement;
      const stageClass = stage?.getAttribute("class") || "";
      expect(stageClass.includes("h-full")).toBe(true);
      expect(stageClass.includes("min-h-[50vh]")).toBe(false);
      expect(stage?.style.maxHeight ?? "").toBe("");

      open.value = false;
      await settle();
      expect(document.body.querySelector('[role="dialog"]')).toBeNull();

      open.value = true;
      await settle();
      const reopened = document.body.querySelector('[role="dialog"]');
      expect(reopened).toBeTruthy();
      const second = dialogImgs().find((img) =>
        shownSrc(img).includes("manifold.avif")
      );
      if (second == null) {
        throw new Error("second open left the connected img without src");
      }
      expect(second.isConnected).toBe(true);
    } finally {
      open.value = false;
      await settle();
      stop();
      host.remove();
      document.body.querySelectorAll('[role="dialog"]').forEach((el) => {
        el.remove();
      });
    }
  });
});
