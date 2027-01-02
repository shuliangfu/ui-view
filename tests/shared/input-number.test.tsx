/** @jsxImportSource @dreamer/view */
/**
 * InputNumber 用普通 text input，不用 type=number，避免原生微调箭头与自定义 +/- 重叠。
 */
import { describe, expect, it } from "@dreamer/test";
import { renderToString } from "@dreamer/view/ssr";
import {
  InputNumber,
  isPartialNumber,
  stepInputNumberValue,
} from "../../src/shared/form/InputNumber.tsx";

describe("InputNumber 使用 text input，不用 type=number", () => {
  it("SSR 输出 type=text，保留自定义 − ＋，且没有 type=number 或原生 spinner 隐藏类", async () => {
    const h = String(
      await renderToString(() => <InputNumber value={90} />),
    );
    const inputTag = h.match(/<input\b[^>]*>/)?.[0] ?? "";
    expect(inputTag.length).toBeGreaterThan(0);
    expect(inputTag).not.toContain('type="number"');
    if (inputTag.includes("type=")) {
      expect(inputTag).toContain('type="text"');
    }
    expect(h).not.toContain('type="number"');
    expect(h).toContain("−");
    expect(h).toContain("+");
    expect(h).toContain('aria-label="减少"');
    expect(h).toContain('aria-label="增加"');
    expect(h.indexOf('aria-label="减少"')).toBeGreaterThan(h.indexOf("<input"));
    expect(h).toContain("90");
    expect(h).not.toContain("[appearance:textfield]");
    expect(h).not.toContain("::-webkit-inner-spin-button");
    expect(h).not.toContain("::-webkit-outer-spin-button");
  });

  it("controls=split 时减号在输入框左边，加号在右边", async () => {
    const h = String(
      await renderToString(() => <InputNumber value={1} controls="split" />),
    );
    const inputAt = h.indexOf("<input");
    const decreaseAt = h.indexOf('aria-label="减少"');
    const increaseAt = h.indexOf('aria-label="增加"');
    expect(inputAt).toBeGreaterThan(0);
    expect(decreaseAt).toBeGreaterThanOrEqual(0);
    expect(decreaseAt).toBeLessThan(inputAt);
    expect(increaseAt).toBeGreaterThan(inputAt);
    const decreaseTag = h.slice(decreaseAt - 400, decreaseAt);
    const increaseTag = h.slice(increaseAt - 400, increaseAt);
    expect(decreaseTag).toContain("w-8");
    expect(increaseTag).toContain("w-8");
    expect(h).toContain("bg-slate-100");
  });

  it("右侧两颗步进按钮各加宽一半", async () => {
    const h = String(
      await renderToString(() => <InputNumber value={1} />),
    );
    expect(h).toContain("min-w-15");
    expect(h).toContain("w-15");
    expect(h).not.toContain("min-w-10");
    expect(h).not.toContain("w-10");
  });

  it("align 可以居中或靠右，默认靠左", async () => {
    const centered = String(
      await renderToString(() => <InputNumber value={1} align="center" />),
    );
    const centeredTag = centered.match(/<input\b[^>]*>/)?.[0] ?? "";
    expect(centeredTag).toContain("text-center");
    const right = String(
      await renderToString(() => <InputNumber value={1} align="right" />),
    );
    const rightTag = right.match(/<input\b[^>]*>/)?.[0] ?? "";
    expect(rightTag).toContain("text-right");
    expect(rightTag).not.toContain("text-center");
    const plain = String(
      await renderToString(() => <InputNumber value={1} />),
    );
    const plainTag = plain.match(/<input\b[^>]*>/)?.[0] ?? "";
    expect(plainTag).toContain("text-left");
    expect(plainTag).not.toContain("text-center");
    expect(plainTag).not.toContain("text-right");
  });
});

describe("stepInputNumberValue", () => {
  it("increments and decrements numerically by step", () => {
    expect(stepInputNumberValue(90, 1, 1)).toBe(91);
    expect(stepInputNumberValue(90, -1, 1)).toBe(89);
    expect(stepInputNumberValue("90", 1, 10)).toBe(100);
  });

  it("clamps to min and max", () => {
    expect(stepInputNumberValue(1, -1, 1, 0, 10)).toBe(0);
    expect(stepInputNumberValue(0, -1, 1, 0, 10)).toBe(0);
    expect(stepInputNumberValue(10, 1, 1, 0, 10)).toBe(10);
  });

  it("empty or invalid current starts at min when decreasing and step when increasing", () => {
    expect(stepInputNumberValue("", -1, 1, 0)).toBe(0);
    expect(stepInputNumberValue(undefined, -1, 1)).toBe(0);
    expect(stepInputNumberValue("", 1, 1)).toBe(1);
    expect(stepInputNumberValue("", 1, 0.1)).toBe(0.1);
  });

  it("rounds by step precision so 0.1 increments stay decimal", () => {
    expect(stepInputNumberValue(0.1, 1, 0.1)).toBe(0.2);
    expect(stepInputNumberValue(1.19, 1, 0.1)).toBe(1.3);
  });
});

describe("isPartialNumber", () => {
  it("accepts numeric drafts and rejects letters", () => {
    expect(isPartialNumber("")).toBe(true);
    expect(isPartialNumber("-")).toBe(true);
    expect(isPartialNumber("+")).toBe(true);
    expect(isPartialNumber("90")).toBe(true);
    expect(isPartialNumber("1.")).toBe(true);
    expect(isPartialNumber(".5")).toBe(true);
    expect(isPartialNumber("-12.5")).toBe(true);
    expect(isPartialNumber("abc")).toBe(false);
    expect(isPartialNumber("10e2")).toBe(false);
    expect(isPartialNumber("1.2.3")).toBe(false);
  });
});
