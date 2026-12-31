/** @jsxImportSource @dreamer/view */
/**
 * Image：主图失败后换 compatSrc，这张再失败才用 fallbackSrc 或内置占位。
 *
 * happy-dom 的 img 默认 complete 且 naturalWidth 为 0，组件会当成已经失败。
 * 这里改成「还在加载」，失败只由测试派发的 error 触发。
 * 函数 ref 在节点入文档前会排到微任务，所以派发事件前要先让出一次。
 */
import "./happy-dom-setup.ts";
import { describe, expect, it } from "@dreamer/test";
import { mount } from "@dreamer/view";
import { Image } from "../../src/shared/data-display/Image.tsx";

/**
 * 图片查看器预取用 `new Image()`。happy-dom 的构造函数在 window 上，
 * Deno 的 globalThis 没有。与 image-viewer-reopen 测试同一补法。
 */
const happyWindow = document.defaultView;
if (happyWindow != null) {
  (globalThis as unknown as { Image: typeof happyWindow.Image }).Image =
    happyWindow.Image;
}

const PRIMARY = "https://img.example/photo.avif";
const COMPAT = "https://img.example/photo.webp";
const FALLBACK = "https://img.example/fallback.png";

function installPendingImage(): {
  setPixels: (n: number) => void;
  restore: () => void;
} {
  const view = document.defaultView;
  if (!view) throw new Error("happy-dom window missing");
  const proto = view.HTMLImageElement.prototype;
  const prev = {
    complete: Object.getOwnPropertyDescriptor(proto, "complete"),
    naturalWidth: Object.getOwnPropertyDescriptor(proto, "naturalWidth"),
    naturalHeight: Object.getOwnPropertyDescriptor(proto, "naturalHeight"),
  };
  let pixels = 0;
  Object.defineProperty(proto, "complete", {
    configurable: true,
    get: () => false,
  });
  Object.defineProperty(proto, "naturalWidth", {
    configurable: true,
    get: () => pixels,
  });
  Object.defineProperty(proto, "naturalHeight", {
    configurable: true,
    get: () => pixels,
  });
  return {
    setPixels(n: number) {
      pixels = n;
    },
    restore() {
      for (const [key, desc] of Object.entries(prev)) {
        if (desc) Object.defineProperty(proto, key, desc);
      }
    },
  };
}

/** 让出当前微任务，等 ref 挂上 error 监听，并放开上一轮失败锁。 */
function turn(): Promise<void> {
  return new Promise((resolve) => {
    queueMicrotask(() => resolve());
  });
}

/**
 * 预览是点击后才动态载入的图片查看器，地址写在隐藏缓冲层上，点击当帧还没有。
 * 双缓冲有两张 img，取 src 对得上的那张。
 */
function shownSrc(el: HTMLImageElement): string {
  return el.getAttribute("src") || el.src || "";
}

async function waitForViewerSrc(expected: string): Promise<HTMLImageElement> {
  for (let i = 0; i < 40; i++) {
    await turn();
    const nodes = document.querySelectorAll("[role=dialog] img");
    for (const node of nodes) {
      const el = node as HTMLImageElement;
      if (shownSrc(el) === expected) return el;
    }
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  throw new Error(`viewer did not show ${expected}`);
}

/** 确认这段时间里查看器没有被打开。动态导入是异步的，只等一个微任务会漏掉。 */
async function assertViewerStaysClosed(): Promise<void> {
  for (let i = 0; i < 12; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  expect(document.querySelector("[role=dialog]")).toBe(null);
}

function fail(img: HTMLImageElement): void {
  img.dispatchEvent(new Event("error"));
}

async function withImage(
  render: () => unknown,
  run: (
    img: HTMLImageElement,
    probe: { setPixels: (n: number) => void },
  ) => void | Promise<void>,
): Promise<void> {
  const probe = installPendingImage();
  const host = document.createElement("div");
  document.body.appendChild(host);
  const stop = mount(render as () => never, host);
  try {
    await turn();
    const img = host.querySelector("img");
    if (!img) throw new Error("img missing");
    await run(img as HTMLImageElement, probe);
  } finally {
    stop();
    host.remove();
    document.querySelectorAll("[role=dialog]").forEach((node) => node.remove());
    probe.restore();
  }
}

describe("Image compatSrc", () => {
  it("主图失败后换成 compatSrc，还不到失败占位", async () => {
    await withImage(
      () => (
        <Image
          src={PRIMARY}
          compatSrc={COMPAT}
          fallbackSrc={FALLBACK}
          alt="compat"
        />
      ),
      (img) => {
        expect(img.getAttribute("src")).toBe(PRIMARY);
        fail(img);
        expect(img.getAttribute("src")).toBe(COMPAT);
        expect(img.getAttribute("src") ?? "").not.toContain("image/svg+xml");
      },
    );
  });

  it("compatSrc 再失败才换成 fallbackSrc", async () => {
    await withImage(
      () => (
        <Image
          src={PRIMARY}
          compatSrc={COMPAT}
          fallbackSrc={FALLBACK}
          alt="compat"
        />
      ),
      async (img) => {
        fail(img);
        expect(img.getAttribute("src")).toBe(COMPAT);
        await turn();
        fail(img);
        expect(img.getAttribute("src")).toBe(FALLBACK);
      },
    );
  });

  it("不传 compatSrc 时，一次失败就用内置占位", async () => {
    await withImage(
      () => <Image src={PRIMARY} alt="plain" />,
      (img) => {
        fail(img);
        expect(img.getAttribute("src") ?? "").toContain("data:image/svg+xml");
      },
    );
  });

  it("与 src 相同、空白或 javascript: 的 compatSrc 不启用", async () => {
    await withImage(
      () => <Image src={PRIMARY} compatSrc={PRIMARY} alt="same" />,
      (img) => {
        fail(img);
        expect(img.getAttribute("src") ?? "").toContain("data:image/svg+xml");
      },
    );
    await withImage(
      () => <Image src={PRIMARY} compatSrc="   " alt="blank" />,
      (img) => {
        fail(img);
        expect(img.getAttribute("src") ?? "").toContain("data:image/svg+xml");
      },
    );
    await withImage(
      () => <Image src={PRIMARY} compatSrc="javascript:alert(1)" alt="bad" />,
      (img) => {
        fail(img);
        const src = img.getAttribute("src") ?? "";
        expect(src).toContain("data:image/svg+xml");
        expect(src.startsWith("javascript:")).toBe(false);
      },
    );
  });

  it("预览打开实际显示成功的兼容图", async () => {
    await withImage(
      () => <Image src={PRIMARY} compatSrc={COMPAT} alt="preview" preview />,
      async (img, probe) => {
        fail(img);
        expect(img.getAttribute("src")).toBe(COMPAT);
        probe.setPixels(8);
        img.dispatchEvent(new Event("load"));
        img.click();
        const opened = await waitForViewerSrc(COMPAT);
        const dialog = opened.closest("[role=dialog]") as HTMLElement;
        expect(dialog.style.zIndex).toBe("2147483647");
        expect(img.getAttribute("src")).toBe(COMPAT);
      },
    );
  });

  it("preview 传入大图地址时，查看器打开这张而不是缩略图", async () => {
    const large = "https://img.example/photo-large.jpg";
    await withImage(
      () => <Image src={PRIMARY} alt="thumb" preview={large} />,
      async (img) => {
        expect(img.getAttribute("src")).toBe(PRIMARY);
        img.click();
        const opened = await waitForViewerSrc(large);
        expect(shownSrc(opened)).toBe(large);
        expect(img.getAttribute("src")).toBe(PRIMARY);
      },
    );
  });

  it("缩略图失败时，指定的大图仍然可以打开", async () => {
    const large = "https://img.example/photo-large.jpg";
    await withImage(
      () => <Image src={PRIMARY} alt="thumb" preview={large} />,
      async (img) => {
        fail(img);
        expect(img.getAttribute("src") ?? "").toContain("data:image/svg+xml");
        img.click();
        const opened = await waitForViewerSrc(large);
        expect(shownSrc(opened)).toBe(large);
      },
    );
  });

  it("previewDisabled、失败态和 javascript: 不打开查看器", async () => {
    await withImage(
      () => <Image src={PRIMARY} alt="off" preview previewDisabled />,
      async (img, probe) => {
        probe.setPixels(8);
        img.dispatchEvent(new Event("load"));
        img.click();
        await assertViewerStaysClosed();
      },
    );
    await withImage(
      () => <Image src={PRIMARY} alt="err" preview />,
      async (img) => {
        fail(img);
        img.click();
        await assertViewerStaysClosed();
      },
    );
    await withImage(
      () => <Image src={PRIMARY} alt="bad" preview="javascript:alert(1)" />,
      async (img, probe) => {
        probe.setPixels(8);
        img.dispatchEvent(new Event("load"));
        img.click();
        await assertViewerStaysClosed();
      },
    );
  });
});
