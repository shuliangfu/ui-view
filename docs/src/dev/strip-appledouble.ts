/**
 * 删除 macOS 解包到 Windows/Linux 后落地的 AppleDouble（`._*`）和 `.DS_Store`。
 * `._*.tsx` 会被文件路由 / `deno check` / `deno lint` 当成源码，触发 `\\0` 或非法 UTF-8。
 */
const SKIP_DIRS = new Set([
  ".git",
  "node_modules",
  "dist",
  ".deno",
  ".local-browser-logs",
  ".local-unit-logs",
  "coverage",
  "deno-cache",
  "geo",
]);

export async function stripAppleDoubleJunk(roots: string[]): Promise<string[]> {
  const removed: string[] = [];
  for (const root of roots) {
    await walk(root, removed);
  }
  return removed;
}

async function walk(dir: string, removed: string[]): Promise<void> {
  let entries: Deno.DirEntry[];
  try {
    entries = [];
    for await (const entry of Deno.readDir(dir)) {
      entries.push(entry);
    }
  } catch {
    return;
  }
  for (const entry of entries) {
    const path = `${dir.replace(/[\\/]+$/, "")}/${entry.name}`;
    if (entry.isDirectory) {
      if (SKIP_DIRS.has(entry.name)) continue;
      await walk(path, removed);
      continue;
    }
    if (
      entry.isFile &&
      (entry.name.startsWith("._") || entry.name === ".DS_Store")
    ) {
      try {
        await Deno.remove(path);
        removed.push(path);
      } catch {
        // 已消失或无权限时跳过，不影响启动
      }
    }
  }
}
