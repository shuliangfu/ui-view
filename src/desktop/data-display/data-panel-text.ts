/**
 * CSV／XML／HTML 导出用的小工具。
 * 与 xlsx 的 ZIP 读写分开，列表页不必为了文本导出加载工作簿代码。
 */

/** 转义 XML 文本，并去掉 XML 1.0 不允许的控制字符 */
export function xmlEscape(s: string): string {
  return s
    // deno-lint-ignore no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/** 还原 `xmlEscape` */
export function xmlUnescape(s: string): string {
  return s
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replaceAll("&amp;", "&");
}

/** 文本以公式字符开头时前置 `'`，避免表格软件当作公式执行 */
export function neutralizeFormula(s: string): string {
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
}
