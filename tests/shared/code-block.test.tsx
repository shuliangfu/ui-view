/** @jsxImportSource @dreamer/view */
/**
 * CodeBlock：maxHeight 限制代码区（含行号）高度，超出可滚动。
 */
import "./happy-dom-setup.ts";
import { describe, expect, it } from "@dreamer/test";
import { mount } from "@dreamer/view";
import { renderToString } from "@dreamer/view/ssr";
import { CodeBlock } from "../../src/shared/data-display/CodeBlock.tsx";

const LONG_CODE = Array.from({ length: 40 }, (_, i) => `const line${i} = ${i};`)
  .join("\n");

describe("CodeBlock maxHeight", () => {
  it("把 maxHeight 写到含行号的代码区，数字用 px", async () => {
    const h = String(
      await renderToString(() => (
        <CodeBlock
          code={LONG_CODE}
          language="typescript"
          showLineNumbers
          maxHeight={384}
        />
      )),
    );
    expect(h.replace(/:\s+/g, ":")).toContain("max-height:384px");
    expect(h).toContain("overflow-auto");
    expect(h).toContain("overflow-visible");
  });

  it("字符串 maxHeight 原样写入", async () => {
    const h = String(
      await renderToString(() => (
        <CodeBlock
          code={LONG_CODE}
          language="tsx"
          showLineNumbers
          maxHeight="24rem"
        />
      )),
    );
    expect(h.replace(/:\s+/g, ":")).toContain("max-height:24rem");
  });

  it("语法包到达后把代码换成 token", async () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const stop = mount(
      () => <CodeBlock code="const n = 1;" language="javascript" />,
      host,
    );
    let html = "";
    for (let i = 0; i < 40; i++) {
      html = host.querySelector("code")?.innerHTML ?? "";
      if (html.includes("token")) break;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    expect(html).toContain("token");
    expect(host.querySelector("code")?.textContent).toContain("const");
    stop();
    host.remove();
  });
});
