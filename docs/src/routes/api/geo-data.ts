/**
 * POST /api/geo-data
 * 按勾选的区域打包。接受 world、6 位行政区划代码，以及其他国家的 ISO3 与「国家:省:市」。
 * 勾选中国的市时，一并放进该市已有的区县、乡镇界文件。
 */
import type { ApiContext } from "@dreamer/dweb";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const geoDir = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../assets/geo",
);

function isSegment(part: string): boolean {
  return part.length > 0 &&
    part.length <= 80 &&
    !part.includes("/") &&
    !part.includes("\\") &&
    !part.includes("..") &&
    part !== "." &&
    !part.includes("\0");
}

function isRegionId(id: string): boolean {
  if (id === "world" || /^\d{6}$/.test(id)) return true;
  if (id.length > 180) return false;
  const parts = id.split(":");
  return parts.length <= 3 && parts.every(isSegment);
}

function fileName(id: string): string {
  if (id === "world") return "world.json";
  return `${id.split(":").join("/")}.json`;
}

/** 市（6 位且以 00 结尾，但不是省、不是中国）才附带下一级文件。 */
function includeChildren(id: string): boolean {
  return /^\d{6}$/.test(id) && id.endsWith("00") && !id.endsWith("0000");
}

function adcodeOf(
  properties: Record<string, unknown> | null | undefined,
): string {
  const ad = properties?.adcode;
  if (typeof ad === "number" && Number.isFinite(ad) && ad > 0) {
    return String(ad);
  }
  if (typeof ad === "string" && /^\d{6}$/.test(ad.trim())) return ad.trim();
  return "";
}

async function fileReady(name: string): Promise<boolean> {
  try {
    const stat = await Deno.stat(join(geoDir, name));
    return stat.isFile && stat.size > 2;
  } catch {
    return false;
  }
}

async function collect(
  ids: string[],
): Promise<{ files: string[]; missing: string[] }> {
  const files = new Set<string>();
  const missing: string[] = [];
  for (const id of ids) {
    const name = fileName(id);
    if (!await fileReady(name)) {
      missing.push(name);
      continue;
    }
    files.add(name);
    if (!includeChildren(id)) continue;
    try {
      const data = JSON.parse(await Deno.readTextFile(join(geoDir, name))) as {
        features?: Array<{ properties?: Record<string, unknown> | null }>;
      };
      for (const feature of data.features ?? []) {
        const ad = adcodeOf(feature.properties);
        if (!ad || ad === id || ad.endsWith("00")) continue;
        const child = fileName(ad);
        if (await fileReady(child)) files.add(child);
        else missing.push(child);
      }
    } catch {
      missing.push(`${id} 的下级`);
    }
  }
  return { files: [...files], missing };
}

async function zipNames(zipPath: string, names: string[]): Promise<void> {
  const cmd = new Deno.Command("zip", {
    args: ["-q", "-X", zipPath, "-@"],
    cwd: geoDir,
    stdin: "piped",
    stdout: "piped",
    stderr: "piped",
  });
  const child = cmd.spawn();
  const writer = child.stdin.getWriter();
  await writer.write(new TextEncoder().encode(`${names.join("\n")}\n`));
  await writer.close();
  const [status, stderr] = await Promise.all([
    child.status,
    child.stderr ? new Response(child.stderr).text() : Promise.resolve(""),
    child.stdout ? new Response(child.stdout).text() : Promise.resolve(""),
  ]);
  if (!status.success) {
    throw new Error(stderr.slice(0, 300) || "打包失败");
  }
}

function selectedIds(body: unknown): string[] {
  if (!body || typeof body !== "object") return [];
  const ids = (body as { ids?: unknown }).ids;
  if (!Array.isArray(ids)) return [];
  return [
    ...new Set(
      ids.filter((id): id is string =>
        typeof id === "string" && isRegionId(id)
      ),
    ),
  ];
}

export async function POST(ctx: ApiContext): Promise<Response> {
  const ids = selectedIds(ctx.body);
  if (ids.length === 0) {
    return new Response("请选择要下载的区域", { status: 400 });
  }
  if (ids.length > 800) {
    return new Response("一次最多选择 800 个区域", { status: 400 });
  }
  const { files, missing } = await collect(ids);
  if (files.length === 0) {
    return new Response("所选区域的文件还没有准备好", { status: 404 });
  }

  const temp = await Deno.makeTempDir({ prefix: "geo-pack-" });
  const removeTemp = () =>
    Deno.remove(temp, { recursive: true }).catch(() => {});
  try {
    const zipPath = join(temp, "ui-view-geo.zip");
    const manifest = join(temp, "manifest.json");
    await Deno.writeTextFile(
      manifest,
      JSON.stringify({ ids, files, missing }, null, 2),
    );
    await zipNames(zipPath, files);
    const added = await new Deno.Command("zip", {
      args: ["-q", "-j", zipPath, manifest],
      stdout: "piped",
      stderr: "piped",
    }).output();
    if (!added.success) {
      await removeTemp();
      return new Response("打包清单失败", { status: 500 });
    }
    const stat = await Deno.stat(zipPath);
    const file = await Deno.open(zipPath, { read: true });
    const reader = file.readable.getReader();
    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      void removeTemp();
    };
    const stream = new ReadableStream<Uint8Array>({
      async pull(controller) {
        try {
          const chunk = await reader.read();
          if (chunk.done) {
            controller.close();
            cleanup();
            return;
          }
          controller.enqueue(chunk.value);
        } catch (err) {
          cleanup();
          controller.error(err);
        }
      },
      cancel() {
        void reader.cancel().catch(() => {});
        cleanup();
      },
    });
    return new Response(stream, {
      status: 200,
      headers: {
        "Content-Type": "application/zip",
        "Content-Length": String(stat.size),
        "Content-Disposition": 'attachment; filename="ui-view-geo.zip"',
        "Cache-Control": "no-store",
        "X-Geo-Files": String(files.length),
        "X-Geo-Missing": String(missing.length),
      },
    });
  } catch (err) {
    await removeTemp();
    const message = err instanceof Error ? err.message : "打包失败";
    return new Response(message, { status: 500 });
  }
}
