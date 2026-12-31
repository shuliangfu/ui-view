/** @jsxImportSource @dreamer/view */
/**
 * ImageViewer 保持挂载时，关闭后再打开，主图地址必须写在当前文档里的 img 上。
 *
 * 关闭会卸掉 Portal，对象 ref 仍指着已脱离文档的节点。写 src 的 effect 比新 Portal 先跑，
 * 若把地址写进旧节点，对话框还在，主图却是空的。
 * 主图元素铺满舞台，位图用 scale-down：放得下就原大，比舞台大才缩小，不能再用超过裁切盒的 max-height。
 */
import "./happy-dom-setup.ts";
import { createSignal, mount } from "@dreamer/view";
import { describe, expect, it } from "@dreamer/test";
import {
  ImageViewer,
  viewerContainHit,
  viewerImageClipPath,
} from "../../src/shared/data-display/ImageViewer.tsx";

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
      expect(klass.includes("object-scale-down")).toBe(true);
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

  it("zooms toward the pointer with the mouse wheel", async () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const open = createSignal(true);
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
      await settle();
      const dialog = document.body.querySelector(
        '[role="dialog"]',
      ) as HTMLElement;
      const inner = dialog.querySelector(".origin-center") as HTMLElement;
      const outer = dialog.querySelector(".cursor-grab") as HTMLElement;
      const rect = inner.getBoundingClientRect();
      const clientX = rect.left + rect.width / 2 + 80;
      const clientY = rect.top + rect.height / 2 + 30;
      const WheelEvt = view!.WheelEvent;
      const zoomIn = new WheelEvt("wheel", {
        deltaY: -100,
        bubbles: true,
        cancelable: true,
      });
      Object.defineProperty(zoomIn, "clientX", { value: clientX });
      Object.defineProperty(zoomIn, "clientY", { value: clientY });
      expect(dialog.dispatchEvent(zoomIn)).toBe(false);
      await settle();
      expect(inner.style.transform).toBe("scale(1.25) rotate(0deg)");
      expect(outer.style.transform).toBe("translate(-20px, -7.5px)");

      const onButton = new WheelEvt("wheel", {
        deltaY: -100,
        bubbles: true,
        cancelable: true,
      });
      const button = dialog.querySelector("button") as HTMLButtonElement;
      button.dispatchEvent(onButton);
      await settle();
      expect(inner.style.transform).toBe("scale(1.25) rotate(0deg)");

      const zoomOut = new WheelEvt("wheel", {
        deltaY: 100,
        bubbles: true,
        cancelable: true,
      });
      Object.defineProperty(zoomOut, "clientX", { value: clientX });
      Object.defineProperty(zoomOut, "clientY", { value: clientY });
      dialog.dispatchEvent(zoomOut);
      await settle();
      expect(inner.style.transform).toBe("scale(1) rotate(0deg)");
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

/**
 * 800×600 的舞台里放 400×200 的图：整宽贴齐，上下各留 100。
 * 变换中心在 (400, 300)。
 */
const CONTAIN_LAYOUT = {
  layoutW: 800,
  layoutH: 600,
  naturalW: 400,
  naturalH: 200,
  originX: 400,
  originY: 300,
};

describe("viewerContainHit", () => {
  const base = {
    ...CONTAIN_LAYOUT,
    scale: 1,
    rotationDeg: 0,
  };

  it("treats the letterbox as blank and the bitmap as a hit", () => {
    expect(viewerContainHit(
      base.layoutW,
      base.layoutH,
      base.naturalW,
      base.naturalH,
      base.scale,
      base.rotationDeg,
      base.originX,
      base.originY,
      400,
      40,
    )).toBe("blank");
    expect(viewerContainHit(
      base.layoutW,
      base.layoutH,
      base.naturalW,
      base.naturalH,
      base.scale,
      base.rotationDeg,
      base.originX,
      base.originY,
      400,
      300,
    )).toBe("bitmap");
  });

  it("follows scale and clockwise rotation", () => {
    expect(viewerContainHit(
      base.layoutW,
      base.layoutH,
      base.naturalW,
      base.naturalH,
      2,
      0,
      base.originX,
      base.originY,
      400,
      180,
    )).toBe("bitmap");
    expect(viewerContainHit(
      base.layoutW,
      base.layoutH,
      base.naturalW,
      base.naturalH,
      1,
      90,
      base.originX,
      base.originY,
      400,
      150,
    )).toBe("bitmap");
    expect(viewerContainHit(
      base.layoutW,
      base.layoutH,
      base.naturalW,
      base.naturalH,
      1,
      90,
      base.originX,
      base.originY,
      750,
      300,
    )).toBe("blank");
  });

  it("does not call an unscanned image blank", () => {
    expect(viewerContainHit(
      0,
      600,
      400,
      200,
      1,
      0,
      400,
      300,
      10,
      10,
    )).toBe("unknown");
  });
});

function pointerAt(target: Element, x: number, y: number): void {
  const Evt = view!.PointerEvent;
  const ev = new Evt("pointerdown", {
    bubbles: true,
    cancelable: true,
    clientX: x,
    clientY: y,
    button: 0,
    pointerId: 1,
    pointerType: "mouse",
  });
  Object.defineProperty(ev, "clientX", { value: x });
  Object.defineProperty(ev, "clientY", { value: y });
  target.dispatchEvent(ev);
}

/** happy-dom 不算真实排版，把主图固定成上面那组 contain 尺寸。 */
function stubContainBox(dialog: HTMLElement): HTMLImageElement {
  const imgs = [...dialog.querySelectorAll("img")] as HTMLImageElement[];
  const img = imgs.find((el) =>
    (el.getAttribute("src") || "").includes("manifold")
  );
  if (img == null) throw new Error("main image missing");
  Object.defineProperty(img, "offsetWidth", {
    configurable: true,
    value: CONTAIN_LAYOUT.layoutW,
  });
  Object.defineProperty(img, "offsetHeight", {
    configurable: true,
    value: CONTAIN_LAYOUT.layoutH,
  });
  Object.defineProperty(img, "naturalWidth", {
    configurable: true,
    value: CONTAIN_LAYOUT.naturalW,
  });
  Object.defineProperty(img, "naturalHeight", {
    configurable: true,
    value: CONTAIN_LAYOUT.naturalH,
  });
  img.getBoundingClientRect = () =>
    ({
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      right: CONTAIN_LAYOUT.layoutW,
      bottom: CONTAIN_LAYOUT.layoutH,
      width: CONTAIN_LAYOUT.layoutW,
      height: CONTAIN_LAYOUT.layoutH,
      toJSON() {
        return {};
      },
    }) as DOMRect;
  return img;
}

describe("ImageViewer maskClosable", () => {
  async function openViewer(maskClosable?: boolean): Promise<{
    dialog: () => HTMLElement;
    closes: () => number;
    stop: () => void;
    host: HTMLElement;
  }> {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const open = createSignal(true);
    let closed = 0;
    const stop = mount(
      () => (
        <ImageViewer
          open={open}
          images={SRC}
          maskClosable={maskClosable}
          onClose={() => {
            closed += 1;
            open.value = false;
          }}
        />
      ),
      host,
    );
    await settle();
    return {
      host,
      stop,
      closes: () => closed,
      dialog: () =>
        document.body.querySelector('[role="dialog"]') as HTMLElement,
    };
  }

  async function cleanup(
    host: HTMLElement,
    stop: () => void,
  ): Promise<void> {
    await settle();
    stop();
    host.remove();
    document.body.querySelectorAll('[role="dialog"]').forEach((el) => {
      el.remove();
    });
  }

  it("stays open when the prop is off", async () => {
    const viewer = await openViewer(false);
    try {
      const dialog = viewer.dialog();
      stubContainBox(dialog);
      const grab = dialog.querySelector(".cursor-grab") as HTMLElement;
      pointerAt(grab, 400, 40);
      await settle();
      expect(viewer.closes()).toBe(0);
      expect(viewer.dialog()).toBeTruthy();
    } finally {
      await cleanup(viewer.host, viewer.stop);
    }
  });

  it("closes on the letterbox and keeps the bitmap, chrome, and buttons", async () => {
    const viewer = await openViewer();
    try {
      const dialog = viewer.dialog();
      const img = stubContainBox(dialog);
      const grab = img.closest(".cursor-grab") as HTMLElement;
      pointerAt(grab, 400, 300);
      await settle();
      expect(viewer.closes()).toBe(0);

      const zoom = dialog.querySelector(
        '[aria-label="放大"]',
      ) as HTMLButtonElement;
      pointerAt(zoom, 10, 10);
      await settle();
      expect(viewer.closes()).toBe(0);

      const stage = grab.parentElement as HTMLElement;
      pointerAt(stage, 400, 300);
      await settle();
      expect(viewer.closes()).toBe(0);

      pointerAt(grab, 400, 40);
      await settle();
      expect(viewer.closes()).toBe(1);
      expect(document.body.querySelector('[role="dialog"]')).toBeNull();
    } finally {
      await cleanup(viewer.host, viewer.stop);
    }
  });

  it("uses the rotated bitmap, so a former side point becomes blank", async () => {
    const viewer = await openViewer();
    try {
      const dialog = viewer.dialog();
      stubContainBox(dialog);
      const grab = dialog.querySelector(".cursor-grab") as HTMLElement;
      pointerAt(grab, 550, 300);
      await settle();
      expect(viewer.closes()).toBe(0);

      const rotate = dialog.querySelector(
        '[aria-label="顺时针旋转"]',
      ) as HTMLButtonElement;
      rotate.dispatchEvent(new view!.MouseEvent("click", { bubbles: true }));
      await settle();
      const inner = dialog.querySelector(".origin-center") as HTMLElement;
      expect(inner.style.transform).toBe("scale(1) rotate(90deg)");

      pointerAt(grab, 400, 150);
      await settle();
      expect(viewer.closes()).toBe(0);

      pointerAt(grab, 550, 300);
      await settle();
      expect(viewer.closes()).toBe(1);
      expect(document.body.querySelector('[role="dialog"]')).toBeNull();
    } finally {
      await cleanup(viewer.host, viewer.stop);
    }
  });
});

describe("viewerImageClipPath", () => {
  it("rounds the natural bitmap and still shrinks one that is larger than the stage", () => {
    expect(viewerImageClipPath(800, 600, 400, 200, 10)).toBe(
      "inset(200px 200px 200px 200px round 10px)",
    );
    expect(viewerImageClipPath(800, 600, 1600, 400, 10)).toBe(
      "inset(200px 0px 200px 0px round 10px)",
    );
    expect(viewerImageClipPath(800, 600, 400, 200, 0)).toBe("");
    expect(viewerImageClipPath(0, 600, 400, 200, 10)).toBe("");
  });
});

describe("ImageViewer rounded", () => {
  async function openRounded(rounded?: boolean): Promise<{
    dialog: () => HTMLElement;
    stop: () => void;
    host: HTMLElement;
  }> {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const open = createSignal(true);
    const stop = mount(
      () => (
        <ImageViewer
          open={open}
          images={SRC}
          rounded={rounded}
          onClose={() => {
            open.value = false;
          }}
        />
      ),
      host,
    );
    await settle();
    return {
      host,
      stop,
      dialog: () =>
        document.body.querySelector('[role="dialog"]') as HTMLElement,
    };
  }

  function stubBitmap(dialog: HTMLElement): HTMLImageElement {
    const img = [...dialog.querySelectorAll("img")].find((el) =>
      (el.getAttribute("src") || "").includes("manifold")
    ) as HTMLImageElement;
    const mount = img.parentElement as HTMLElement;
    Object.defineProperty(mount, "clientWidth", {
      configurable: true,
      value: 800,
    });
    Object.defineProperty(mount, "clientHeight", {
      configurable: true,
      value: 600,
    });
    Object.defineProperty(img, "naturalWidth", {
      configurable: true,
      value: 400,
    });
    Object.defineProperty(img, "naturalHeight", {
      configurable: true,
      value: 200,
    });
    return img;
  }

  async function cleanup(host: HTMLElement, stop: () => void): Promise<void> {
    await settle();
    stop();
    host.remove();
    document.body.querySelectorAll('[role="dialog"]').forEach((el) => {
      el.remove();
    });
  }

  it("clips the opened bitmap to a 10px radius at its natural size", async () => {
    const viewer = await openRounded();
    try {
      const img = stubBitmap(viewer.dialog());
      img.dispatchEvent(new view!.Event("load"));
      await settle();
      expect(img.style.clipPath).toBe(
        "inset(200px 200px 200px 200px round 10px)",
      );
    } finally {
      await cleanup(viewer.host, viewer.stop);
    }
  });

  it("leaves the bitmap square when rounded is false", async () => {
    const viewer = await openRounded(false);
    try {
      const img = stubBitmap(viewer.dialog());
      img.dispatchEvent(new view!.Event("load"));
      await settle();
      expect(img.style.clipPath).toBe("");
    } finally {
      await cleanup(viewer.host, viewer.stop);
    }
  });
});
