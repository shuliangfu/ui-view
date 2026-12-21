#!/usr/bin/env node
/**
 * Node.js test runner — runs unit + docs-browser test files.
 *
 * 【Why 不用 `node --test`】Node 22 的 `--test` 会按文件 fork 子进程，并把子进程
 * stdout 当 TAP/IPC；被测代码写 stdout 会污染父进程解析。故每文件以 entry 方式跑
 * （`node --import <tsx> <file>`，无 `--test`），由 `node:test` 在进程内自动执行。
 *
 * 【共享 docs server】每文件 `--test-force-exit` 常跳过 afterAll，子进程留下的 Deno
 * docs 会占满 3000+ 端口（Node mac「50 次无法 bind」）。由本父进程先起一台 docs，
 * 经 `UI_VIEW_DOCS_E2E_BASE_URL` 交给各子进程复用。
 *
 * 【tsx 绝对路径】Windows CI 在长跑 DIG 后偶发解析不到 `tsx` package 名；改用
 * `import.meta.resolve("tsx")` 得到 file URL 再 `--import`。
 */
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:net";
import { cpSync, existsSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  collectUiViewTestFiles,
  isCollectableTestPort,
  killProcessTreePortable,
} from "./tests/test-runner-utils.ts";

process.env.CI = "true";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)));
const DOCS_ROOT = join(ROOT, "docs");

/** Resolve tsx loader to an absolute file URL (Windows-safe). */
function resolveTsxImport() {
  try {
    if (typeof import.meta.resolve === "function") {
      return import.meta.resolve("tsx");
    }
  } catch {
    /* fall through to file candidates */
  }
  const candidates = [
    join(ROOT, "node_modules", "tsx", "dist", "loader.mjs"),
    join(ROOT, "node_modules", "tsx", "dist", "esm", "index.mjs"),
  ];
  for (const c of candidates) {
    if (existsSync(c)) return pathToFileURL(c).href;
  }
  throw new Error(
    "tsx not found under node_modules; run `npm install` (devDependency tsx).",
  );
}

function canListen(port) {
  return new Promise((resolvePromise) => {
    const server = createServer();
    server.once("error", () => resolvePromise(false));
    server.listen(port, "127.0.0.1", () => {
      server.close(() => resolvePromise(true));
    });
  });
}

async function findPort(start = 3000, maxAttempts = 200) {
  const offset = Math.abs(process.pid % 180);
  const base = start + offset;
  for (let i = 0; i < maxAttempts; i++) {
    const port = base + i;
    if (!isCollectableTestPort(port)) continue;
    if (await canListen(port)) return port;
  }
  throw new Error(`test-node: no free port from ${base} (+${maxAttempts})`);
}

function waitHttpOk(url, deadlineMs, child) {
  const deadline = Date.now() + deadlineMs;
  let exitError = null;
  const onExit = (code, signal) => {
    exitError = new Error(
      `test-node: docs server exited (${code ?? signal}) before ${url}`,
    );
  };
  if (child?.exitCode !== null && child?.exitCode !== undefined) {
    throw new Error(
      `test-node: docs server exited (${child.exitCode}) before ${url}`,
    );
  }
  child?.on("exit", onExit);
  return (async () => {
    try {
      while (Date.now() < deadline) {
        if (exitError) throw exitError;
        try {
          const res = await fetch(url);
          if (res.ok) return;
        } catch {
          /* not ready */
        }
        await new Promise((r) => setTimeout(r, 300));
      }
      if (exitError) throw exitError;
      throw new Error(
        `test-node: docs server not ready within ${deadlineMs}ms: ${url}`,
      );
    } finally {
      child?.removeListener("exit", onExit);
    }
  })();
}

/** Node <20 lacks --test-force-exit; omit so older local PATH nodes still run. */
function supportsTestForceExit() {
  try {
    const r = spawnSync(
      process.execPath,
      ["--test-force-exit", "--eval", "0"],
      {
        encoding: "utf8",
      },
    );
    // Unknown option → non-zero + stderr mentions the flag; supported → eval runs.
    const err = `${r.stderr || ""}${r.stdout || ""}`;
    if (/bad option|unknown option|unrecognized/i.test(err)) return false;
    return r.status === 0 || !/bad option/i.test(err);
  } catch {
    return false;
  }
}
const TEST_FORCE_EXIT = supportsTestForceExit();

function copyDeref(src, dest) {
  cpSync(src, dest, { recursive: true, force: true, dereference: true });
}

function pinTsxLoader(specifier) {
  // Deno 管理 node_modules 时会删掉 npm 装的 tsx。子进程 --import 改用副本。
  // loader 里的 `import "esbuild"` 从副本所在目录向上找，不会回到仓库 node_modules。
  if (process.platform !== "win32" || !process.env.RUNNER_TEMP) {
    return specifier;
  }
  const src = fileURLToPath(specifier);
  const pkg = join(ROOT, "node_modules", "tsx");
  if (!src.startsWith(pkg + sep)) return specifier;
  const dest = join(process.env.RUNNER_TEMP, "tsx-pin");
  copyDeref(pkg, dest);
  const esbuildSrc = join(ROOT, "node_modules", "esbuild");
  if (!existsSync(esbuildSrc)) {
    throw new Error("tsx pin: esbuild is not in node_modules");
  }
  copyDeref(esbuildSrc, join(dest, "node_modules", "esbuild"));
  const platDir = `${process.platform}-${process.arch}`;
  const platCandidates = [
    join(ROOT, "node_modules", "@esbuild", platDir),
    join(esbuildSrc, "node_modules", "@esbuild", platDir),
  ];
  const platSrc = platCandidates.find((p) => existsSync(p));
  if (!platSrc) {
    throw new Error(`tsx pin: missing @esbuild/${platDir}`);
  }
  copyDeref(platSrc, join(dest, "node_modules", "@esbuild", platDir));
  const pinned = pathToFileURL(join(dest, "dist", "loader.mjs")).href;
  console.log(`tsx loader pinned: ${pinned}`);
  return pinned;
}

const tsxImport = pinTsxLoader(resolveTsxImport());
console.log(`tsx loader: ${tsxImport}`);
console.log(
  `--test-force-exit: ${
    TEST_FORCE_EXIT ? "on" : "off (unsupported by this Node)"
  }`,
);

// 收集全部 tests 是为了官方 runner 不漏跑；收集本身不等于本任务要执行全量。
// Windows CI 的 Node 任务设 UI_VIEW_SKIP_DOCS_BROWSER=1：只跑单测，不起 docs / Playwright。
const skipDocsBrowser = process.env.UI_VIEW_SKIP_DOCS_BROWSER === "1" ||
  process.env.UI_VIEW_SKIP_DOCS_BROWSER === "true";
if (skipDocsBrowser) {
  process.env.UI_VIEW_SKIP_DOCS_DEV_WARMUP = "1";
}
const testFiles = collectUiViewTestFiles(ROOT)
  .map((f) => relative(process.cwd(), f))
  .filter((f) => !skipDocsBrowser || !f.split(sep).includes("docs-browser"));
if (skipDocsBrowser) {
  console.log(
    `skip docs-browser: ${testFiles.length} unit files, no docs server`,
  );
}

const startMs = Number.parseInt(
  process.env.UI_VIEW_DOCS_DEV_START_MS || "180000",
  10,
);
const port = await findPort(3000);
const baseUrl = `http://127.0.0.1:${port}`;
if (!skipDocsBrowser) {
  console.log(`▶ shared docs server on ${baseUrl}`);
}

/** GitHub-hosted Windows: keep the Deno npm tree on a short path. */
function windowsCiDenoDir() {
  if (process.platform !== "win32" || !process.env.RUNNER_TEMP) {
    return undefined;
  }
  return join(process.env.RUNNER_TEMP, "dv");
}

/** Downloaded .exe files stay blocked and the next spawn returns os error 5. */
function unblockWindowsTree(dir) {
  if (!dir) return;
  const literal = dir.replaceAll("'", "''");
  spawnSync(
    "powershell.exe",
    [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      `if (Test-Path -LiteralPath '${literal}') { Get-ChildItem -LiteralPath '${literal}' -Recurse -File -ErrorAction SilentlyContinue | Unblock-File }`,
    ],
    { stdio: "inherit" },
  );
}

function spawnDocs(docsPort, denoDir) {
  const args = ["run", "-A"];
  // GitHub Windows 拒绝在仓库里建 npm symlink（os error 5）。
  if (denoDir) args.push("--node-modules-dir=none");
  args.push("src/main.ts");
  return spawn("deno", args, {
    cwd: DOCS_ROOT,
    env: {
      ...process.env,
      PORT: String(docsPort),
      UI_VIEW_DOCS_BROWSER_E2E: "1",
      CI: "true",
      ...(denoDir ? { DENO_DIR: denoDir, RUST_BACKTRACE: "1" } : {}),
    },
    stdio: "inherit",
    detached: false,
    windowsHide: true,
  });
}

let docsProc = null;

function shutdownDocs() {
  try {
    if (docsProc?.pid) killProcessTreePortable(docsProc.pid, 9);
    else if (docsProc && !docsProc.killed) docsProc.kill("SIGKILL");
  } catch {
    /* ignore */
  }
}
process.on("exit", shutdownDocs);
process.on("SIGTERM", () => {
  shutdownDocs();
  process.exit(1);
});
process.on("SIGINT", () => {
  shutdownDocs();
  process.exit(1);
});

const childEnv = {
  ...process.env,
  CI: "true",
  UI_VIEW_DOCS_E2E_BASE_URL: baseUrl,
  UI_VIEW_DOCS_E2E_PORT: String(port),
  UI_VIEW_DOCS_DEV_START_MS: String(
    Number.isFinite(startMs) ? startMs : 180000,
  ),
};

let failed = 0;
try {
  if (!skipDocsBrowser) {
    // Windows CI：Deno 在 npm 装完后报 Access is denied (os error 5)，多半是
    // 超长缓存路径或刚下载的二进制仍带 Zone.Identifier。固定短 DENO_DIR，
    // 进程一退出就停等，解除阻止后再用同一缓存重试。
    const docsDeadline = Number.isFinite(startMs) ? startMs : 180000;
    const docsDenoDir = windowsCiDenoDir();
    const docsAttempts = docsDenoDir ? 4 : 1;
    let docsReady = false;
    let lastDocsErr;
    for (let attempt = 1; attempt <= docsAttempts; attempt++) {
      shutdownDocs();
      if (attempt > 1) unblockWindowsTree(docsDenoDir);
      docsProc = spawnDocs(port, docsDenoDir);
      try {
        await waitHttpOk(baseUrl + "/", docsDeadline, docsProc);
        docsReady = true;
        console.log(`✓ docs server ready`);
        break;
      } catch (e) {
        lastDocsErr = e;
        console.error(
          `docs server start attempt ${attempt}/${docsAttempts} failed:`,
          e,
        );
        shutdownDocs();
        if (attempt < docsAttempts) {
          await new Promise((r) => setTimeout(r, 3000));
        }
      }
    }
    if (!docsReady) {
      console.error(lastDocsErr);
      process.exitCode = 1;
      throw lastDocsErr;
    }
  }

  for (const file of testFiles) {
    const full = resolve(file);
    const rel = relative(process.cwd(), full);
    console.log(`▶ ${rel}`);
    const result = spawnSync(
      process.execPath,
      TEST_FORCE_EXIT
        ? ["--import", tsxImport, "--test-force-exit", full]
        : ["--import", tsxImport, full],
      {
        stdio: "inherit",
        env: childEnv,
      },
    );
    if (result.status !== 0) {
      failed++;
      console.error(`✗ FAILED: ${rel}\n`);
    } else {
      console.log(`✓ ${rel}\n`);
    }
  }
} finally {
  shutdownDocs();
}

console.log("=".repeat(60));
if (failed > 0) {
  console.error(`✗ ${failed}/${testFiles.length} test file(s) failed`);
  process.exit(1);
}
console.log(`✓ All ${testFiles.length} test files passed`);
