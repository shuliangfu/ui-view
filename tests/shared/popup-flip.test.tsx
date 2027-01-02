/** @jsxImportSource @dreamer/view */
/**
 * 写死的 Tooltip 方位：视口够、但裁切容器上方不够时改到下方。
 */
import "./happy-dom-setup.ts";
import { createSignal, mount } from "@dreamer/view";
import { describe, expect, it } from "@dreamer/test";
import { Tooltip } from "../../src/desktop/feedback/Tooltip.tsx";
import { ensurePopFixedStyle } from "../../src/shared/feedback/pop-fixed-load.ts";

function rect(
  left: number,
  top: number,
  width: number,
  height: number,
): DOMRect {
  return {
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    x: left,
    y: top,
    toJSON() {
      return {};
    },
  } as DOMRect;
}

describe("popup flip", () => {
  it("Tooltip placement=top 在裁切容器上沿放不下时改到下方", async () => {
    await ensurePopFixedStyle();
    const proto = HTMLElement.prototype;
    const original = proto.getBoundingClientRect;
    proto.getBoundingClientRect = function () {
      const el = this as HTMLElement;
      if (el.getAttribute("role") === "tooltip") return rect(0, 0, 80, 36);
      if (el.classList.contains("overflow-hidden")) {
        return rect(0, 64, 800, 220);
      }
      return rect(120, 72, 32, 28);
    };
    const clip = document.createElement("div");
    clip.className = "overflow-hidden";
    document.body.append(clip);
    const open = createSignal(true);
    const stop = mount(
      () => (
        <Tooltip content="全屏" placement="top" open={open} arrow>
          <button type="button">全屏</button>
        </Tooltip>
      ),
      clip,
    );
    try {
      await new Promise((resolve) => setTimeout(resolve, 50));
      const tip = document.querySelector("[role='tooltip']");
      expect(tip).not.toBeNull();
      expect(tip?.getAttribute("data-dreamer-placement")).toBe("bottom");
    } finally {
      stop();
      clip.remove();
      proto.getBoundingClientRect = original;
    }
  });
});
