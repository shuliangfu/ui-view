/** @jsxImportSource @dreamer/view */
/**
 * 刷新遮罩：转圈在「加载中」文案上方。
 */
import "../shared/happy-dom-setup.ts";
import { mount } from "@dreamer/view";
import { describe, expect, it } from "@dreamer/test";
import { DataPanel } from "../../src/desktop/data-display/DataPanel.tsx";

const COLUMNS = [
  { prop: "name", label: "姓名" },
  { prop: "role", label: "角色" },
];
const ROWS = [
  { id: "1", name: "Alice", role: "admin" },
];

async function flush(): Promise<void> {
  await Promise.resolve();
  await new Promise<void>((resolve) => {
    globalThis.requestAnimationFrame(() => resolve());
  });
  await new Promise<void>((resolve) => {
    setTimeout(resolve, 30);
  });
}

describe("DataPanel loading overlay", () => {
  it("puts the spinner above the loading text while refresh is in flight", async () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const stop = mount(
      () => (
        <DataPanel
          title="用户"
          columns={COLUMNS}
          data={ROWS}
          syncUrl={false}
          toolbar={{ create: false, search: false }}
          dataSource={{
            list: () => new Promise(() => {}),
          }}
        />
      ),
      host,
    );
    await flush();
    expect(host.querySelector('[data-testid="dp-loading"]')).toBeNull();
    const refresh = host.querySelector(
      '[data-testid="dp-refresh"]',
    ) as HTMLButtonElement;
    expect(refresh).toBeTruthy();
    refresh.click();
    await flush();
    const overlay = host.querySelector('[data-testid="dp-loading"]');
    expect(overlay).toBeTruthy();
    const spinner = overlay!.querySelector('[role="status"]');
    const label = overlay!.querySelector("span.text-sm");
    expect(spinner).toBeTruthy();
    expect(spinner!.className).toContain("animate-spin");
    expect(label?.textContent).toContain("加载中");
    expect(
      spinner!.compareDocumentPosition(label!) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    stop();
    host.remove();
  });
});
