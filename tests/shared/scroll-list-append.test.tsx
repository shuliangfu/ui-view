/** @jsxImportSource @dreamer/view */
/**
 * 上拉追加后视口停在原 scrollTop：新行在底部，绘制后不再把滚动条拽回去。
 */
import "./happy-dom-setup.ts";
import { createSignal, mount } from "@dreamer/view";
import { describe, expect, it } from "@dreamer/test";
import { ScrollList } from "../../src/mobile/data-display/ScrollList.tsx";

function page(start: number, count: number) {
  return Array.from({ length: count }, (_, i) => ({
    key: `k${start + i}`,
    children: `row-${start + i}`,
  }));
}

async function settle(): Promise<void> {
  await new Promise<void>((resolve) => {
    globalThis.setTimeout(resolve, 40);
  });
}

/**
 * happy-dom 不算真实滚动高度。把滚动根的尺寸和 scrollTop 收成可读写的数，
 * 才能断言「追加后偏移被写回」而不是被布局清掉。
 *
 * @param root - `data-pull-refresh-content`
 */
function installScrollMetrics(root: HTMLElement): void {
  let top = 0;
  Object.defineProperty(root, "scrollTop", {
    configurable: true,
    get: () => top,
    set: (value: number) => {
      top = Number(value) || 0;
    },
  });
  Object.defineProperty(root, "clientHeight", {
    configurable: true,
    get: () => 320,
  });
  Object.defineProperty(root, "scrollHeight", {
    configurable: true,
    get: () => 2400,
  });
}

describe("ScrollList append keeps the viewport", () => {
  it("appends under the current offset and does not yank the scrollbar later", async () => {
    const [items, setItems] = createSignal(page(0, 12));
    const host = document.createElement("div");
    document.body.append(host);
    const stop = mount(
      () => (
        <ScrollList
          class="h-80"
          items={() => items()}
          hasMore={() => true}
          onLoadMore={() => {}}
        />
      ),
      host,
    );

    await settle();
    const root = host.querySelector(
      "[data-pull-refresh-content]",
    ) as HTMLElement;
    expect(root).toBeTruthy();
    expect(root.className).toContain("[overflow-anchor:none]");
    expect(root.className).toContain("[&_*]:[overflow-anchor:none]");
    expect(root.firstElementChild?.className ?? "").toContain(
      "[overflow-anchor:none]",
    );

    installScrollMetrics(root);
    root.scrollTop = 240;
    root.dispatchEvent(new Event("scroll"));

    let jumps = 0;
    const Observer = globalThis.window.MutationObserver;
    expect(typeof Observer).toBe("function");
    const mo = new Observer(() => {
      jumps += 1;
      root.scrollTop = 0;
    });
    mo.observe(root, { childList: true, subtree: true });

    setItems([...page(0, 12), ...page(12, 8)]);
    await settle();

    expect(jumps).toBeGreaterThan(0);
    expect(root.scrollTop).toBe(240);
    expect(host.textContent).toContain("row-0");
    expect(host.textContent).toContain("row-19");

    root.dispatchEvent(new Event("wheel"));
    root.scrollTop = 500;
    root.dispatchEvent(new Event("scroll"));
    await settle();
    await settle();
    expect(root.scrollTop).toBe(500);

    mo.disconnect();
    stop();
    host.remove();
  });
});
