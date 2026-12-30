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
    document.querySelector("[role=dialog]")?.remove();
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
      (img, probe) => {
        fail(img);
        expect(img.getAttribute("src")).toBe(COMPAT);
        probe.setPixels(8);
        img.dispatchEvent(new Event("load"));
        img.click();
        const opened = document.querySelector("[role=dialog] img");
        expect(opened).not.toBe(null);
        expect((opened as HTMLImageElement).getAttribute("src")).toBe(COMPAT);
      },
    );
  });
});
