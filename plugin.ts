/**
 * @module @dreamer/ui-view/plugin
 * @packageDocumentation
 *
 * @description
 * **JSR**：`import … from "@dreamer/ui-view/plugin"`。为 **Tailwind CSS v4** 提供按需 **content** 扫描：在 dweb `onInit` 中解析项目对 `@dreamer/ui-view` 的引用，生成仅含 `@source "相对路径";` 的 CSS 片段文件。
 *
 * ### 行为概要
 * - 输出文件路径由 **`outputPath`** 指定；业务在 `tailwind.css` 中 `@import` 该文件即可让 Tailwind 扫描实际用到的组件源路径。
 * - **`scanPath`** 可为单个目录或目录数组（相对 cwd），按需只扫 `frontend`、`common` 等子树，避免扫 backend/mobile。
 * - 宿主源码里对 **`@dreamer/plugins`**（及子路径）的 import，会按 deno.json 映射或 `deno info` 解析到本地源码／JSR 缓存后再扫一遍，因而插件页用到的 ui-view 组件也会写入 `@source`。可用 **`followPackages`** 增删包名前缀（默认 `["@dreamer/plugins"]`，空数组关闭）。
 * - `@source` 路径相对于生成文件所在目录书写，避免把本机绝对路径写入仓库。
 * - **写入时机**：`--dev`（`RUNTIME_ENV=dev`）与 `--build`（`RUNTIME_ENV=build`）在 `onInit` 中生成并写入该清单，供 Tailwind 扫描 / 打包；`--start`（`RUNTIME_ENV=start`）为生产启动，**不写回源码树**，只消费构建阶段已编译进产物目录的 CSS。
 * - 插件入口：**{@link uiViewTailwindPlugin}**（返回 `Plugin`，含 `onInit`）。
 * - 上传插件：**{@link uiViewUploadPlugin}**（**必填** `localDir`；默认前缀 `/ui-view-upload`；可选 `virusScan`／`image.compression`／`image.crops`／`image.dual`／`afterComplete`／file；见 `upload.ts`）。
 *
 * ### 使用顺序
 * 先注册本插件，再注册 Tailwind 官方/封装插件；并在样式入口 `@import` 生成的 `@source` 文件。
 *
 * @see {@link uiViewTailwindPlugin} 工厂函数与选项说明
 */

import { createLogger, Logger } from "@dreamer/logger";
import type { Plugin } from "@dreamer/plugin";
import type { ServiceContainer } from "@dreamer/service";
import {
  getUiViewPluginLocaleFromContainer,
  pluginText,
  type UiViewPluginLocale,
} from "./src/plugin-locale.ts";
import {
  createCommand,
  cwd,
  dirname,
  existsSync,
  fromFileUrl,
  getEnv,
  IS_DENO,
  isAbsolute,
  join,
  mkdir,
  pathToFileUrl as toFileUrl,
  readdir,
  readdirSync,
  readTextFile,
  relative,
  writeTextFile,
} from "@dreamer/runtime-adapter";

/** 用于判定「是否为 @dreamer/ui-view 包根」的标记文件（相对包根） */
const PACKAGE_ROOT_MARKER = "src/mod.ts";

/**
 * 把相对路径接到基准目录上；已经是绝对路径（含 Windows 盘符）时不再拼接。
 * runtime-adapter 的 `join` 在 POSIX 语义下不会把第二个绝对路径当作新根，
 * `join(cwd, "C:/...")` 会得到 `cwd/C:/...`。
 */
export function resolvePathAgainstBase(base: string, target: string): string {
  return isAbsolute(target) ? target : join(base, target);
}

/**
 * dweb `deno task build` 会把应用打进 `dist/server.js`，插件代码里的 `import.meta.url` 会落在 `…/dist/`，
 * 不再是 `ui-view/plugin.ts`。若仍用 `dirname(import.meta.url)` 作为包根，会得到 `docs/dist`，
 * 只会扫到构建产物里零散的 `dist/src/**`，`mergeIntrinsicIconSources` 也扫不全 icons，最终 @source 仅百余行。
 * 从进程 cwd 逐级向上查找同时存在 `plugin.ts` 与 `src/mod.ts` 的目录，即可在 dev 与 build 下都得到真实包根。
 *
 * @returns 包根绝对路径；未找到时返回 null
 */
function findUiViewPackageRootFromCwd(): string | null {
  let dir = cwd();
  const visited = new Set<string>();
  for (let i = 0; i < 20; i++) {
    if (visited.has(dir)) break;
    visited.add(dir);
    const pluginFile = join(dir, "plugin.ts");
    const marker = join(dir, PACKAGE_ROOT_MARKER);
    if (existsSync(pluginFile) && existsSync(marker)) {
      return dir;
    }
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return null;
}

/**
 * 本插件文件所在目录：仅当 `import.meta.url` 为 `file:` 时可转为本地路径。
 * 从 **JSR** 加载时 URL 为 `https:`，若调用 `fromFileUrl(import.meta.url)` 会抛出 `ERR_INVALID_URL_SCHEME`，故必须先判断协议。
 *
 * @returns `file:` 时为目录绝对路径，否则 `undefined`
 */
function dirnameOfThisPluginIfFileUrl(): string | undefined {
  try {
    const u = new URL(import.meta.url);
    if (u.protocol !== "file:") {
      return undefined;
    }
    return dirname(fromFileUrl(u));
  } catch {
    return undefined;
  }
}

/**
 * 去掉 Deno CLI 写入 stdout 的 ANSI 颜色序列（如 `deno info` 首行常为 `\x1b[1mlocal:\x1b[0m`），
 * 否则 `^local:` 正则无法匹配，`parseFirstLocalLineFromDenoInfo` 会得到 `null`。
 *
 * @param text - 子进程捕获的原始输出
 */
function stripAnsiSequences(text: string): string {
  /** ESC (0x1B) + `[` + SGR 序列；用 `RegExp` 构造避免 deno lint `no-control-regex` */
  const esc = String.fromCharCode(0x1b);
  return text.replace(new RegExp(`${esc}\\[[\\d;]*m`, "g"), "");
}

/**
 * `deno info <https://jsr.io/...>` 输出首行 `local: /path` 的本地缓存路径（多为 `remote/https/jsr.io/<hash>`）。
 * 调用方须先经 {@link stripAnsiSequences}（由 {@link runDenoInfo} 统一处理）。
 *
 * @param text - `deno info` 标准输出全文（已无 ANSI）
 * @returns 去掉首尾空白的绝对路径；未匹配时返回 `null`
 */
function parseFirstLocalLineFromDenoInfo(text: string): string | null {
  const m = text.match(/^local:\s*(.+)$/m);
  return m?.[1]?.trim() ?? null;
}

/**
 * 从 `deno info jsr:@dreamer/ui-view` 依赖树文本中解析**应用当前解析到的**包版本（与 deno.json / lock 一致）。
 *
 * @param text - `deno info jsr:@dreamer/ui-view` 的 stdout
 */
function parseUiViewVersionFromDenoInfoStdout(text: string): string | null {
  const m = text.match(/https:\/\/jsr\.io\/@dreamer\/ui-view\/([^/\s]+)\//);
  return m?.[1] ?? null;
}

/** 避免同一 `onInit` 内对同一 `https://jsr.io/...` URL 重复执行 `deno info` */
const denoInfoHttpsToLocalCache = new Map<string, string>();

/**
 * `deno info --json jsr:@dreamer/ui-view` 预解析出的包内相对路径 → 本地缓存文件。
 * 纯 JSR 场景下每个文件再跑一次 `deno info` 会把开发启动拖成数秒。
 */
const jsrRelToLocalCache = new Map<string, string>();

/** {@link ingestDenoInfoJsonModules} 的解析结果 */
export interface IngestDenoInfoJsonModulesResult {
  /** 从模块 specifier 解析到的版本；没有 ui-view 模块时为 null */
  version: string | null;
  /** 成功写入缓存的 ui-view 模块数量 */
  count: number;
}

/**
 * 把 `deno info --json` 里 ui-view 模块的 `specifier`/`local` 灌进查找表，
 * 后续 {@link tryResolveUiViewRelViaDenoInfo} 即可 O(1) 命中，不必再起进程。
 *
 * @param text - `deno info --json` 的 stdout
 * @returns 解析到的版本与写入条数
 */
export function ingestDenoInfoJsonModules(
  text: string,
): IngestDenoInfoJsonModulesResult {
  let parsed: {
    modules?: Array<{ specifier?: string; local?: string }>;
  };
  try {
    parsed = JSON.parse(text) as typeof parsed;
  } catch {
    return { version: null, count: 0 };
  }
  let version: string | null = null;
  let count = 0;
  for (const mod of parsed.modules ?? []) {
    const spec = mod.specifier;
    const local = mod.local;
    if (!spec || !local) continue;
    const m = spec.match(
      /^https:\/\/jsr\.io\/@dreamer\/ui-view\/([^/]+)\/(.+)$/,
    );
    if (!m) continue;
    if (!existsSync(local)) continue;
    version ??= m[1];
    const httpsUrl = `https://jsr.io/@dreamer/ui-view/${m[1]}/${m[2]}`;
    denoInfoHttpsToLocalCache.set(httpsUrl, local);
    jsrRelToLocalCache.set(`${m[1]}/${m[2]}`, local);
    count++;
  }
  return { version, count };
}

/** 测试用：清空预解析表（与 onInit 开头同一套缓存） */
export function clearUiViewDenoInfoCachesForTests(): void {
  denoInfoHttpsToLocalCache.clear();
  jsrRelToLocalCache.clear();
}

/**
 * 在应用根目录下执行 `deno info`，供解析 JSR 模块在 `$DENO_DIR` 中的真实路径。
 *
 * @param projectRoot - `cwd()` 应用根（须能加载该应用的 deno.json）
 * @param args - 一般为 `["info", "jsr:@dreamer/ui-view"]` 或 `["info", "https://jsr.io/..."]`
 */
async function runDenoInfo(
  projectRoot: string,
  args: string[],
): Promise<string | null> {
  if (!IS_DENO) {
    return null;
  }
  const cmd = createCommand("deno", {
    args,
    cwd: projectRoot,
    stdout: "piped",
    stderr: "piped",
  });
  const out = await cmd.output();
  if (!out.success) {
    return null;
  }
  return stripAnsiSequences(new TextDecoder().decode(out.stdout));
}

/**
 * 解析宿主应用当前使用的 `@dreamer/ui-view` **版本号**（优先 `deno info jsr:@dreamer/ui-view` 依赖树，其次插件 `import.meta.url`）。
 *
 * @param projectRoot - 应用根
 * @param pluginImportMetaUrl - 本插件 `import.meta.url`
 */
async function getUiViewJsrVersionResolvedByApp(
  projectRoot: string,
  pluginImportMetaUrl: string,
): Promise<string | null> {
  const tree = await runDenoInfo(projectRoot, ["info", "jsr:@dreamer/ui-view"]);
  if (tree) {
    const v = parseUiViewVersionFromDenoInfoStdout(tree);
    if (v) {
      return v;
    }
  }
  return extractJsrIoDreamerUiViewVersion(pluginImportMetaUrl);
}

/**
 * 将 `https://jsr.io/@dreamer/ui-view/<version>/<rel>` 对应模块解析为 Deno 缓存中的本地绝对路径。
 *
 * **背景**：Deno 文档中 `import.meta.resolve` **仅支持单参数**，且对 `jsr:` 裸说明符不会解析为 `file:`；
 * 双参数在 Deno 中会 `TypeError: Invalid arguments`。故采用与 CLI 一致的 `deno info <https URL>` 解析 `local:` 行。
 *
 * @param projectRoot - 应用根（`deno info` 的 cwd）
 * @param rel - 包内相对路径，如 `src/shared/basic/Link.tsx`
 * @param version - `getUiViewJsrVersionResolvedByApp` 结果；为 `null` 时本函数直接返回 `null`
 */
async function tryResolveUiViewRelViaDenoInfo(
  projectRoot: string,
  rel: string,
  version: string | null,
): Promise<string | null> {
  if (!version) return null;
  const httpsUrl = `https://jsr.io/@dreamer/ui-view/${version}/${rel}`;
  const cached = denoInfoHttpsToLocalCache.get(httpsUrl) ??
    jsrRelToLocalCache.get(`${version}/${rel}`);
  if (cached && existsSync(cached)) {
    return cached;
  }
  const stdout = await runDenoInfo(projectRoot, ["info", httpsUrl]);
  if (!stdout) return null;
  const local = parseFirstLocalLineFromDenoInfo(stdout);
  if (local && existsSync(local)) {
    denoInfoHttpsToLocalCache.set(httpsUrl, local);
    return local;
  }
  return null;
}

/**
 * 根据用到的组件名，得到应加入 @source 的**已解析**绝对路径（去重排序），
 * 以及路径到包内相对路径的对照，供后续在 JSR 哈希缓存中跟随相对导入。
 * 优先使用「显式 packageRoot / 自动探测包根」下 `join(rel)` **且文件存在**的路径；
 * 否则在 Deno 下通过 {@link tryResolveUiViewRelViaDenoInfo} 解析哈希缓存路径。
 *
 * @param usedNames - 从业务源码解析出的组件符号
 * @param ctx - 项目根、可选包根、自动解析的包根、JSR 版本
 */
async function gatherResolvedContentPaths(
  usedNames: string[],
  ctx: {
    projectRoot: string;
    optionPackageRoot: string | undefined;
    resolvedPackageRoot: string;
    jsrVersion: string | null;
  },
): Promise<{ paths: string[]; relByPath: Map<string, string> }> {
  const seen = new Set<string>();
  const out: string[] = [];
  const relByPath = new Map<string, string>();

  const tryJoinIfExists = (root: string, rel: string): string | null => {
    const trimmed = root.replace(/\/+$/, "");
    const full = join(trimmed, rel);
    return existsSync(full) ? full : null;
  };

  const optRoot = ctx.optionPackageRoot
    ? resolvePathAgainstBase(ctx.projectRoot, ctx.optionPackageRoot)
    : undefined;

  for (const name of usedNames) {
    const rels = COMPONENT_PATHS[name];
    if (!rels) continue;
    for (const rel of rels) {
      let abs: string | null = null;
      if (optRoot) {
        abs = tryJoinIfExists(optRoot, rel);
      }
      if (!abs) {
        abs = tryJoinIfExists(ctx.resolvedPackageRoot, rel);
      }
      if (!abs) {
        abs = await tryResolveUiViewRelViaDenoInfo(
          ctx.projectRoot,
          rel,
          ctx.jsrVersion,
        );
      }
      if (!abs) {
        continue;
      }
      if (seen.has(abs)) continue;
      seen.add(abs);
      out.push(abs);
      relByPath.set(abs, rel);
    }
  }
  return { paths: out.sort(), relByPath };
}

/**
 * 解析源码里的相对路径 import／export（含多行 `from`、副作用 import、动态 `import()`）。
 * 动态导入的控件不进首屏脚本，但 Tailwind 仍要扫到它们的 class。
 *
 * @param source - 文件文本
 * @returns 形如 `../form/DatePicker.tsx` 的说明符
 */
function collectRelativeImportSpecifiers(source: string): string[] {
  const out: string[] = [];
  const re = /(?:from\s+|import\s+|export\s+)["'](\.[^"']+)["']/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(source)) !== null) {
    out.push(m[1]);
  }
  const dynamicRe = /\bimport\(\s*["'](\.[^"']+)["']\s*\)/g;
  while ((m = dynamicRe.exec(source)) !== null) {
    out.push(m[1]);
  }
  return out;
}

/**
 * 把相对说明符解析成包内存在的 `.ts`／`.tsx` 文件。
 *
 * @param fromFile - 发起 import 的绝对路径
 * @param spec - 相对说明符
 * @param packageRoot - ui-view 包根
 */
function resolveLocalImportFile(
  fromFile: string,
  spec: string,
  packageRoot: string,
): string | null {
  const base = join(dirname(fromFile), spec);
  const candidates = /\.(?:ts|tsx|js|jsx)$/.test(spec) ? [base] : [
    base + ".tsx",
    base + ".ts",
    join(base, "index.tsx"),
    join(base, "index.ts"),
  ];
  const root = packageRoot.replace(/\/+$/, "");
  for (const c of candidates) {
    if (!existsSync(c)) continue;
    const rel = relative(root, c);
    if (!rel || rel.startsWith("..") || isAbsolute(rel)) continue;
    return c;
  }
  return null;
}

/**
 * 把 `fromRel` 里的相对说明符收成包内候选路径（`src/...`）。
 * JSR 缓存文件是内容哈希名，不能按磁盘上的 `../form/DatePicker.tsx` 去拼。
 *
 * @param fromRel - 发起 import 的包内相对路径，如 `src/desktop/data-display/DataPanel.tsx`
 * @param spec - 相对说明符，如 `../form/DatePicker.tsx`
 */
function packageRelCandidates(fromRel: string, spec: string): string[] {
  const dirParts = fromRel.replace(/\\/g, "/").split("/").slice(0, -1);
  for (const part of spec.replace(/\\/g, "/").split("/")) {
    if (part === "." || part === "") continue;
    if (part === "..") {
      if (dirParts.length === 0) return [];
      dirParts.pop();
      continue;
    }
    dirParts.push(part);
  }
  const rel = dirParts.join("/");
  if (!rel || rel.startsWith("/")) return [];
  if (/\.(?:ts|tsx|js|jsx)$/.test(rel)) return [rel];
  return [`${rel}.tsx`, `${rel}.ts`, `${rel}/index.tsx`, `${rel}/index.ts`];
}

/**
 * 从已收录的 ui-view 源文件出发，递归补上它们的相对导入。
 * DataPanel／DataView、Table、富文本会用动态 `import()` 引用 DatePicker、Calendar、Modal 等。
 * 业务代码只 import 面板时，若不跟随这些文件（含动态 import），Tailwind 会漏掉 `grid-cols-7` 等样式。
 *
 * 本地源码树走磁盘相对路径；纯 JSR 场景下文件落在哈希缓存里，必须用
 * {@link packageRelCandidates} + {@link tryResolveUiViewRelViaDenoInfo} 解析。
 *
 * @param paths - 已解析的绝对路径（会被复制，不原地改）
 * @param ctx - 包根、应用根、JSR 版本，以及路径到包内相对路径的对照
 * @returns 去重排序后的完整路径列表
 */
async function expandLocalImportSources(
  paths: readonly string[],
  ctx: {
    packageRoot: string;
    projectRoot: string;
    jsrVersion: string | null;
    relByPath: Map<string, string>;
  },
): Promise<string[]> {
  const seen = new Set<string>(paths);
  const queue = [...paths];
  while (queue.length) {
    const file = queue.pop();
    if (!file) continue;
    let content: string;
    try {
      content = await readTextFile(file);
    } catch {
      continue;
    }
    for (const spec of collectRelativeImportSpecifiers(content)) {
      let resolved = resolveLocalImportFile(file, spec, ctx.packageRoot);
      if (resolved) {
        const rel = relative(ctx.packageRoot.replace(/\/+$/, ""), resolved);
        if (rel && !rel.startsWith("..") && !isAbsolute(rel)) {
          ctx.relByPath.set(resolved, rel);
        }
      } else {
        const fromRel = ctx.relByPath.get(file);
        if (fromRel && ctx.jsrVersion) {
          for (const rel of packageRelCandidates(fromRel, spec)) {
            const abs = await tryResolveUiViewRelViaDenoInfo(
              ctx.projectRoot,
              rel,
              ctx.jsrVersion,
            );
            if (!abs) continue;
            ctx.relByPath.set(abs, rel);
            resolved = abs;
            break;
          }
        }
      }
      if (!resolved || seen.has(resolved)) continue;
      seen.add(resolved);
      queue.push(resolved);
    }
  }
  return Array.from(seen).sort();
}

/** 默认跟随扫描的包名前缀：宿主 import 这些包时，再解析其源码里的 `@dreamer/ui-view` 引用。 */
export const DEFAULT_FOLLOW_PACKAGES = ["@dreamer/plugins"] as const;

/**
 * 说明符是否属于要跟随扫描的包（裸名、子路径、`jsr:`、jsr.io URL）。
 *
 * @param specifier - import 说明符或 `deno info` 模块 specifier
 * @param prefixes - 包名前缀，如 `@dreamer/plugins`
 */
export function specifierMatchesPackagePrefixes(
  specifier: string,
  prefixes: readonly string[],
): boolean {
  for (const prefix of prefixes) {
    if (!prefix) continue;
    if (specifier === prefix || specifier.startsWith(`${prefix}/`)) return true;
    if (specifier.startsWith(`jsr:${prefix}`)) return true;
    if (specifier.includes(`jsr.io/${prefix}/`)) return true;
  }
  return false;
}

/**
 * 从源码中提取属于 `prefixes` 的包 import 说明符（from／import／export）。
 *
 * @param content - 文件文本
 * @param prefixes - 包名前缀，默认 {@link DEFAULT_FOLLOW_PACKAGES}
 */
export function extractFollowedPackageSpecifiers(
  content: string,
  prefixes: readonly string[] = DEFAULT_FOLLOW_PACKAGES,
): string[] {
  const out = new Set<string>();
  const re = /(?:from\s+|import\s+|export\s+)["']([^"']+)["']/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(content)) !== null) {
    const spec = m[1];
    if (specifierMatchesPackagePrefixes(spec, prefixes)) out.add(spec);
  }
  return Array.from(out);
}

/**
 * 把 `deno info` 的 `local` 字段收成存在的本地路径。
 *
 * @param local - `local:` 行或 JSON 的 `local`
 */
function normalizeDenoInfoLocal(local: string): string | null {
  const trimmed = local.trim();
  if (!trimmed) return null;
  let path = trimmed;
  if (path.startsWith("file:")) {
    try {
      path = fromFileUrl(path);
    } catch {
      return null;
    }
  }
  return existsSync(path) ? path : null;
}

/**
 * 向上查找最近的 `deno.json`／`package.json`，作为相对 import 的包根。
 *
 * @param file - 已解析的本地文件
 */
function findNearestPackageRoot(file: string): string {
  let dir = dirname(file);
  for (let i = 0; i < 20; i++) {
    if (
      existsSync(join(dir, "deno.json")) ||
      existsSync(join(dir, "package.json"))
    ) {
      return dir;
    }
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return dirname(file);
}

/**
 * 从入口文件出发，在同一包根下递归跟随相对 import（本地源码树；JSR 哈希缓存则只收得到磁盘上能拼到的文件）。
 *
 * @param entry - 入口绝对路径
 */
export async function collectFollowedModuleFiles(
  entry: string,
): Promise<string[]> {
  const { files } = await walkFollowedModules([entry]);
  return files;
}

/**
 * 从多个入口一次走完相对导入（共享 seen），避免 RBAC 等多个子路径重复遍历同一棵源码树。
 *
 * @param entries - 入口绝对路径
 */
async function walkFollowedModules(
  entries: readonly string[],
): Promise<{ files: string[]; unresolvedRel: boolean }> {
  const seen = new Set<string>();
  const out: string[] = [];
  const rootByDir = new Map<string, string>();
  let unresolvedRel = false;
  const queue = [...entries];
  while (queue.length) {
    const file = queue.pop();
    if (!file || seen.has(file) || !existsSync(file)) continue;
    seen.add(file);
    out.push(file);
    const dir = dirname(file);
    let packageRoot = rootByDir.get(dir);
    if (!packageRoot) {
      packageRoot = findNearestPackageRoot(file);
      rootByDir.set(dir, packageRoot);
    }
    let content: string;
    try {
      content = await readTextFile(file);
    } catch {
      continue;
    }
    for (const spec of collectRelativeImportSpecifiers(content)) {
      const resolved = resolveLocalImportFile(file, spec, packageRoot);
      if (resolved) queue.push(resolved);
      else unresolvedRel = true;
    }
  }
  return { files: out, unresolvedRel };
}

type DenoInfoJsonModule = {
  specifier?: string;
  local?: string;
  dependencies?: Array<{ specifier?: string }>;
};

function pathToFileUrl(path: string): string {
  if (path.startsWith("file:")) return path;
  if (isAbsolute(path)) return toFileUrl(path);
  return new URL(path, "file://").href;
}

/**
 * 把相对依赖说明符接到父模块 specifier 或本地路径上（file:／https: 均可）。
 *
 * @param fromSpec - 父模块 specifier
 * @param dep - 依赖说明符
 * @param fromLocal - 父模块本地路径（裸说明符无法作为 URL 基址时使用）
 */
function resolveInfoDepSpecifier(
  fromSpec: string,
  dep: string,
  fromLocal?: string,
): string {
  if (!dep.startsWith(".")) return dep;
  const bases = [fromSpec];
  if (fromLocal) bases.push(pathToFileUrl(fromLocal));
  for (const base of bases) {
    try {
      return new URL(dep, base).href;
    } catch {
      /* 试下一个基址 */
    }
  }
  return dep;
}

/**
 * 从 `deno info --json` 取出跟随包自己的本地模块（不把 `@dreamer/ui-view` 等依赖算进去）。
 * 以命中前缀或 `roots` 的模块为种子，只沿相对／同包依赖往下走。
 *
 * @param text - `deno info --json` 的 stdout
 * @param prefixes - 要跟随的包名前缀
 */
export function localFilesFromDenoInfoJson(
  text: string,
  prefixes: readonly string[],
): string[] {
  let parsed: { roots?: string[]; modules?: DenoInfoJsonModule[] };
  try {
    parsed = JSON.parse(text) as typeof parsed;
  } catch {
    return [];
  }
  const modules = parsed.modules ?? [];
  const bySpec = new Map<string, DenoInfoJsonModule>();
  const byLocal = new Map<string, DenoInfoJsonModule>();
  const rootSet = new Set(parsed.roots ?? []);
  const seeds: DenoInfoJsonModule[] = [];
  for (const mod of modules) {
    if (mod.specifier) bySpec.set(mod.specifier, mod);
    if (mod.local) {
      byLocal.set(mod.local, mod);
      const normalized = normalizeDenoInfoLocal(mod.local);
      if (normalized) byLocal.set(normalized, mod);
    }
    const spec = mod.specifier ?? "";
    if (
      specifierMatchesPackagePrefixes(spec, prefixes) ||
      rootSet.has(spec)
    ) {
      seeds.push(mod);
    }
  }
  const seen = new Set<string>();
  const out: string[] = [];
  const queue = [...seeds];
  while (queue.length) {
    const mod = queue.pop();
    if (!mod) continue;
    const id = mod.specifier ?? mod.local ?? "";
    if (!id || seen.has(id)) continue;
    seen.add(id);
    if (mod.local) {
      const path = normalizeDenoInfoLocal(mod.local);
      if (path && (path.endsWith(".ts") || path.endsWith(".tsx"))) {
        out.push(path);
      }
    }
    const fromSpec = mod.specifier ?? "";
    for (const dep of mod.dependencies ?? []) {
      const raw = dep.specifier;
      if (!raw) continue;
      if (
        !raw.startsWith(".") &&
        !specifierMatchesPackagePrefixes(raw, prefixes)
      ) {
        continue;
      }
      const resolved = resolveInfoDepSpecifier(fromSpec, raw, mod.local);
      let next = bySpec.get(resolved) ?? bySpec.get(raw);
      if (!next && resolved.startsWith("file:")) {
        let path: string | null = null;
        try {
          path = fromFileUrl(resolved);
        } catch {
          path = null;
        }
        if (path) next = byLocal.get(path);
      }
      if (next) queue.push(next);
    }
  }
  return out;
}

/**
 * 粗略去掉 JSONC 注释和尾逗号，失败则返回 null。
 *
 * @param text - deno.json／deno.jsonc 文本
 */
function parseJsoncObject(text: string): Record<string, unknown> | null {
  const stripped = text
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/,\s*([}\]])/g, "$1");
  try {
    const parsed = JSON.parse(stripped) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : null;
  } catch {
    return null;
  }
}

async function readJsoncFile(
  path: string,
): Promise<Record<string, unknown> | null> {
  try {
    return parseJsoncObject(await readTextFile(path));
  } catch {
    return null;
  }
}

function firstExistingFile(candidates: string[]): string | null {
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  return null;
}

function fileCandidates(path: string): string[] {
  if (/\.(?:ts|tsx|js|jsx|mjs|cjs)$/.test(path)) return [path];
  return [
    path,
    `${path}.tsx`,
    `${path}.ts`,
    join(path, "index.tsx"),
    join(path, "index.ts"),
    join(path, "mod.ts"),
    join(path, "mod.tsx"),
  ];
}

function resolveMaybeRelativePath(
  baseDir: string,
  target: string,
): string | null {
  if (target.startsWith("file:")) {
    try {
      return fromFileUrl(target);
    } catch {
      return null;
    }
  }
  if (isAbsolute(target)) return target;
  if (target.includes(":") && !target.startsWith(".")) return null;
  return join(baseDir, target);
}

function exportEntryToPath(entry: unknown): string | null {
  if (typeof entry === "string") return entry;
  if (!entry || typeof entry !== "object" || Array.isArray(entry)) return null;
  const rec = entry as Record<string, unknown>;
  return exportEntryToPath(rec.import ?? rec.default ?? rec.require ?? null);
}

/**
 * 宿主 import map 索引：精确键查表，说明符按路径段向上探测（O(段数)），不扫全部 imports。
 */
type ImportMapIndex = {
  projectRoot: string;
  exact: Map<string, string>;
  exportFiles: Map<string, Map<string, string>>;
};

async function loadImportMapIndex(
  projectRoot: string,
): Promise<ImportMapIndex | null> {
  const configPath = firstExistingFile([
    join(projectRoot, "deno.json"),
    join(projectRoot, "deno.jsonc"),
  ]);
  if (!configPath) return null;
  const cfg = await readJsoncFile(configPath);
  if (!cfg) return null;
  const exact = new Map<string, string>();
  const takeImports = (raw: unknown, onlyIfAbsent: boolean): void => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return;
    for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
      if (typeof value !== "string") continue;
      if (onlyIfAbsent && exact.has(key)) continue;
      exact.set(key, value);
    }
  };
  takeImports(cfg.imports, false);
  if (typeof cfg.importMap === "string") {
    const mapPath = resolveMaybeRelativePath(projectRoot, cfg.importMap);
    if (mapPath && existsSync(mapPath)) {
      const extra = await readJsoncFile(mapPath);
      takeImports(extra?.imports, true);
    }
  }
  return { projectRoot, exact, exportFiles: new Map() };
}

function mappedTargetForSpecifier(
  exact: Map<string, string>,
  specifier: string,
): { key: string; target: string } | null {
  let cur = specifier;
  while (cur) {
    const direct = exact.get(cur);
    if (direct !== undefined) return { key: cur, target: direct };
    const slashKey = `${cur}/`;
    const slash = exact.get(slashKey);
    if (slash !== undefined) return { key: slashKey, target: slash };
    const i = cur.lastIndexOf("/");
    if (i <= 0) return null;
    cur = cur.slice(0, i);
  }
  return null;
}

async function loadPackageExportFiles(
  index: ImportMapIndex,
  pkgRoot: string,
): Promise<Map<string, string>> {
  const cached = index.exportFiles.get(pkgRoot);
  if (cached) return cached;
  const map = new Map<string, string>();
  const pkgCfg = await readJsoncFile(join(pkgRoot, "deno.json")) ??
    await readJsoncFile(join(pkgRoot, "deno.jsonc")) ??
    await readJsoncFile(join(pkgRoot, "package.json"));
  const exports = pkgCfg?.exports;
  const add = (subpath: string, rel: string | null): void => {
    if (!rel) return;
    const abs = resolveMaybeRelativePath(pkgRoot, rel);
    const file = abs ? firstExistingFile(fileCandidates(abs)) : null;
    if (file) map.set(subpath, file);
  };
  if (typeof exports === "string") {
    add(".", exports);
  } else if (
    exports && typeof exports === "object" && !Array.isArray(exports)
  ) {
    for (
      const [subpath, entry] of Object.entries(
        exports as Record<string, unknown>,
      )
    ) {
      add(subpath, exportEntryToPath(entry));
    }
  }
  index.exportFiles.set(pkgRoot, map);
  return map;
}

async function resolveFromImportMap(
  index: ImportMapIndex,
  specifier: string,
): Promise<string | null> {
  const mapped = mappedTargetForSpecifier(index.exact, specifier);
  if (!mapped) return null;
  const localTarget = resolveMaybeRelativePath(
    index.projectRoot,
    mapped.target,
  );
  if (!localTarget) return null;
  if (specifier === mapped.key) {
    return firstExistingFile(fileCandidates(localTarget));
  }
  if (mapped.key.endsWith("/") && specifier.startsWith(mapped.key)) {
    return firstExistingFile(
      fileCandidates(join(localTarget, specifier.slice(mapped.key.length))),
    );
  }
  if (!specifier.startsWith(`${mapped.key}/`) || !existsSync(localTarget)) {
    return null;
  }
  const pkgRoot = findNearestPackageRoot(localTarget);
  const subpath = `.${specifier.slice(mapped.key.length)}`;
  const exports = await loadPackageExportFiles(index, pkgRoot);
  return exports.get(subpath) ??
    firstExistingFile(fileCandidates(join(pkgRoot, subpath)));
}

/**
 * 用宿主 deno.json 的 import map，以及被映射包的 exports，把说明符解析成本地文件。
 * 不启动 `deno info`，本地源码映射（及带源码树的缓存）可在进程内完成。
 *
 * @param projectRoot - 应用根
 * @param specifier - 如 `@dreamer/plugins/rbac/pages`
 */
export async function tryResolveViaImportMap(
  projectRoot: string,
  specifier: string,
): Promise<string | null> {
  const index = await loadImportMapIndex(projectRoot);
  return index ? await resolveFromImportMap(index, specifier) : null;
}

/**
 * 一次 `deno eval` 解析多个说明符（只做 resolve，不展开整棵依赖图）。
 *
 * @param projectRoot - 应用根
 * @param specs - 尚未由 import map 解析到的说明符
 */
async function resolveSpecifiersViaDenoEval(
  projectRoot: string,
  specs: readonly string[],
): Promise<(string | null)[]> {
  if (specs.length === 0) return [];
  const code = `const specs=${JSON.stringify(specs)};` +
    `for (const s of specs) { try { console.log(import.meta.resolve(s)); }` +
    ` catch { console.log(""); } }`;
  const stdout = await runDenoInfo(projectRoot, ["eval", "--quiet", code]);
  if (!stdout) return specs.map(() => null);
  const lines = stdout.split(/\r?\n/);
  return specs.map((_, i) => {
    const line = lines[i]?.trim() ?? "";
    return line.length > 0 ? line : null;
  });
}

/**
 * 把宿主里出现的跟随包说明符解析成本地源文件（import map 或 JSR 缓存），并补上相对导入。
 * 优先读一次 deno.json／包 exports（O(1) 查表），其次最多一次 `import.meta.resolve`；
 * 只有磁盘跟不住相对导入时才最多再跑一次 `deno info --json`。
 *
 * @param projectRoot - 应用根（跑 `deno info` 的 cwd）
 * @param specs - 宿主源码里的包说明符
 * @param prefixes - 跟随包前缀
 */
async function collectImportedPackageSources(
  projectRoot: string,
  specs: Iterable<string>,
  prefixes: readonly string[],
): Promise<string[]> {
  const index = await loadImportMapIndex(projectRoot);
  const resolved: Array<{ spec: string; local: string }> = [];
  const pending: string[] = [];
  for (const spec of specs) {
    const mapped = index ? await resolveFromImportMap(index, spec) : null;
    if (mapped) resolved.push({ spec, local: mapped });
    else pending.push(spec);
  }
  if (pending.length > 0) {
    const urls = await resolveSpecifiersViaDenoEval(projectRoot, pending);
    const still: string[] = [];
    for (let i = 0; i < pending.length; i++) {
      const local = urls[i] ? normalizeDenoInfoLocal(urls[i] as string) : null;
      if (local) resolved.push({ spec: pending[i], local });
      else still.push(pending[i]);
    }
    pending.length = 0;
    pending.push(...still);
  }
  const locals = resolved.map((item) => item.local);
  const walked = await walkFollowedModules(locals);
  const out = new Set(walked.files);
  if (walked.unresolvedRel && pending.length === 0 && resolved.length > 0) {
    pending.push(resolved[0].spec);
  }
  if (pending.length === 0) return Array.from(out);
  const json = await runDenoInfo(projectRoot, ["info", "--json", pending[0]]);
  if (json) {
    const fromJson = localFilesFromDenoInfoJson(json, prefixes);
    const extra = await walkFollowedModules(fromJson);
    for (const file of extra.files) out.add(file);
    return Array.from(out);
  }
  const plain = await runDenoInfo(projectRoot, ["info", pending[0]]);
  const localLine = plain ? parseFirstLocalLineFromDenoInfo(plain) : null;
  const local = localLine ? normalizeDenoInfoLocal(localLine) : null;
  if (local) {
    const extra = await walkFollowedModules([local]);
    for (const file of extra.files) out.add(file);
  }
  return Array.from(out);
}

/**
 * 从本插件的 `import.meta.url`（如 `https://jsr.io/@dreamer/ui-view/1.0.2-beta.1/plugin.ts`）解析出版本号，
 * 用于拼接 Deno 在 `node_modules/.deno` 下常见的目录名（如 `dreamer__ui-view@1.0.2-beta.1`）。
 *
 * @param pluginImportMetaUrl - `plugin.ts` 的 `import.meta.url`
 * @returns 版本字符串；非 jsr.io 或非本包路径时返回 `null`
 */
function extractJsrIoDreamerUiViewVersion(
  pluginImportMetaUrl: string,
): string | null {
  try {
    const u = new URL(pluginImportMetaUrl);
    if (u.hostname !== "jsr.io") return null;
    const m = u.pathname.match(/^\/@dreamer\/ui-view\/([^/]+)\//);
    return m?.[1] ?? null;
  } catch {
    return null;
  }
}

/**
 * 宽松包根判定：Tailwind 扫描至少需要 `src/mod.ts` 与典型组件路径。
 * 部分 `node_modules` 安装树里可能没有包根的 `plugin.ts`（与 `looksLikeUiViewSourceRoot` 区分）。
 *
 * @param dir - 待检测的绝对路径
 */
function looksLikeUiViewTailwindContentRoot(dir: string): boolean {
  return existsSync(join(dir, PACKAGE_ROOT_MARKER)) &&
    existsSync(join(dir, "src/shared/basic/Icon.tsx"));
}

/**
 * 猜测本机 Deno 缓存根目录（`deno info` 里的 DENO_DIR），用于尽力从 `registries` 下解析已缓存的 JSR 包树。
 * **非公开稳定 API**：不同 Deno 版本目录结构可能变化；仅作无 `vendor` / 无完整 `node_modules` 时的补充手段。
 */
function collectDenoDirGuesses(): string[] {
  const out: string[] = [];
  const push = (p: string | undefined) => {
    if (p && !out.includes(p)) out.push(p);
  };
  push(getEnv("DENO_DIR"));
  const home = getEnv("HOME") ?? getEnv("USERPROFILE");
  if (home) {
    push(join(home, "Library", "Caches", "deno"));
    push(join(home, ".cache", "deno"));
  }
  const xdg = getEnv("XDG_CACHE_HOME");
  if (xdg) push(join(xdg, "deno"));
  const local = getEnv("LOCALAPPDATA");
  if (local) push(join(local, "deno"));
  return out;
}

/**
 * 在 `$DENO_DIR/registries` 下做有预算的 DFS，查找含 `src/mod.ts` 的 ui-view 包根。
 * 供「纯 jsr、不开 vendor」时尽力命中本机已缓存的源码树；不保证每台机器都能命中。
 *
 * @returns 包根绝对路径；未找到返回 `null`
 */
function tryResolveUiViewFromDenoRegistriesCache(): string | null {
  const isHit = (p: string): boolean =>
    looksLikeUiViewSourceRoot(p) || looksLikeUiViewTailwindContentRoot(p);

  for (const denoDir of collectDenoDirGuesses()) {
    const reg = join(denoDir, "registries");
    if (!existsSync(reg)) continue;
    let budget = 8000;
    /** 使用箭头函数避免 `no-inner-declarations`（内层 `function dfs` 违反 lint） */
    const dfs = (dir: string, depth: number): string | null => {
      if (budget <= 0 || depth > 14) return null;
      budget--;
      if (isHit(dir)) return dir;
      const low = dir.toLowerCase();
      /** 浅层全展开；深处仅跟进路径上像 JSR / dreamer / ui-view 的目录，控制遍历量 */
      const broad = depth <= 3;
      const narrow = low.includes("dreamer") ||
        low.includes("ui-view") ||
        low.includes("jsr.io") ||
        low.includes("@dreamer");
      if (!broad && !narrow) return null;
      try {
        for (const e of readdirSync(dir)) {
          if (!e.isDirectory || e.name === ".bin") continue;
          const h = dfs(join(dir, e.name), depth + 1);
          if (h) return h;
        }
      } catch {
        return null;
      }
      return null;
    };
    const hit = dfs(reg, 0);
    if (hit) return hit;
  }
  return null;
}

/**
 * 在单个 `node_modules/.deno/<存根>/` 子树下做有预算的深度优先搜索，命中 `looksLikeUiViewSourceRoot` 或 {@link looksLikeUiViewTailwindContentRoot} 即返回。
 * Deno 可能把 `@jsr/dreamer__ui-view` 挂在多层 `node_modules` 之下，仅靠固定两级路径会失败（与你日志里「.deno 子目录多但仍 null」一致）。
 *
 * @param stashRoot - 一般为 `node_modules/.deno/<某个子目录>`
 * @param budget - 共享递减计数，防止整盘 `node_modules` 遍历过久
 * @param maxDepth - 单链最大深度
 * @returns 包根目录；未找到返回 `null`
 */
function tryFindUiViewPackageInDenoStashSubtree(
  stashRoot: string,
  budget: { n: number },
  maxDepth: number,
): string | null {
  const isHit = (dir: string): boolean =>
    looksLikeUiViewSourceRoot(dir) || looksLikeUiViewTailwindContentRoot(dir);

  function walk(dir: string, depth: number): string | null {
    if (budget.n <= 0 || depth > maxDepth) return null;
    budget.n--;
    if (isHit(dir)) return dir;
    let list;
    try {
      list = readdirSync(dir);
    } catch {
      return null;
    }
    /** 优先进入与 ui-view / JSR 相关的目录名，更快命中 */
    const dirs = list.filter((e) => e.isDirectory && e.name !== ".bin").sort(
      (a, b) => {
        const rank = (name: string): number =>
          /ui-view|dreamer__ui|@jsr|@dreamer|jsr/i.test(name)
            ? 0
            : name === "node_modules"
            ? 1
            : 2;
        return rank(a.name) - rank(b.name);
      },
    );
    for (const e of dirs) {
      const hit = walk(join(dir, e.name), depth + 1);
      if (hit) return hit;
    }
    return null;
  }
  return walk(stashRoot, 0);
}

/**
 * 在应用根目录的 `node_modules` / `vendor` 下解析 `@dreamer/ui-view` 包根（存在 `src/mod.ts`）。
 *
 * **背景**：纯 `jsr:` 依赖在 Deno 2 中往往**不会**在顶层出现带完整 `src/` 的 `node_modules/@jsr/dreamer__ui-view`；
 * `nodeModulesDir: "auto"` 时更常见的是 `node_modules/.deno/<包说明@版本>/node_modules/@jsr/dreamer__ui-view`。
 * 因此除顶层两路径外，还须按版本拼 `.deno` 候选目录，并**枚举** `.deno` 下各子目录的 `node_modules/@jsr|@dreamer`。
 *
 * @param projectRoot - 一般为应用 `cwd()`
 * @param pluginImportMetaUrl - 本插件模块的 `import.meta.url`（https 时用于解析版本）
 * @returns 包根绝对路径；未找到时 `null`
 */
function tryResolveUiViewPackageRootFromNodeModules(
  projectRoot: string,
  pluginImportMetaUrl: string,
): string | null {
  /** 严格或宽松包根均可（见 {@link looksLikeUiViewTailwindContentRoot}） */
  const tryDir = (dir: string): string | null =>
    looksLikeUiViewSourceRoot(dir) || looksLikeUiViewTailwindContentRoot(dir)
      ? dir
      : null;

  const direct = [
    join(projectRoot, "node_modules", "@jsr", "dreamer__ui-view"),
    join(projectRoot, "node_modules", "@dreamer", "ui-view"),
  ];
  for (const dir of direct) {
    const hit = tryDir(dir);
    if (hit) return hit;
  }

  /**
   * `deno.json` 设 `vendor: true` 时，常见布局是 `vendor/jsr.io/@dreamer/ui-view`（包根下直接是 `src/`，**未必**还有 `/<version>` 子目录）。
   * 须先于仅带版本号的路径探测，否则会一直「无标记」。
   */
  const vendorEarly = [
    join(projectRoot, "vendor", "jsr.io", "@dreamer", "ui-view"),
    join(projectRoot, "vendor", "@dreamer", "ui-view"),
  ];
  for (const vr of vendorEarly) {
    const hitRoot = tryDir(vr);
    if (hitRoot) return hitRoot;
    if (!existsSync(vr)) continue;
    try {
      for (const e of readdirSync(vr)) {
        if (!e.isDirectory) continue;
        const hitChild = tryDir(join(vr, e.name));
        if (hitChild) return hitChild;
      }
    } catch {
      /** 忽略无读权限 */
    }
  }

  const ver = extractJsrIoDreamerUiViewVersion(pluginImportMetaUrl);
  if (ver) {
    const versionedHints = [
      join(
        projectRoot,
        "node_modules",
        ".deno",
        `dreamer__ui-view@${ver}`,
        "node_modules",
        "@jsr",
        "dreamer__ui-view",
      ),
      join(
        projectRoot,
        "node_modules",
        ".deno",
        `@jsr+dreamer__ui-view@${ver}`,
        "node_modules",
        "@jsr",
        "dreamer__ui-view",
      ),
      join(
        projectRoot,
        "node_modules",
        ".deno",
        `dreamer__ui-view@${ver}`,
        "node_modules",
        "@dreamer",
        "ui-view",
      ),
      join(projectRoot, "vendor", "jsr.io", "@dreamer", "ui-view", ver),
      join(projectRoot, "vendor", "@dreamer", "ui-view", ver),
    ];
    for (const dir of versionedHints) {
      const hit = tryDir(dir);
      if (hit) return hit;
    }
  }

  const denoNm = join(projectRoot, "node_modules", ".deno");
  if (!existsSync(denoNm)) return null;
  try {
    for (const entry of readdirSync(denoNm)) {
      if (!entry.isDirectory) continue;
      const nested = [
        join(denoNm, entry.name, "node_modules", "@jsr", "dreamer__ui-view"),
        join(denoNm, entry.name, "node_modules", "@dreamer", "ui-view"),
      ];
      for (const dir of nested) {
        const hit = tryDir(dir);
        if (hit) return hit;
      }
    }
    /** 固定两级仍找不到时：在每个 `.deno` 子目录下做有限 DFS（Deno 实际嵌套可能更深） */
    const budget = { n: 28000 };
    const tops = readdirSync(denoNm).filter((e) => e.isDirectory);
    tops.sort((a, b) => {
      const rank = (name: string): number =>
        /ui-view|dreamer__ui/i.test(name)
          ? 0
          : /jsr|dreamer/i.test(name)
          ? 1
          : 2;
      return rank(a.name) - rank(b.name);
    });
    for (const entry of tops) {
      if (budget.n <= 0) break;
      const hit = tryFindUiViewPackageInDenoStashSubtree(
        join(denoNm, entry.name),
        budget,
        20,
      );
      if (hit) return hit;
    }
  } catch {
    /** 无读权限或目录中途变化时忽略 */
  }
  return null;
}

/**
 * 解析到的目录是否像真实的 ui-view 源码根（含完整 `src/shared`），而非误选的 `dist`。
 *
 * @param dir - 待检测的绝对路径
 */
function looksLikeUiViewSourceRoot(dir: string): boolean {
  /** `dist/` 下通常没有 `plugin.ts`，可区分「打包产物目录」与真实包根 */
  return existsSync(join(dir, "plugin.ts")) &&
    existsSync(join(dir, PACKAGE_ROOT_MARKER)) &&
    existsSync(join(dir, "src/shared/basic/Icon.tsx"));
}

/** 插件配置 */
export interface UiViewTailwindContentPluginOptions {
  /** 生成的 @source 文件路径（相对 cwd 或绝对），用户需在 tailwind.css 中 @import */
  outputPath: string;
  /**
   * 扫描应用源码、解析 `import … from "@dreamer/ui-view"` 的根目录（相对 cwd）。
   * 可传单个字符串，或传只读数组只扫若干子树（如 `["src/frontend","src/common"]`），避免遍历 backend/mobile、降低扫描量。
   * 省略时默认为 `["src"]`（与旧版默认 `"src"` 一致）。
   */
  scanPath?: string | readonly string[];
  /** @dreamer/ui-view 包根目录（可选；不传则用插件所在包根） */
  packageRoot?: string;
  /**
   * 宿主源码里对这些包（及子路径）的 import，会按 deno.json／`deno info` 解析到本地或 JSR 缓存后再扫，
   * 以便插件页里的 `@dreamer/ui-view` 组件进入 `@source`。默认 `["@dreamer/plugins"]`；传空数组可关闭。
   */
  followPackages?: readonly string[];
}

/**
 * 将 {@link UiViewTailwindContentPluginOptions.scanPath} 规范为非空相对路径列表。
 *
 * @param scanPath - 来自插件选项；`undefined` 时使用默认 `src`
 * @returns 规范化后的目录列表（相对 cwd）
 */
function normalizeTailwindScanPaths(
  scanPath?: string | readonly string[],
): string[] {
  if (scanPath === undefined) {
    return ["src"];
  }
  const raw = typeof scanPath === "string" ? [scanPath] : [...scanPath];
  const trimmed = raw.map((s) => String(s).trim()).filter((s) => s.length > 0);
  return trimmed.length > 0 ? trimmed : ["src"];
}

/**
 * 组件名 → 相对包根的源码路径列表（新增组件时需在本对象中补全对应路径）。
 *
 * 注意：
 * - 导出组件名与「文件导出名」不一致时须多键指向同一文件（如 Title 与 Typography、Toast 与 ToastContainer）。
 * - `Icon*` 单品过多：任意 `Icon` 前缀导入会触发 mergeIntrinsicIconSources 递归扫描 `icons/`。
 * - Button / ButtonGroup / Link 依赖 `button-variants.ts` 中的类名字符串，映射中须同时列出该文件。
 * - Input、Select、DatePicker 等依赖 `input-focus-ring.ts` 中的 `focus:ring-*`、`has-[input:focus]:*`、`pickerTriggerSurface` 等类名字符串，映射中须同时列出该文件（与 button-variants 同理）。
 * - DatePicker / DateTimePicker / TimePicker 依赖 `picker-portal-utils.ts` 中的 `pickerTimeListScrollClass`（含隐藏滚动条、列宽等任意类），须一并扫描，否则按需构建会丢样式。
 * - 上述三个选择器还依赖 `picker-trigger-text.tsx`（占位宽度与触发文案左对齐），须一并扫描。
 * - RichTextEditor 只引用 `form-portal-host.ts` 的 `getFormPortalBodyHost`。浮层几何在 `picker-portal-utils.ts`，由点开浮层的 `import()` 带上，扫描须跟随动态导入。
 * - MarkdownEditor 使用 `@dreamer/markdown` 的 `parse` 与桌面 `Tooltip`；须映射 `MarkdownEditor.tsx`、`Tooltip.tsx`、`input-focus-ring.ts`。
 * - 单文件图标（`icons/*.tsx`）、`Calendar.tsx`、`ChartBase.tsx` 等被组件 import 时须写入对应组件的路径列表；`gatherResolvedContentPaths` 会去重。
 * - 纯函数 / store（message、toast、getConfig 等）不含 Tailwind class，无需映射。
 * - `desktop/form`、`mobile/form` 下若仅为 `export * from ../../shared/form/...` 的薄再导出，只列 **shared 实现文件** 即可，不必重复写 D/M 路径。
 */

const COMPONENT_PATHS: Record<string, string[]> = {
  "Table": [
    "src/desktop/data-display/Table.tsx",
    "src/shared/basic/Icon.tsx",
    "src/shared/form/DatePicker.tsx",
    "src/shared/form/TimePicker.tsx",
    "src/shared/form/picker-portal-utils.ts",
    "src/shared/form/picker-trigger-icon.ts",
    "src/shared/form/picker-trigger-text.tsx",
    "src/shared/form/picker-calendar-nav.tsx",
    "src/shared/data-display/Calendar.tsx",
    "src/shared/data-display/calendar-utils.ts",
    "src/shared/basic/icons/Calendar.tsx",
    "src/shared/basic/icons/ChevronLeft.tsx",
    "src/shared/basic/icons/ChevronRight.tsx",
    "src/shared/basic/icons/Clock.tsx",
    "src/shared/form/input-focus-ring.ts",
    "src/shared/basic/icons/ChevronDown.tsx",
    "src/shared/basic/icons/ChevronUp.tsx",
    "src/desktop/data-display/table-editable.tsx",
    "src/desktop/data-display/table-types.ts",
  ],
  "Dialog": [
    "src/desktop/feedback/Dialog.tsx",
    "src/mobile/feedback/Dialog.tsx",
    "src/shared/basic/Button.tsx",
    "src/shared/basic/Icon.tsx",
    "src/shared/basic/button-variants.ts",
    "src/desktop/feedback/Modal.tsx",
    "src/shared/basic/icons/Close.tsx",
    "src/shared/basic/icons/ExitFullscreen.tsx",
    "src/shared/basic/icons/Maximize2.tsx",
  ],
  "Modal": [
    "src/desktop/feedback/Modal.tsx",
    "src/shared/basic/Icon.tsx",
    "src/shared/basic/icons/Close.tsx",
    "src/shared/basic/icons/ExitFullscreen.tsx",
    "src/shared/basic/icons/Maximize2.tsx",
  ],
  "ContextMenu": [
    "src/desktop/feedback/ContextMenu.tsx",
  ],
  "Popconfirm": [
    "src/desktop/feedback/Popconfirm.tsx",
    "src/shared/basic/Button.tsx",
    "src/shared/basic/Icon.tsx",
    "src/shared/basic/button-variants.ts",
    "src/shared/basic/icons/HelpCircle.tsx",
  ],
  "Popover": [
    "src/desktop/feedback/Popover.tsx",
  ],
  "Tooltip": [
    "src/desktop/feedback/Tooltip.tsx",
  ],
  "Cascader": [
    "src/shared/form/Cascader.tsx",
    "src/shared/basic/Icon.tsx",
    "src/shared/basic/icons/ChevronDown.tsx",
    "src/shared/form/input-focus-ring.ts",
  ],
  "DatePicker": [
    "src/shared/form/DatePicker.tsx",
    "src/shared/basic/Icon.tsx",
    "src/shared/form/picker-portal-utils.ts",
    "src/shared/form/picker-trigger-icon.ts",
    "src/shared/form/picker-trigger-text.tsx",
    "src/shared/form/picker-calendar-nav.tsx",
    "src/shared/data-display/Calendar.tsx",
    "src/shared/data-display/calendar-utils.ts",
    "src/shared/basic/icons/Calendar.tsx",
    "src/shared/basic/icons/ChevronLeft.tsx",
    "src/shared/basic/icons/ChevronRight.tsx",
    "src/shared/form/input-focus-ring.ts",
  ],
  "DateTimePicker": [
    "src/shared/form/DateTimePicker.tsx",
    "src/shared/basic/Icon.tsx",
    "src/shared/form/picker-portal-utils.ts",
    "src/shared/form/picker-trigger-icon.ts",
    "src/shared/form/picker-trigger-text.tsx",
    "src/shared/form/picker-calendar-nav.tsx",
    "src/shared/data-display/Calendar.tsx",
    "src/shared/data-display/calendar-utils.ts",
    "src/shared/basic/icons/Calendar.tsx",
    "src/shared/basic/icons/ChevronLeft.tsx",
    "src/shared/basic/icons/ChevronRight.tsx",
    "src/shared/form/input-focus-ring.ts",
  ],
  "MultiSelect": [
    "src/shared/form/MultiSelect.tsx",
    "src/shared/basic/Icon.tsx",
    "src/shared/basic/icons/ChevronDown.tsx",
    "src/shared/form/input-focus-ring.ts",
  ],
  "Select": [
    "src/shared/form/Select.tsx",
    "src/shared/basic/Icon.tsx",
    "src/shared/basic/icons/ChevronDown.tsx",
    "src/shared/form/input-focus-ring.ts",
  ],
  "Transfer": [
    "src/shared/form/Transfer.tsx",
    "src/shared/form/input-focus-ring.ts",
  ],
  "TreeSelect": [
    "src/shared/form/TreeSelect.tsx",
    "src/shared/basic/Icon.tsx",
    "src/shared/basic/icons/ChevronDown.tsx",
    "src/shared/form/input-focus-ring.ts",
  ],
  "Breadcrumb": [
    "src/desktop/navigation/Breadcrumb.tsx",
    "src/shared/basic/Link.tsx",
    "src/shared/basic/Icon.tsx",
    "src/shared/basic/button-variants.ts",
    "src/shared/basic/icons/ChevronRight.tsx",
  ],
  "Dropdown": [
    "src/desktop/navigation/Dropdown.tsx",
  ],
  "ActionSheet": [
    "src/mobile/MobilePortalHostScope.tsx",
    "src/mobile/feedback/ActionSheet.tsx",
  ],
  "BottomSheet": [
    "src/mobile/MobilePortalHostScope.tsx",
    "src/mobile/feedback/BottomSheet.tsx",
    "src/shared/basic/Icon.tsx",
    "src/shared/basic/icons/Close.tsx",
  ],
  "PullRefresh": [
    "src/mobile/feedback/PullRefresh.tsx",
  ],
  "SwipeCell": [
    "src/mobile/feedback/SwipeCell.tsx",
  ],
  /** D/M 均有 NavBar 实现，按需扫描两处源码 */
  "NavBar": [
    "src/desktop/navigation/NavBar.tsx",
    "src/mobile/navigation/NavBar.tsx",
    "src/shared/layout/Container.tsx",
    "src/shared/basic/Icon.tsx",
    "src/shared/basic/icons/ChevronLeft.tsx",
  ],
  "TabBar": [
    "src/mobile/navigation/TabBar.tsx",
  ],
  "MobilePortalHostScope": [
    "src/mobile/MobilePortalHostScope.tsx",
  ],
  "Avatar": [
    "src/shared/basic/Avatar.tsx",
  ],
  "Badge": [
    "src/shared/basic/Badge.tsx",
  ],
  /**
   * Button 与 {@link ButtonGroup} 共用源码；尺寸/变体类在 `button-variants.ts`，须一并扫描否则按需构建会丢类。
   */
  "Button": [
    "src/shared/basic/Button.tsx",
    "src/shared/basic/button-variants.ts",
  ],
  /** 与 Button 同文件导出，仅映射 Button 时按需会漏扫 ButtonGroup 内的 class */
  "ButtonGroup": [
    "src/shared/basic/Button.tsx",
    "src/shared/basic/button-variants.ts",
  ],
  "Icon": [
    "src/shared/basic/Icon.tsx",
  ],
  /**
   * 链接按钮模式与 Button 共用 `button-variants.ts` 中的 Tailwind 片段，须纳入 @source。
   */
  "Link": [
    "src/shared/basic/Link.tsx",
    "src/shared/basic/button-variants.ts",
  ],
  "Skeleton": [
    "src/shared/basic/Skeleton.tsx",
  ],
  "Spinner": [
    "src/shared/basic/Spinner.tsx",
  ],
  /**
   * 实际导出名为 Title / Paragraph / Text；若只映射 Typography，按需 @source 会漏扫，
   * 导致如 dark:text-gray-200 等仅写在 Typography.tsx 内的工具类不会进入最终 CSS。
   */
  "Title": [
    "src/shared/basic/Typography.tsx",
  ],
  "Paragraph": [
    "src/shared/basic/Typography.tsx",
  ],
  "Text": [
    "src/shared/basic/Typography.tsx",
  ],
  "Typography": [
    "src/shared/basic/Typography.tsx",
  ],
  "ChartBar": [
    "src/shared/charts/ChartBar.tsx",
    "src/shared/charts/ChartBase.tsx",
    "src/shared/charts/types.ts",
  ],
  "ChartBase": [
    "src/shared/charts/ChartBase.tsx",
    "src/shared/charts/types.ts",
  ],
  "ChartBubble": [
    "src/shared/charts/ChartBubble.tsx",
    "src/shared/charts/ChartBase.tsx",
    "src/shared/charts/types.ts",
  ],
  "ChartDoughnut": [
    "src/shared/charts/ChartDoughnut.tsx",
    "src/shared/charts/ChartBase.tsx",
    "src/shared/charts/types.ts",
  ],
  "ChartLine": [
    "src/shared/charts/ChartLine.tsx",
    "src/shared/charts/ChartBase.tsx",
    "src/shared/charts/types.ts",
  ],
  "ChartPie": [
    "src/shared/charts/ChartPie.tsx",
    "src/shared/charts/ChartBase.tsx",
    "src/shared/charts/types.ts",
  ],
  "ChartPolarArea": [
    "src/shared/charts/ChartPolarArea.tsx",
    "src/shared/charts/ChartBase.tsx",
    "src/shared/charts/types.ts",
  ],
  "ChartRadar": [
    "src/shared/charts/ChartRadar.tsx",
    "src/shared/charts/ChartBase.tsx",
    "src/shared/charts/types.ts",
  ],
  "ChartScatter": [
    "src/shared/charts/ChartScatter.tsx",
    "src/shared/charts/geo-project.ts",
    "src/shared/charts/geo-map-source.ts",
  ],
  "ConfigProvider": [
    "src/shared/config-provider/ConfigProvider.tsx",
  ],
  "Calendar": [
    "src/shared/data-display/Calendar.tsx",
    "src/shared/data-display/calendar-utils.ts",
  ],
  "Card": [
    "src/shared/data-display/Card.tsx",
  ],
  "Carousel": [
    "src/shared/data-display/Carousel.tsx",
    "src/shared/data-display/Image.tsx",
    "src/shared/basic/Icon.tsx",
    "src/shared/basic/icons/ChevronLeft.tsx",
    "src/shared/basic/icons/ChevronRight.tsx",
  ],
  "CodeBlock": [
    "src/shared/data-display/CodeBlock.tsx",
    "src/shared/basic/Icon.tsx",
    "src/shared/basic/icons/Copy.tsx",
  ],
  "Collapse": [
    "src/shared/data-display/Collapse.tsx",
    "src/shared/basic/Icon.tsx",
    "src/shared/basic/icons/ChevronDown.tsx",
  ],
  "Comment": [
    "src/shared/data-display/Comment.tsx",
  ],
  "Descriptions": [
    "src/shared/data-display/Descriptions.tsx",
  ],
  "Empty": [
    "src/shared/data-display/Empty.tsx",
  ],
  /**
   * 点击预览会动态载入 ImageViewer。按需扫描只从 Image 出发时也要带上查看器，
   * 否则缩略图页面没有查看器的 Tailwind 类。运行时仍是点击后的 `import()`。
   */
  "Image": [
    "src/shared/data-display/Image.tsx",
    "src/shared/data-display/ImageViewer.tsx",
    "src/shared/basic/Icon.tsx",
    "src/shared/basic/icons/ChevronLeft.tsx",
    "src/shared/basic/icons/ChevronRight.tsx",
    "src/shared/basic/icons/Close.tsx",
    "src/shared/basic/icons/RotateCcw.tsx",
    "src/shared/basic/icons/RotateCw.tsx",
    "src/shared/basic/icons/ZoomIn.tsx",
    "src/shared/basic/icons/ZoomOut.tsx",
  ],
  "ImageViewer": [
    "src/shared/data-display/ImageViewer.tsx",
    "src/shared/basic/Icon.tsx",
    "src/shared/basic/icons/ChevronLeft.tsx",
    "src/shared/basic/icons/ChevronRight.tsx",
    "src/shared/basic/icons/Close.tsx",
    "src/shared/basic/icons/RotateCcw.tsx",
    "src/shared/basic/icons/RotateCw.tsx",
    "src/shared/basic/icons/ZoomIn.tsx",
    "src/shared/basic/icons/ZoomOut.tsx",
  ],
  "List": [
    "src/shared/data-display/List.tsx",
  ],
  "ScrollList": [
    "src/mobile/data-display/ScrollList.tsx",
    "src/mobile/feedback/PullRefresh.tsx",
    "src/shared/data-display/List.tsx",
    "src/shared/feedback/controlled-open.ts",
  ],
  "Segmented": [
    "src/shared/data-display/Segmented.tsx",
  ],
  "Statistic": [
    "src/shared/data-display/Statistic.tsx",
  ],
  "Tag": [
    "src/shared/data-display/Tag.tsx",
  ],
  "Timeline": [
    "src/shared/data-display/Timeline.tsx",
  ],
  "Tree": [
    "src/shared/data-display/Tree.tsx",
    "src/shared/basic/Icon.tsx",
    "src/shared/basic/icons/ChevronRight.tsx",
  ],
  "Alert": [
    "src/shared/feedback/Alert.tsx",
    "src/shared/basic/Icon.tsx",
    "src/shared/basic/icons/AlertCircle.tsx",
    "src/shared/basic/icons/CheckCircle.tsx",
    "src/shared/basic/icons/Info.tsx",
    "src/shared/basic/icons/XCircle.tsx",
  ],
  "Drawer": [
    "src/shared/feedback/Drawer.tsx",
    "src/shared/basic/Icon.tsx",
    "src/shared/basic/icons/Close.tsx",
  ],
  "Notification": [
    "src/shared/feedback/Notification.tsx",
    "src/shared/basic/Icon.tsx",
    "src/shared/basic/icons/AlertCircle.tsx",
    "src/shared/basic/icons/Bell.tsx",
    "src/shared/basic/icons/CheckCircle.tsx",
    "src/shared/basic/icons/Info.tsx",
    "src/shared/basic/icons/XCircle.tsx",
  ],
  "Progress": [
    "src/shared/feedback/Progress.tsx",
  ],
  "Result": [
    "src/shared/feedback/Result.tsx",
    "src/shared/basic/Icon.tsx",
    "src/shared/basic/icons/AlertCircle.tsx",
    "src/shared/basic/icons/CheckCircle.tsx",
    "src/shared/basic/icons/HelpCircle.tsx",
    "src/shared/basic/icons/Info.tsx",
    "src/shared/basic/icons/ShieldAlert.tsx",
    "src/shared/basic/icons/XCircle.tsx",
  ],
  "Toast": [
    "src/shared/feedback/Toast.tsx",
  ],
  /** 包内 JSX 导出名为 *Container，须单独映射否则只用 Toast 时不会扫 Toast.tsx */
  "ToastContainer": [
    "src/shared/feedback/Toast.tsx",
  ],
  "MessageContainer": [
    "src/shared/feedback/Message.tsx",
    "src/shared/basic/Icon.tsx",
    "src/shared/basic/icons/AlertCircle.tsx",
    "src/shared/basic/icons/CheckCircle.tsx",
    "src/shared/basic/icons/Info.tsx",
    "src/shared/basic/icons/XCircle.tsx",
  ],
  "NotificationContainer": [
    "src/shared/feedback/Notification.tsx",
    "src/shared/basic/Icon.tsx",
    "src/shared/basic/icons/AlertCircle.tsx",
    "src/shared/basic/icons/Bell.tsx",
    "src/shared/basic/icons/CheckCircle.tsx",
    "src/shared/basic/icons/Info.tsx",
    "src/shared/basic/icons/XCircle.tsx",
  ],
  "AutoComplete": [
    "src/shared/form/AutoComplete.tsx",
  ],
  "Checkbox": [
    "src/shared/form/Checkbox.tsx",
    "src/shared/form/input-focus-ring.ts",
  ],
  "CheckboxGroup": [
    "src/shared/form/CheckboxGroup.tsx",
    "src/shared/form/Checkbox.tsx",
    "src/shared/form/input-focus-ring.ts",
  ],
  "ColorPicker": [
    "src/shared/form/ColorPicker.tsx",
    "src/shared/basic/Icon.tsx",
    "src/shared/form/input-focus-ring.ts",
    "src/shared/basic/icons/Palette.tsx",
  ],
  "Form": [
    "src/shared/form/Form.tsx",
  ],
  "FormItem": [
    "src/shared/form/FormItem.tsx",
  ],
  "FormList": [
    "src/shared/form/FormList.tsx",
  ],
  "Input": [
    "src/shared/form/Input.tsx",
    "src/shared/form/input-autofill-classes.ts",
    "src/shared/form/input-focus-ring.ts",
  ],
  "InputNumber": [
    "src/shared/form/InputNumber.tsx",
    "src/shared/form/input-focus-ring.ts",
  ],
  "Mentions": [
    "src/shared/form/Mentions.tsx",
    "src/shared/form/input-focus-ring.ts",
  ],
  /** 工具栏与 RichTextEditor 同款样式类 + Tooltip；运行时依赖 `jsr:@dreamer/markdown` */
  "MarkdownEditor": [
    "src/shared/form/MarkdownEditor.tsx",
    "src/desktop/feedback/Tooltip.tsx",
    "src/shared/form/input-focus-ring.ts",
    "src/shared/form/upload-http.ts",
    "src/shared/form/chunked-upload.ts",
  ],
  "Password": [
    "src/shared/form/Password.tsx",
    "src/shared/form/input-autofill-classes.ts",
    "src/shared/form/input-focus-ring.ts",
  ],
  "Radio": [
    "src/shared/form/Radio.tsx",
    "src/shared/form/input-focus-ring.ts",
  ],
  "RadioGroup": [
    "src/shared/form/RadioGroup.tsx",
    "src/shared/form/Radio.tsx",
    "src/shared/form/input-focus-ring.ts",
  ],
  "Rate": [
    "src/shared/form/Rate.tsx",
  ],
  "RichTextEditor": [
    "src/shared/form/RichTextEditor.tsx",
    "src/shared/basic/Icon.tsx",
    "src/shared/form/picker-portal-utils.ts",
    "src/shared/form/input-focus-ring.ts",
    "src/desktop/feedback/Modal.tsx",
    "src/shared/basic/icons/Close.tsx",
    "src/shared/basic/icons/ExitFullscreen.tsx",
    "src/shared/basic/icons/Maximize2.tsx",
    "src/shared/basic/Button.tsx",
    "src/shared/basic/button-variants.ts",
    "src/shared/basic/icons/Type.tsx",
    "src/shared/form/Input.tsx",
    "src/shared/form/input-autofill-classes.ts",
    "src/shared/form/rich-text-editor-toolbar.tsx",
    "src/shared/form/rich-text-editor-types.ts",
    "src/shared/form/rich-text-editor-dom.ts",
    "src/shared/form/upload-http.ts",
    "src/shared/form/chunked-upload.ts",
  ],
  "Search": [
    "src/shared/form/Search.tsx",
    "src/shared/basic/Icon.tsx",
    "src/shared/form/input-focus-ring.ts",
    "src/shared/basic/icons/Search.tsx",
  ],
  "Slider": [
    "src/shared/form/Slider.tsx",
  ],
  "Switch": [
    "src/shared/form/Switch.tsx",
    "src/shared/form/input-focus-ring.ts",
  ],
  "Textarea": [
    "src/shared/form/Textarea.tsx",
    "src/shared/form/input-focus-ring.ts",
  ],
  "TimePicker": [
    "src/shared/form/TimePicker.tsx",
    "src/shared/basic/Icon.tsx",
    "src/shared/form/picker-portal-utils.ts",
    "src/shared/form/picker-trigger-icon.ts",
    "src/shared/form/picker-trigger-text.tsx",
    "src/shared/basic/icons/Clock.tsx",
    "src/shared/form/input-focus-ring.ts",
  ],
  "Upload": [
    "src/shared/form/Upload.tsx",
    "src/shared/form/chunked-upload.ts",
    "src/shared/form/upload-http.ts",
    "src/shared/basic/Icon.tsx",
    "src/shared/basic/icons/Upload.tsx",
  ],
  "Accordion": [
    "src/shared/layout/Accordion.tsx",
    "src/shared/basic/Icon.tsx",
    "src/shared/basic/icons/ChevronDown.tsx",
  ],
  "Container": [
    "src/shared/layout/Container.tsx",
  ],
  "Divider": [
    "src/shared/layout/Divider.tsx",
  ],
  "Grid": [
    "src/shared/layout/Grid.tsx",
  ],
  "Hero": [
    "src/shared/layout/Hero.tsx",
  ],
  "Stack": [
    "src/shared/layout/Stack.tsx",
  ],
  "Tabs": [
    "src/shared/layout/Tabs.tsx",
  ],
  "Affix": [
    "src/shared/navigation/Affix.tsx",
  ],
  "Anchor": [
    "src/shared/navigation/Anchor.tsx",
  ],
  "BackTop": [
    "src/shared/navigation/BackTop.tsx",
    "src/shared/basic/Icon.tsx",
    "src/shared/basic/icons/ChevronUp.tsx",
  ],
  "Menu": [
    "src/shared/navigation/Menu.tsx",
    "src/shared/basic/Icon.tsx",
    "src/shared/basic/icons/ChevronRight.tsx",
  ],
  "PageHeader": [
    "src/shared/navigation/PageHeader.tsx",
    "src/shared/basic/Icon.tsx",
    "src/shared/basic/icons/ArrowLeft.tsx",
  ],
  "Pagination": [
    "src/shared/navigation/Pagination.tsx",
    "src/shared/basic/Icon.tsx",
    "src/shared/basic/icons/ChevronLeft.tsx",
    "src/shared/basic/icons/ChevronRight.tsx",
  ],
  "Sidebar": [
    "src/shared/navigation/Sidebar.tsx",
    "src/shared/basic/Link.tsx",
    "src/shared/basic/Icon.tsx",
    "src/shared/basic/button-variants.ts",
    "src/shared/basic/icons/ChevronDown.tsx",
    "src/shared/basic/icons/ChevronRight.tsx",
  ],
  "Steps": [
    "src/shared/navigation/Steps.tsx",
    "src/shared/basic/Icon.tsx",
    "src/shared/basic/icons/Check.tsx",
  ],
  "Cell": [
    "src/shared/data-display/Cell.tsx",
  ],
  "CountDown": [
    "src/shared/data-display/CountDown.tsx",
    "src/shared/form/maybe-signal.ts",
  ],
  "DataPanel": [
    "src/desktop/data-display/DataPanel.tsx",
    "src/desktop/data-display/data-panel-chrome.tsx",
    "src/desktop/data-display/data-panel-messages.ts",
    "src/desktop/data-display/data-panel-utils.ts",
    "src/desktop/data-display/data-panel-types.ts",
    "src/desktop/data-display/data-panel-xlsx.ts",
    "src/shared/basic/Button.tsx",
    "src/shared/basic/button-variants.ts",
    "src/shared/basic/Icon.tsx",
    "src/shared/form/input-focus-ring.ts",
    "src/shared/form/picker-portal-utils.ts",
    "src/desktop/feedback/Modal.tsx",
    "src/shared/basic/icons/ChevronDown.tsx",
    "src/shared/basic/icons/ChevronUp.tsx",
    "src/shared/basic/icons/Columns.tsx",
    "src/shared/basic/icons/Copy.tsx",
    "src/shared/basic/icons/Download.tsx",
    "src/shared/basic/icons/Edit.tsx",
    "src/shared/basic/icons/ExitFullscreen.tsx",
    "src/shared/basic/icons/Eye.tsx",
    "src/shared/basic/icons/List.tsx",
    "src/shared/basic/icons/Maximize2.tsx",
    "src/shared/basic/icons/Plus.tsx",
    "src/shared/basic/icons/Printer.tsx",
    "src/shared/basic/icons/Refresh.tsx",
    "src/shared/basic/icons/Search.tsx",
    "src/shared/basic/icons/Trash.tsx",
    "src/shared/basic/icons/Upload.tsx",
  ],
  "DataView": [
    "src/desktop/data-display/DataView.tsx",
    "src/desktop/data-display/data-view-cell.tsx",
    "src/desktop/data-display/data-panel-chrome.tsx",
    "src/desktop/data-display/data-panel-messages.ts",
    "src/desktop/data-display/data-panel-utils.ts",
    "src/desktop/data-display/data-panel-types.ts",
    "src/desktop/data-display/data-panel-xlsx.ts",
    "src/desktop/data-display/data-panel-api-source.ts",
    "src/shared/data-display/Descriptions.tsx",
    "src/shared/basic/Button.tsx",
    "src/shared/basic/button-variants.ts",
    "src/shared/basic/Icon.tsx",
    "src/desktop/feedback/Modal.tsx",
    "src/shared/basic/icons/Copy.tsx",
    "src/shared/basic/icons/Download.tsx",
    "src/shared/basic/icons/Edit.tsx",
    "src/shared/basic/icons/ExitFullscreen.tsx",
    "src/shared/basic/icons/Eye.tsx",
    "src/shared/basic/icons/Maximize2.tsx",
    "src/shared/basic/icons/Printer.tsx",
    "src/shared/basic/icons/Refresh.tsx",
    "src/shared/basic/icons/Upload.tsx",
  ],
  "DropdownMenu": [
    "src/mobile/navigation/DropdownMenu.tsx",
    "src/mobile/MobilePortalHostScope.tsx",
  ],
  "FloatButton": [
    "src/shared/basic/FloatButton.tsx",
  ],
  "FloatingPanel": [
    "src/mobile/feedback/FloatingPanel.tsx",
    "src/mobile/MobilePortalHostScope.tsx",
    "src/shared/feedback/controlled-open.ts",
    "src/shared/feedback/portal-host.ts",
  ],
  "IndexBar": [
    "src/mobile/navigation/IndexBar.tsx",
    "src/shared/dom-guards.ts",
  ],
  "Message": [
    "src/shared/feedback/Message.tsx",
  ],
  "NoticeBar": [
    "src/shared/feedback/NoticeBar.tsx",
  ],
  "NumberKeyboard": [
    "src/mobile/form/NumberKeyboard.tsx",
    "src/mobile/MobilePortalHostScope.tsx",
    "src/shared/feedback/controlled-open.ts",
    "src/shared/feedback/portal-host.ts",
  ],
  "Overlay": [
    "src/shared/feedback/Overlay.tsx",
    "src/shared/feedback/controlled-open.ts",
    "src/shared/feedback/portal-host.ts",
  ],
  "PasscodeInput": [
    "src/mobile/form/PasscodeInput.tsx",
    "src/shared/form/maybe-signal.ts",
  ],
  "QRCode": [
    "src/shared/data-display/QRCode.tsx",
    "src/shared/data-display/qrcode-matrix.ts",
    "src/shared/form/maybe-signal.ts",
  ],
  "ShareSheet": [
    "src/mobile/feedback/ShareSheet.tsx",
    "src/mobile/MobilePortalHostScope.tsx",
    "src/shared/feedback/controlled-open.ts",
    "src/shared/feedback/portal-host.ts",
  ],
  "SignaturePad": [
    "src/mobile/form/SignaturePad.tsx",
    "src/shared/dom-guards.ts",
  ],
  "Splitter": [
    "src/desktop/layout/Splitter.tsx",
    "src/shared/form/maybe-signal.ts",
  ],
  "Tour": [
    "src/shared/feedback/Tour.tsx",
    "src/shared/feedback/controlled-open.ts",
    "src/shared/feedback/portal-host.ts",
    "src/shared/form/maybe-signal.ts",
  ],
  "VirtualList": [
    "src/shared/data-display/VirtualList.tsx",
    "src/shared/dom-guards.ts",
  ],
  "Watermark": [
    "src/shared/data-display/Watermark.tsx",
  ],
};

/**
 * 匹配具名导入：主包、子路径（如 @dreamer/ui-view/mobile、/form）、jsr: spec。
 * 注意：仅 `@dreamer/ui-view` 不含后续路径时，`/mobile` 会留在引号内导致整段匹配失败，故必须允许 `/…`。
 */
const RE_NAMED_IMPORT =
  /import\s*(?:type\s*)?\{\s*([^}]+)\}\s*from\s*["'](?:@dreamer\/ui-view(?:\/[^"']*)?|jsr:[^"']*ui-view[^"']*)["']/g;

function parseNamedImportSpecifiers(specifiers: string): string[] {
  return specifiers
    .split(",")
    .map((s) => s.trim().split(/\s+as\s+/i)[0].trim())
    .filter(Boolean);
}

const SKIP_SCAN_DIRS = new Set([
  "node_modules",
  "dist",
  ".git",
  "coverage",
  "vendor",
  ".cache",
  ".deno",
  "tmp",
]);

async function collectTsTsx(
  dir: string,
  baseDir: string,
  out: string[],
): Promise<void> {
  const entries = await readdir(dir);
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory) {
      if (SKIP_SCAN_DIRS.has(entry.name)) continue;
      await collectTsTsx(full, baseDir, out);
    } else if (
      entry.isFile &&
      (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx"))
    ) {
      out.push(full);
    }
  }
}

function extractUsedNames(content: string): string[] {
  const names = new Set<string>();
  let m: RegExpExecArray | null;
  RE_NAMED_IMPORT.lastIndex = 0;
  while ((m = RE_NAMED_IMPORT.exec(content)) !== null) {
    for (const name of parseNamedImportSpecifiers(m[1])) {
      names.add(name);
    }
  }
  return Array.from(names);
}

/**
 * 内置图标以 `IconXxx` 单独导出、文件分散在 icons/ 子目录；不可能在 COMPONENT_PATHS 中逐一手写。
 * 若扫描结果中出现任意 `Icon` 前缀组件名，则只把用到的图标文件（及 `Icon.tsx`）加入扫描，避免把整个 `icons/` 目录塞进 Tailwind。
 *
 * **注意**：仅当 `packageRoot` 下存在真实的 `src/shared/basic/Icon.tsx`
 * 与 `src/shared/basic/icons/`（可列目录）时才递归；JSR 哈希缓存下无「icons 目录」语义，
 * 递归会失败或误扫海量无关文件，此时跳过整目录合并。
 *
 * @param usedNames - 从项目源码提取的具名导入符号
 * @param packageRoot - ui-view 包根绝对路径（可能来自探测，未必为真实磁盘树）
 * @param paths - gatherResolvedContentPaths 结果，本函数会原地追加并重新排序
 */
async function mergeIntrinsicIconSources(
  usedNames: Iterable<string>,
  packageRoot: string,
  paths: string[],
): Promise<void> {
  let anyIcon = false;
  for (const n of usedNames) {
    if (/^Icon[A-Z]/.test(n)) {
      anyIcon = true;
      break;
    }
  }
  if (!anyIcon) return;

  const iconRoot = join(packageRoot, "src/shared/basic/icons");
  const iconEntry = join(packageRoot, "src/shared/basic/Icon.tsx");
  if (!existsSync(iconEntry)) {
    return;
  }

  const iconFiles: string[] = [];
  try {
    await collectTsTsx(iconRoot, iconRoot, iconFiles);
  } catch {
    return;
  }

  const wanted = new Set<string>();
  for (const n of usedNames) {
    if (/^Icon[A-Z]/.test(n)) wanted.add(n);
  }

  function iconFileMatches(filePath: string): boolean {
    const base = filePath.replace(/\\/g, "/").split("/").pop() ?? "";
    const stem = base.replace(/\.tsx?$/, "");
    if (!stem) return false;
    return wanted.has(stem) || wanted.has(`Icon${stem}`) ||
      wanted.has(`IconBrand${stem}`);
  }

  const seen = new Set(paths);
  if (!seen.has(iconEntry)) {
    seen.add(iconEntry);
    paths.push(iconEntry);
  }
  for (const f of iconFiles) {
    if (seen.has(f) || !iconFileMatches(f)) continue;
    seen.add(f);
    paths.push(f);
  }
  paths.sort();
}

/**
 * 将组件源码绝对路径转为写入 `ui-view-sources.css` 的 `@source` 引用串。
 * Tailwind v4 按「当前 CSS 文件所在目录」解析相对路径；若写入本机绝对路径（如 `/Users/...`），
 * 在其它机器或 CI（路径不同）上 `deno task build` 会找不到文件或 Tailwind 报错。
 *
 * @param sourcesCssDir - 生成的 `ui-view-sources.css` 所在目录（绝对路径）
 * @param absFilePath - 待扫描的 `.ts`/`.tsx` 绝对路径
 * @returns 以 `./` 或 `../` 开头的相对路径（正斜杠）
 */
function toAtSourceSpecifier(
  sourcesCssDir: string,
  absFilePath: string,
): string {
  let rel = relative(sourcesCssDir, absFilePath);
  if (rel === "" || rel === ".") {
    return ".";
  }
  rel = rel.replace(/\\/g, "/");
  /** Windows 跨盘符时 relative 可能返回 `D:/...` 绝对路径，勿再加 `./` 前缀 */
  if (isAbsolute(rel)) {
    return rel;
  }
  if (!rel.startsWith(".")) {
    return `./${rel}`;
  }
  return rel;
}

/**
 * 将异常转为可读的纯文本，便于日志里出现「message + stack」，避免宿主只 `JSON.stringify(error)` 得到 `{}`。
 *
 * @param e - 任意 throw 值
 * @returns 多行字符串，含 `Error.message` 与 `stack`（若有）
 */
function formatPluginError(e: unknown): string {
  if (e instanceof Error) {
    return e.stack ?? `${e.name}: ${e.message}`;
  }
  if (e !== null && typeof e === "object") {
    try {
      return JSON.stringify(e);
    } catch {
      return Object.prototype.toString.call(e);
    }
  }
  return String(e);
}

/**
 * 从容器取出 `@dreamer/logger` 的 `Logger`（仅 `instanceof Logger` 时视为官方实例，便于 `child` 合并 tags）
 *
 * @param container - dweb 等服务容器
 */
function tryGetDreamerLoggerFromContainer(
  container: ServiceContainer,
): Logger | undefined {
  try {
    if (container.has("logger")) {
      const raw = container.get("logger");
      if (raw instanceof Logger) return raw;
    }
  } catch {
    /* ignore */
  }
  return undefined;
}

/**
 * 非 `@dreamer/logger` 注入时，`onInit` 失败仍可通过宿主自定义 `error` 输出
 */
type TailwindPluginLegacyLogger = {
  error?: (msg: string, ...args: unknown[]) => void;
};

/**
 * Tailwind 步骤日志：**统一走 `@dreamer/logger`**——容器内有 `Logger` 时用 `child({ tags })` 打 debug；
 * 否则独立 `createLogger`（level 为 `debug`，便于输出本插件的 debug 消息）。
 *
 * @param container - 服务容器
 * @returns 仅含 `debug` 的封装（不写 info 级别刷屏）
 */
function createUiViewTailwindPluginLog(
  container: ServiceContainer,
): { debug: (msg: string) => void } {
  const tag = "ui-view-tailwind";
  const base = tryGetDreamerLoggerFromContainer(container);
  /** 子 Logger 带 tag；无应用级 Logger 时使用独立实例，默认 level=debug */
  const dl: Logger = base ? base.child({ tags: [tag] }) : createLogger({
    level: "debug",
    format: "text",
    tags: [tag],
    output: { console: true },
  });
  return {
    /** Tailwind 扫描 / 写入 @source CSS 等步骤信息 */
    debug(msg: string): void {
      dl.debug(msg);
    },
  };
}

/**
 * `--dev` / `--build` 时是否应在 onInit 中生成并写入 `ui-view-sources.css`。
 *
 * `--start`（`RUNTIME_ENV=start`）是生产启动：Tailwind 已在 `--build` 时把 `@import` 该清单编译进 `dist/` 等产物，
 * 启动进程只应消费已构建 CSS，不得再把 `@source` 清单写回 `src/**`。
 * 未设置 `RUNTIME_ENV` 时保持历史行为（写入），以免在非 dweb 宿主中误伤。
 *
 * @param runtimeEnv - 默认读取进程 `RUNTIME_ENV`
 * @returns 仅当 `runtimeEnv === "start"` 时为 `false`
 */
export function shouldWriteUiViewSourcesCss(
  runtimeEnv: string | undefined = getEnv("RUNTIME_ENV"),
): boolean {
  return runtimeEnv !== "start";
}

/**
 * 创建 ui-view Tailwind 按需 content 插件
 *
 * 参数：outputPath（生成文件路径）、scanPath（单个或数组扫描目录）、packageRoot（可选）、followPackages（可选，默认跟随 `@dreamer/plugins`）。
 * 在 onInit 时即扫描导入的 ui-view 组件，生成只含 @source 的 CSS，Tailwind 扫描该文件即可收集 class。
 * `RUNTIME_ENV=start` 时跳过扫描与写入，见 {@link shouldWriteUiViewSourcesCss}。
 */
export function uiViewTailwindPlugin(
  options: UiViewTailwindContentPluginOptions,
): Plugin {
  const {
    outputPath,
    scanPath: scanPathOpt,
    packageRoot: optionPackageRoot,
    followPackages: followPackagesOpt,
  } = options;
  const followPrefixes = followPackagesOpt ?? [...DEFAULT_FOLLOW_PACKAGES];
  /** onInit 开始时从容器 config.language 解析；resolvePackageRoot 抛错时使用 */
  let pluginLocale: UiViewPluginLocale = "zh-CN";

  /**
   * 解析 @dreamer/ui-view 包根：本地 file → cwd 向上找仓库 → `node_modules/@jsr/dreamer__ui-view`（JSR 安装树）。
   */
  const resolvePackageRoot = (): string => {
    const root = cwd();

    if (optionPackageRoot) {
      return resolvePathAgainstBase(root, optionPackageRoot);
    }
    /** 本地 file 映射 / 工作区：`import.meta.url` 为 file:// */
    const fromFileDir = dirnameOfThisPluginIfFileUrl();
    if (fromFileDir != null && looksLikeUiViewSourceRoot(fromFileDir)) {
      return fromFileDir;
    }
    /** 在 ui-view 仓库内跑 docs：cwd 向上能碰到 plugin.ts + src/mod.ts */
    const fromCwd = findUiViewPackageRootFromCwd();
    if (fromCwd != null) {
      return fromCwd;
    }
    /** 从 JSR + `nodeModulesDir: auto`：完整树常在 `node_modules/.deno/.../node_modules/@jsr/dreamer__ui-view` */
    const fromNm = tryResolveUiViewPackageRootFromNodeModules(
      root,
      import.meta.url,
    );
    if (fromNm != null) {
      return fromNm;
    }
    /** 无 `vendor: true` 时：尽力从本机 `DENO_DIR/registries` 命中已缓存的 JSR 源码树（不保证每台机器都有） */
    const fromReg = tryResolveUiViewFromDenoRegistriesCache();
    if (fromReg != null) {
      return fromReg;
    }
    if (fromFileDir != null) {
      return fromFileDir;
    }
    /**
     * Deno 下纯 JSR 且无源码树时：`gatherResolvedContentPaths` 会用 `deno info https://jsr.io/...` 解析各文件的哈希缓存路径，
     * 此处仅需一个用于 `join(rel)` 尝试与 `mergeIntrinsicIconSources` 的占位根；用 cwd 即可（icons 全量扫描会因无 Icon.tsx 而跳过）。
     */
    if (IS_DENO) {
      return root;
    }
    throw new Error(
      `[ui-view-tailwind] ${
        pluginText(
          pluginLocale,
          `无法解析 @dreamer/ui-view 包根（cwd=${root}）。请设置 packageRoot、使用 vendor/npm 安装树，或在 Deno 下使用 jsr: 依赖。`,
          `無法解析 @dreamer/ui-view 套件根目錄（cwd=${root}）。請設定 packageRoot、使用 vendor/npm 安裝樹，或在 Deno 下使用 jsr: 依賴。`,
          `Cannot resolve the @dreamer/ui-view package root (cwd=${root}). Set packageRoot, use a vendor/npm install tree, or use a jsr: dependency under Deno.`,
        )
      } import.meta.url=${import.meta.url}`,
    );
  };

  return {
    name: "ui-view-tailwind",
    version: "0.1.0",

    async onInit(container: ServiceContainer): Promise<void> {
      pluginLocale = getUiViewPluginLocaleFromContainer(container);
      const dreamer = tryGetDreamerLoggerFromContainer(container);
      const log = createUiViewTailwindPluginLog(container);

      if (!shouldWriteUiViewSourcesCss()) {
        log.debug(
          pluginText(
            pluginLocale,
            "RUNTIME_ENV=start，跳过写入 ui-view-sources.css（生产启动只消费构建产物）",
            "RUNTIME_ENV=start，跳過寫入 ui-view-sources.css（正式環境啟動只使用建置產物）",
            "RUNTIME_ENV=start, skipping ui-view-sources.css write (production start only uses build output)",
          ),
        );
        return;
      }

      /**
       * 输出 onInit 失败：优先 `@dreamer/logger.error`；否则宿主注入的 `error`；再无则 `console.error`。
       *
       * @param phase - 阶段说明
       * @param e - 异常对象
       * @param ctx - 额外上下文（cwd、路径等）
       */
      const logInitFailure = (
        phase: string,
        e: unknown,
        ctx?: Record<string, string>,
      ): void => {
        const ctxLines = ctx
          ? Object.entries(ctx).map(([k, v]) => `${k}=${v}`).join("\n")
          : "";
        const text = `[ui-view-tailwind] ${phase}${
          ctxLines
            ? `\n${
              pluginText(pluginLocale, "上下文:", "上下文:", "Context:")
            }\n${ctxLines}`
            : ""
        }\n${formatPluginError(e)}`;
        if (dreamer) {
          dreamer.error(text);
          return;
        }
        const legacy = container.tryGet<TailwindPluginLegacyLogger>("logger");
        if (legacy?.error) {
          legacy.error(text);
          return;
        }
        createLogger({
          level: "debug",
          format: "text",
          tags: ["ui-view-tailwind"],
          output: { console: true },
        }).error(text);
      };

      const root = cwd();
      const scanDirs = normalizeTailwindScanPaths(scanPathOpt);

      try {
        const files: string[] = [];
        for (const rel of scanDirs) {
          // join(cwd, "C:/...") 在 Windows 上会得到 "cwd/C:/..."，扫描目录因此不存在。
          const scanDirAbs = resolvePathAgainstBase(root, rel);
          try {
            await collectTsTsx(scanDirAbs, scanDirAbs, files);
          } catch (e) {
            log.debug(
              `${
                pluginText(
                  pluginLocale,
                  "扫描目录失败，已跳过该目录（不会抛错）。",
                  "掃描目錄失敗，已跳過該目錄（不會拋錯）。",
                  "Failed to scan directory; skipped it (no error thrown).",
                )
              } scanDir=${scanDirAbs}\n${formatPluginError(e)}`,
            );
          }
        }
        if (files.length === 0) {
          log.debug(
            `${
              pluginText(
                pluginLocale,
                "未发现可扫描的源码文件（目录为空或全部失败）。",
                "未發現可掃描的原始碼檔案（目錄為空或全部失敗）。",
                "No source files to scan (directories are empty or all failed).",
              )
            } scanDirs=${scanDirs.join(",")}`,
          );
          return;
        }

        const usedNames = new Set<string>();
        const followedSpecs = new Set<string>();
        let readFailCount = 0;
        const absorbFile = async (filePath: string): Promise<void> => {
          try {
            const content = await readTextFile(filePath);
            for (const name of extractUsedNames(content)) {
              usedNames.add(name);
            }
            if (followPrefixes.length > 0) {
              for (
                const spec of extractFollowedPackageSpecifiers(
                  content,
                  followPrefixes,
                )
              ) {
                followedSpecs.add(spec);
              }
            }
          } catch {
            readFailCount++;
          }
        };
        for (const filePath of files) {
          await absorbFile(filePath);
        }
        const followedFiles = followPrefixes.length > 0
          ? await collectImportedPackageSources(
            root,
            followedSpecs,
            followPrefixes,
          )
          : [];
        const hostFileSet = new Set(files);
        for (const filePath of followedFiles) {
          if (hostFileSet.has(filePath)) continue;
          await absorbFile(filePath);
        }
        if (readFailCount > 0) {
          log.debug(
            pluginText(
              pluginLocale,
              `解析导入时共有 ${readFailCount} 个文件读取失败（已忽略）`,
              `解析匯入時共有 ${readFailCount} 個檔案讀取失敗（已忽略）`,
              `${readFailCount} files could not be read while resolving imports (ignored)`,
            ),
          );
        }
        if (followedFiles.length > 0) {
          log.debug(
            pluginText(
              pluginLocale,
              `已跟随扫描 ${followedSpecs.size} 个包说明符，解析到 ${followedFiles.length} 个源文件`,
              `已跟隨掃描 ${followedSpecs.size} 個套件說明符，解析到 ${followedFiles.length} 個原始檔`,
              `Followed ${followedSpecs.size} package specifiers and resolved ${followedFiles.length} source files`,
            ),
          );
        }

        const names = Array.from(usedNames).sort();
        if (names.length === 0 && followedFiles.length === 0) {
          log.debug(
            pluginText(
              pluginLocale,
              `未发现从 @dreamer/ui-view 解析出的已映射组件名，跳过生成（请确认业务代码使用 import { X } from "@dreamer/ui-view/..." 且 X 在插件映射表中）`,
              `未發現從 @dreamer/ui-view 解析出的已對應元件名稱，跳過產生（請確認業務程式碼使用 import { X } from "@dreamer/ui-view/..." 且 X 在外掛對應表中）`,
              `No mapped component names resolved from @dreamer/ui-view; skipping generation (make sure app code uses import { X } from "@dreamer/ui-view/..." and X is in the plugin map)`,
            ),
          );
          return;
        }

        /** 每次 onInit 清空，避免跨应用/版本误用缓存 */
        denoInfoHttpsToLocalCache.clear();
        jsrRelToLocalCache.clear();

        const pkgRoot = resolvePackageRoot();
        const hasSourceTree = looksLikeUiViewSourceRoot(pkgRoot) ||
          looksLikeUiViewTailwindContentRoot(pkgRoot);

        let jsrVersion: string | null = null;
        /** 纯 JSR、磁盘上没有源码树时：一次 `--json` 预解析全部本地路径，避免每个文件再起 `deno info` */
        if (!hasSourceTree && IS_DENO) {
          const json = await runDenoInfo(root, [
            "info",
            "--json",
            "jsr:@dreamer/ui-view",
          ]);
          if (json) {
            const ingested = ingestDenoInfoJsonModules(json);
            jsrVersion = ingested.version;
          }
        }
        if (!jsrVersion) {
          jsrVersion = await getUiViewJsrVersionResolvedByApp(
            root,
            import.meta.url,
          );
        }

        const uniquePathSet = new Set<string>(followedFiles);
        if (names.length > 0) {
          const gathered = await gatherResolvedContentPaths(names, {
            projectRoot: root,
            optionPackageRoot: optionPackageRoot,
            resolvedPackageRoot: pkgRoot,
            jsrVersion,
          });
          const paths = gathered.paths;
          await mergeIntrinsicIconSources(names, pkgRoot, paths);
          if (paths.length > 0) {
            const withLocalImports = await expandLocalImportSources(paths, {
              packageRoot: pkgRoot,
              projectRoot: root,
              jsrVersion,
              relByPath: gathered.relByPath,
            });
            for (const p of withLocalImports) uniquePathSet.add(p);
          }
        }
        /** 与 gatherResolvedContentPaths / mergeIntrinsicIconSources 内去重双保险，保证写入的 @source 路径唯一 */
        const uniqueSortedPaths = Array.from(uniquePathSet).sort();
        if (uniqueSortedPaths.length === 0) {
          log.debug(
            pluginText(
              pluginLocale,
              "未解析到任何可扫描的 ui-view 源文件路径，跳过写入 ui-view-sources.css（请检查 deno.json、deno cache 与组件映射）",
              "未解析到任何可掃描的 ui-view 原始檔路徑，跳過寫入 ui-view-sources.css（請檢查 deno.json、deno cache 與元件對應）",
              "No scannable ui-view source file paths resolved; skipping ui-view-sources.css write (check deno.json, deno cache and the component map)",
            ),
          );
          return;
        }

        const outAbs = resolvePathAgainstBase(root, outputPath);
        const sourcesCssDir = dirname(outAbs);

        const cssContent = uniqueSortedPaths
          .map((p) =>
            `@source ${JSON.stringify(toAtSourceSpecifier(sourcesCssDir, p))};`
          )
          .join("\n") + "\n";

        let prev: string | undefined;
        try {
          prev = await readTextFile(outAbs);
        } catch {
          prev = undefined;
        }
        if (prev === cssContent) {
          log.debug(
            pluginText(
              pluginLocale,
              "ui-view-sources.css 内容未变，跳过写入",
              "ui-view-sources.css 內容未變，跳過寫入",
              "ui-view-sources.css unchanged, skipping write",
            ),
          );
        } else {
          await mkdir(sourcesCssDir, { recursive: true });
          await writeTextFile(outAbs, cssContent);
        }
      } catch (e) {
        logInitFailure(
          pluginText(
            pluginLocale,
            "onInit 失败",
            "onInit 失敗",
            "onInit failed",
          ),
          e,
          {
            cwd: root,
            scanDirs: normalizeTailwindScanPaths(scanPathOpt).join(","),
            outputPath,
            scanPath: JSON.stringify(scanPathOpt ?? "default:[src]"),
            packageRootOption: optionPackageRoot ??
              pluginText(pluginLocale, "(未传)", "(未傳)", "(not provided)"),
            importMetaUrl: import.meta.url,
          },
        );
        throw e;
      }
    },
  };
}

// ---------------------------------------------------------------------------
// Upload plugin (compression / crops, else optional dual AVIF) — server only
// ---------------------------------------------------------------------------
export {
  createUiViewUploadAppConfig,
  dualObjectKeys,
  isSafeUiViewUploadObjectKey,
  uiViewUploadPlugin,
  wrapUploadCompletePipeline,
} from "./upload.ts";
export type {
  UiViewUploadAfterComplete,
  UiViewUploadAfterCompleteContext,
  UiViewUploadAfterCompleteResult,
  UiViewUploadAuthContext,
  UiViewUploadCompleteBody,
  UiViewUploadCompression,
  UiViewUploadCrop,
  UiViewUploadImageFit,
  UiViewUploadImageFormat,
  UiViewUploadImageOptions,
  UiViewUploadPlugin,
  UiViewUploadPluginOptions,
  UiViewUploadStorage,
  UiViewUploadStoredImages,
  UiViewUploadVirusScanOptions,
} from "./upload.ts";
