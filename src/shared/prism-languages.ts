/**
 * @module shared/prism-languages
 * @description CodeBlock 与 Markdown 预览共用的 Prism 语言表。
 * 语法包在第一次高亮时再加载。根入口重新导出本模块时，不能在顶层 `import "prismjs/..."`，
 * 否则没用到代码高亮的页面也会把 Prism 打进首包。
 */

/** 已注册／允许高亮的语言 id（含别名） */
export const PRISM_LANG_ALLOW = new Set([
  "plaintext",
  "markup",
  "html",
  "css",
  "javascript",
  "typescript",
  "json",
  "bash",
  "shell",
  "markdown",
  "jsx",
  "tsx",
]);

/**
 * 归一化语言 id：html→markup、shell→bash；tsx 无独立 grammar 时回退 typescript。
 *
 * @returns 可用于 `Prism.languages[id]` 的 id，或 `null`（不在白名单）
 */
export function normalizePrismLang(
  language: string | undefined | null,
): string | null {
  let lang = (language ?? "plaintext").toLowerCase();
  if (!PRISM_LANG_ALLOW.has(lang)) return null;
  if (lang === "html") lang = "markup";
  if (lang === "shell") lang = "bash";
  if (lang === "plaintext") return "plaintext";
  return lang;
}

type PrismLike = {
  languages?: Record<string, unknown>;
  highlight: (code: string, grammar: unknown, lang: string) => string;
  manual?: boolean;
};

type PrismModule = { default?: PrismLike };

/** 语言组件的前置依赖（Prism `components.json` 的 require） */
const LANG_DEPS: Record<string, readonly string[]> = {
  javascript: ["clike"],
  typescript: ["javascript"],
  jsx: ["markup", "javascript"],
  tsx: ["jsx", "typescript"],
  markdown: ["markup"],
};

const LANG_LOADERS: Record<string, () => Promise<unknown>> = {
  markup: () => import("prismjs/components/prism-markup.js"),
  css: () => import("prismjs/components/prism-css.js"),
  clike: () => import("prismjs/components/prism-clike.js"),
  javascript: () => import("prismjs/components/prism-javascript.js"),
  typescript: () => import("prismjs/components/prism-typescript.js"),
  jsx: () => import("prismjs/components/prism-jsx.js"),
  tsx: () => import("prismjs/components/prism-tsx.js"),
  json: () => import("prismjs/components/prism-json.js"),
  bash: () => import("prismjs/components/prism-bash.js"),
  markdown: () => import("prismjs/components/prism-markdown.js"),
};

const loadedLangs = new Set<string>();
let prismPromise: Promise<PrismLike> | null = null;

/**
 * 在加载核心之前打开 `manual`，避免 Prism 扫描整页 `code` 并改写 DOM。
 */
function armPrismManual(): void {
  const host = globalThis as typeof globalThis & { Prism?: PrismLike };
  if (host.Prism == null) host.Prism = { manual: true, highlight: () => "" };
  else host.Prism.manual = true;
}

function loadPrism(): Promise<PrismLike> {
  if (prismPromise == null) {
    armPrismManual();
    prismPromise = import("prismjs/components/prism-core.js").then((mod) => {
      const loaded = mod as PrismModule;
      const prism = loaded.default ??
        (globalThis as { Prism?: PrismLike }).Prism;
      if (prism == null || typeof prism.highlight !== "function") {
        throw new Error("Prism core did not load");
      }
      prism.manual = true;
      return prism;
    }).catch((error) => {
      prismPromise = null;
      throw error;
    });
  }
  return prismPromise;
}

async function ensureLang(lang: string): Promise<void> {
  if (loadedLangs.has(lang)) return;
  const deps = LANG_DEPS[lang] ?? [];
  for (const dep of deps) await ensureLang(dep);
  if (loadedLangs.has(lang)) return;
  const load = LANG_LOADERS[lang];
  if (load == null) return;
  await load();
  loadedLangs.add(lang);
}

/**
 * 对白名单语言做 Prism 高亮。语法包按需加载，因此返回 Promise。
 * 失败、未知语言或仍在加载时返回 `null`（调用方应保留 textContent）。
 */
export function highlightPrismCode(
  code: string,
  language: string | undefined | null,
): Promise<string | null> {
  const lang0 = normalizePrismLang(language);
  if (lang0 == null || lang0 === "plaintext") return Promise.resolve(null);
  return highlightWhenReady(code, lang0);
}

async function highlightWhenReady(
  code: string,
  lang0: string,
): Promise<string | null> {
  try {
    const prism = await loadPrism();
    await ensureLang(lang0);
    let lang = lang0;
    let grammar = prism.languages?.[lang];
    if (!grammar && lang === "tsx") {
      grammar = prism.languages?.["typescript"];
      if (grammar) lang = "typescript";
    }
    if (!grammar) return null;
    return prism.highlight(code, grammar, lang);
  } catch {
    return null;
  }
}
