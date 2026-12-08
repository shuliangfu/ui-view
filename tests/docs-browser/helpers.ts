/**
 * @fileoverview docs 浏览器 E2E：全局单例 dev server + 浏览器 context。
 * 所有测试共用一个 dev server，省去重复启停开销。
 *
 * 用法：`import { sharedEnv, DOCS_BROWSER_CONFIG, runKeywordAndShallowHere } from "./helpers.ts"`
 * 测试文件不需要自己启停 server，直接用 `sharedEnv.goto / waitDocMainReady / getMainText`。
 */

import {
  connect,
  createCommand,
  dirname,
  execPath,
  getEnv,
  getEnvAll,
  IS_DENO,
  join,
  platform,
} from "@dreamer/runtime-adapter";
import type { SpawnedProcess } from "@dreamer/runtime-adapter";
import { cleanupAllBrowsers, expect } from "@dreamer/test";
import { createBrowserContext } from "@dreamer/test/browser";
import {
  installSyncProcessExitHook,
  isReservedDocsE2EPort,
  killOwnedDocsProcess,
  startWithCleanupOnFailure,
} from "./docs-process-guard.ts";

/**
 * 文档页 E2E 用的浏览器上下文（与 `DOCS_BROWSER_CONFIG` 下 TestContext.browser 一致）。
 */
export type DocsBrowserTestContext = {
  browser?: {
    goto?: (url: string) => Promise<unknown>;
    /** Playwright Page（@dreamer/test 注入）；用于自定义 `goto` 超时等 */
    page?: {
      goto: (
        url: string,
        options?: { waitUntil?: string; timeout?: number },
      ) => Promise<unknown>;
    };
    evaluate: (fn: () => unknown) => Promise<unknown>;
    waitFor?: (
      fn: () => boolean,
      options?: { timeout?: number },
    ) => Promise<void>;
  };
};

/**
 * `sharedEnv.goto` 第三参：重型文档路由（如 ConfigProvider）冷编译时可能超过默认 60s 导航超时。
 */
export type SharedEnvGotoOptions = {
  /** Playwright `page.goto` 的 timeout；默认 60000 */
  navigationTimeoutMs?: number;
  /** `goto` 后 `waitMainChars` 等待 main 就绪的上限 */
  waitMainTimeoutMs?: number;
  /**
   * Playwright 导航完成条件。默认已是 `commit`：macOS CI 长跑末段 `domcontentloaded`
   * 可能拖满 60s 测试超时；提交后再由 `waitMainChars` 轮询 main 正文。
   */
  waitUntil?: "commit" | "domcontentloaded" | "load";
  /**
   * 保留当前文档站源上的 cookie / localStorage / sessionStorage，以及多余页面。
   * 默认 false：每次 `goto` 先清空，避免跨文件、跨用例污染。
   * 验证刷新后仍保留的用例请用 `page.reload()`（不走本重置），不要依赖此开关。
   */
  keepClientState?: boolean;
  /**
   * 保留当前视口。默认 false：`goto` 前恢复为 {@link DEFAULT_DOCS_VIEWPORT}，
   * 避免上例残留的 390 宽影响未显式设视口的用例。需要窄屏的用例在 `goto` 之后再设。
   */
  keepViewport?: boolean;
};

/** 文档站 E2E 默认视口；与多数 physical 用例的桌面宽度一致 */
export const DEFAULT_DOCS_VIEWPORT = { width: 1280, height: 900 } as const;

/**
 * ConfigProvider 文档路由：冷编译略重于普通页；此前超长超时多为 **ConfigProvider 渲染循环**
 * （已在 config-store 浅比较修复）。此处保留略宽裕的导航与 main 等待即可。
 */
export const HEAVY_DOC_GOTO_OPTIONS: SharedEnvGotoOptions = {
  waitUntil: "domcontentloaded",
  navigationTimeoutMs: 90_000,
  waitMainTimeoutMs: 60_000,
};

/** `goto` 后判定「main 已出水」的最小字符数（显著低于多数文档页真实长度） */
const GOTO_MAIN_MIN_CHARS = 24;

/** 严格示例块断言前默认等待的 main 最小字符数（替代固定 ~520ms） */
const STRICT_DOC_MAIN_MIN_CHARS = 52;

/** 内部固定延迟（毫秒），保留供极少数动画/交互节拍使用 */
function delayMs(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/** 已对 `browser.evaluate` 打过 tsx keepNames 补丁的标记 */
const EVAL_TSX_KEEPNAMES_PATCHED = Symbol.for(
  "ui-view.docsBrowser.evalTsxKeepNamesPatched",
);

/**
 * Node + tsx（esbuild `keepNames: true`）会把 `page.evaluate` 回调里的
 * `const sleep = ...` / `function sleep` 改写成 `__name(fn, "sleep")`。
 * Playwright 把 `fn.toString()` 送进浏览器后，页内没有该 helper，于是抛
 * `ReferenceError: __name is not defined`（Deno/Bun 不插或插法不同，故仅 Node 红）。
 *
 * 在每个 browser context 上包一层：若源码含 `__name`，则用 `new Function`
 * 重建并注入恒等 `__name`，再交给原 `evaluate`（保留宿主超时）。
 */
function patchBrowserEvaluateForTsxKeepNames(
  t: DocsBrowserTestContext,
): void {
  const browser = t.browser as
    | (NonNullable<DocsBrowserTestContext["browser"]> & {
      [EVAL_TSX_KEEPNAMES_PATCHED]?: boolean;
    })
    | undefined;
  if (!browser?.evaluate || browser[EVAL_TSX_KEEPNAMES_PATCHED]) return;
  const original = browser.evaluate.bind(browser);
  browser.evaluate = ((fn: () => unknown) => {
    if (typeof fn !== "function") {
      return original(fn as () => unknown);
    }
    const src = Function.prototype.toString.call(fn);
    if (!src.includes("__name")) {
      return original(fn);
    }
    // 重建函数体在 Node 运行时生成，不再经 tsx keepNames；并把 __name 做成恒等。
    const rebuilt = new Function(
      "const __name = function (f) { return f; };" +
        `return (${src}).apply(this, arguments);`,
    ) as () => unknown;
    return original(rebuilt);
  }) as typeof browser.evaluate;
  browser[EVAL_TSX_KEEPNAMES_PATCHED] = true;
}

/**
 * 轮询直到页面上至少有一个 Dreamer 委托句柄（`__onclick` 等）。
 * 首页 `/` 没有 `<main>`，句柄常挂在顶栏（如主题切换），故在 `document.body` 内查找。
 * `location.reload()` 后正文可能先出水、事件句柄稍后才挂上——CI 上固定 100ms 不够，
 * 会导致 `__onclick` 未就绪时 `.click()` 也不走委托，UI 交互用例集体红。
 *
 * @param t 浏览器上下文
 * @param timeoutMs 超时毫秒
 */
async function waitDreamerHandlers(
  t: DocsBrowserTestContext,
  timeoutMs: number,
): Promise<void> {
  if (typeof t?.browser?.evaluate !== "function") {
    throw new Error("Target page, context or browser has been closed");
  }
  const deadline = Date.now() + timeoutMs;
  const wf = t.browser?.waitFor;
  /** 作为 `new Function(body)` 的函数体：直接 return boolean */
  const probeBody = "const root = document.body;" +
    "if (!root) return false;" +
    'const names = ["__onclick","__onchange","__oninput","__onkeydown","__onpointerdown"];' +
    "const nodes = root.querySelectorAll(\"button,a,input,textarea,select,[role='button'],[role='switch'],[role='checkbox'],[role='radio'],[role='tab'],[role='menuitem'],[data-tree-expand-key]\");" +
    "for (let i = 0; i < nodes.length; i++) {" +
    "  const el = nodes[i];" +
    "  for (let j = 0; j < names.length; j++) {" +
    '    if (typeof el[names[j]] === "function") return true;' +
    "  }" +
    "}" +
    "return false;";
  if (typeof wf === "function") {
    const remaining = deadline - Date.now();
    if (remaining > 0) {
      try {
        await wf(
          new Function(probeBody) as () => boolean,
          { timeout: remaining },
        );
        return;
      } catch (err) {
        if (isMissingPageMethodError(err) || isDeadBrowserNavError(err)) {
          throw new Error("Target page, context or browser has been closed");
        }
        /* 继续兜底轮询 */
      }
    }
  }
  while (Date.now() < deadline) {
    try {
      const ready = (await t.browser.evaluate(
        new Function(probeBody) as () => boolean,
      )) as boolean;
      if (ready) return;
    } catch (err) {
      if (isMissingPageMethodError(err) || isDeadBrowserNavError(err)) {
        throw new Error("Target page, context or browser has been closed");
      }
      throw err;
    }
    await delayMs(50);
  }
}

/**
 * 浏览器内路由核对：goto 可能传入带 query / hash 的完整路径，
 * 只与 location.pathname 比对（页面随后可能改写 search）。
 */
function docsPathnameCheckSrc(expectedPath: string): string {
  return (
    `const expected = ${JSON.stringify(expectedPath)};` +
    "const raw = String(expected).split('#')[0];" +
    "const e = (raw.split('?')[0] || '/').replace(/\\/+$/, '') || '/';" +
    "const p = (location.pathname || '/').replace(/\\/+$/, '') || '/';" +
    "if (p !== e && !p.endsWith(e)) return false;"
  );
}

/**
 * 等当前文档至少到达 `interactive`（DOM 已解析）或 `complete`。
 * 不要求 window `load`（`complete`）：图片等子资源若一直不结束，页面会永远停在
 * `interactive`。Deno macOS/Windows CI 上 Image / ImageViewer / ChartBar 曾因此
 * 每条用例空等 25s～60s，桌面页测 shard 跑到 1～2 小时后 Playwright 断连。
 * 不把 Playwright `goto` 的 `waitUntil` 改成 `load` / `domcontentloaded`：
 * 那两项在 macOS CI 长跑末段曾让导航本身拖满 60s 测试超时。
 * `waitUntil: commit` 之后旧文档可能已经是 interactive/complete，必须同时等到目标路由。
 *
 * @param t 浏览器上下文
 * @param timeoutMs 超时毫秒；超时抛出含 readyState / pathname 的明确错误
 * @param expectedPath 可选：目标路由（可带 query / hash；比对时只取 pathname），避免把旧页的就绪当成新页已加载
 */
async function waitDocumentComplete(
  t: DocsBrowserTestContext,
  timeoutMs: number,
  expectedPath?: string,
): Promise<void> {
  if (typeof t?.browser?.evaluate !== "function") {
    throw new Error("Target page, context or browser has been closed");
  }
  const deadline = Date.now() + timeoutMs;
  const pathCheck = expectedPath ? docsPathnameCheckSrc(expectedPath) : "";
  const probeBody = pathCheck +
    'const s = document.readyState; return s === "interactive" || s === "complete";';
  const snapshotBody = "return {" +
    '  readyState: String(document.readyState || ""),' +
    '  pathname: String(location.pathname || ""),' +
    '  title: String(document.title || "")' +
    "};";
  const wf = t.browser?.waitFor;
  if (typeof wf === "function") {
    const remaining = deadline - Date.now();
    if (remaining > 0) {
      try {
        await wf(
          new Function(probeBody) as () => boolean,
          { timeout: remaining },
        );
        return;
      } catch (err) {
        if (isMissingPageMethodError(err) || isDeadBrowserNavError(err)) {
          throw new Error("Target page, context or browser has been closed");
        }
        /* 继续兜底轮询（仍在同一 deadline 内），最后抛出更清楚的超时信息 */
      }
    }
  }
  while (Date.now() < deadline) {
    try {
      const ready = (await t.browser.evaluate(
        new Function(probeBody) as () => boolean,
      )) as boolean;
      if (ready) return;
    } catch (err) {
      if (isMissingPageMethodError(err) || isDeadBrowserNavError(err)) {
        throw new Error("Target page, context or browser has been closed");
      }
      throw err;
    }
    await delayMs(50);
  }
  let snap = { readyState: "unknown", pathname: "", title: "" };
  try {
    snap = (await t.browser.evaluate(
      new Function(snapshotBody) as () => typeof snap,
    )) as typeof snap;
  } catch {
    /* 超时信息尽量带上快照 */
  }
  const want = expectedPath ? `，期望路由 ${expectedPath}` : "";
  throw new Error(
    `文档未在 ${timeoutMs}ms 内进入 interactive 或 complete` +
      `${want}；当前 readyState=${snap.readyState} pathname=${snap.pathname}` +
      (snap.title ? ` title=${snap.title}` : ""),
  );
}

/**
 * dweb 客户端在路由 chunk 动态 import 失败时会渲染错误页（「出错了」+
 * `Failed to fetch dynamically imported module` +「重新加载」）。
 * 正文长度足以通过 main 出字等待，但不是目标文档。Windows Node CI 上
 * `/desktop/charts/bubble` 首次导航偶发此页，同文件后续 `goto` 可恢复。
 */
const DOCS_DYNAMIC_IMPORT_ERROR_RE =
  /Failed to fetch dynamically imported module/i;

const DOCS_DYNAMIC_IMPORT_ERROR_PREFIX = "文档动态导入失败";

/** 动态 import 失败后，重新导航的最多额外次数 */
const DOCS_DYNAMIC_IMPORT_RETRIES = 2;

function isDocsDynamicImportErrorText(text: string): boolean {
  return DOCS_DYNAMIC_IMPORT_ERROR_RE.test(text);
}

function isDocsDynamicImportError(err: unknown): boolean {
  return err instanceof Error &&
    err.message.startsWith(DOCS_DYNAMIC_IMPORT_ERROR_PREFIX);
}

async function readDocsVisibleText(
  t: DocsBrowserTestContext,
): Promise<string> {
  if (!t?.browser) return "";
  return ((await t.browser.evaluate(() => {
    const main = document.querySelector("main");
    return (main?.innerText ?? document.body?.innerText ?? "").trim();
  })) as string) ?? "";
}

async function throwIfDocsDynamicImportError(
  t: DocsBrowserTestContext,
): Promise<void> {
  const text = await readDocsVisibleText(t);
  if (!isDocsDynamicImportErrorText(text)) return;
  throw new Error(
    `${DOCS_DYNAMIC_IMPORT_ERROR_PREFIX}，将重新导航：${text.slice(0, 240)}`,
  );
}

async function runWithDocsDynamicImportRetry(
  run: () => Promise<void>,
): Promise<void> {
  let lastErr: unknown;
  for (let i = 0; i <= DOCS_DYNAMIC_IMPORT_RETRIES; i++) {
    try {
      await run();
      return;
    } catch (err) {
      lastErr = err;
      if (
        !isDocsDynamicImportError(err) ||
        i === DOCS_DYNAMIC_IMPORT_RETRIES
      ) {
        throw err;
      }
    }
  }
  throw lastErr;
}

/**
 * 导航后的统一就绪链，共用一段超时预算，避免就绪 + main + 句柄串行叠满 60s 测试超时。
 * 顺序：文档 interactive/complete → 目标路由 main 出字 → Dreamer 事件句柄。
 *
 * @param t 浏览器上下文
 * @param timeoutMs 整段等待上限
 * @param expectedPath 目标路由（可带 query / hash；比对时只取 pathname）
 */
async function waitAfterDocsNavigate(
  t: DocsBrowserTestContext,
  timeoutMs: number,
  expectedPath?: string,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  const need = (step: string): number => {
    const ms = deadline - Date.now();
    if (ms <= 0) {
      throw new Error(
        `导航后等待超时：在「${step}」之前已用尽 ${timeoutMs}ms`,
      );
    }
    return ms;
  };
  await waitDocumentComplete(
    t,
    need("文档 interactive/complete"),
    expectedPath,
  );
  await waitMainChars(t, GOTO_MAIN_MIN_CHARS, need("main 出字"), expectedPath);
  // 动态 import 失败页也会出字；先识别再等句柄，避免在错误页上耗尽预算
  await throwIfDocsDynamicImportError(t);
  await waitDreamerHandlers(t, Math.min(need("Dreamer 事件句柄"), 18_000));
}

async function waitMainChars(
  t: DocsBrowserTestContext,
  minChars: number,
  timeoutMs: number,
  expectedPath?: string,
): Promise<void> {
  /** 整段等待共用截止时刻，避免「waitFor 跑满 + 轮询再跑满」叠加超过单次调用上限（曾拖满 60s 测试超时） */
  const deadline = Date.now() + timeoutMs;
  const wf = t.browser?.waitFor;
  // 浏览器内不能闭包宿主变量：把 minChars / 目标 pathname 内联进函数体。
  // waitUntil: commit 后旧文档的 main 可能仍在，必须等到新路由的正文。
  const pathCheck = expectedPath ? docsPathnameCheckSrc(expectedPath) : "";
  const probeSrc = pathCheck +
    `const root = document.querySelector("main") || document.body; return (root?.innerText?.length ?? 0) >= ${
      Number(minChars)
    };`;
  if (typeof wf === "function") {
    const remaining = deadline - Date.now();
    if (remaining > 0) {
      try {
        await wf(
          new Function(probeSrc) as () => boolean,
          { timeout: remaining },
        );
        return;
      } catch (err) {
        if (isMissingPageMethodError(err) || isDeadBrowserNavError(err)) {
          throw new Error("Target page, context or browser has been closed");
        }
        /* 继续兜底轮询（仍在同一 deadline 内） */
      }
    }
  }
  while (Date.now() < deadline) {
    try {
      const ready = (await t.browser!.evaluate(
        new Function(probeSrc) as () => boolean,
      )) as boolean;
      if (ready) return;
    } catch (err) {
      if (isMissingPageMethodError(err) || isDeadBrowserNavError(err)) {
        throw new Error("Target page, context or browser has been closed");
      }
      throw err;
    }
    await delayMs(40);
  }
  throw new Error(
    `文档正文未在 ${timeoutMs}ms 内出字（至少 ${minChars} 字` +
      (expectedPath ? `，期望路由 ${expectedPath}` : "") +
      "）",
  );
}

/**
 * `main` 内浅层交互探针（与各 page-tests 原拷贝逻辑一致，集中维护）。
 *
 * @param t 浏览器上下文
 * @param mainTextFallback 关键词探针失败时的正文兜底（用于长度/图表类页面）
 */
export async function shallowInteractMainHere(
  t: DocsBrowserTestContext,
  mainTextFallback: string,
): Promise<void> {
  if (!t?.browser) return;
  const runProbe = () =>
    t.browser!.evaluate(() => {
      const main = document.querySelector("main");
      if (!main) return { ok: false, acted: false };
      const listbox = main.querySelector(
        'button[aria-haspopup="listbox"]',
      ) as HTMLButtonElement | null;
      if (listbox && !listbox.disabled) {
        listbox.click();
        return { ok: true, acted: true };
      }
      const range = main.querySelector(
        'input[type="range"]',
      ) as HTMLInputElement | null;
      if (range) {
        const max = Number(range.max) || 100;
        const cur = Number(range.value) || 0;
        range.value = String(Math.min(max, cur + 5));
        range.dispatchEvent(new Event("input", { bubbles: true }));
        return { ok: true, acted: true };
      }
      const cb = main.querySelector(
        'input[type="checkbox"]:not(:disabled)',
      ) as HTMLInputElement | null;
      if (cb) {
        cb.click();
        return { ok: true, acted: true };
      }
      const rad = main.querySelector(
        'input[type="radio"]:not(:disabled)',
      ) as HTMLInputElement | null;
      if (rad) {
        rad.click();
        return { ok: true, acted: true };
      }
      const fileInput = main.querySelector(
        'input[type="file"]:not(:disabled)',
      ) as HTMLInputElement | null;
      if (fileInput) {
        fileInput.click();
        return { ok: true, acted: true };
      }
      const input = main.querySelector(
        "textarea:not(:disabled), input:not([type=hidden]):not([type=button]):not([type=submit]):not([type=file]):not(:disabled)",
      ) as HTMLInputElement | null;
      if (input) {
        input.focus();
        input.value = "e2e-probe";
        input.dispatchEvent(new Event("input", { bubbles: true }));
        return { ok: true, acted: true };
      }
      const btn = main.querySelector(
        'button[type="button"]:not([disabled]), button:not([type]):not([disabled])',
      ) as HTMLButtonElement | null;
      if (btn) {
        btn.click();
        return { ok: true, acted: true };
      }
      const table = main.querySelector("table");
      if (table) {
        const cellBtn = table.querySelector(
          "td button, td a",
        ) as HTMLElement | null;
        if (cellBtn) {
          cellBtn.click();
          return { ok: true, acted: true };
        }
      }
      const len = main.innerText?.length ?? 0;
      return { ok: true, acted: false, len };
    }) as Promise<{ ok: boolean; acted?: boolean; len?: number }>;
  let probe: { ok: boolean; acted?: boolean; len?: number };
  try {
    probe = await runProbe();
  } catch (err) {
    if (!isRecoverableBrowserError(err)) throw err;
    await recoverAndRevisit(t, {
      resourceExhausted: isResourceExhaustedSpawnError(err),
    });
    probe = await runProbe();
  }

  expect(probe.ok).toBe(true);
  if (!probe.acted) {
    expect(
      (probe.len ?? mainTextFallback.length) > 100 ||
        /canvas|Chart|svg|代码|API|示例/.test(mainTextFallback),
    ).toBe(true);
  }
}

/** 绑定宿主 `fetch`，健康检查走 Deno/Bun 网络栈 */
const hostFetch = globalThis.fetch.bind(globalThis);

/** 与 `docs/src/config/main.dev.ts` 默认一致；实际端口在 `start()` 内探测 */
const PREFERRED_DOCS_PORT = 3000;

/**
 * docs dev 子进程从 spawn 到根路径 `GET /` 成功的最长等待（毫秒）。
 * CI 或本机可调大：`UI_VIEW_DOCS_DEV_START_MS=180000`。
 */
function docsDevStartupDeadlineMs(): number {
  const raw = getEnv("UI_VIEW_DOCS_DEV_START_MS");
  if (raw != null && raw !== "") {
    const n = Number.parseInt(raw, 10);
    if (Number.isFinite(n) && n >= 15_000) return n;
  }
  return 120_000;
}

/**
 * 按进程 PID 偏移首选端口，减轻多 worker / 并行 `deno test --jobs>1` 时同时抢 3000 的竞态。
 *
 * @returns 起始探测端口（落在 [3000, 3179] 一带）
 */
function preferredPortStart(): number {
  try {
    const denoPid = (globalThis as { Deno?: { pid?: number } }).Deno?.pid;
    if (typeof denoPid === "number" && Number.isFinite(denoPid)) {
      return PREFERRED_DOCS_PORT + Math.abs(denoPid % 180);
    }
  } catch {
    /* ignore */
  }
  try {
    const proc = (globalThis as { process?: { pid?: number } }).process;
    if (typeof proc?.pid === "number" && Number.isFinite(proc.pid)) {
      return PREFERRED_DOCS_PORT + Math.abs(proc.pid % 180);
    }
  } catch {
    /* ignore */
  }
  return PREFERRED_DOCS_PORT;
}

/**
 * 检测端口是否已有**活跃监听**（对端 accept 新连接）
 * @param host 主机
 * @param port 端口
 */
async function isPortInUse(host: string, port: number): Promise<boolean> {
  try {
    const conn = await connect({ host, port });
    conn.close();
    return true;
  } catch {
    return false;
  }
}

/**
 * 在**本进程**尝试 `listen` 该端口，判断子进程 docs dev 能否成功绑定。
 *
 * @param host 与 docs `main.dev` 一致，一般为 `127.0.0.1`
 * @param port 待测端口
 */
function canBindPortLocally(host: string, port: number): boolean {
  const DenoRef = (globalThis as {
    Deno?: {
      listen: (
        o: { hostname: string; port: number },
      ) => { close: () => void };
    };
  })
    .Deno;
  if (DenoRef?.listen) {
    try {
      const listener = DenoRef.listen({ hostname: host, port });
      listener.close();
      return true;
    } catch {
      return false;
    }
  }
  // Node / Bun：同步探测不可靠；交给 findAvailablePort 的 isPortInUse 异步路径
  return false;
}

/**
 * 从起始端口起查找第一个**本机可 bind** 的端口
 * @param host 主机
 * @param startPort 首选端口
 * @param maxAttempts 最大尝试次数
 */
async function findAvailablePort(
  host: string,
  startPort: number,
  maxAttempts = 200,
): Promise<number> {
  const DenoRef = (globalThis as { Deno?: { listen: unknown } }).Deno;
  for (let i = 0; i < maxAttempts; i++) {
    const port = startPort + i;
    if (isReservedDocsE2EPort(port)) continue;
    if (DenoRef?.listen) {
      if (canBindPortLocally(host, port)) return port;
      continue;
    }
    if (!(await isPortInUse(host, port))) return port;
  }
  throw new Error(
    `docs e2e: 从端口 ${startPort} 起尝试 ${maxAttempts} 次均无法 bind 或均被占用，无法启动 dev`,
  );
}

/** 规整绝对路径 */
function normalizeAbsolutePath(p: string): string {
  const isAbsolute = p.startsWith("/") || /^[A-Za-z]:[\\/]/.test(p);
  const parts = p.replace(/\\/g, "/").split("/").filter(Boolean);
  const out: string[] = [];
  for (const part of parts) {
    if (part === "..") out.pop();
    else if (part !== ".") out.push(part);
  }
  const joined = out.join("/");
  if (!isAbsolute) return joined;
  if (out[0] && /^[A-Za-z]:$/.test(out[0])) return joined;
  return "/" + joined;
}

const _helpersDir = dirname(
  typeof import.meta.url !== "undefined" && import.meta.url.startsWith("file:")
    ? new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")
    : join(".", "tests", "docs-browser", "helpers.ts"),
);

/** ui-view 包根（`tests/docs-browser` 的上两级） */
const UI_VIEW_ROOT = normalizeAbsolutePath(join(_helpersDir, "..", ".."));
/** docs 应用根目录 */
export const DOCS_ROOT = join(UI_VIEW_ROOT, "docs");

/**
 * 浏览器子进程入口：与 `tests/browser-stub.js` 一致
 */
function entryPointForBrowser(): string {
  return join(UI_VIEW_ROOT, "tests", "browser-stub.js");
}

/**
 * 传给 `it(..., DOCS_BROWSER_CONFIG)` 的浏览器选项
 */
export const DOCS_BROWSER_CONFIG = {
  // 共享 docs 子进程与 Playwright 会在用例之间保持存活；Deno 资源检查会把它们判为泄漏。
  // 仅此配置关闭，不作为单测或非浏览器用例的全局开关，也不用来掩盖进程泄漏。
  sanitizeOps: false,
  sanitizeResources: false,
  timeout: 60_000,
  browser: {
    enabled: true,
    headless: true,
    browserSource: "test" as const,
    entryPoint: entryPointForBrowser(),
    bodyContent: '<div id="root"></div>',
    browserMode: true,
    moduleLoadTimeout: 20_000,
  },
};

// ─── 全局单例 dev server ─────────────────────────────────────────────

let _singletonPort = PREFERRED_DOCS_PORT;
let _singletonBaseUrl = `http://127.0.0.1:${_singletonPort}`;
let _singletonProcess: SpawnedProcess | null = null;
let _singletonPid = 0;
let _singletonStarted = false;
let _singletonStartPromise: Promise<void> | null = null;
/** 为 false 时表示由父进程（如 test-node.mjs）托管，cleanup 不得杀 */
let _singletonOwnsProcess = true;
let _exitHookInstalled = false;

function installDocsServerExitHook(): void {
  if (_exitHookInstalled) return;
  _exitHookInstalled = true;
  // Deno 正常退出没有 process.on("exit")；必须同时挂 unload。杀进程树，避免 Bun 孤儿。
  installSyncProcessExitHook(() => {
    if (!_singletonOwnsProcess) return;
    const proc = _singletonProcess;
    const pid = _singletonPid;
    _singletonProcess = null;
    _singletonPid = 0;
    killOwnedDocsProcess(proc, pid);
  });
}

async function _probeDocsDevOk(timeoutMs: number): Promise<boolean> {
  const controller = new AbortController();
  const tid = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await hostFetch(`${_singletonBaseUrl.replace(/\/$/, "")}/`, {
      signal: controller.signal,
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(tid);
  }
}

async function _startServer(): Promise<void> {
  installDocsServerExitHook();
  if (_singletonStarted) {
    if (await _probeDocsDevOk(5000)) return;
    await _killServer();
  }

  // 父进程（test-node.mjs）已拉起共享 docs server 时复用，避免 Node 每文件 spawn 泄漏端口
  const externalBase = getEnv("UI_VIEW_DOCS_E2E_BASE_URL");
  if (externalBase && externalBase.trim() !== "") {
    _singletonBaseUrl = externalBase.replace(/\/$/, "");
    const extPort = getEnv("UI_VIEW_DOCS_E2E_PORT");
    if (extPort) {
      const n = Number.parseInt(extPort, 10);
      if (Number.isFinite(n) && n > 0) _singletonPort = n;
    }
    _singletonOwnsProcess = false;
    _singletonProcess = null;
    const deadlineMs = docsDevStartupDeadlineMs();
    const deadline = Date.now() + deadlineMs;
    let ready = false;
    while (Date.now() < deadline) {
      if (await _probeDocsDevOk(2000)) {
        ready = true;
        break;
      }
      await new Promise((r) => setTimeout(r, 300));
    }
    if (!ready) {
      throw new Error(
        `Docs dev server (external UI_VIEW_DOCS_E2E_BASE_URL) not ready within ${deadlineMs}ms: ${_singletonBaseUrl}`,
      );
    }
    _singletonStarted = true;
    return;
  }

  _singletonPort = await findAvailablePort("127.0.0.1", preferredPortStart());
  _singletonBaseUrl = `http://127.0.0.1:${_singletonPort}`;
  _singletonOwnsProcess = true;
  // Docs app is Deno-based. Under Bun/Node, spawn PATH `deno` (CI installs it)
  // instead of `node run dev` / relying on package.json → deno indirection alone.
  const docsCmd = IS_DENO ? execPath() : "deno";
  const cmd = createCommand(docsCmd, {
    args: ["run", "-A", "src/main.ts"],
    cwd: DOCS_ROOT,
    env: {
      ...getEnvAll(),
      PORT: String(_singletonPort),
      UI_VIEW_DOCS_BROWSER_E2E: "1",
    },
    stdout: "inherit",
    stderr: "inherit",
  });
  await startWithCleanupOnFailure(async () => {
    _singletonProcess = cmd.spawn();
    _singletonPid = _singletonProcess.pid ?? 0;

    const deadlineMs = docsDevStartupDeadlineMs();
    const deadline = Date.now() + deadlineMs;
    let ready = false;
    while (Date.now() < deadline) {
      try {
        const r = await hostFetch(_singletonBaseUrl + "/");
        if (r.ok) {
          ready = true;
          break;
        }
      } catch {
        // 服务尚未就绪
      }
      await new Promise((r) => setTimeout(r, 300));
    }
    if (!ready) {
      throw new Error(
        `Docs dev server did not start within ${deadlineMs}ms (set UI_VIEW_DOCS_DEV_START_MS to override).`,
      );
    }
    /** 根路径已通后再短暂 settle；过长会拖慢首测（健康检查已通过） */
    const settleMs = platform() === "windows" ? 1200 : 1500;
    await new Promise((r) => setTimeout(r, settleMs));
    _singletonStarted = true;
  }, () => _killServer());
}

async function _killServer(): Promise<void> {
  if (!_singletonOwnsProcess) {
    _singletonStarted = false;
    _singletonPid = 0;
    return;
  }
  const child = _singletonProcess;
  const pid = _singletonPid;
  _singletonProcess = null;
  _singletonPid = 0;
  if (!child && !pid) {
    _singletonStarted = false;
    return;
  }
  killOwnedDocsProcess(child, pid);
  if (child) {
    try {
      await Promise.race([
        child.status,
        new Promise<never>((_, rej) =>
          setTimeout(() => rej(new Error("timeout")), 15_000)
        ),
      ]);
    } catch {
      // ignore
    }
    try {
      child.unref?.();
    } catch {
      // ignore
    }
  }
  await new Promise((r) => setTimeout(r, 300));
  _singletonStarted = false;
}

/**
 * 确保 dev server 存活；失败时自动重启。
 */
async function _ensureAlive(timeoutMs = 5000): Promise<void> {
  if (await _probeDocsDevOk(timeoutMs)) return;
  await _killServer();
  await new Promise((r) => setTimeout(r, 400));
  await _startServer();
  if (await _probeDocsDevOk(timeoutMs)) return;
  throw new Error(`docs dev 健康检查失败（已尝试重启）：${_singletonBaseUrl}`);
}

/**
 * 全局单例 docs browser 测试环境。
 * 整个测试进程只启动一次 dev server，所有测试文件共享。
 *
 * 用法：
 * ```ts
 * import { sharedEnv, DOCS_BROWSER_CONFIG } from "./helpers.ts";
 *
 * describe("xxx", () => {
 *   it("test", async (t) => {
 *     await sharedEnv.goto(t, "/desktop/form/input");
 *     const text = await sharedEnv.getMainText(t);
 *     expect(text).toMatch(/Input/);
 *   }, DOCS_BROWSER_CONFIG);
 * });
 * ```
 *
 * 首次调用 `goto` 时自动启动 dev server；
 * `cleanup()` 在整个测试进程结束时调用一次。
 *
 * **线程安全**：并发 `start()` 只会启动一次（Promise 去重）。
 */

/** Playwright「页／上下文／浏览器已关」类错误（CI 首测冷启时偶发） */
function isDeadBrowserNavError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /Target page, context or browser has been closed|browser is disconnected|Target closed|Browser closed|Connection closed/i
    .test(msg);
}

/**
 * macOS CI 长跑末段常见：进程／线程表耗尽，spawn Chromium／Deno 报
 * `WouldBlock` / `Resource temporarily unavailable (os error 35)`。
 */
function isResourceExhaustedSpawnError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /WouldBlock|Resource temporarily unavailable|os error 35|EAGAIN|EMFILE|too many open files/i
    .test(msg);
}

/**
 * `@dreamer/test` 在用例超时的 finally 里会把共享 `browserCtx.page` 置为 undefined。
 * Deno 超时与下一例 setup 竞态时，`evaluate` / `waitForFunction` 会打在空 page 上。
 */
function isMissingPageMethodError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /Cannot read propert(?:y|ies) of undefined \(reading '(?:evaluate|goto|waitForFunction|waitFor)'\)/i
    .test(msg);
}

function isRecoverableBrowserError(err: unknown): boolean {
  return isDeadBrowserNavError(err) ||
    isResourceExhaustedSpawnError(err) ||
    isMissingPageMethodError(err);
}

/** 最近一次 `sharedEnv.goto` 的路径，供 page 被摘掉后恢复并重新导航 */
let _lastGoto: { path: string; options?: SharedEnvGotoOptions } | undefined;

type PlaywrightBrowserHandle = {
  isConnected?: () => boolean;
  newPage?: () => Promise<{
    goto: (
      url: string,
      options?: { waitUntil?: string; timeout?: number },
    ) => Promise<unknown>;
    setDefaultTimeout?: (ms: number) => void;
    setDefaultNavigationTimeout?: (ms: number) => void;
  }>;
};

type MutableDocsBrowser = NonNullable<DocsBrowserTestContext["browser"]> & {
  browser?: PlaywrightBrowserHandle;
  [key: symbol]: unknown;
};

type DocsPlaywrightPage =
  & NonNullable<
    NonNullable<DocsBrowserTestContext["browser"]>["page"]
  >
  & {
    evaluate?: (fn: () => unknown) => Promise<unknown>;
    waitForFunction?: (
      fn: () => boolean,
      options?: { timeout?: number },
    ) => Promise<unknown>;
    setDefaultTimeout?: (ms: number) => void;
    setDefaultNavigationTimeout?: (ms: number) => void;
  };

/**
 * `t.browser` 是 @dreamer/test 的包装对象，`evaluate` 闭包读的是内部 `context.page`。
 * 只改 `t.browser.page` 不够，必须把 evaluate／goto／waitFor 一并指到新 page。
 */
function rebindDocsBrowserToPage(
  t: DocsBrowserTestContext,
  newPage: DocsPlaywrightPage,
): void {
  const browser = t.browser as MutableDocsBrowser | undefined;
  if (!browser) return;
  try {
    newPage.setDefaultTimeout?.(60_000);
    newPage.setDefaultNavigationTimeout?.(60_000);
  } catch {
    /* ignore */
  }
  browser.page = newPage;
  if (typeof newPage.evaluate === "function") {
    const pageEvaluate = newPage.evaluate.bind(newPage);
    browser.evaluate = ((fn: () => unknown) =>
      pageEvaluate(fn)) as typeof browser.evaluate;
  }
  const pageGoto = newPage.goto.bind(newPage);
  browser.goto = (async (url: string) => {
    await pageGoto(url, { waitUntil: "domcontentloaded", timeout: 60_000 });
  }) as typeof browser.goto;
  if (typeof newPage.waitForFunction === "function") {
    const pageWait = newPage.waitForFunction.bind(newPage);
    browser.waitFor = (async (
      fn: () => boolean,
      options?: { timeout?: number },
    ) => {
      const timeoutMs = options?.timeout ?? 10_000;
      await pageWait(fn, { timeout: timeoutMs });
    }) as typeof browser.waitFor;
  }
  delete browser[EVAL_TSX_KEEPNAMES_PATCHED];
}

/**
 * 把新建的 BrowserContext 绑回当前 TestContext.browser（evaluate／goto／page）。
 */
function rebindDocsBrowserFromContext(
  t: DocsBrowserTestContext,
  ctx: {
    browser: unknown;
    page: unknown;
    evaluate: (fn: () => unknown) => Promise<unknown>;
    goto: (url: string) => Promise<void>;
    waitFor: (
      fn: () => boolean,
      options?: { timeout?: number },
    ) => Promise<void>;
  },
): void {
  const browser = t.browser as MutableDocsBrowser | undefined;
  if (!browser) return;
  browser.browser = ctx.browser as PlaywrightBrowserHandle;
  browser.page = ctx.page as NonNullable<
    DocsBrowserTestContext["browser"]
  >["page"];
  browser.evaluate = ctx.evaluate.bind(ctx) as typeof browser.evaluate;
  browser.goto = ctx.goto.bind(ctx) as typeof browser.goto;
  browser.waitFor = ctx.waitFor.bind(ctx) as typeof browser.waitFor;
  delete browser[EVAL_TSX_KEEPNAMES_PATCHED];
}

/**
 * 导航前页已死／spawn 资源耗尽：优先同 Browser newPage；否则清浏览器后带退避重建。
 * os35 时多等几拍再 launch，避免立刻再撞进程上限。
 */
async function recoverDocsBrowserPage(
  t: DocsBrowserTestContext,
  opts?: { resourceExhausted?: boolean },
): Promise<void> {
  const mutable = t.browser as MutableDocsBrowser | undefined;
  const pw = mutable?.browser;
  const skipReuse = opts?.resourceExhausted === true;
  if (
    !skipReuse &&
    pw &&
    typeof pw.newPage === "function" &&
    (typeof pw.isConnected !== "function" || pw.isConnected())
  ) {
    try {
      const newPage = await pw.newPage();
      rebindDocsBrowserToPage(
        t,
        newPage as DocsPlaywrightPage,
      );
      return;
    } catch {
      /* fall through */
    }
  }
  await cleanupAllBrowsers().catch(() => {});
  // Resource exhaustion: longer settle so unreaped Chromium helpers can exit
  const settleMs = opts?.resourceExhausted
    ? (platform() === "darwin" ? 2500 : 1500)
    : 120;
  await delayMs(settleMs);

  const browserOpts = {
    enabled: true,
    headless: true,
    browserSource: "test" as const,
    entryPoint: entryPointForBrowser(),
    bodyContent: '<div id="root"></div>',
    browserMode: true,
    moduleLoadTimeout: 20_000,
  };
  let lastErr: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      if (attempt > 0) {
        await cleanupAllBrowsers().catch(() => {});
        await delayMs(800 * attempt + (opts?.resourceExhausted ? 1200 : 0));
      }
      const ctx = await createBrowserContext(browserOpts);
      rebindDocsBrowserFromContext(t, ctx);
      return;
    } catch (err) {
      lastErr = err;
      if (!isResourceExhaustedSpawnError(err) && attempt === 0) {
        // non-exhaustion first failure: one more try then throw
        continue;
      }
      if (!isResourceExhaustedSpawnError(err) && attempt >= 1) break;
    }
  }
  throw lastErr instanceof Error
    ? lastErr
    : new Error(String(lastErr ?? "recoverDocsBrowserPage failed"));
}

/**
 * In-page hooks for docs-browser: clipboard bridge, identity `__name`,
 * and neutralization of the View DevTools overlay backdrop.
 *
 * Must be a raw JS string (never a TS/JS function passed to addInitScript).
 * Node + tsx keepNames rewrites function-form init scripts to `__name(...)`.
 * Playwright then runs that source in the page, where `__name` is missing:
 * the hook throws `pageerror: __name is not defined`, the clipboard shim
 * never installs (Windows OS clipboard is unreliable), and zero-pageerror
 * assertions fail on all Node OS.
 */
const DOCS_BROWSER_PAGE_HOOK = `(() => {
  var g = globalThis;
  if (typeof g.__name !== "function") {
    g.__name = function (f) { return f; };
  }
  g.__uiViewClipboard = g.__uiViewClipboard || { text: "" };
  function installClipboard() {
    var nav = g.navigator;
    if (!nav) return;
    var native = nav.clipboard;
    var api = {
      writeText: function (text) {
        g.__uiViewClipboard = g.__uiViewClipboard || { text: "" };
        g.__uiViewClipboard.text = String(text == null ? "" : text);
        if (native && typeof native.writeText === "function") {
          return Promise.resolve(native.writeText(String(text == null ? "" : text))).then(
            function () {},
            function () {}
          );
        }
        return Promise.resolve();
      },
      readText: function () {
        return Promise.resolve(
          (g.__uiViewClipboard && g.__uiViewClipboard.text) || ""
        );
      }
    };
    try {
      Object.defineProperty(nav, "clipboard", {
        configurable: true,
        enumerable: true,
        writable: true,
        value: api
      });
    } catch (_e1) {
      try {
        nav.clipboard = api;
      } catch (_e2) {
        try {
          var proto = Object.getPrototypeOf(nav);
          if (proto) {
            Object.defineProperty(proto, "clipboard", {
              configurable: true,
              get: function () { return api; }
            });
          }
        } catch (_e3) {}
      }
    }
  }
  installClipboard();

  var doc = g.document;
  if (doc && typeof doc.execCommand === "function" && !doc.__uiViewExecPatched) {
    doc.__uiViewExecPatched = true;
    var orig = doc.execCommand.bind(doc);
    doc.execCommand = function (command) {
      var result = orig.apply(doc, arguments);
      if (String(command || "").toLowerCase() !== "copy") return result;
      var text = "";
      var ae = doc.activeElement;
      if (
        ae &&
        (ae.tagName === "TEXTAREA" || ae.tagName === "INPUT") &&
        typeof ae.value === "string"
      ) {
        var start = typeof ae.selectionStart === "number" ? ae.selectionStart : 0;
        var end = typeof ae.selectionEnd === "number"
          ? ae.selectionEnd
          : ae.value.length;
        text = ae.value.slice(start, end);
      }
      if (!text && doc.getSelection) text = String(doc.getSelection());
      if (text) {
        g.__uiViewClipboard = g.__uiViewClipboard || { text: "" };
        g.__uiViewClipboard.text = text;
      }
      return result;
    };
    doc.addEventListener("copy", function (e) {
      try {
        var data = e.clipboardData && e.clipboardData.getData("text/plain");
        if (data) {
          g.__uiViewClipboard = g.__uiViewClipboard || { text: "" };
          g.__uiViewClipboard.text = data;
        }
      } catch (_err) {}
    }, true);
  }

  function neutralizeDevtoolsOverlay() {
    if (!doc || typeof doc.querySelectorAll !== "function") return;
    var nodes = doc.querySelectorAll('[data-dreamer-view-devtools="overlay"]');
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      el.style.setProperty("pointer-events", "none", "important");
      el.style.setProperty("inset", "auto", "important");
      el.style.setProperty("width", "0", "important");
      el.style.setProperty("height", "0", "important");
      el.style.setProperty("overflow", "hidden", "important");
      try {
        var shadow = el.shadowRoot;
        if (shadow) {
          var kids = shadow.querySelectorAll("*");
          for (var j = 0; j < kids.length; j++) {
            kids[j].style.setProperty("pointer-events", "none", "important");
          }
        }
      } catch (_err) {}
    }
  }
  if (doc) {
    neutralizeDevtoolsOverlay();
    if (!g.__uiViewOverlayObserver && typeof MutationObserver === "function") {
      g.__uiViewOverlayObserver = new MutationObserver(function () {
        neutralizeDevtoolsOverlay();
      });
      var startObs = function () {
        if (doc.documentElement) {
          g.__uiViewOverlayObserver.observe(doc.documentElement, {
            childList: true,
            subtree: true
          });
        }
      };
      if (doc.documentElement) startObs();
      else doc.addEventListener("DOMContentLoaded", startObs, { once: true });
    }
    var injectOverlayStyle = function () {
      if (doc.getElementById("__uiViewOverlayStyle")) return true;
      var parent = doc.head;
      if (
        !parent &&
        doc.documentElement &&
        doc.documentElement.nodeName === "HTML"
      ) {
        parent = doc.documentElement;
      }
      // Never append to document itself: that becomes the root and aborts HTML parsing.
      if (!parent) return false;
      var style = doc.createElement("style");
      style.id = "__uiViewOverlayStyle";
      style.textContent =
        '[data-dreamer-view-devtools="overlay"]{pointer-events:none!important;inset:auto!important;width:0!important;height:0!important;overflow:hidden!important;}';
      parent.appendChild(style);
      return true;
    };
    if (!injectOverlayStyle()) {
      doc.addEventListener("DOMContentLoaded", injectOverlayStyle, { once: true });
    }
  }
})();`;

/** Contexts that already have the in-page docs-browser hook init script. */
const docsBrowserHookedContexts = new WeakSet<object>();

/**
 * Install docs-browser page hooks on this context and, if the page is already
 * open, on the current document too. addInitScript alone does not run on an
 * already-loaded document.
 */
async function ensureDocsBrowserPageHooks(page: unknown): Promise<void> {
  if (!page || typeof page !== "object") return;
  const target = page as {
    context?: () => {
      addInitScript?: (
        script: { content: string } | string | (() => void),
      ) => Promise<void>;
      grantPermissions?: (
        permissions: string[],
        options?: { origin: string },
      ) => Promise<void>;
    };
    url?: () => string;
    evaluate?: (script: string) => Promise<unknown>;
  };
  if (typeof target.context !== "function") return;
  const ctx = target.context();
  if (!ctx) return;
  if (
    !docsBrowserHookedContexts.has(ctx) &&
    typeof ctx.addInitScript === "function"
  ) {
    docsBrowserHookedContexts.add(ctx);
    await ctx.addInitScript({ content: DOCS_BROWSER_PAGE_HOOK });
  }
  if (typeof target.evaluate === "function") {
    try {
      await target.evaluate(DOCS_BROWSER_PAGE_HOOK);
    } catch {
      /* page may still be mid-navigation or closed */
    }
  }
  if (typeof ctx.grantPermissions === "function") {
    try {
      const href = typeof target.url === "function" ? target.url() : "";
      const origin = href ? new URL(href).origin : "";
      if (origin && origin !== "null" && !origin.startsWith("about:")) {
        await ctx.grantPermissions(["clipboard-read", "clipboard-write"], {
          origin,
        });
      }
    } catch {
      /* url may be unavailable before the first navigation */
    }
  }
}

async function navigateDocsPage(
  t: DocsBrowserTestContext,
  url: string,
  options?: SharedEnvGotoOptions,
): Promise<void> {
  patchBrowserEvaluateForTsxKeepNames(t);
  const navMs = options?.navigationTimeoutMs ?? 60_000;
  // 默认 commit：domcontentloaded 在 macOS CI 长跑末段可能拖满 60s 测试超时
  const waitUntil = options?.waitUntil ?? "commit";
  const page = t.browser?.page;
  if (typeof page?.goto === "function") {
    await ensureDocsBrowserPageHooks(page);
    await page.goto(url, {
      waitUntil,
      timeout: navMs,
    });
    await ensureDocsBrowserPageHooks(page);
    return;
  }
  if (typeof t.browser?.goto !== "function") {
    throw new Error("Target page, context or browser has been closed");
  }
  await t.browser.goto(url);
}

/**
 * 超时竞态或资源耗尽后重建 page，并回到最近一次文档路由（空白新页不能直接 wait main）。
 */
async function recoverAndRevisit(
  t: DocsBrowserTestContext,
  opts?: { resourceExhausted?: boolean },
): Promise<void> {
  await recoverDocsBrowserPage(t, opts);
  if (!_lastGoto) return;
  const lastGoto = _lastGoto;
  const path = lastGoto.path;
  const docsPath = path.startsWith("/") ? path : "/" + path;
  const url = _singletonBaseUrl + docsPath;
  await runWithDocsDynamicImportRetry(async () => {
    await navigateDocsPage(t, url, lastGoto.options);
    await waitAfterDocsNavigate(
      t,
      lastGoto.options?.waitMainTimeoutMs ?? 25_000,
      docsPath,
    );
  });
}

type DocsClientStatePage = {
  url?: () => string;
  evaluate?: (fn: () => unknown) => Promise<unknown>;
  setViewportSize?: (
    size: { width: number; height: number },
  ) => Promise<unknown>;
  isClosed?: () => boolean;
  close?: () => Promise<unknown>;
  context?: () => {
    clearCookies?: (filter?: unknown) => Promise<unknown>;
    newCDPSession?: (page: unknown) => Promise<{
      send: (
        method: string,
        params?: Record<string, unknown>,
      ) => Promise<unknown>;
      detach?: () => Promise<unknown>;
    }>;
    pages?: () => DocsClientStatePage[];
  };
};

/**
 * 清空共享 Playwright 上下文里文档站源上的客户端状态。
 * 官方套件在同一进程里复用浏览器：NoticeBar/Alert closeKey、pageSize、
 * Splitter 比例、DataPanel 列偏好等会串到后续用例。
 */
export async function resetDocsOriginClientState(
  t: DocsBrowserTestContext,
  origin: string,
  options?: { resetViewport?: boolean },
): Promise<void> {
  const page = t.browser?.page as DocsClientStatePage | undefined;
  if (!page || page.isClosed?.()) return;

  const ctx = typeof page.context === "function" ? page.context() : undefined;
  if (ctx && typeof ctx.clearCookies === "function") {
    try {
      await ctx.clearCookies();
    } catch {
      /* 上下文已关时忽略，由后续 recover 再建 */
    }
  }

  if (ctx && typeof ctx.pages === "function") {
    for (const extra of ctx.pages()) {
      if (!extra || extra === page || extra.isClosed?.()) continue;
      try {
        await extra.close?.();
      } catch {
        /* 关多余窗口失败不阻断导航 */
      }
    }
  }

  const currentUrl = typeof page.url === "function" ? page.url() : "";
  if (currentUrl.startsWith(origin) && typeof page.evaluate === "function") {
    try {
      await page.evaluate(() => {
        try {
          localStorage.clear();
        } catch {
          /* 源受限 */
        }
        try {
          sessionStorage.clear();
        } catch {
          /* 源受限 */
        }
      });
    } catch {
      /* 页已卸载 */
    }
  }

  if (ctx && typeof ctx.newCDPSession === "function") {
    try {
      const session = await ctx.newCDPSession(page);
      await session.send("Storage.clearDataForOrigin", {
        origin,
        storageTypes:
          "cookies,local_storage,session_storage,indexeddb,cache_storage",
      });
      if (typeof session.detach === "function") await session.detach();
    } catch {
      /* 非 Chromium、尚未访问过该源、或页已关闭 */
    }
  }

  if (
    options?.resetViewport !== false &&
    typeof page.setViewportSize === "function"
  ) {
    try {
      await page.setViewportSize(DEFAULT_DOCS_VIEWPORT);
    } catch {
      /* 页已关闭 */
    }
  }
}

export const sharedEnv = {
  /**
   * 启动 dev server（幂等，已启动则跳过）。
   * 通常不需要手动调用——`goto` 内部会自动 `start`。
   */
  async start(): Promise<void> {
    if (_singletonStartPromise) return _singletonStartPromise;
    _singletonStartPromise = _startServer();
    try {
      await _singletonStartPromise;
    } catch (e) {
      _singletonStartPromise = null;
      await _killServer();
      throw e;
    }
  },

  /** 当前 dev server 的 BASE_URL */
  get baseUrl(): string {
    return _singletonBaseUrl;
  },

  /**
   * 导航到 docs 路径。首次调用自动启动 dev server。
   * 默认先清空文档站源上的 cookie / Web Storage 并恢复默认视口，再导航，
   * 避免共享浏览器上下文把上一例的状态带过来。`page.reload()` 不会走这段重置。
   * 默认 `waitUntil: commit`（避免 macOS CI `domcontentloaded` / `load` 拖满 60s），
   * 随后等文档到达 `interactive` 或 `complete`（不空等 window `load`，以免图片等
   * 子资源挂起），再等目标路由 `main` 出字与 Dreamer 事件句柄。
   *
   * @param options.navigationTimeoutMs 传给 Playwright `page.goto`；默认 60s，重型页请用 {@link HEAVY_DOC_GOTO_OPTIONS}
   */
  async goto(
    t: DocsBrowserTestContext,
    path: string,
    options?: SharedEnvGotoOptions,
  ): Promise<void> {
    if (!t?.browser?.goto && typeof t.browser?.page?.goto !== "function") {
      return;
    }
    _lastGoto = { path, options };
    await this.start();
    await _ensureAlive();
    const docsPath = path.startsWith("/") ? path : "/" + path;
    const url = _singletonBaseUrl + docsPath;
    const waitMainMs = options?.waitMainTimeoutMs ?? 25_000;
    const run = async () => {
      if (typeof t.browser?.page?.goto !== "function") {
        await recoverDocsBrowserPage(t, {
          resourceExhausted: false,
        });
      }
      if (!options?.keepClientState) {
        await resetDocsOriginClientState(
          t,
          new URL(_singletonBaseUrl).origin,
          { resetViewport: !options?.keepViewport },
        );
      } else if (!options?.keepViewport) {
        const page = t.browser?.page as DocsClientStatePage | undefined;
        if (
          page && !page.isClosed?.() &&
          typeof page.setViewportSize === "function"
        ) {
          try {
            await page.setViewportSize(DEFAULT_DOCS_VIEWPORT);
          } catch {
            /* 页已关闭 */
          }
        }
      }
      await navigateDocsPage(t, url, options);
      // commit 后：interactive/complete → 目标路由 main 出字 → Dreamer 句柄。
      // 句柄未挂时 `.click()` 不走委托（Modal 点得开「打开」却找不到「确定」）。
      await waitAfterDocsNavigate(t, waitMainMs, docsPath);
    };
    try {
      await runWithDocsDynamicImportRetry(run);
    } catch (err) {
      // CI：冷启断开、超时后 page 被置空，或 macOS 长跑末段 WouldBlock／os35
      if (!isRecoverableBrowserError(err)) throw err;
      await recoverDocsBrowserPage(t, {
        resourceExhausted: isResourceExhaustedSpawnError(err),
      });
      await runWithDocsDynamicImportRetry(run);
    }
  },

  /**
   * 严格示例块交互前等待文档主体渲染充分（替代各用例内固定 ~520ms）。
   *
   * @param t 浏览器上下文
   * @param options.minChars 最小字符数，默认 52
   * @param options.timeoutMs 超时毫秒
   */
  async waitDocMainReady(
    t: DocsBrowserTestContext,
    options?: { minChars?: number; timeoutMs?: number },
  ): Promise<void> {
    patchBrowserEvaluateForTsxKeepNames(t);
    const minChars = options?.minChars ?? STRICT_DOC_MAIN_MIN_CHARS;
    const timeoutMs = options?.timeoutMs ?? 18_000;
    const once = async () => {
      const expectedPath = _lastGoto?.path
        ? (_lastGoto.path.startsWith("/")
          ? _lastGoto.path
          : "/" + _lastGoto.path)
        : undefined;
      const deadline = Date.now() + timeoutMs;
      const need = (step: string): number => {
        const ms = deadline - Date.now();
        if (ms <= 0) {
          throw new Error(
            `文档就绪等待超时：在「${step}」之前已用尽 ${timeoutMs}ms`,
          );
        }
        return ms;
      };
      await waitDocumentComplete(
        t,
        need("文档 interactive/complete"),
        expectedPath,
      );
      await waitMainChars(t, minChars, need("main 出字"), expectedPath);
      await throwIfDocsDynamicImportError(t);
      // 正文出水后再等 Dreamer 事件句柄，覆盖 reload 后的 hydration 窗口（CI 更慢）
      await waitDreamerHandlers(t, Math.min(need("Dreamer 事件句柄"), 18_000));
    };
    try {
      await once();
    } catch (err) {
      if (
        !isDocsDynamicImportError(err) &&
        !isRecoverableBrowserError(err)
      ) throw err;
      await recoverAndRevisit(t, {
        resourceExhausted: isResourceExhaustedSpawnError(err),
      });
      await once();
    }
  },

  /**
   * 读取 `main` 内文本
   */
  async getMainText(
    t: DocsBrowserTestContext,
  ): Promise<string> {
    if (!t?.browser) return "";
    const read = async () =>
      (await t.browser!.evaluate(() => {
        const main = document.querySelector("main");
        return main?.innerText ?? "";
      })) as string;
    try {
      return await read();
    } catch (err) {
      if (!isRecoverableBrowserError(err)) throw err;
      await recoverAndRevisit(t, {
        resourceExhausted: isResourceExhaustedSpawnError(err),
      });
      return await read();
    }
  },

  /** 固定暂停（毫秒） */
  delay(ms: number): Promise<void> {
    return new Promise((r) => setTimeout(r, ms));
  },

  /** 确保 dev 存活（可手动调用做健康检查） */
  async ensureAlive(timeoutMs = 5000): Promise<void> {
    await this.start();
    await _ensureAlive(timeoutMs);
  },

  /**
   * 清理：关停 dev server + 清理浏览器。
   * 在最外层 describe 的 afterAll 调用一次即可。
   */
  async cleanup(): Promise<void> {
    await _killServer();
    await cleanupAllBrowsers();
    _singletonStartPromise = null;
  },
};

/** 类型导出，供测试文件做 ReturnType */
export type SharedDocsEnv = typeof sharedEnv;

/**
 * 打开文档、断言关键词命中、`main` 就绪后执行浅层探针（替代各 page-tests 文件尾部重复实现）。
 *
 * @param t 浏览器上下文
 * @param path 文档路由，如 `/desktop/form/input`
 * @param patterns 须在正文出现的正则列表
 * @param minLen `main` 最小文本长度阈值
 * @param gotoOptions 可选：重型路由放宽导航 / main 就绪等待（如 {@link HEAVY_DOC_GOTO_OPTIONS}）
 */
export async function runKeywordAndShallowHere(
  t: DocsBrowserTestContext,
  path: string,
  patterns: RegExp[],
  minLen = 32,
  gotoOptions?: SharedEnvGotoOptions,
): Promise<void> {
  if (!t?.browser?.goto) return;
  await sharedEnv.goto(t, path, gotoOptions);
  let text = await sharedEnv.getMainText(t);
  const secondaryMainWaitMs = gotoOptions?.waitMainTimeoutMs ?? 25_000;
  /** `goto` 已等待 ≥24 字；不足 minLen 时再等到阈值，避免与上一段等待重复耗尽超时 */
  if (text.length < minLen) {
    await waitMainChars(t, minLen, secondaryMainWaitMs);
    text = await sharedEnv.getMainText(t);
  }
  if (text.length === 0) {
    text = (await t.browser!.evaluate(() =>
      document.body?.innerText ?? ""
    )) as string;
  }
  expect(text.length).toBeGreaterThanOrEqual(minLen);
  for (const p of patterns) {
    expect(text).toMatch(p);
  }
  await shallowInteractMainHere(t, text);
}

/**
 * 历史命名「严格」并非组件行为覆盖：这里只定位 h2/h3 并做一次浅层探针。
 * 不断言每个示例操作后的状态/数据，不能计入 operations.csv 的 verified；
 * 保留此函数只用于 smoke 回归，完整行为请写 operations 下的物理输入测试。
 * 用于 createForm 升级后各控件页的「与 createForm」等标题。
 *
 * @param t - 浏览器测试上下文
 * @param path - 文档路由
 * @param needle - 须包含在 h2/h3 文本中的片段（默认「与 createForm」）
 */
export async function assertStrictDocSection(
  t: DocsBrowserTestContext,
  path: string,
  needle = "与 createForm",
): Promise<void> {
  if (!t?.browser?.goto) return;
  await sharedEnv.goto(t, path);
  await sharedEnv.waitDocMainReady(t);
  /** Playwright evaluate 不带回闭包；needle 经 JSON 注入字面量 */
  const ok = await t.browser.evaluate(
    // deno-lint-ignore no-explicit-any
    new Function(
      `const needle = ${JSON.stringify(needle)};
      const main = document.querySelector("main");
      if (!main) return false;
      const heads = main.querySelectorAll("h2, h3");
      for (let i = 0; i < heads.length; i++) {
        const h = heads[i];
        if (!(h.textContent || "").includes(needle)) continue;
        let root = h.parentElement;
        for (let depth = 0; depth < 12 && root && root !== main; depth++) {
          const copy = root.querySelector(
            'button[type="button"][aria-label="复制"]',
          );
          if (copy && !copy.disabled) {
            copy.click();
            return true;
          }
          const submit = root.querySelector(
            'button[type="submit"]:not([disabled])',
          );
          if (submit) {
            submit.click();
            return true;
          }
          const lb = root.querySelector(
            'button[aria-haspopup="listbox"]:not([disabled])',
          );
          if (lb) {
            lb.click();
            return true;
          }
          const dg = root.querySelector(
            'button[aria-haspopup="dialog"]:not([disabled])',
          );
          if (dg) {
            dg.click();
            return true;
          }
          const sw = root.querySelector('[role="switch"]');
          if (sw && !sw.disabled) {
            sw.click();
            return true;
          }
          const cb = root.querySelector(
            'input[type="checkbox"]:not(:disabled)',
          );
          if (cb) {
            cb.click();
            return true;
          }
          const rd = root.querySelector(
            'input[type="radio"]:not(:disabled)',
          );
          if (rd) {
            rd.click();
            return true;
          }
          const ta = root.querySelector(
            'textarea:not(:disabled), input:not([type=hidden]):not([type=button]):not([type=submit]):not([type=file]):not([type=checkbox]):not([type=radio]):not(:disabled)',
          );
          if (ta) {
            ta.focus();
            ta.value = "e2e-create-form";
            ta.dispatchEvent(new Event("input", { bubbles: true }));
            return true;
          }
          const btn = root.querySelector(
            'button[type="button"]:not([disabled])',
          );
          if (btn) {
            btn.click();
            return true;
          }
          root = root.parentElement;
        }
        const box = h.parentElement;
        return ((box && box.innerText) || "").trim().length > 8;
      }
      return false;`,
    ) as () => boolean,
  ) as boolean;
  expect(ok).toBe(true);
}

/**
 * 断言文档「自动聚焦」示例在挂载后把焦点放到主控件上。
 * Playwright evaluate 不带回闭包；path 已在外部 goto，id / 标题经 JSON 注入。
 *
 * @param t - 浏览器测试上下文
 * @param path - 文档路由，如 `/desktop/form/input`
 * @param id - 示例中主控件的唯一 id（优先用它定位）
 */
export async function assertAutoFocusSection(
  t: DocsBrowserTestContext,
  path: string,
  id?: string,
): Promise<void> {
  if (!t?.browser?.goto) return;
  await sharedEnv.goto(t, path);
  await sharedEnv.waitDocMainReady(t);
  /** 等挂载后的 `focus()` 落到当前文档 */
  await sharedEnv.delay(80);
  const result = await t.browser.evaluate(
    // deno-lint-ignore no-explicit-any
    new Function(
      `const id = ${JSON.stringify(id ?? "")};
      const needle = "自动聚焦";
      const main = document.querySelector("main");
      if (!main) return { ok: false, reason: "no-main" };
      const heads = main.querySelectorAll("h2, h3");
      let section = null;
      for (let i = 0; i < heads.length; i++) {
        const h = heads[i];
        if (!(h.textContent || "").includes(needle)) continue;
        section = h.closest("section") || h.parentElement;
        break;
      }
      if (!section) return { ok: false, reason: "no-section" };
      function isFocusable(el) {
        if (!el) return false;
        const tag = el.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || tag === "BUTTON") {
          return true;
        }
        if (el.isContentEditable) return true;
        return false;
      }
      const focusSel = "input, textarea, select, button, [contenteditable]";
      let target = null;
      if (id) {
        const all = section.querySelectorAll("[id]");
        for (let i = 0; i < all.length; i++) {
          if (all[i].id !== id) continue;
          if (isFocusable(all[i])) {
            target = all[i];
            break;
          }
          if (!target) target = all[i];
        }
        if (!target) {
          const el = document.getElementById(id);
          if (el && main.contains(el)) target = el;
        }
      }
      if (target && !isFocusable(target)) {
        const inner = target.querySelector(focusSel);
        if (inner) target = inner;
      }
      if (!target) {
        target = section.querySelector(focusSel);
      }
      const ae = document.activeElement;
      if (!ae || !target) {
        return {
          ok: false,
          reason: "missing",
          hasAe: !!ae,
          hasTarget: !!target,
          aeTag: ae && ae.tagName,
          aeId: ae && ae.id,
        };
      }
      const ok = ae === target || target.contains(ae) ||
        (typeof ae.contains === "function" && ae.contains(target));
      return {
        ok,
        reason: ok ? "ok" : "mismatch",
        aeTag: ae.tagName,
        aeId: ae.id,
        tTag: target.tagName,
        tId: target.id,
      };`,
    ) as () => { ok: boolean },
  ) as { ok: boolean };
  expect(result.ok).toBe(true);
}
