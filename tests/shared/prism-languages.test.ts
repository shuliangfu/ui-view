/**
 * Prism 语法包按需加载：白名单归一化不碰 Prism；真正高亮时再装载 grammar。
 */
import { describe, expect, it } from "@dreamer/test";
import {
  highlightPrismCode,
  normalizePrismLang,
} from "../../src/shared/prism-languages.ts";

describe("prism languages", () => {
  it("normalizes aliases without highlighting", () => {
    expect(normalizePrismLang("html")).toBe("markup");
    expect(normalizePrismLang("shell")).toBe("bash");
    expect(normalizePrismLang("TSX")).toBe("tsx");
    expect(normalizePrismLang("nope")).toBeNull();
    expect(normalizePrismLang("plaintext")).toBe("plaintext");
  });

  it("does not highlight plaintext", async () => {
    expect(await highlightPrismCode("const n = 1;", "plaintext")).toBeNull();
    expect(await highlightPrismCode("x", "unknown")).toBeNull();
  });

  it("highlights javascript after the grammar loads", async () => {
    const html = await highlightPrismCode("const n = 1;", "javascript");
    expect(html).toBeTruthy();
    expect(html).toContain("token");
    expect(html).toContain("const");
  });

  it("highlights typescript, which depends on javascript", async () => {
    const html = await highlightPrismCode(
      "const name: string = 'a';",
      "typescript",
    );
    expect(html).toBeTruthy();
    expect(html).toContain("token");
  });
});
