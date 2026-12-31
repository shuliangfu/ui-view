/** WRITTEN-UNRUN. One live ImageViewer example: thumbnails, keyboard, mask, zoom/rotate, transitions. */
import { describe, expect, it } from "@dreamer/test";
import type { Locator, Page } from "npm:playwright@1.59.1";
import { DOCS_BROWSER_CONFIG } from "../helpers.ts";
import { eventually, example, open } from "./driver.ts";

const IMAGES = [
  "https://picsum.photos/id/1/800/600",
  "https://picsum.photos/id/10/800/600",
  "https://picsum.photos/id/100/800/600",
  "https://picsum.photos/id/1000/800/600",
  "https://picsum.photos/id/1001/800/600",
];

const TRANSITIONS = [
  "无动画 (none)",
  "叠化 (fade)",
  "滑动 (slide)",
  "模糊渐入 (blur)",
  "小方格 (mosaic)",
  "缩放切入 (zoom)",
];

const viewer = (p: Page) => p.getByRole("dialog", { name: "图片查看" });

async function waitOpen(p: Page, index: number) {
  const d = viewer(p);
  await eventually(async () => await d.isVisible());
  await eventually(async () =>
    (await d.locator("span").filter({ hasText: `${index + 1} / 5` }).count()) >
      0
  );
}

async function activeSrc(d: Locator) {
  return await d.locator("[role='presentation'] img").evaluateAll((nodes) => {
    const visible = nodes.find((node) => {
      const image = node as HTMLImageElement;
      return getComputedStyle(image).opacity === "1" &&
        image.getAttribute("src");
    }) as HTMLImageElement | undefined;
    return visible?.getAttribute("src") ?? "";
  });
}

/** 外链样图首屏解码经常超过 driver 里的 4 秒。 */
async function eventuallySlow(
  probe: () => boolean | Promise<boolean>,
): Promise<void> {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    if (await probe()) return;
    await new Promise((resolve) => setTimeout(resolve, 40));
  }
  expect(await probe()).toBe(true);
}

async function thumbOpacity(d: Locator, index: number) {
  return await d.getByRole("button", { name: `第 ${index + 1} 张` }).evaluate(
    (node) => getComputedStyle(node).opacity,
  );
}

async function innerTransform(d: Locator) {
  return await d.locator("[role='presentation'] > div").first().evaluate(
    (node) => (node as HTMLElement).style.transform,
  );
}

describe("ImageViewer physical written", () => {
  for (const width of [390, 1280]) {
    it(
      `ImageViewer 缩略图切换 / 放大旋转重置 / 关闭 @${width}`,
      async (t) => {
        const p = await open(t, "/desktop/data-display/image-viewer");
        await p.setViewportSize({ width, height: 900 });
        const root = example(p, "多图切换 + 缩略图");
        // has 必须相对当前按钮；root.locator("img") 从示例根起查，过滤结果会是 0。
        const thumbs = root.locator("button:has(img)");
        expect(await thumbs.count()).toBe(5);
        for (let i = 0; i < IMAGES.length; i++) {
          const shot = thumbs.nth(i).locator("img");
          expect(await shot.getAttribute("src")).toBe(IMAGES[i]);
          expect(await shot.getAttribute("alt")).toBe(`预览 ${i + 1}`);
        }
        await thumbs.nth(1).click();
        await waitOpen(p, 1);
        const d = viewer(p);
        expect(await d.getAttribute("aria-modal")).toBe("true");
        await eventuallySlow(async () =>
          (await activeSrc(d)).includes("picsum.photos/id/10/800/600")
        );
        await eventually(async () => (await thumbOpacity(d, 1)) === "1");
        expect(await thumbOpacity(d, 1)).toBe("1");
        expect(await thumbOpacity(d, 0)).toBe("0.6");

        await d.getByRole("button", { name: "下一张" }).click();
        await waitOpen(p, 2);
        await eventuallySlow(async () =>
          (await activeSrc(d)).includes("picsum.photos/id/100/800/600")
        );
        await eventually(async () => (await thumbOpacity(d, 2)) === "1");
        expect(await thumbOpacity(d, 2)).toBe("1");

        await d.getByRole("button", { name: "上一张" }).click();
        await waitOpen(p, 1);

        await d.getByRole("button", { name: "第 5 张" }).click();
        await waitOpen(p, 4);
        await eventuallySlow(async () =>
          (await activeSrc(d)).includes("picsum.photos/id/1001/800/600")
        );

        await d.getByRole("button", { name: "放大" }).click();
        await eventually(async () =>
          (await innerTransform(d)) === "scale(1.25) rotate(0deg)"
        );
        await d.getByRole("button", { name: "顺时针旋转" }).click();
        await eventually(async () =>
          (await innerTransform(d)) === "scale(1.25) rotate(90deg)"
        );
        await d.getByRole("button", { name: "重置缩放与旋转" }).click();
        await eventually(async () =>
          (await innerTransform(d)) === "scale(1) rotate(0deg)"
        );
        expect(
          await d.getByRole("button", { name: "重置缩放与旋转" }).innerText(),
        )
          .toBe("重置");

        await d.getByRole("button", { name: "关闭" }).click();
        await eventually(async () => await d.count() === 0);
      },
      DOCS_BROWSER_CONFIG,
    );

    it(
      `ImageViewer 打开按钮 / 键盘 / 遮罩关闭 / 切图效果 @${width}`,
      async (t) => {
        const p = await open(t, "/desktop/data-display/image-viewer");
        await p.setViewportSize({ width, height: 900 });
        const root = example(p, "多图切换 + 缩略图");
        for (const label of TRANSITIONS) {
          expect(await root.getByRole("button", { name: label }).count()).toBe(
            1,
          );
        }
        await root.getByRole("button", { name: "打开查看器（当前效果）" })
          .click();
        await waitOpen(p, 0);
        let d = viewer(p);
        await eventuallySlow(async () =>
          (await activeSrc(d)).includes("picsum.photos/id/1/800/600")
        );
        await p.keyboard.press("ArrowRight");
        await waitOpen(p, 1);
        await p.keyboard.press("ArrowLeft");
        await waitOpen(p, 0);
        await p.keyboard.press("Escape");
        await eventually(async () => await d.count() === 0);

        await root.getByRole("button", { name: "滑动 (slide)" }).click();
        await waitOpen(p, 0);
        d = viewer(p);
        await eventuallySlow(async () =>
          (await activeSrc(d)).includes("picsum.photos/id/1/800/600")
        );
        // 空白关闭看的是已解码位图外的落点。尺寸未知时不会关，所以先等 naturalWidth。
        await eventuallySlow(async () =>
          await d.locator("[role='presentation'] img").evaluateAll((nodes) =>
            nodes.some((node) => {
              const image = node as HTMLImageElement;
              return getComputedStyle(image).opacity === "1" &&
                image.naturalWidth > 0;
            })
          )
        );
        const point = await d.locator(".cursor-grab").evaluate((node) => {
          const images = [
            ...node.querySelectorAll("img"),
          ] as HTMLImageElement[];
          const img = images.find((image) =>
            getComputedStyle(image).opacity === "1" && image.naturalWidth > 0
          );
          if (!img) return null;
          const rect = img.getBoundingClientRect();
          const fit = Math.min(
            1,
            rect.width / img.naturalWidth,
            rect.height / img.naturalHeight,
          );
          const drawW = img.naturalWidth * fit;
          const drawH = img.naturalHeight * fit;
          const offX = (rect.width - drawW) / 2;
          const offY = (rect.height - drawH) / 2;
          if (offY > 8) {
            return {
              x: rect.left + rect.width / 2,
              y: rect.top + offY - 6,
            };
          }
          if (offX > 8) {
            return {
              x: rect.left + offX - 6,
              y: rect.top + rect.height * 0.25,
            };
          }
          return null;
        });
        if (!point) throw new Error("ImageViewer blank point missing");
        await p.mouse.click(point.x, point.y);
        await eventually(async () => await d.count() === 0);
      },
      DOCS_BROWSER_CONFIG,
    );
  }
});
