/** @jsxImportSource @dreamer/view */
/**
 * Carousel：某一张主图失败后换 compatImages 同一下标，再失败才用内置占位。
 */
import "./happy-dom-setup.ts";
import { describe, expect, it } from "@dreamer/test";
import { mount } from "@dreamer/view";
import { Carousel } from "../../src/shared/data-display/Carousel.tsx";

const PRIMARY = "https://img.example/slide.avif";
const OTHER = "https://img.example/other.avif";
const COMPAT = "https://img.example/slide.webp";

function turn(): Promise<void> {
  return new Promise((resolve) => {
    queueMicrotask(() => resolve());
  });
}

function fail(img: HTMLImageElement): void {
  img.dispatchEvent(new Event("error"));
}

async function withCarousel(
  render: () => unknown,
  run: (imgs: HTMLImageElement[]) => void | Promise<void>,
): Promise<void> {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const stop = mount(render as () => never, host);
  try {
    await turn();
    const imgs = [...host.querySelectorAll("img")] as HTMLImageElement[];
    if (imgs.length === 0) throw new Error("img missing");
    await run(imgs);
  } finally {
    stop();
    host.remove();
  }
}

describe("Carousel compatImages", () => {
  it("主图失败后换成同一下标的兼容地址，还不到内置占位", async () => {
    await withCarousel(
      () => (
        <Carousel
          images={[PRIMARY]}
          compatImages={[COMPAT]}
          infinite={false}
          arrows={false}
          dots={false}
        />
      ),
      (imgs) => {
        expect(imgs[0].getAttribute("src")).toBe(PRIMARY);
        fail(imgs[0]);
        expect(imgs[0].getAttribute("src")).toBe(COMPAT);
        expect(imgs[0].getAttribute("src") ?? "").not.toContain(
          "image/svg+xml",
        );
      },
    );
  });

  it("兼容图再失败才换成内置占位", async () => {
    await withCarousel(
      () => (
        <Carousel
          images={[PRIMARY]}
          compatImages={[COMPAT]}
          infinite={false}
          arrows={false}
          dots={false}
        />
      ),
      async (imgs) => {
        fail(imgs[0]);
        expect(imgs[0].getAttribute("src")).toBe(COMPAT);
        await turn();
        fail(imgs[0]);
        expect(imgs[0].getAttribute("src") ?? "").toContain(
          "data:image/svg+xml",
        );
      },
    );
  });

  it("不传 compatImages 时，一次失败就用内置占位", async () => {
    await withCarousel(
      () => (
        <Carousel
          images={[PRIMARY]}
          infinite={false}
          arrows={false}
          dots={false}
        />
      ),
      (imgs) => {
        fail(imgs[0]);
        expect(imgs[0].getAttribute("src") ?? "").toContain(
          "data:image/svg+xml",
        );
      },
    );
  });

  it("与主图相同、空白或 javascript: 的兼容地址不启用", async () => {
    for (const compat of [PRIMARY, "   ", "javascript:alert(1)"]) {
      await withCarousel(
        () => (
          <Carousel
            images={[PRIMARY]}
            compatImages={[compat]}
            infinite={false}
            arrows={false}
            dots={false}
          />
        ),
        (imgs) => {
          fail(imgs[0]);
          expect(imgs[0].getAttribute("src") ?? "").toContain(
            "data:image/svg+xml",
          );
        },
      );
    }
  });

  it("只替换失败的那一张，其它张仍用自己的主图", async () => {
    await withCarousel(
      () => (
        <Carousel
          images={[PRIMARY, OTHER]}
          compatImages={[COMPAT, ""]}
          infinite={false}
          arrows={false}
          dots={false}
        />
      ),
      (imgs) => {
        const first = imgs.find((img) => img.getAttribute("src") === PRIMARY);
        const second = imgs.find((img) => img.getAttribute("src") === OTHER);
        if (!first || !second) throw new Error("slides missing");
        fail(first);
        expect(first.getAttribute("src")).toBe(COMPAT);
        expect(second.getAttribute("src")).toBe(OTHER);
      },
    );
  });
});
