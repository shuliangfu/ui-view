/** @jsxImportSource @dreamer/view */
/**
 * 追加或切换时，已经在页面上的节点必须还是原来的那一个。
 * 整表 `.map()` 会拆掉旧节点，图片淡入、箭头旋转、步骤圆点都会重来一遍。
 */
import "./happy-dom-setup.ts";
import { createSignal, mount } from "@dreamer/view";
import { describe, expect, it } from "@dreamer/test";
import { Collapse } from "../../src/shared/data-display/Collapse.tsx";
import { MessageContainer } from "../../src/shared/feedback/Message.tsx";
import {
  clearMessages,
  message,
} from "../../src/shared/feedback/message-store.ts";
import { NotificationContainer } from "../../src/shared/feedback/Notification.tsx";
import {
  destroyNotifications,
  notification,
} from "../../src/shared/feedback/notification-store.ts";
import { ToastContainer } from "../../src/shared/feedback/Toast.tsx";
import { clearToasts, toast } from "../../src/shared/feedback/toast-store.ts";
import { Select } from "../../src/shared/form/Select.tsx";
import { Steps } from "../../src/shared/navigation/Steps.tsx";

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 30));

function alerts(): HTMLElement[] {
  return [...document.body.querySelectorAll('[role="alert"]')] as HTMLElement[];
}

describe("stable row identity", () => {
  it("toast 追加第二条时第一条节点还在", async () => {
    clearToasts();
    const host = document.createElement("div");
    document.body.append(host);
    const stop = mount(() => <ToastContainer />, host);
    try {
      toast.show("info", "first", 0);
      await flush();
      const first = alerts()[0];
      expect(first?.textContent).toContain("first");
      toast.show("success", "second", 0);
      await flush();
      const next = alerts();
      expect(next.length).toBe(2);
      expect(next[0]).toBe(first);
      expect(next[1]?.textContent).toContain("second");
    } finally {
      clearToasts();
      stop();
      host.remove();
    }
  });

  it("message 追加第二条时第一条节点还在", async () => {
    clearMessages();
    const host = document.createElement("div");
    document.body.append(host);
    const stop = mount(() => <MessageContainer />, host);
    try {
      message.show("info", "first", 0);
      await flush();
      const first = alerts()[0];
      expect(first?.textContent).toContain("first");
      message.show("success", "second", 0);
      await flush();
      const next = alerts();
      expect(next.length).toBe(2);
      expect(next[0]).toBe(first);
      expect(next[1]?.textContent).toContain("second");
    } finally {
      clearMessages();
      stop();
      host.remove();
    }
  });

  it("notification 追加第二条时第一条节点还在", async () => {
    destroyNotifications();
    const host = document.createElement("div");
    document.body.append(host);
    const stop = mount(() => <NotificationContainer />, host);
    try {
      notification.open({ title: "first", duration: 0 });
      await flush();
      const first = alerts()[0];
      expect(first?.textContent).toContain("first");
      notification.open({ title: "second", duration: 0 });
      await flush();
      const next = alerts();
      expect(next.length).toBe(2);
      expect(next[0]).toBe(first);
      expect(next[1]?.textContent).toContain("second");
    } finally {
      destroyNotifications();
      stop();
      host.remove();
    }
  });

  it("折叠一项时其它面板节点还在，并且 aria 跟着变", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const stop = mount(
      () => (
        <Collapse
          items={[
            { key: "1", header: "甲", children: "内容甲" },
            { key: "2", header: "乙", children: "内容乙" },
          ]}
          defaultActiveKey={["1"]}
        />
      ),
      host,
    );
    try {
      await flush();
      const buttons = [
        ...host.querySelectorAll("button"),
      ] as HTMLButtonElement[];
      expect(buttons[0]?.getAttribute("aria-expanded")).toBe("true");
      buttons[1]?.click();
      await flush();
      const again = [...host.querySelectorAll("button")] as HTMLButtonElement[];
      expect(again[0]).toBe(buttons[0]);
      expect(again[1]).toBe(buttons[1]);
      expect(again[0]?.getAttribute("aria-expanded")).toBe("true");
      expect(again[1]?.getAttribute("aria-expanded")).toBe("true");
      expect(again[1]?.querySelector("span.rotate-180")).toBeTruthy();
    } finally {
      stop();
      host.remove();
    }
  });

  it("步骤 current 变化时步骤节点还在，当前步标记移到下一步", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const current = createSignal(0);
    const stop = mount(
      () => (
        <Steps
          items={[{ title: "A" }, { title: "B" }, { title: "C" }]}
          current={current}
        />
      ),
      host,
    );
    try {
      await flush();
      const rows = [...host.querySelectorAll('[role="listitem"]')];
      expect(rows.length).toBe(3);
      expect(rows[0]?.getAttribute("aria-current")).toBe("step");
      current.value = 1;
      await flush();
      const again = [...host.querySelectorAll('[role="listitem"]')];
      expect(again[0]).toBe(rows[0]);
      expect(again[1]).toBe(rows[1]);
      expect(again[2]).toBe(rows[2]);
      expect(again[0]?.getAttribute("aria-current")).toBe(null);
      expect(again[1]?.getAttribute("aria-current")).toBe("step");
    } finally {
      stop();
      host.remove();
    }
  });

  it("下拉搜索收窄时，还匹配的选项节点还在", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const stop = mount(
      () => (
        <Select
          showSearch
          options={[
            { value: "a", label: "Alpha" },
            { value: "b", label: "Beta" },
          ]}
          placeholder="选"
        />
      ),
      host,
    );
    try {
      await flush();
      const alpha = [...host.querySelectorAll('[role="option"]')].find((el) =>
        (el.textContent || "").includes("Alpha")
      );
      expect(alpha).toBeTruthy();
      const input = host.querySelector(
        'input[type="search"]',
      ) as HTMLInputElement;
      input.value = "Al";
      input.dispatchEvent(new Event("input", { bubbles: true }));
      await flush();
      const again = [...host.querySelectorAll('[role="option"]')].find((el) =>
        (el.textContent || "").includes("Alpha")
      );
      expect(again).toBe(alpha);
      expect(
        [...host.querySelectorAll('[role="option"]')].some((el) =>
          (el.textContent || "").includes("Beta")
        ),
      ).toBe(false);
    } finally {
      stop();
      host.remove();
    }
  });
});
