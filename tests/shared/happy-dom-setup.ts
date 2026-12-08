/**
 * 为需要挂载到 DOM 的单测注入 happy-dom（Deno 下无 document）。
 *
 * happy-dom 21 起 iframe 的 src（含 about:blank）默认不装载页面，
 * contentDocument 为 null。打开 enableIframePageLoading 以恢复
 * 先前版本的行为，供 Modal 等同域 iframe 断言使用。不影响 srcdoc。
 *
 * Deno 运行时会在模块加载结束时对 globalThis 派发原生 load。
 * happy-dom 21 的 EventTarget 会拒绝非本窗体 Event，所以 dispatchEvent
 * 按 Event 实例来源分派，原生事件走原来的 globalThis.dispatchEvent。
 */
import { afterEach } from "@dreamer/test";
import { Window } from "happy-dom";

const win = new Window({
  settings: {
    enableIframePageLoading: true,
  },
});
const g = globalThis as unknown as Record<string, unknown>;

g.window = win;
g.document = win.document;
g.Node = win.Node;
g.Element = win.Element;
g.HTMLElement = win.HTMLElement;
g.Text = win.Text;
g.DocumentFragment = win.DocumentFragment;
g.Comment = win.Comment;
g.Event = win.Event;
g.MouseEvent = win.MouseEvent;
g.KeyboardEvent = win.KeyboardEvent;
if ((win as unknown as { DOMRect?: unknown }).DOMRect) {
  g.DOMRect = (win as unknown as { DOMRect: unknown }).DOMRect;
}
// Node 没有 EventTarget；选择器/浮层会在卸载后的 rAF 里调用 globalThis.addEventListener
g.addEventListener = win.addEventListener.bind(win);
g.removeEventListener = win.removeEventListener.bind(win);
const originalDispatch = typeof g.dispatchEvent === "function"
  ? (g.dispatchEvent as (event: Event) => boolean).bind(globalThis)
  : undefined;
g.dispatchEvent = (event: unknown) => {
  if (event instanceof win.Event) return win.dispatchEvent(event);
  // 原生 runtime load/unload 事件不能交给 happy-dom 21 的严格 EventTarget。
  if (originalDispatch) return originalDispatch(event as Event);
  throw new TypeError("dispatchEvent requires a happy-dom Event");
};
g.requestAnimationFrame = (cb: FrameRequestCallback) =>
  win.requestAnimationFrame(cb as (ts: number) => void) as unknown as number;
g.cancelAnimationFrame = (id: number) => win.cancelAnimationFrame(id as never);

/** 清空共享 happy-dom 窗体上的 cookie / Storage，避免单测文件在同一进程里串状态。 */
export function resetHappyDomClientState(): void {
  try {
    const raw = String(win.document.cookie || "");
    for (const part of raw.split(";")) {
      const name = part.split("=")[0]?.trim();
      if (!name) continue;
      win.document.cookie = `${name}=; Path=/; Max-Age=0`;
    }
  } catch {
    /* ignore */
  }
  try {
    win.localStorage.clear();
  } catch {
    /* ignore */
  }
  try {
    win.sessionStorage.clear();
  } catch {
    /* ignore */
  }
}

afterEach(() => {
  resetHappyDomClientState();
});
