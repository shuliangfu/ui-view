/**
 * 表单浮层挂到 `document.body` 的目标节点。
 * 与 feedback 的 body portal 行为一致，单独成文件，避免富文本为了挂载点把整份浮层几何打进首包。
 *
 * @returns 可用的 `body`；没有文档、`body` 还不是元素，或访问失败时为 `null`
 */
export function getFormPortalBodyHost(): HTMLElement | null {
  try {
    if (typeof globalThis.document === "undefined") return null;
    const doc = globalThis.document;
    const b = doc.body;
    if (b != null && b.nodeType === 1) return b as HTMLElement;
    /** 解析完成前 `body` 可能仍为 null；挂到 `documentElement` 仍可脱离表单 overflow 子树 */
    const de = doc.documentElement;
    if (de != null && de.nodeType === 1) return de as HTMLElement;
    return null;
  } catch {
    return null;
  }
}
