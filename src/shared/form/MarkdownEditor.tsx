/**
 * MarkdownEditor：源码编辑 + 可选实时预览，解析由 `@dreamer/markdown` 的 {@link parse} 完成。
 * 预览在写入 HTML 后对 `pre code.language-*` 用 Prism 着色，并为围栏块加独立底色与右上角复制（与 {@link CodeBlock} 行为接近）。
 * 顶栏与 {@link RichTextEditor} 对齐：分组、SVG 图标、{@link Tooltip}、全屏（根节点 `md-editor-fullscreen`）。
 * `split` 宽屏仅全屏钮；窄屏与 `tabs` 含源码/预览切换。预览区写入 `innerHTML`；默认经 markdown sanitizeUrl＋`hardenPreviewHtml` 收紧，仍勿把完全不可信内容当生产 CMS。
 */

import {
  createEffect,
  createMemo,
  createRef,
  createRenderEffect,
  createSignal,
  type JSXRenderable,
  onCleanup,
  onMount,
  type Signal,
  useContext,
} from "@dreamer/view";
import { safeIsSignal } from "../safe-signal.ts";
import { twMerge } from "tailwind-merge";
import type { ParseOptions } from "@dreamer/markdown/types";
import { Tooltip } from "../../desktop/feedback/Tooltip.tsx";
import {
  controlBlueFocusRing,
  controlErrorBorder,
  controlErrorFocusRing,
} from "./input-focus-ring.ts";
import { FormItemControlIdContext } from "./form-item-control-id.ts";
import {
  ensureMarkdownPreviewPrismStyles,
  highlightMarkdownPreviewCodeBlocks,
  isMarkdownPreviewDomHost,
  wrapMarkdownPreviewCodeBlocks,
} from "./markdown-preview-prism.ts";
import type { SizeVariant } from "../types.ts";
import {
  resolveFormControlDisabled,
  resolveFormControlSize,
} from "./form-control-context.ts";
import { commitMaybeSignal, type MaybeSignal } from "./maybe-signal.ts";
import {
  DEFAULT_UI_VIEW_UPLOAD_OBJECT_PATH,
  resolveUiViewUploadAction,
} from "./upload-base-path.ts";
import { isDomElement, isHtmlElementOf } from "../dom-guards.ts";
import { autoFocusAttr, bindAutoFocusRef } from "./auto-focus.ts";
import { localizedDefaults } from "../../locale.ts";

/** 预览展示方式 */
export type MarkdownEditorPreviewMode = "off" | "split" | "tabs";

export interface MarkdownEditorProps {
  /** 控件尺寸，与 Input 相同；也可由外层 Form 的 size 注入 */
  size?: SizeVariant;
  /** Markdown 源码；见 {@link MaybeSignal} */
  value?: MaybeSignal<string>;
  /** 占位文案 */
  placeholder?: string;
  /** 是否禁用 */
  disabled?: boolean;
  /** 是否只读（仍可看预览） */
  readOnly?: boolean;
  /** 错误态（红框） */
  error?: boolean;
  /** 隐藏聚焦 ring */
  hideFocusRing?: boolean;
  /** 外层容器 class */
  class?: string;
  /** 编辑区最小高度（如 `min-h-[240px]`） */
  editorMinHeightClass?: string;
  /** 预览区最小高度，默认与编辑区一致 */
  previewMinHeightClass?: string;
  /** 关闭预览；`split` 宽屏左右分栏、窄屏顶栏切换单栏；`tabs` 始终顶栏切换单栏 */
  preview?: MarkdownEditorPreviewMode;
  /** 透传给 `parse` 的选项；未传字段使用组件内默认 */
  parseOptions?: ParseOptions;
  /** 原生 input 事件 */
  onInput?: (e: Event) => void;
  /** 原生 change 事件 */
  onChange?: (e: Event) => void;
  onBlur?: (e: Event) => void;
  onFocus?: (e: Event) => void;
  onKeyDown?: (e: Event) => void;
  /**
   * 输入后回调当前 Markdown 字符串（在 `onInput` 之后调用，便于受控封装）。
   *
   * @param markdown - 文本框当前全文
   */
  onMarkdownChange?: (markdown: string) => void;
  /** 原生 name */
  name?: string;
  /** 原生 id */
  id?: string;
  /**
   * 挂载后自动聚焦编辑区域。会写出原生 `autofocus`，并在插入 DOM 时调用 `focus()`，
   * 以便动态出现的编辑器也能聚焦。
   */
  autoFocus?: boolean;
  /** 可见标签缺失时的无障碍名称 */
  ariaLabel?: string;
  /** 是否必填 */
  required?: boolean;
  /** 最大字符数（原生 `maxlength` + 底部字数提示，仅编辑区子树读 `value()`） */
  maxLength?: number;
  /** 文本行数提示（原生 `rows`） */
  rows?: number;
  /** 为 `true` 时显示全屏按钮（根节点 toggles `md-editor-fullscreen`）；默认 `false` 不显示 */
  allowFullscreen?: boolean;
  /**
   * 插图上传路由前缀（与 `uiViewUploadPlugin.basePath` 对齐）。
   * 推荐 `DEFAULT_UI_VIEW_UPLOAD_BASE_PATH`（`/ui-view-upload`）；**勿**写死 `/upload`。
   * 有值或提供 `onUploadImage` 时工具栏显示插图按钮，并走路径协议上传。
   */
  uploadAction?: string;
  /** 自定义插图上传；优先于 `uploadAction` */
  onUploadImage?: (file: File) => Promise<string> | string;
  /** 粘贴图片：优先于 `uploadAction`；皆无且未开上传则不拦截粘贴 */
  onPasteImage?: (blob: Blob) => Promise<string> | string;
  /** 多语言/自定义文案；未传字段走 {@link defaultMarkdownEditorMessages} */
  messages?: Partial<MarkdownEditorMessages>;
}

/**
 * MarkdownEditor 用户可见文案；通过 {@link MarkdownEditorProps.messages} 覆盖即可本地化。
 */
export interface MarkdownEditorMessages {
  /** 工具栏「插入图片」 */
  insertImage: string;
  /** 编辑区与切换按钮共用的「源码」label / aria-label */
  sourceLabel: string;
  /** 「预览」label / aria-label */
  previewLabel: string;
  /** 渲染预览按钮 tooltip */
  renderPreview: string;
  /** 工具栏 `aria-label` */
  toolbarAriaLabel: string;
  /** 全屏按钮（未全屏） */
  fullscreen: string;
  /** 全屏按钮（已全屏） */
  fullscreenExit: string;
  /** Markdown 源码 textarea 的默认 `aria-label`（缺省可见标签时使用） */
  textareaAriaLabel: string;
  /** 预览空内容时的占位文案（HTML 直插，可含标签） */
  previewEmpty: string;
  /** 预览解析失败时的提示（HTML 直插，可含标签） */
  previewError: string;
  /** maxLength 字数提示，参数为剩余字符与最大字符 */
  charCount: (remaining: number, maxLength: number) => string;
}

/** 默认中文文案 */
export const defaultMarkdownEditorMessages: MarkdownEditorMessages =
  /* @__PURE__ */ localizedDefaults({
    insertImage: "插入图片",
    sourceLabel: "Markdown 源码",
    previewLabel: "Markdown 预览",
    renderPreview: "渲染预览",
    toolbarAriaLabel: "Markdown 编辑器工具栏",
    fullscreen: "全屏编辑",
    fullscreenExit: "退出全屏",
    textareaAriaLabel: "Markdown 源码",
    previewEmpty:
      `<p class="text-sm text-slate-400 dark:text-slate-500">开始输入 Markdown，预览区将显示渲染结果。</p>`,
    previewError:
      `<p class="text-red-600 dark:text-red-400 text-sm">Markdown 解析失败，请检查语法。</p>`,
    charCount: (remaining, maxLength) => `剩余 ${remaining} / ${maxLength}`,
  }, {
    insertImage: "Insert image",
    sourceLabel: "Markdown source",
    previewLabel: "Markdown preview",
    renderPreview: "Render preview",
    toolbarAriaLabel: "Markdown editor toolbar",
    fullscreen: "Fullscreen editing",
    fullscreenExit: "Exit fullscreen",
    textareaAriaLabel: "Markdown source",
    previewEmpty:
      `<p class="text-sm text-slate-400 dark:text-slate-500">Start typing Markdown and the preview will appear here.</p>`,
    previewError:
      `<p class="text-red-600 dark:text-red-400 text-sm">Failed to parse Markdown. Please check the syntax.</p>`,
    charCount: (remaining, maxLength) => `${remaining} / ${maxLength} left`,
  }, {
    insertImage: "插入圖片",
    sourceLabel: "Markdown 原始碼",
    previewLabel: "Markdown 預覽",
    renderPreview: "渲染預覽",
    toolbarAriaLabel: "Markdown 編輯器工具列",
    fullscreen: "全螢幕編輯",
    fullscreenExit: "退出全螢幕",
    textareaAriaLabel: "Markdown 原始碼",
    previewEmpty:
      `<p class="text-sm text-slate-400 dark:text-slate-500">開始輸入 Markdown，預覽區將顯示渲染結果。</p>`,
    previewError:
      `<p class="text-red-600 dark:text-red-400 text-sm">Markdown 解析失敗，請檢查語法。</p>`,
    charCount: (remaining, maxLength) => `剩餘 ${remaining} / ${maxLength}`,
  });

/** `parse` 默认与常见编辑器一致：GFM + 单换行转 `<br>` */
const DEFAULT_PARSE: ParseOptions = {
  gfm: true,
  breaks: true,
};

/**
 * 以下三类名与 {@link RichTextEditor} 中 `toolbarWrapCls` / `toolbarGroupCls` / `toolbarBtnBase` 保持一致，便于文档站 Tailwind 扫描与视觉统一。
 */
const toolbarWrapCls =
  "flex flex-wrap items-center gap-1 border-b border-slate-200 p-2 dark:border-slate-600 bg-slate-50 dark:bg-slate-800/50";
const toolbarGroupCls =
  "flex items-center gap-0.5 border-r border-slate-200 dark:border-slate-600 pr-1 last:border-r-0 last:pr-0";
const toolbarBtnBase =
  "inline-flex items-center justify-center p-1.5 rounded text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-600 hover:text-slate-900 dark:hover:text-slate-100 focus:outline-hidden disabled:opacity-50 disabled:cursor-not-allowed min-w-[28px] min-h-[28px] text-sm font-medium";

/** 工具栏内 SVG 尺寸（同 {@link RichTextEditor} `rteToolbarSvgCls`） */
const mdToolbarSvgCls = "size-4 shrink-0";

/** 无 `id` 时根节点 `id` 的后备序号（避免多实例冲突） */
let mdEditorRootSeq = 0;

/**
 * 源码/预览顶栏切换态：dweb 等场景下父级 getter 重跑会再次执行 `MarkdownEditor()`，若每次 `createSignal('edit')` 会换新实例，
 * 点击改的是旧 signal、新 DOM 仍订阅新 signal → tabs 切换「无反应」。与 Upload 的 storageKey 思路一致，按 `id` 或受控 `value` 的 Signal 复用。
 */
const mdEditorActiveTabById = new Map<string, Signal<"edit" | "preview">>();
const mdEditorActiveTabByValueSignal = new WeakMap<
  object,
  Signal<"edit" | "preview">
>();

/**
 * 获取或创建与当前编辑器实例对齐的 `activeTab` signal。
 *
 * @param props - 仅需 `id` 与 `value`（须在解构前传入完整 props）
 */
function takeMarkdownEditorActiveTab(
  props: Pick<MarkdownEditorProps, "id" | "value">,
): Signal<"edit" | "preview"> {
  const trimmedId = props.id?.trim();
  if (trimmedId) {
    const k = `id:${trimmedId}`;
    const hit = mdEditorActiveTabById.get(k);
    if (hit) return hit;
    const s = createSignal<"edit" | "preview">("edit");
    mdEditorActiveTabById.set(k, s);
    return s;
  }
  const v = props.value;
  if (v !== undefined && safeIsSignal(v)) {
    const hit = mdEditorActiveTabByValueSignal.get(v as object);
    if (hit) return hit;
    const s = createSignal<"edit" | "preview">("edit");
    mdEditorActiveTabByValueSignal.set(v as object, s);
    return s;
  }
  return createSignal<"edit" | "preview">("edit");
}

/**
 * Markdown 工具栏悬停说明：Tooltip 默认 Portal + `fixed`；全屏时用 `overlayClass` 抬高 z-index。
 * `placement="top"` 仍优选上方；被视口或裁切容器挡住时改到下方。
 *
 * @param props.content - 提示文案
 * @param props.children - 触发器子节点
 * @param props.class - 合并到 Tooltip 触发器外层
 */
function MdToolbarItemTip(props: {
  content: string;
  children?: unknown;
  class?: string;
}) {
  const c = props.content.trim();
  if (!c) return <>{props.children}</>;
  return (
    <Tooltip
      content={c}
      placement="top"
      class={twMerge("inline-flex shrink-0 items-center", props.class)}
      overlayClass="z-10050"
      arrow
    >
      {props.children}
    </Tooltip>
  );
}

/**
 * 「源码」图标：与 RTE `renderToolbarButtonContent` 的 `sourceHtml` 分支同形（尖括号 + 斜杠）。
 */
function MdToolbarIconSource() {
  return (
    <svg
      class={mdToolbarSvgCls}
      fill="none"
      stroke="currentColor"
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <path
        stroke-linecap="round"
        stroke-linejoin="round"
        stroke-width="2"
        d="M8 9l-4 4 4 4M16 9l4 4-4 4"
      />
      <path
        stroke-linecap="round"
        stroke-linejoin="round"
        stroke-width="2"
        d="M14.5 6l-5 12"
      />
    </svg>
  );
}

/**
 * 「预览」图标：眼睛轮廓 + 瞳孔，线框风格与 RTE 工具栏一致。
 */
function MdToolbarIconPreview() {
  return (
    <svg
      class={mdToolbarSvgCls}
      fill="none"
      stroke="currentColor"
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <path
        stroke-linecap="round"
        stroke-linejoin="round"
        stroke-width="2"
        d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"
      />
      <circle
        cx="12"
        cy="12"
        r="3"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
      />
    </svg>
  );
}

/**
 * 「插入图片」图标：相框 + 山峦，线框风格与 RTE 工具栏一致。
 */
function MdToolbarIconImage() {
  return (
    <svg
      class={mdToolbarSvgCls}
      fill="none"
      stroke="currentColor"
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <rect
        x="3"
        y="5"
        width="18"
        height="14"
        rx="2"
        stroke-width="2"
      />
      <circle cx="8.5" cy="10" r="1.5" fill="currentColor" stroke="none" />
      <path
        stroke-linecap="round"
        stroke-linejoin="round"
        stroke-width="2"
        d="M21 15l-5-5L5 19"
      />
    </svg>
  );
}

/**
 * 全屏 / 退出全屏图标：与 RTE `fullscreen` 分支 SVG 一致。
 */
function MdToolbarIconFullscreen(props: { exit: boolean }) {
  const { exit } = props;
  if (exit) {
    return (
      <svg
        class={mdToolbarSvgCls}
        fill="none"
        stroke="currentColor"
        viewBox="0 0 24 24"
        aria-hidden="true"
      >
        <path
          stroke-linecap="round"
          stroke-linejoin="round"
          stroke-width="2"
          d="M5 9l4 0l0 -4"
        />
        <path
          stroke-linecap="round"
          stroke-linejoin="round"
          stroke-width="2"
          d="M3 3l6 6"
        />
        <path
          stroke-linecap="round"
          stroke-linejoin="round"
          stroke-width="2"
          d="M5 15l4 0l0 4"
        />
        <path
          stroke-linecap="round"
          stroke-linejoin="round"
          stroke-width="2"
          d="M3 21l6 -6"
        />
        <path
          stroke-linecap="round"
          stroke-linejoin="round"
          stroke-width="2"
          d="M19 9l-4 0l0 -4"
        />
        <path
          stroke-linecap="round"
          stroke-linejoin="round"
          stroke-width="2"
          d="M15 9l6 -6"
        />
        <path
          stroke-linecap="round"
          stroke-linejoin="round"
          stroke-width="2"
          d="M19 15l-4 0l0 4"
        />
        <path
          stroke-linecap="round"
          stroke-linejoin="round"
          stroke-width="2"
          d="M15 15l6 6"
        />
      </svg>
    );
  }
  return (
    <svg
      class={mdToolbarSvgCls}
      fill="none"
      stroke="currentColor"
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <path
        stroke-linecap="round"
        stroke-linejoin="round"
        stroke-width="2"
        d="M16 4l4 0l0 4"
      />
      <path
        stroke-linecap="round"
        stroke-linejoin="round"
        stroke-width="2"
        d="M14 10l6 -6"
      />
      <path
        stroke-linecap="round"
        stroke-linejoin="round"
        stroke-width="2"
        d="M8 20l-4 0l0 -4"
      />
      <path
        stroke-linecap="round"
        stroke-linejoin="round"
        stroke-width="2"
        d="M4 20l6 -6"
      />
      <path
        stroke-linecap="round"
        stroke-linejoin="round"
        stroke-width="2"
        d="M16 20l4 0l0 -4"
      />
      <path
        stroke-linecap="round"
        stroke-linejoin="round"
        stroke-width="2"
        d="M14 14l6 6"
      />
      <path
        stroke-linecap="round"
        stroke-linejoin="round"
        stroke-width="2"
        d="M8 4l-4 0l0 4"
      />
      <path
        stroke-linecap="round"
        stroke-linejoin="round"
        stroke-width="2"
        d="M4 4l6 6"
      />
    </svg>
  );
}

/**
 * Markdown 工具栏切换钮 class：激活时加底纹，便于与 RTE 分段选中态区分。
 *
 * @param active - 是否为当前视图
 * @param showFocusRing - 是否显示聚焦 ring
 */
function mdToolbarToggleClass(active: boolean, showFocusRing: boolean): string {
  return twMerge(
    toolbarBtnBase,
    controlBlueFocusRing(showFocusRing),
    active
      ? "bg-slate-200 text-slate-900 dark:bg-slate-600 dark:text-slate-100"
      : "",
  );
}

const textareaBase =
  "w-full min-h-[200px] border bg-slate-100 shadow-inner dark:bg-slate-900/70 dark:shadow-[inset_0_2px_5px_rgb(0_0_0_/_0.55),inset_0_-1px_0_rgb(255_255_255_/_0.06)] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 border-slate-300 dark:border-slate-600 focus:outline-hidden disabled:opacity-50 disabled:cursor-not-allowed transition-colors px-3 py-2 text-sm rounded-lg resize-y font-mono tab-size-2 leading-relaxed";

/**
 * 宽屏分栏时：在元素内纵向滚动，并隐藏滚动条（仍可滚轮 / 触摸板滚动）。
 */
const MD_SPLIT_SCROLL_HIDE =
  "md:overflow-y-auto md:[scrollbar-width:none] md:[-ms-overflow-style:none] md:[&::-webkit-scrollbar]:w-0 md:[&::-webkit-scrollbar]:h-0";

const readOnlyTextareaCls =
  "bg-slate-50 shadow-inner dark:shadow-[inset_0_2px_5px_rgb(0_0_0_/_0.55),inset_0_-1px_0_rgb(255_255_255_/_0.06)] dark:bg-slate-800/80 cursor-default";

/**
 * 预览 HTML 二次消毒：@dreamer/markdown 已对链接做 sanitizeUrl；
 * 此处再剥 script／事件处理器／javascript: 属性，收紧不可信源码的默认面。
 */
function hardenPreviewHtml(html: string): string {
  return html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(
      /\s(href|src|xlink:href)\s*=\s*("\s*javascript:[^"]*"|'\s*javascript:[^']*'|javascript:[^\s>]+)/gi,
      ' $1="#"',
    );
}

type MarkdownParse = (md: string, opts?: ParseOptions) => string;

/**
 * 解析器按第一次预览再加载。顶层静态 import 会让没用到编辑器的入口也带上 markdown。
 * 动态导入走同目录的 `markdown-parse.ts`，chunk 文件名才能被文档站交付。
 */
let markdownParsePromise: Promise<MarkdownParse> | null = null;

function loadMarkdownParse(): Promise<MarkdownParse> {
  if (markdownParsePromise == null) {
    markdownParsePromise = import("./markdown-parse.ts").then((mod) =>
      mod.parse
    )
      .catch((err) => {
        markdownParsePromise = null;
        throw err;
      });
  }
  return markdownParsePromise;
}

/**
 * 将 Markdown 转为 HTML。空串直接给占位，不加载解析器。
 *
 * @param md - 源码
 * @param opts - 与默认合并后的解析选项
 * @param messages - 用于占位与失败提示的本地化文案
 */
function renderMarkdownPreview(
  md: string,
  opts: ParseOptions,
  messages: MarkdownEditorMessages,
): Promise<string> {
  if (md.trim() === "") return Promise.resolve(messages.previewEmpty);
  return loadMarkdownParse().then((parse) => {
    try {
      return hardenPreviewHtml(parse(md, opts));
    } catch {
      return messages.previewError;
    }
  }).catch(() => messages.previewError);
}

/**
 * 预览容器内链接、标题、列表、代码块等的基础样式（未使用 `@tailwindcss/typography`）。
 * 围栏 `pre` 的盒模型与背景由 `markdown-preview-prism` 注入的 `.md-preview-code-shell` 负责，此处不写 `[&_pre]:bg-*`。
 */
const previewProseCls =
  "text-sm text-slate-800 dark:text-slate-200 [&_a]:text-blue-600 dark:[&_a]:text-blue-400 [&_a]:underline [&_strong]:font-semibold [&_em]:italic [&_p]:my-2 [&_h1]:text-xl [&_h1]:font-semibold [&_h1]:my-3 [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:my-2 [&_h3]:text-base [&_h3]:font-semibold [&_ul]:my-2 [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:my-2 [&_ol]:list-decimal [&_ol]:pl-6 [&_blockquote]:border-l-4 [&_blockquote]:border-slate-300 [&_blockquote]:dark:border-slate-600 [&_blockquote]:pl-3 [&_blockquote]:italic [&_code]:rounded [&_code]:bg-slate-100 [&_code]:dark:bg-slate-900 [&_code]:px-1 [&_table]:my-2 [&_table]:w-full [&_table]:border-collapse [&_th]:border [&_td]:border [&_th]:border-slate-300 [&_td]:border-slate-300 [&_th]:dark:border-slate-600 [&_td]:dark:border-slate-600 [&_th]:px-2 [&_td]:px-2 [&_th]:py-1 [&_td]:py-1";

/** 叠在 textarea 左下角的字数徽标样式（文案由 `createRenderEffect` 写 `textContent`，避免牵动整树重绘失焦） */
const MD_CHAR_COUNT_BADGE_CLS =
  "pointer-events-none absolute bottom-2 left-2 z-10 rounded border border-slate-200/80 bg-white/90 px-1.5 py-0.5 text-left text-xs text-slate-600 shadow-sm backdrop-blur-sm dark:border-slate-600/80 dark:bg-slate-950/90 dark:text-slate-400";

/** 页面里全屏。低于弹窗 300。 */
const MD_FULLSCREEN_Z = 200;
/** 弹窗、抽屉这一档。 */
const MD_MODAL_Z = 300;
/** 在浮层里全屏时，比那一层再高这么多。 */
const MD_FULLSCREEN_ABOVE_HOST = 20;
/** 全屏之上还要给提示留出位置。 */
const MD_POPOVER_Z = 100000;

function isMdOverlayHost(el: HTMLElement): boolean {
  return el.hasAttribute("data-ui-modal-panel") ||
    el.hasAttribute("data-ui-layer");
}

function readMdOverlayZ(el: HTMLElement): number {
  const inline = Number.parseInt(el.style?.zIndex ?? "", 10);
  if (Number.isFinite(inline) && inline > 0) return inline;
  try {
    const computed = el.ownerDocument?.defaultView?.getComputedStyle?.(el)
      ?.zIndex ?? "";
    const n = Number.parseInt(computed, 10);
    if (Number.isFinite(n) && n > 0) return n;
  } catch {
    /* 部分测试环境没有 getComputedStyle */
  }
  return MD_MODAL_Z;
}

function mdFullscreenZ(root: HTMLElement): number {
  let hostZ = 0;
  let node = root.parentElement;
  while (node) {
    if (isMdOverlayHost(node)) hostZ = Math.max(hostZ, readMdOverlayZ(node));
    node = node.parentElement;
  }
  if (hostZ < MD_MODAL_Z) return MD_FULLSCREEN_Z;
  const raised = hostZ + MD_FULLSCREEN_ABOVE_HOST;
  const ceiling = MD_POPOVER_Z - MD_FULLSCREEN_ABOVE_HOST - 1;
  if (raised < MD_POPOVER_Z) return raised;
  return ceiling > hostZ ? ceiling : raised;
}

/** 全屏根节点挂回原位用的占位注释。 */
const mdFullscreenAnchors = new WeakMap<HTMLElement, Comment>();

function liftMdFullscreen(root: HTMLElement): void {
  if (mdFullscreenAnchors.has(root)) return;
  const z = mdFullscreenZ(root);
  const parent = root.parentNode;
  const anchor = document.createComment("");
  if (parent && parent !== document.body) {
    parent.insertBefore(anchor, root);
  }
  document.body.appendChild(root);
  mdFullscreenAnchors.set(root, anchor);
  root.style.zIndex = String(z);
  /** 全屏铺满视口，圆角会把顶边裁出缺口；退出时清掉 */
  root.style.borderRadius = "0";
}

function restoreMdFullscreen(root: HTMLElement): void {
  const anchor = mdFullscreenAnchors.get(root);
  if (!anchor) return;
  mdFullscreenAnchors.delete(root);
  root.style.zIndex = "";
  root.style.borderRadius = "";
  const parent = anchor.parentNode;
  if (parent) {
    parent.insertBefore(root, anchor);
    anchor.remove();
  }
}

export function MarkdownEditor(props: MarkdownEditorProps): JSXRenderable {
  /** 须在解构前取 props，保证 `id` / `value`（Signal）与文档实例稳定对齐 */
  const activeTab = takeMarkdownEditorActiveTab(props);
  /** 合并默认中文文案与外部传入 messages */
  const m: MarkdownEditorMessages = {
    ...defaultMarkdownEditorMessages,
    ...(props.messages ?? {}),
  };
  const {
    placeholder,

    readOnly = false,
    error = false,
    hideFocusRing = false,
    class: className,
    editorMinHeightClass = "min-h-[240px]",
    previewMinHeightClass,
    preview = "split",
    parseOptions: parseOptionsProp,
    onInput,
    onChange,
    onBlur,
    onFocus,
    onKeyDown,
    onMarkdownChange,
    name,
    id: idProp,
    autoFocus = false,
    ariaLabel = m.textareaAriaLabel,
    required = false,
    maxLength,
    rows = 12,
    allowFullscreen = false,
    uploadAction,
    onUploadImage,
    onPasteImage,
  } = props;
  const disabled = resolveFormControlDisabled(props.disabled);
  const size = resolveFormControlSize(props.size);
  const fromFormItem = useContext(FormItemControlIdContext);
  const id = idProp ?? fromFormItem;
  const mdSizeRoot: Record<SizeVariant, string> = {
    xs:
      "[&_button]:p-1 [&_button]:min-w-[22px] [&_button]:min-h-[22px] [&_button]:text-xs [&_textarea]:px-2 [&_textarea]:py-1 [&_textarea]:text-xs",
    sm:
      "[&_button]:p-1 [&_button]:min-w-[24px] [&_button]:min-h-[24px] [&_button]:text-xs [&_textarea]:px-2.5 [&_textarea]:py-1.5 [&_textarea]:text-sm",
    md: "",
    lg:
      "[&_button]:p-2 [&_button]:min-w-[32px] [&_button]:min-h-[32px] [&_button]:text-base [&_textarea]:px-4 [&_textarea]:py-2.5 [&_textarea]:text-base",
  };

  /** 全屏时用于切换 `md-editor-fullscreen` 的根容器。根节点保持稳定，避免全屏切换时整段重建。 */
  const rootRef = createRef<HTMLDivElement>(null);
  onCleanup(() => {
    const el = rootRef.current;
    if (el) restoreMdFullscreen(el);
  });
  /** 与 RTE `rteFullscreen` 同理：同步全屏态以切换图标与 Tooltip */
  const mdFullscreen = createSignal(false);
  /** 稳定 DOM id，供全屏等逻辑挂载根节点（无 `id` prop 时生成唯一值） */
  const editorRootDomId = id != null
    ? `${id}-md-editor-root`
    : `md-editor-root-${++mdEditorRootSeq}`;

  const textareaRef = createRef<HTMLTextAreaElement>(null);
  const mdUploadInputId = `${editorRootDomId}-upload`;
  const canUploadImage = Boolean(
    resolveUiViewUploadAction(uploadAction) || onUploadImage || onPasteImage,
  );

  const insertMarkdownImage = (url: string) => {
    const ta = textareaRef.current;
    const snippet = `![image](${url})`;
    if (ta == null) {
      const cur = typeof props.value === "function"
        ? props.value()
        : (props.value ?? "");
      const next = `${cur}${cur && !cur.endsWith("\n") ? "\n" : ""}${snippet}`;
      commitMaybeSignal(props.value, next);
      onMarkdownChange?.(next);
      return;
    }
    const start = ta.selectionStart ?? ta.value.length;
    const end = ta.selectionEnd ?? start;
    const next = ta.value.slice(0, start) + snippet + ta.value.slice(end);
    ta.value = next;
    commitMaybeSignal(props.value, next);
    onMarkdownChange?.(next);
    const caret = start + snippet.length;
    ta.setSelectionRange(caret, caret);
    ta.focus();
  };

  const resolveMdImageUrl = async (
    fileOrBlob: File | Blob,
    kind: "upload" | "paste",
  ): Promise<string | undefined> => {
    if (kind === "upload" && onUploadImage && fileOrBlob instanceof File) {
      const url = await onUploadImage(fileOrBlob);
      return url || undefined;
    }
    if (kind === "paste" && onPasteImage) {
      const url = await onPasteImage(fileOrBlob);
      return url || undefined;
    }
    const action = resolveUiViewUploadAction(uploadAction);
    if (!action) return undefined;
    const file = fileOrBlob instanceof File ? fileOrBlob : new File(
      [fileOrBlob],
      `paste-${Date.now()}.png`,
      { type: fileOrBlob.type || "image/png" },
    );
    const { uploadFileViaUiViewBase } = await import("./upload-http.ts");
    return await uploadFileViaUiViewBase(action, file, {
      path: DEFAULT_UI_VIEW_UPLOAD_OBJECT_PATH,
      withCredentials: true,
    });
  };

  const handleMdUploadChange = (e: Event) => {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file || !file.type.startsWith("image/")) return;
    void resolveMdImageUrl(file, "upload").then((url) => {
      if (url) insertMarkdownImage(url);
    });
    input.value = "";
  };

  const handleMdPaste = (e: Event) => {
    if (!canUploadImage) return;
    const ev = e as ClipboardEvent;
    const items = ev.clipboardData?.items;
    if (!items) return;
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.type.indexOf("image") !== -1) {
        const blob = item.getAsFile();
        if (!blob) return;
        ev.preventDefault();
        void resolveMdImageUrl(blob, "paste").then((url) => {
          if (url) insertMarkdownImage(url);
        });
        return;
      }
    }
  };

  const previewRef = createRef<HTMLDivElement>(null);
  /** 有 `maxLength` 时字数徽标 DOM，仅用 `textContent` 更新，勿在 `return` 里读 `markdownSource` 绑定子节点文案（会整段重算导致 textarea 失焦） */
  const charCountRef = createRef<HTMLSpanElement>(null);
  /** tab / 断点会使内层视图重挂载预览与徽标节点；effect 只跟踪源码，需在 ref 回调里用这两份缓存补写 */
  let lastMarkdownPreviewHtml = "";
  let lastCharCountText = "";
  /** 预览解析是异步的，过期结果不能写进后一次的容器 */
  let previewToken: object | null = null;
  /**
   * 是否与 RichTextEditor 一致的 md 断点（≥768px）：`preview="split"` 时宽屏双栏、窄屏单栏切换；工具栏在宽屏仍显示全屏钮。
   */
  const isMdUp = createSignal(
    typeof globalThis !== "undefined" &&
      typeof globalThis.matchMedia === "function" &&
      globalThis.matchMedia("(min-width: 768px)").matches,
  );

  createEffect(() => {
    onMount(() => {
      if (typeof globalThis.matchMedia !== "function") return undefined;
      const mq = globalThis.matchMedia("(min-width: 768px)");
      const sync = () => {
        isMdUp.value = mq.matches;
      };
      sync();
      mq.addEventListener("change", sync);
      return () => mq.removeEventListener("change", sync);
    });
  });

  const mergedParseOptions = createMemo((): ParseOptions => ({
    ...DEFAULT_PARSE,
    ...parseOptionsProp,
  }));

  /**
   * 追踪 `value`（含 getter）变化以驱动预览 HTML；勿在组件体直接读 `value()` 以免订阅范围过大。
   */
  const markdownSource = createMemo(() => {
    const v = props.value;
    return typeof v === "function" ? v() : (v ?? "");
  });

  /**
   * 将解析后的 HTML 写入预览容器。
   * 组件首次执行时预览 div 尚未插入 DOM，`ref` 常在 effect 之后才赋值；若仅本轮读 `previewRef.current` 会一直是 null，
   * 且受控初值未触发 memo 二次更新时 effect 不再跑 → 分栏预览永久空白。故解析完成后再 `queueMicrotask` 补写。
   *
   * @param html - {@link renderMarkdownPreview} 结果
   */
  const applyMarkdownPreviewHtml = (html: string) => {
    lastMarkdownPreviewHtml = html;
    const el = previewRef.current;
    /** 开发服 / SSR 下 ref 偶为非 Element，避免写 innerHTML 与 Prism 遍历抛错 */
    if (!isMarkdownPreviewDomHost(el)) return;
    el.innerHTML = html;
    // 围栏代码块：Prism 着色（需在 innerHTML 赋值之后执行）
    ensureMarkdownPreviewPrismStyles(el);
    highlightMarkdownPreviewCodeBlocks(el);
    wrapMarkdownPreviewCodeBlocks(el);
  };

  const applyCharCountBadge = (text: string) => {
    lastCharCountText = text;
    const badge = charCountRef.current;
    if (badge != null) {
      badge.textContent = text;
    }
  };

  const bindPreviewRef = (el: HTMLDivElement | null) => {
    previewRef.current = el;
    if (el != null) {
      queueMicrotask(() => applyMarkdownPreviewHtml(lastMarkdownPreviewHtml));
    }
  };

  const bindCharCountRef = (el: HTMLSpanElement | null) => {
    charCountRef.current = el;
    if (el != null) {
      queueMicrotask(() => applyCharCountBadge(lastCharCountText));
    }
  };

  createRenderEffect(() => {
    if (preview === "off") return;
    const md = markdownSource();
    const opts = mergedParseOptions();
    const token = {};
    previewToken = token;
    void renderMarkdownPreview(md, opts, m).then((html) => {
      if (previewToken !== token) return;
      applyMarkdownPreviewHtml(html);
      queueMicrotask(() => {
        if (previewToken !== token) return;
        applyMarkdownPreviewHtml(html);
      });
    });
  });

  /**
   * 订阅 `markdownSource` 仅更新字数 `span`，不触发含 textarea 的视图函数重跑，避免输入时失焦。
   * 与预览相同：首次挂载 ref 可能尚未就绪，以及 tab/断点重挂载后 effect 不会再跑，故 microtask + ref 回调补写。
   */
  createRenderEffect(() => {
    if (maxLength == null) return;
    const len = markdownSource().length;
    const remaining = Math.max(0, maxLength - len);
    const text = m.charCount(remaining, maxLength);
    applyCharCountBadge(text);
    queueMicrotask(() => applyCharCountBadge(text));
  });

  const previewRegionId = id != null ? `${id}-md-preview` : undefined;
  const minPrev = previewMinHeightClass ?? editorMinHeightClass;

  /**
   * 合并 `onInput` 与 `onMarkdownChange`，便于父组件只关心字符串。
   *
   * @param e - 原生 input 事件
   */
  const handleInput = (e: Event) => {
    onInput?.(e);
    const t = e.target;
    if (isHtmlElementOf(t, "HTMLTextAreaElement")) {
      commitMaybeSignal(props.value, t.value);
      onMarkdownChange?.(t.value);
    }
  };

  /**
   * 受控 `value` 为 Signal 时由组件写回，再调用外部 `onChange`。
   *
   * @param e - 原生 change 事件
   */
  const handleChange = (e: Event) => {
    const t = e.target;
    if (isHtmlElementOf(t, "HTMLTextAreaElement")) {
      commitMaybeSignal(props.value, t.value);
    }
    onChange?.(e);
  };

  /**
   * 切换全屏：页面里挂到 body、z-index 200；在弹窗或抽屉里则抬到那一层遮罩之上。
   * 根节点不放进会随全屏信号重跑的子树，否则类名和挂载会被重建清掉。
   */
  const toggleMdFullscreen = () => {
    const el = rootRef.current;
    if (el == null) return;
    const on = !el.classList.contains("md-editor-fullscreen");
    if (on) {
      el.classList.add("md-editor-fullscreen");
      liftMdFullscreen(el);
    } else {
      restoreMdFullscreen(el);
      el.classList.remove("md-editor-fullscreen");
    }
    mdFullscreen.value = on;
  };

  /**
   * 外层返回稳定容器，tab / 全屏 / 断点只在子节点 `{() => ...}` 里读。
   * 若整段 `return () =>` 作为组件返回值，会与 `insert` 同层展平，切换 tab 或全屏可能被重置。
   */
  return (
    <div
      ref={rootRef}
      id={editorRootDomId}
      class={twMerge(
        "group/md-editor relative flex min-h-0 flex-col overflow-hidden rounded-lg border border-slate-300 dark:border-slate-600",
        !hideFocusRing &&
          "has-[textarea:focus]:border-blue-500 dark:has-[textarea:focus]:border-blue-400",
        /**
         * `z-[200]` 是页面全屏的兜底，须保持字面量。
         * 弹窗里全屏由 lift 写入更高的行内 z-index，盖过这个类。
         */
        "[&.md-editor-fullscreen]:fixed [&.md-editor-fullscreen]:inset-0 [&.md-editor-fullscreen]:z-[200] [&.md-editor-fullscreen]:rounded-none [&.md-editor-fullscreen]:bg-white [&.md-editor-fullscreen]:dark:bg-slate-900 [&.md-editor-fullscreen]:flex [&.md-editor-fullscreen]:flex-col",
        mdSizeRoot[size],
        className,
      )}
    >
      {() => {
        const tab = activeTab.value;
        const wide = isMdUp.value;
        const fs = mdFullscreen.value;
        const showSplit = preview === "split";
        const showPreviewPane = preview !== "off";
        /**
         * 宽屏且开启 split 并实际渲染预览栏时，才使用双栏等高 + 内部滚动；
         * 避免 `preview="off"` 时仍套用分栏高度限制。
         */
        const showSplitDesktop = showSplit && wide && showPreviewPane;
        /** 源码/预览图标组：`tabs` 与 split 窄屏显示；split 宽屏双栏时隐藏 */
        const showModeToolbar = showPreviewPane &&
          (preview === "tabs" || (showSplit && !wide));
        /** 是否渲染整条工具栏（模式组或至少全屏） */
        const showToolbar = showModeToolbar || allowFullscreen ||
          canUploadImage;
        const singlePaneMode = showPreviewPane &&
          (preview === "tabs" || (showSplit && !wide));
        const ariaDescribedBy = showPreviewPane && previewRegionId != null
          ? previewRegionId
          : undefined;

        /** 字数提示的 `id`，与 textarea `aria-describedby` 组合（有 `maxLength` 且存在编辑器 `id` 时） */
        const charCountDescId = id != null && maxLength != null
          ? `${id}-md-char-count`
          : undefined;
        const textareaAriaDescribedBy =
          [ariaDescribedBy, charCountDescId].filter(Boolean).join(" ") ||
          undefined;

        /**
         * 分栏宽屏：textarea 填满左栏并在内部滚动；单栏保持 min-height + 纵向 resize。
         */
        const textareaClass = twMerge(
          textareaBase,
          showSplitDesktop
            ? twMerge(
              editorMinHeightClass,
              "md:min-h-0 md:h-full md:flex-1 md:basis-0 md:resize-none",
              MD_SPLIT_SCROLL_HIDE,
            )
            : editorMinHeightClass,
          /**
           * 有工具栏时取消内层 2px ring 与顶边框：避免与工具栏 `border-b`、外壳 1px
           * 聚焦边框叠成粗条。聚焦线只保留外壳与工具栏底部分隔的 1px。
           */
          showToolbar
            ? "border-t-0 focus:ring-0"
            : controlBlueFocusRing(!hideFocusRing),
          error && controlErrorBorder,
          error && !hideFocusRing && !showToolbar &&
            controlErrorFocusRing(true),
          readOnly && readOnlyTextareaCls,
        );

        /**
         * 分栏宽屏：预览根节点参与 flex 等高，内容在内部滚动；单栏沿用 min-height + overflow-auto。
         */
        const previewShellClass = twMerge(
          "code-block-prism rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800/50 p-3",
          showSplitDesktop
            ? twMerge("md:min-h-0 md:flex-1 md:basis-0", MD_SPLIT_SCROLL_HIDE)
            : twMerge("overflow-auto", minPrev),
          !showSplitDesktop && minPrev,
          previewProseCls,
        );

        const textareaNode = (
          <textarea
            ref={bindAutoFocusRef(textareaRef, autoFocus)}
            id={id}
            {...autoFocusAttr(autoFocus)}
            name={name}
            rows={rows}
            value={props.value}
            placeholder={placeholder}
            disabled={disabled}
            readOnly={readOnly}
            maxLength={maxLength}
            spellcheck={false}
            autocapitalize="off"
            autocomplete="off"
            aria-label={ariaLabel}
            aria-required={required}
            aria-invalid={error}
            aria-describedby={textareaAriaDescribedBy}
            class={twMerge(
              textareaClass,
              showToolbar && "rounded-t-none",
              maxLength != null && "pb-9",
            )}
            onInput={handleInput}
            onChange={handleChange}
            onBlur={onBlur}
            onFocus={onFocus}
            onKeyDown={onKeyDown}
            onPaste={handleMdPaste}
          />
        );

        /**
         * `relative` + 内叠字数：`textarea` 仍 `flex-1` 撑满，底部 `pb-9` 预留给字数条，避免正文与提示重叠。
         */
        const editorBody = maxLength != null
          ? (
            <div
              class={twMerge(
                "relative flex min-w-0 flex-col",
                showSplitDesktop ? "min-h-0 flex-1 overflow-hidden" : "flex-1",
              )}
            >
              {textareaNode}
              <span
                ref={bindCharCountRef}
                id={charCountDescId}
                class={MD_CHAR_COUNT_BADGE_CLS}
                aria-live="polite"
              />
            </div>
          )
          : textareaNode;

        const editorPane = (
          <div
            class={showSplit
              ? twMerge(
                "min-w-0 flex flex-col",
                showSplitDesktop ? "min-h-0 flex-1 overflow-hidden" : "flex-1",
              )
              : "min-w-0 flex flex-col"}
            hidden={singlePaneMode && tab !== "edit" ? true : undefined}
          >
            {editorBody}
          </div>
        );

        const previewPane = showPreviewPane
          ? (
            <div
              class={showSplit
                ? twMerge(
                  "min-w-0 flex flex-col",
                  showSplitDesktop
                    ? "min-h-0 flex-1 overflow-hidden"
                    : "flex-1",
                )
                : "min-w-0 flex flex-col"}
              hidden={singlePaneMode && tab !== "preview" ? true : undefined}
            >
              <div
                id={previewRegionId}
                ref={bindPreviewRef}
                class={twMerge(
                  previewShellClass,
                  showToolbar && "rounded-t-none border-t-0",
                )}
                role="region"
                aria-label={m.previewLabel}
              />
            </div>
          )
          : null;

        return (
          <>
            {showToolbar && (
              <div
                class={twMerge(
                  toolbarWrapCls,
                  "flex w-full min-h-10 shrink-0 items-center gap-2",
                  !hideFocusRing &&
                    "group-has-[textarea:focus]/md-editor:border-blue-500 dark:group-has-[textarea:focus]/md-editor:border-blue-400",
                )}
                role="toolbar"
                aria-label={m.toolbarAriaLabel}
                onMouseDown={(e: Event) => {
                  const t = e.target;
                  if (isDomElement(t) && t.closest("select")) return;
                  /**
                   * 点在 `button` 上时不 `preventDefault`：与 RichTextEditor 一样用于避免 textarea 失焦，
                   * 但部分环境下会阻断后续 `click`，表现为 tabs/全屏钮点击无响应。
                   */
                  if (isDomElement(t) && t.closest("button")) return;
                  e.preventDefault();
                }}
              >
                {
                  /**
                   * 与 RichTextEditor 同款排布：左侧占满剩余宽度（避免图标挤在角落），右侧固定全屏组。
                   */
                }
                <div class="flex min-h-9 min-w-0 flex-1 flex-wrap items-center gap-1">
                  {showModeToolbar && (
                    <div class={toolbarGroupCls}>
                      <MdToolbarItemTip content={m.sourceLabel}>
                        <button
                          type="button"
                          class={mdToolbarToggleClass(
                            tab === "edit",
                            !hideFocusRing,
                          )}
                          disabled={disabled}
                          aria-label={m.sourceLabel}
                          aria-pressed={tab === "edit"}
                          onClick={() => {
                            activeTab.value = "edit";
                          }}
                        >
                          <MdToolbarIconSource />
                        </button>
                      </MdToolbarItemTip>
                      <MdToolbarItemTip content={m.renderPreview}>
                        <button
                          type="button"
                          class={mdToolbarToggleClass(
                            tab === "preview",
                            !hideFocusRing,
                          )}
                          disabled={disabled}
                          aria-label={m.previewLabel}
                          aria-pressed={tab === "preview"}
                          onClick={() => {
                            activeTab.value = "preview";
                          }}
                        >
                          <MdToolbarIconPreview />
                        </button>
                      </MdToolbarItemTip>
                    </div>
                  )}
                  {canUploadImage && !readOnly && (
                    <div class={toolbarGroupCls}>
                      <MdToolbarItemTip content={m.insertImage}>
                        <button
                          type="button"
                          class={twMerge(
                            toolbarBtnBase,
                            controlBlueFocusRing(!hideFocusRing),
                          )}
                          disabled={disabled}
                          aria-label={m.insertImage}
                          onClick={() => {
                            const el = document.getElementById(mdUploadInputId);
                            if (el instanceof HTMLInputElement) el.click();
                          }}
                        >
                          <MdToolbarIconImage />
                        </button>
                      </MdToolbarItemTip>
                      <input
                        id={mdUploadInputId}
                        type="file"
                        accept="image/*"
                        class="hidden"
                        disabled={disabled}
                        onChange={handleMdUploadChange}
                      />
                    </div>
                  )}
                </div>
                {allowFullscreen && (
                  <div
                    class={twMerge(
                      toolbarGroupCls,
                      "shrink-0 border-r-0 pr-0",
                    )}
                  >
                    <MdToolbarItemTip
                      content={fs ? m.fullscreenExit : m.fullscreen}
                    >
                      <button
                        type="button"
                        class={twMerge(
                          toolbarBtnBase,
                          controlBlueFocusRing(!hideFocusRing),
                        )}
                        disabled={disabled}
                        aria-label={fs ? m.fullscreenExit : m.fullscreen}
                        onClick={toggleMdFullscreen}
                      >
                        <MdToolbarIconFullscreen exit={fs} />
                      </button>
                    </MdToolbarItemTip>
                  </div>
                )}
              </div>
            )}
            <div
              class={twMerge(
                "flex min-h-0 flex-1 flex-col gap-2",
                showSplitDesktop &&
                  "md:flex-row md:items-stretch md:overflow-hidden",
                showSplitDesktop &&
                  (fs ? "md:flex-1 md:min-h-0" : "md:max-h-[70vh]"),
                showSplitDesktop && editorMinHeightClass,
              )}
            >
              {editorPane}
              {showSplitDesktop && (
                <div
                  class="w-px shrink-0 self-stretch bg-slate-200 dark:bg-slate-600"
                  aria-hidden="true"
                />
              )}
              {previewPane}
            </div>
          </>
        );
      }}
    </div>
  );
}
