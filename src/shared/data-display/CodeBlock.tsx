/**
 * CodeBlock 代码块（View）。
 * 展示代码并支持语法高亮（基于 Prism）、行号、复制、标题、最大高度滚动；归属 3.7 数据展示。
 */

import type { JSXRenderable } from "@dreamer/view";
import { twMerge } from "tailwind-merge";
import { highlightPrismCode, PRISM_LANG_ALLOW } from "../prism-languages.ts";
/** 按需：单文件图标，避免经 icons/mod 拉入全表 */
import { IconCopy } from "../basic/icons/Copy.tsx";
import { toast } from "../feedback/toast-store.ts";
import { PRISM_TOKEN_CSS } from "../prism-token-styles.ts";
import { isHtmlElement } from "../dom-guards.ts";
import { localizedDefaults } from "../../locale.ts";

/** 已注入 Prism token CSS 的 Document（Document once）。 */
const prismTokenCssInjectedForDoc: WeakMap<Document, boolean> = new WeakMap();

/**
 * 判断是否为可执行 insertBefore 的 DOM 元素节点。
 * 不使用裸 `instanceof HTMLElement`：Deno 等运行时可能没有 HTMLElement 全局，会抛 ReferenceError。
 */
function isElementNodeForInsert(node: unknown): node is HTMLElement {
  return isHtmlElement(node);
}

/** 常用语言 id，与 Prism 的 language 一致 */
export type CodeBlockLanguage =
  | "javascript"
  | "typescript"
  | "json"
  | "html"
  | "css"
  | "bash"
  | "shell"
  | "markdown"
  | "plaintext"
  | "markup"
  | "tsx"
  | "jsx";

export interface CodeBlockProps {
  /** 代码内容 */
  code: string;
  /** 语言（用于语法高亮）；不传或 unknown 则按纯文本展示 */
  language?: CodeBlockLanguage;
  /** 是否显示行号，默认 false */
  showLineNumbers?: boolean;
  /** 行号起始值，默认 1 */
  lineNumberStart?: number;
  /** 最大高度（如 "20rem"、"400px"），超出可滚动；不传则不限制 */
  maxHeight?: string | number;
  /** 标题（如文件名），显示在代码块上方 */
  title?: string | null;
  /** 是否显示复制按钮，默认 true */
  copyable?: boolean;
  /** 是否显示左上角三色圆点（仿 macOS 窗口按钮），默认 true */
  showWindowDots?: boolean;
  /** 复制成功后回调 */
  onCopy?: () => void;
  /** 是否长行自动换行，默认 false（横向滚动） */
  wrapLongLines?: boolean;
  /** 额外 class（作用于最外层） */
  class?: string;
  /** pre 的 class */
  preClass?: string;
  /** code 的 class */
  codeClass?: string;
  /** 多语言/自定义文案；未传字段走 {@link defaultCodeBlockMessages} */
  messages?: Partial<CodeBlockMessages>;
}

/** CodeBlock 内置文案 */
export interface CodeBlockMessages {
  /** macOS 风格关闭点 `title` */
  windowClose: string;
  /** macOS 风格最小化点 `title` */
  windowMinimize: string;
  /** macOS 风格最大化点 `title` */
  windowMaximize: string;
  /** 复制按钮 `title` 与 `aria-label` */
  copy: string;
  /** 复制成功 toast 文案 */
  copySuccess: string;
  /** 复制失败 toast 文案 */
  copyFail: string;
}

/** 默认中文文案 */
export const defaultCodeBlockMessages: CodeBlockMessages =
  /* @__PURE__ */ localizedDefaults({
    windowClose: "关闭",
    windowMinimize: "最小化",
    windowMaximize: "最大化",
    copy: "复制",
    copySuccess: "复制成功",
    copyFail: "复制失败",
  }, {
    windowClose: "Close",
    windowMinimize: "Minimize",
    windowMaximize: "Maximize",
    copy: "Copy",
    copySuccess: "Copied",
    copyFail: "Copy failed",
  }, {
    windowClose: "關閉",
    windowMinimize: "最小化",
    windowMaximize: "最大化",
    copy: "複製",
    copySuccess: "複製成功",
    copyFail: "複製失敗",
  });

export function CodeBlock(props: CodeBlockProps): JSXRenderable {
  const {
    code,
    language = "plaintext",
    showLineNumbers = false,
    lineNumberStart = 1,
    maxHeight,
    title,
    copyable = true,
    showWindowDots = true,
    onCopy,
    wrapLongLines = false,
    class: className,
    preClass,
    codeClass,
  } = props;
  /** 合并默认中文文案与外部传入 messages */
  const m: CodeBlockMessages = {
    ...defaultCodeBlockMessages,
    ...(props.messages ?? {}),
  };

  const maxHeightStyle = maxHeight != null
    ? {
      maxHeight: typeof maxHeight === "number" ? `${maxHeight}px` : maxHeight,
    }
    : undefined;

  const lines = code.split("\n");
  const lineCount = lines.length;

  /** 服务端无 DOM，需在 JSX 中直接输出代码文本，供 SSR 可见；客户端由 setCodeRef 替换为高亮结果 */
  /**
   * Prism 高亮仅允许 {@link PRISM_LANG_ALLOW}；未知语言走 textContent。
   * 语法包异步到达后再把 innerHTML 换成 Prism 自产 token HTML；到达前先铺源码。
   */
  const setCodeRef = (el: unknown) => {
    const codeEl = el as HTMLElement | null;
    if (!codeEl || typeof globalThis.document === "undefined") return;
    const marked = codeEl as HTMLElement & { _hl?: object };
    if (!PRISM_LANG_ALLOW.has((language ?? "plaintext").toLowerCase())) {
      marked._hl = undefined;
      codeEl.textContent = code;
      return;
    }
    const token = {};
    marked._hl = token;
    codeEl.textContent = code;
    void highlightPrismCode(code, language).then((html) => {
      if (marked._hl !== token || !codeEl.isConnected) return;
      if (html != null) codeEl.innerHTML = html;
    });
  };

  const handleCopy = () => {
    if (typeof globalThis.navigator?.clipboard?.writeText === "function") {
      globalThis.navigator.clipboard.writeText(code).then(() => {
        toast.success(m.copySuccess, 2000);
        onCopy?.();
      }).catch(() => {
        toast.error(m.copyFail, 2000);
      });
    } else {
      toast.error(m.copyFail, 2000);
      onCopy?.();
    }
  };

  /**
   * 注入 Prism token 样式：同一 Document 只插一次到 `head`（与 Markdown 预览一致）。
   * 注意：@dreamer/view 的 scheduleFunctionRef 可能在元素尚未挂入 document 时调用 ref，
   * detached 节点的 ownerDocument 可能为 undefined，需回退到 globalThis.document；
   * 若当前仍无可用 Document，则跳过且不设置标记，便于后续 ref 再次尝试。
   */
  const setWrapperRef = (el: unknown) => {
    if (!isElementNodeForInsert(el)) return;
    const wrapper = el;
    const marked = wrapper as HTMLElement & { _codeBlockStyle?: boolean };
    if (marked._codeBlockStyle) return;

    const doc = wrapper.ownerDocument ??
      (typeof globalThis.document !== "undefined"
        ? globalThis.document
        : undefined);
    if (!doc?.head?.appendChild || !doc.createElement) return;

    marked._codeBlockStyle = true;
    if (prismTokenCssInjectedForDoc.get(doc)) return;
    if (doc.head.querySelector('style[data-code-block-prism="1"]')) {
      prismTokenCssInjectedForDoc.set(doc, true);
      return;
    }
    prismTokenCssInjectedForDoc.set(doc, true);
    const style = doc.createElement("style");
    style.setAttribute("data-code-block-prism", "1");
    style.textContent = PRISM_TOKEN_CSS;
    doc.head.appendChild(style);
  };

  return (
    <div
      ref={setWrapperRef}
      class={twMerge(
        "code-block code-block-prism rounded-lg overflow-hidden border border-slate-200 dark:border-slate-600 bg-slate-50 dark:bg-slate-800/80 text-sm",
        className,
      )}
    >
      {(title != null && title !== "") || showWindowDots
        ? (
          <div class="relative flex items-center justify-between gap-3 px-3 py-3 border-b border-slate-200 dark:border-slate-600 bg-slate-100/80 dark:bg-slate-700/50">
            {/* 左上角三色圆点（仿 macOS 窗口按钮，仅装饰）；可通过 showWindowDots 关闭 */}
            {showWindowDots && (
              <div
                class="relative z-0 flex items-center gap-1.5 shrink-0"
                aria-hidden
              >
                <span
                  class="w-2.5 h-2.5 rounded-full bg-[#ef4446]"
                  title={m.windowClose}
                />
                <span
                  class="w-2.5 h-2.5 rounded-full bg-[#e5a00d]"
                  title={m.windowMinimize}
                />
                <span
                  class="w-2.5 h-2.5 rounded-full bg-[#34c749]"
                  title={m.windowMaximize}
                />
              </div>
            )}
            {/* 标题相对整条标题栏绝对居中，不受左侧圆点影响 */}
            {title != null && title !== "" && (
              <span class="absolute inset-0 flex items-center justify-center pointer-events-none font-medium text-slate-700 dark:text-slate-300 truncate max-w-full px-12">
                {title}
              </span>
            )}
          </div>
        )
        : null}
      {
        /* 代码区域：复制按钮放在右上角，不占标题栏。
        有 maxHeight 时，行号与代码共用同一个 overflow-auto 容器，竖向滚动必然同步；
        行号 sticky 在左侧，横向滚动时长行移动、行号不跟着跑。复制按钮在滚动层外。 */
      }
      <div class="relative overflow-hidden">
        {copyable && (
          <button
            type="button"
            class="absolute top-2 right-2 z-0 p-2 rounded hover:bg-slate-200/80 dark:hover:bg-slate-600/80 text-slate-600 dark:text-slate-400 transition-colors"
            onClick={handleCopy}
            title={m.copy}
            aria-label={m.copy}
          >
            <IconCopy class="w-4 h-4" />
          </button>
        )}
        <div
          class={twMerge(
            "min-w-0",
            maxHeight != null ? "overflow-auto" : "overflow-hidden",
          )}
          style={maxHeightStyle}
        >
          <div class="flex min-w-0 items-start">
            {showLineNumbers && lineCount > 0
              ? (
                <div
                  class="sticky left-0 z-1 shrink-0 self-start min-w-10 select-none py-3 px-2 font-mono text-xs text-slate-400 dark:text-slate-500 border-r border-slate-200 dark:border-slate-600 bg-slate-100/50 dark:bg-slate-800/50"
                  aria-hidden
                >
                  {/** 行号列：每格 min-h 与正文 text-xs×leading-relaxed 对齐（1.421875rem） */}
                  {lines.map((_, i) => (
                    <div
                      key={i}
                      class="flex w-full min-h-[1.421875rem] items-center justify-center tabular-nums"
                    >
                      {lineNumberStart + i}
                    </div>
                  ))}
                </div>
              )
              : null}
            {/* 窄屏下避免父级 flex/min-width 把 pre 压成极窄导致逐字竖排；break-normal 已含 overflow-wrap/word-break（Tailwind v4 勿再写任意属性） */}
            <pre
              class={twMerge(
                "m-0 min-w-0 flex-1 self-start p-3 font-mono leading-relaxed",
                maxHeight != null ? "overflow-visible" : "overflow-auto",
                showLineNumbers && "pl-4",
                copyable && "pr-12",
                wrapLongLines && "whitespace-pre-wrap wrap-break-word",
                !wrapLongLines && "whitespace-pre",
                preClass,
              )}
            >
          <code
            ref={setCodeRef}
            class={twMerge(
              `language-${(language ?? "plaintext").toLowerCase()}`,
              "inline-block min-w-full w-max whitespace-pre text-left break-normal",
              codeClass,
            )}
          >
          </code>
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
}
