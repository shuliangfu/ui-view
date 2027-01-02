/**
 * 页脚字数按纯文本逐字符计，字母、数字、符号与汉字一样计入。
 */
import "./happy-dom-setup.ts";
import { describe, expect, it } from "@dreamer/test";
import { getWordCount } from "../../src/shared/form/rich-text-editor-dom.ts";

describe("RichTextEditor word count", () => {
  it("空内容和换行占位计 0", () => {
    expect(getWordCount("")).toBe(0);
    expect(getWordCount("<p><br></p>")).toBe(0);
    expect(getWordCount("<br>")).toBe(0);
  });

  it("汉字、字母、数字、符号、空格都按字符计", () => {
    expect(getWordCount("<p>你好</p>")).toBe(2);
    expect(getWordCount("<p>lg</p>")).toBe(2);
    expect(getWordCount("<p>12</p>")).toBe(2);
    expect(getWordCount("<p>a!</p>")).toBe(2);
    expect(getWordCount("<p>你a1!</p>")).toBe(4);
    expect(getWordCount("<p>a b</p>")).toBe(3);
    expect(getWordCount("<p><b>ab</b></p>")).toBe(2);
  });
});
