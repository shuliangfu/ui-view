/**
 * @module @dreamer/ui-view/plugin (upload)
 * @packageDocumentation
 *
 * @description
 * **服务端**上传插件：包装 `@dreamer/upload` 的 MultipartUploadHandler + local-cloud，
 * 可选 `@dreamer/image`：按 `compression` 转码整图，按 `crops` 生成尺寸图。
 * 未配这两项时，仍可用旧的 `image.dual`（原图 AVIF + `stem.thumb.avif`）。
 *
 * - 应用（如 dweb-admin）**必须**显式传 `localDir`（禁隐式默认目录；缺则挂载失败）＋鉴权／可选 `virusScan`／`image.compression`／`image.crops`／`image.dual`／`afterComplete`。
 * - 默认路由前缀 **`/ui-view-upload`**（勿用易与业务冲突的 `/upload`；可用 `basePath` 覆盖）。
 * - **勿**在浏览器／client 做 AVIF 双档；ImageMagick 由部署保证。
 * - 杀毒：透传 {@link UiViewUploadPluginOptions.virusScan} 到 upload Handler（默认关）；
 *   `afterComplete` 留给 dual 以外的业务钩子，**勿**再外包强制 ClamAV。
 * - 文件下载：插件 `onRequest` 挂 `${basePath}/file?key=`（可关 `serveFiles:false`）。
- 非 standalone 插件会把 `basePath` 注入 HTML，前端 Upload／富文本插图可省略 `action`／`uploadAction`。
 *
 * @see {@link uiViewUploadPlugin}
 * @see {@link uiViewTailwindPlugin}
 */

import { createLogger } from "@dreamer/logger";
import type { Plugin } from "@dreamer/plugin";
import type { ServiceContainer } from "@dreamer/service";
import { createLocalCloudStorageAdapter } from "@dreamer/upload/adapters";
import type { CloudStorageAdapter } from "@dreamer/upload/adapters";
import { createMultipartUploadHandler } from "@dreamer/upload/server";
import {
  injectUiViewUploadBasePathHtml,
  setConfiguredUiViewUploadBasePath,
} from "./src/shared/form/upload-base-path.ts";
import {
  detectUiViewPluginSystemLocale,
  getUiViewPluginLocaleFromContainer,
  pluginText,
  type UiViewPluginLocale,
} from "./src/plugin-locale.ts";

const uiViewUploadLogger = createLogger({
  level: "debug",
  format: "text",
  tags: ["ui-view-upload"],
  output: { console: true },
});

/** 与 dweb UploadAppConfig／MultipartUploadHandler 对齐的松散鉴权上下文 */
export type UiViewUploadAuthContext = {
  userId?: string;
  claims?: Record<string, unknown>;
};

/** complete 成功后的钩子上下文（业务钩子；杀毒请用 virusScan） */
export interface UiViewUploadAfterCompleteContext {
  /** 合并后的对象键 */
  key: string;
  /** 预签名／公开 URL（若有） */
  url?: string;
  mimeType?: string;
  filename?: string;
  /** 全量字节（钩子可扫毒；大文件注意内存） */
  bytes: Uint8Array;
  storage: UiViewUploadStorage;
  request: Request;
  /** 原始 complete 成功响应 */
  response: Response;
  /** 已解析的 complete JSON */
  body: UiViewUploadCompleteBody;
}

/**
 * afterComplete 返回值：
 * - `Response` → 替换 complete 响应（拒传／改写）
 * - `{ url?, thumbUrl?, data?, key? }` → 合并进返回体（双档前可改）
 * - `void` → 不改
 */
export type UiViewUploadAfterCompleteResult =
  | void
  | Response
  | {
    url?: string;
    thumbUrl?: string;
    data?: Record<string, unknown>;
    key?: string;
  };

export type UiViewUploadAfterComplete = (
  ctx: UiViewUploadAfterCompleteContext,
) =>
  | UiViewUploadAfterCompleteResult
  | Promise<UiViewUploadAfterCompleteResult>;

/** complete 返回体（url／thumbUrl 在顶层或 data 内） */
export interface UiViewUploadCompleteBody {
  fileId?: string;
  url?: string;
  thumbUrl?: string;
  data?: Record<string, unknown>;
  [k: string]: unknown;
}

/** 插件用到的最小存储面 */
export interface UiViewUploadStorage {
  download: (key: string) => Promise<Uint8Array>;
  upload: (
    key: string,
    content: Uint8Array,
    options?: { contentType?: string },
  ) => Promise<void>;
  delete: (key: string) => Promise<void>;
  exists?: (key: string) => Promise<boolean>;
  getPresignedUrl: (
    key: string,
    options?: { expiresIn?: number; method?: string },
  ) => Promise<string>;
}

/** `@dreamer/image` 能编码的格式。`jpeg` 落盘扩展名是 `.jpg`。 */
export type UiViewUploadImageFormat =
  | "jpeg"
  | "png"
  | "webp"
  | "gif"
  | "bmp"
  | "tiff"
  | "avif";

/** 尺寸图怎么放进目标框。服务端只实作这三种。 */
export type UiViewUploadImageFit = "cover" | "contain" | "fill";

/** 一种整图编码。数组顺序里的第一项是主格式，`url` 指向它。 */
export interface UiViewUploadCompression {
  format: UiViewUploadImageFormat;
  /** 1–100。省略或非法时 80。 */
  quality?: number;
}

/**
 * 一张尺寸图。宽高会拼进文件名：`{stem}_{width}_{height}.{format}`。
 * 没有 x/y；这是缩放到目标框，不是从源图抠一块。
 */
export interface UiViewUploadCrop {
  width: number;
  height: number;
  /** 省略时 `cover`（铺满并居中裁到正好该宽高）。 */
  fit?: UiViewUploadImageFit;
}

/** 图片派生：`compression` + `crops`，或旧的 `dual`。 */
export interface UiViewUploadImageOptions {
  /**
   * 整图转码。每一项一种格式和质量。
   * 对象键去掉扩展名得到 stem（上传时的 hash 文件名），写成 `{stem}.{ext}`。
   */
  compression?: UiViewUploadCompression[];
  /**
   * 尺寸图。每个宽高再按全部 `compression` 各存一份。
   * 文件名为 `{stem}_{width}_{height}.{ext}`。相同宽高只保留第一项。
   */
  crops?: UiViewUploadCrop[];
  /**
   * 旧双档。仅在没有 `compression` 时生效。
   * - orig = `{stem}.avif`
   * - thumb = `{stem}.thumb.avif`
   */
  dual?: boolean;
  /** `dual` 的 cover 缩略边长（px），默认 320 */
  thumbSize?: number;
  /** `dual` 的 AVIF 质量 1–100，默认 75 */
  quality?: number;
}

/** 与 `@dreamer/upload` VirusScanOptions 对齐（松散，避免强依赖 scanner 类型） */
export interface UiViewUploadVirusScanOptions {
  /** 是否启用；默认 false（须显式 true） */
  enable?: boolean;
  /** 引擎不可用／扫描异常时是否拒传；默认 true */
  required?: boolean;
  /** clamd host，默认 127.0.0.1 */
  host?: string;
  /** clamd port，默认 3310 */
  port?: number;
  /** 扫描超时（毫秒） */
  timeout?: number;
  /** 注入扫描器（单测／自定义） */
  scanner?: unknown;
}

export interface UiViewUploadPluginOptions {
  /**
   * 本地保存根目录（**必填**；禁隐式默认）。
   * 缺／空字符串 → `uiViewUploadPlugin` 抛错，挂载失败。
   */
  localDir: string;
  /** 路由前缀，默认 `/ui-view-upload`（可用选项覆盖；勿默认 `/upload`） */
  basePath?: string;
  /** 公开下载前缀，默认 `${basePath}/file` */
  publicFileBasePath?: string;
  /** 自定义 storage；默认 local-cloud(localDir) */
  storage?: UiViewUploadStorage | CloudStorageAdapter;
  /** 图片压缩、尺寸图，或旧双档。只在服务端做。 */
  image?: UiViewUploadImageOptions;
  /**
   * 透传 `@dreamer/upload` MultipartUploadHandler `virusScan`（默认关）。
   * `false`／省略＝不扫；`{ enable: true }`＝complete 内建杀毒（可配 host／port／required／scanner）。
   */
  virusScan?: false | UiViewUploadVirusScanOptions;
  /**
   * complete 成功后钩子（dual 前；杀毒请用 virusScan，勿在此强制 ClamAV）。
   * 返回 Response 则替换响应；勿把扫描硬塞进 image 包。
   */
  afterComplete?: UiViewUploadAfterComplete;
  /**
   * 是否由插件 `onRequest` 提供 `${basePath}/file?key=` 下载。默认 true。
   */
  serveFiles?: boolean;
  /**
   * 文件下载授权（在 authenticate 之后）。返回 false → 403；Response 则原样回复。
   * 默认：要求 key 落在 pathPrefix（若有）下。
   */
  authorizeFile?: (
    ctx: UiViewUploadAuthContext | undefined,
    key: string,
    request: Request,
  ) => boolean | Response | Promise<boolean | Response>;
  requireAuth?: boolean;
  authenticate?: (
    request: Request,
  ) =>
    | UiViewUploadAuthContext
    | null
    | undefined
    | Response
    | Promise<UiViewUploadAuthContext | null | undefined | Response>;
  authorizeUpload?: (
    ctx: unknown,
    init: unknown,
    request: Request,
  ) => boolean | Response | Promise<boolean | Response>;
  maxFileSize?: number;
  maxPartSize?: number;
  allowedMimeTypes?: string[];
  pathPrefix?: string;
  verifyContentAfterComplete?: boolean;
  sessionTtlMs?: number;
  onEvent?: (event: unknown) => void;
  /**
   * Plugin registry name. Default `"ui-view-upload"`.
   * Must be unique when more than one upload plugin is registered on the same app.
   */
  name?: string;
  /**
   * When true, this plugin creates and serves its own MultipartUploadHandler at
   * `basePath` (upload + file) and does not wrap `AppConfig.upload`'s handler.
   * Use this for additional mounts with their own size / MIME limits.
   * Default false.
   */
  standalone?: boolean;
}

export interface UiViewUploadPlugin extends Plugin {
  /** 供 AppConfig.upload 挂载（同形 options） */
  uploadConfig: Record<string, unknown>;
  /** 与 uploadConfig.storage 同一实例，供 file 路由复用 */
  storage: UiViewUploadStorage;
}

/** 与 client {@link DEFAULT_UI_VIEW_UPLOAD_BASE_PATH} 对齐的默认路由前缀 */
export const DEFAULT_UI_VIEW_UPLOAD_BASE_PATH = "/ui-view-upload";

const DEFAULT_THUMB_SIZE = 320;
const DEFAULT_AVIF_QUALITY = 75;
const DEFAULT_COMPRESSION_QUALITY = 80;
const MAX_IMAGE_EDGE = 8192;
const MAX_COMPRESSION_FORMATS = 6;
const MAX_IMAGE_CROPS = 12;

const IMAGE_FORMATS = new Set<UiViewUploadImageFormat>([
  "jpeg",
  "png",
  "webp",
  "gif",
  "bmp",
  "tiff",
  "avif",
]);

const IMAGE_FITS = new Set<UiViewUploadImageFit>(["cover", "contain", "fill"]);

/** 规范化后的派生计划。没有可用的 compression 时不生成。 */
export interface UiViewUploadNormalizedImagePlan {
  compression: Array<{ format: UiViewUploadImageFormat; quality: number }>;
  crops: Array<{
    width: number;
    height: number;
    fit: UiViewUploadImageFit;
  }>;
}

/** 编码原图或尺寸图时用到的 `@dreamer/image` 面。 */
export interface UiViewUploadImageEncoder {
  resize(
    image: Uint8Array,
    options: {
      width?: number;
      height?: number;
      fit?: UiViewUploadImageFit;
    },
  ): Promise<Uint8Array>;
  compress(
    image: Uint8Array,
    options: { format: UiViewUploadImageFormat; quality?: number },
  ): Promise<Uint8Array>;
}

export interface UiViewUploadImageVariantRef {
  key: string;
  url: string;
}

/** complete 的 `data.images`。格式键的顺序与 `compression` 一致。 */
export interface UiViewUploadStoredImages {
  original: Record<string, UiViewUploadImageVariantRef>;
  crops: Array<
    {
      width: number;
      height: number;
      fit: UiViewUploadImageFit;
    } & Record<string, UiViewUploadImageVariantRef | number | string>
  >;
}

function sniffMimeFromKey(key: string): string {
  const ext = key.split(".").pop()?.toLowerCase() ?? "";
  if (ext === "png") return "image/png";
  if (ext === "jpg" || ext === "jpeg") return "image/jpeg";
  if (ext === "webp") return "image/webp";
  if (ext === "gif") return "image/gif";
  if (ext === "avif") return "image/avif";
  if (ext === "pdf") return "application/pdf";
  if (ext === "webm") return "video/webm";
  if (ext === "mp4" || ext === "m4v") return "video/mp4";
  if (ext === "m4a") return "audio/mp4";
  if (ext === "mp3") return "audio/mpeg";
  if (ext === "ogg") return "audio/ogg";
  if (ext === "txt") return "text/plain";
  if (ext === "zip") return "application/zip";
  return "application/octet-stream";
}

function sniffImageMime(bytes: Uint8Array): string | undefined {
  if (bytes.length < 12) return undefined;
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return "image/png";
  }
  if (
    bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 &&
    bytes[3] === 0x38
  ) {
    return "image/gif";
  }
  // RIFF....WEBP
  if (
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }
  // ISO BMFF ftyp brands often used by AVIF (ftyp at offset 4)
  if (
    bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 &&
    bytes[7] === 0x70
  ) {
    const brand = new TextDecoder().decode(bytes.subarray(8, 12));
    if (brand.startsWith("avif") || brand.startsWith("avis")) {
      return "image/avif";
    }
  }
  return undefined;
}

function isImageMime(mime?: string): boolean {
  if (!mime) return false;
  const m = mime.toLowerCase().split(";")[0]!.trim();
  return m.startsWith("image/") && m !== "image/svg+xml";
}

/**
 * Reject object keys that can escape the storage root (absolute, `..`,
 * backslash, drive letter, control characters, empty segments).
 */
export function isSafeUiViewUploadObjectKey(key: string): boolean {
  const k = key.trim();
  if (!k) return false;
  if ([...k].some((ch) => ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127)) {
    return false;
  }
  if (k.includes("\\") || k.startsWith("/") || k.startsWith("~")) {
    return false;
  }
  if (/^[A-Za-z]:/.test(k)) return false;
  const norm = k.normalize("NFKC");
  for (const part of norm.split("/")) {
    if (part === "" || part === "." || part === "..") return false;
  }
  if (norm.includes("..")) return false;
  return true;
}

function clampInt(
  n: number,
  min: number,
  max: number,
  fallback: number,
): number {
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function guessImageMimeFromExt(ext: string): string | undefined {
  if (ext === "png") return "image/png";
  if (ext === "jpg" || ext === "jpeg") return "image/jpeg";
  if (ext === "webp") return "image/webp";
  if (ext === "gif") return "image/gif";
  if (ext === "avif") return "image/avif";
  if (ext === "bmp") return "image/bmp";
  return undefined;
}

function contentDispositionForKey(key: string, mime: string): string {
  const raw = key.split("/").pop() || "file";
  const filename =
    [...raw].map((ch) =>
      ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127 || ch === '"' ||
        ch === "\\"
        ? "_"
        : ch
    ).join("").slice(0, 200) ||
    "file";
  const kind = mime.split(";")[0]!.trim().toLowerCase();
  const inline = kind.startsWith("image/") && kind !== "image/svg+xml";
  return `${inline ? "inline" : "attachment"}; filename="${filename}"`;
}

function extForImageFormat(format: UiViewUploadImageFormat): string {
  return format === "jpeg" ? "jpg" : format;
}

function mimeForImageFormat(format: UiViewUploadImageFormat): string {
  if (format === "jpeg") return "image/jpeg";
  return `image/${format}`;
}

/**
 * 从对象键取出目录和主名。主名是上传时的 hash 文件名，不含扩展名。
 * `files/c0ffee.png` → `{ dir: "files/", stem: "c0ffee" }`。
 */
export function uploadImageKeyParts(originalKey: string): {
  dir: string;
  stem: string;
} {
  const slash = originalKey.lastIndexOf("/");
  const base = slash >= 0 ? originalKey.slice(slash + 1) : originalKey;
  const dir = slash >= 0 ? originalKey.slice(0, slash + 1) : "";
  const dot = base.lastIndexOf(".");
  const stem = dot > 0 ? base.slice(0, dot) : base;
  return { dir, stem };
}

/**
 * 按生成规则拼对象键。
 * 整图 `{dir}{stem}.{ext}`，裁切 `{dir}{stem}_{width}_{height}.{ext}`。
 */
export function uploadImageObjectKey(
  originalKey: string,
  format: UiViewUploadImageFormat,
  crop?: { width: number; height: number },
): string {
  const { dir, stem } = uploadImageKeyParts(originalKey);
  const ext = extForImageFormat(format);
  const name = crop
    ? `${stem}_${crop.width}_${crop.height}.${ext}`
    : `${stem}.${ext}`;
  return `${dir}${name}`;
}

/**
 * 丢掉非法格式、非法宽高和重复项。`compression` 一项都没有时返回 undefined，
 * 调用方继续走 `dual` 或原文件。
 */
export function normalizeUploadImagePlan(
  image?: UiViewUploadImageOptions,
): UiViewUploadNormalizedImagePlan | undefined {
  const seenFormat = new Set<string>();
  const compression: UiViewUploadNormalizedImagePlan["compression"] = [];
  const rawCompression = Array.isArray(image?.compression)
    ? image.compression
    : [];
  for (const item of rawCompression) {
    if (compression.length >= MAX_COMPRESSION_FORMATS) break;
    const format = item?.format;
    if (!IMAGE_FORMATS.has(format) || seenFormat.has(format)) continue;
    seenFormat.add(format);
    compression.push({
      format,
      quality: clampInt(
        item.quality ?? DEFAULT_COMPRESSION_QUALITY,
        1,
        100,
        DEFAULT_COMPRESSION_QUALITY,
      ),
    });
  }
  if (compression.length === 0) return undefined;

  const seenSize = new Set<string>();
  const crops: UiViewUploadNormalizedImagePlan["crops"] = [];
  const rawCrops = Array.isArray(image?.crops) ? image.crops : [];
  for (const item of rawCrops) {
    if (crops.length >= MAX_IMAGE_CROPS) break;
    const width = item?.width;
    const height = item?.height;
    if (!Number.isInteger(width) || !Number.isInteger(height)) continue;
    if (
      width < 1 || height < 1 || width > MAX_IMAGE_EDGE ||
      height > MAX_IMAGE_EDGE
    ) continue;
    const fit = item.fit ?? "cover";
    if (!IMAGE_FITS.has(fit)) continue;
    const sizeKey = `${width}x${height}`;
    if (seenSize.has(sizeKey)) continue;
    seenSize.add(sizeKey);
    crops.push({ width, height, fit });
  }
  return { compression, crops };
}

/**
 * 用 `@dreamer/image` 写出整图和尺寸图，并返回要合并进 complete 的地址。
 * 每个裁切尺寸只 resize 一次，再按 `compression` 逐个编码。
 */
export async function applyUploadImageVariants(args: {
  key: string;
  bytes: Uint8Array;
  storage: UiViewUploadStorage;
  plan: UiViewUploadNormalizedImagePlan;
  processor: UiViewUploadImageEncoder;
}): Promise<{
  fileId: string;
  url: string;
  thumbUrl?: string;
  thumbKey?: string;
  mimeType: string;
  images: UiViewUploadStoredImages;
}> {
  const { key, bytes, storage, plan, processor } = args;
  const resized = new Map<string, Uint8Array>();
  const encoded: Array<{
    objectKey: string;
    format: UiViewUploadImageFormat;
    crop?: { width: number; height: number; fit: UiViewUploadImageFit };
    body: Uint8Array;
  }> = [];

  const encode = async (
    source: Uint8Array,
    format: UiViewUploadImageFormat,
    quality: number,
    crop?: { width: number; height: number; fit: UiViewUploadImageFit },
  ) => {
    const objectKey = uploadImageObjectKey(key, format, crop);
    if (!isSafeUiViewUploadObjectKey(objectKey)) {
      throw new Error(`unsafe image object key: ${objectKey}`);
    }
    const body = await processor.compress(source, { format, quality });
    encoded.push({ objectKey, format, crop, body });
  };

  for (const item of plan.compression) {
    await encode(bytes, item.format, item.quality);
  }
  for (const crop of plan.crops) {
    const cacheKey = `${crop.width}x${crop.height}/${crop.fit}`;
    let bitmap = resized.get(cacheKey);
    if (!bitmap) {
      bitmap = await processor.resize(bytes, {
        width: crop.width,
        height: crop.height,
        fit: crop.fit,
      });
      resized.set(cacheKey, bitmap);
    }
    for (const item of plan.compression) {
      await encode(bitmap, item.format, item.quality, crop);
    }
  }

  for (const file of encoded) {
    await storage.upload(file.objectKey, file.body, {
      contentType: mimeForImageFormat(file.format),
    });
  }

  const written = new Set(encoded.map((file) => file.objectKey));
  if (!written.has(key)) {
    try {
      await storage.delete(key);
    } catch {
      /* 派生文件已写好；删不掉原件不让整次上传失败 */
    }
  }

  const sign = (objectKey: string) =>
    storage.getPresignedUrl(objectKey, { expiresIn: 3600, method: "GET" });

  const original: Record<string, UiViewUploadImageVariantRef> = {};
  for (const item of plan.compression) {
    const objectKey = uploadImageObjectKey(key, item.format);
    original[item.format] = { key: objectKey, url: await sign(objectKey) };
  }

  const crops: UiViewUploadStoredImages["crops"] = [];
  for (const crop of plan.crops) {
    const row: UiViewUploadStoredImages["crops"][number] = {
      width: crop.width,
      height: crop.height,
      fit: crop.fit,
    };
    for (const item of plan.compression) {
      const objectKey = uploadImageObjectKey(key, item.format, crop);
      row[item.format] = { key: objectKey, url: await sign(objectKey) };
    }
    crops.push(row);
  }

  const primary = plan.compression[0]!.format;
  const primaryRef = original[primary]!;
  let thumbUrl: string | undefined;
  let thumbKey: string | undefined;
  if (crops.length > 0) {
    let thumb = crops[0]!;
    let thumbArea = thumb.width * thumb.height;
    for (const crop of crops) {
      const area = crop.width * crop.height;
      if (area < thumbArea) {
        thumb = crop;
        thumbArea = area;
      }
    }
    const thumbRef = thumb[primary];
    if (thumbRef && typeof thumbRef === "object") {
      thumbUrl = thumbRef.url;
      thumbKey = thumbRef.key;
    }
  }

  return {
    fileId: primaryRef.key,
    url: primaryRef.url,
    thumbUrl,
    thumbKey,
    mimeType: mimeForImageFormat(primary),
    images: { original, crops },
  };
}

/** 将对象键扩展名改为 .avif；thumb 则插 `.thumb` */
export function dualObjectKeys(originalKey: string): {
  origKey: string;
  thumbKey: string;
} {
  const slash = originalKey.lastIndexOf("/");
  const base = slash >= 0 ? originalKey.slice(slash + 1) : originalKey;
  const dir = slash >= 0 ? originalKey.slice(0, slash + 1) : "";
  const dot = base.lastIndexOf(".");
  const stem = dot > 0 ? base.slice(0, dot) : base;
  return {
    origKey: `${dir}${stem}.avif`,
    thumbKey: `${dir}${stem}.thumb.avif`,
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

/**
 * 包装 MultipartUploadHandler.handle：complete 成功后跑 afterComplete → 可选双档，
 * 返回体带 `{ url, thumbUrl }`（thumbUrl 亦进 `data`）。
 */
export function wrapUploadCompletePipeline(
  handler: {
    handle: (
      request: Request,
      basePath?: string,
    ) => Promise<Response | null> | Response | null;
  },
  opts: {
    storage: UiViewUploadStorage;
    basePath: string;
    image?: UiViewUploadImageOptions;
    afterComplete?: UiViewUploadAfterComplete;
    /** 读取当前插件语言（容器 config.language）；未传时按系统语言 */
    getLocale?: () => UiViewPluginLocale;
  },
): void {
  const orig = handler.handle.bind(handler);
  const basePath = opts.basePath.replace(/\/$/, "") ||
    DEFAULT_UI_VIEW_UPLOAD_BASE_PATH;
  const imagePlan = normalizeUploadImagePlan(opts.image);
  const dual = opts.image?.dual === true && !imagePlan;
  const thumbSize = clampInt(
    opts.image?.thumbSize ?? DEFAULT_THUMB_SIZE,
    16,
    4096,
    DEFAULT_THUMB_SIZE,
  );
  const quality = clampInt(
    opts.image?.quality ?? DEFAULT_AVIF_QUALITY,
    1,
    100,
    DEFAULT_AVIF_QUALITY,
  );

  handler.handle = async (request: Request, bp = basePath) => {
    const url = new URL(request.url);
    const pathBase = (bp || basePath).replace(/\/$/, "") ||
      DEFAULT_UI_VIEW_UPLOAD_BASE_PATH;
    const isComplete = request.method === "POST" &&
      url.pathname === `${pathBase}/complete`;
    const result = await orig(request, bp);
    if (!isComplete || !result || !result.ok) return result;

    let body: UiViewUploadCompleteBody;
    try {
      body = JSON.parse(
        await result.clone().text(),
      ) as UiViewUploadCompleteBody;
    } catch {
      return result;
    }
    const key = String(body.fileId ?? "").trim();
    if (!key || !isSafeUiViewUploadObjectKey(key)) return result;

    const mimeFromData = typeof body.data?.mimeType === "string"
      ? body.data.mimeType
      : undefined;
    const ext = key.split(".").pop()?.toLowerCase() ?? "";
    let mimeGuess = mimeFromData || guessImageMimeFromExt(ext);
    if (!mimeGuess && ext && key.includes(".")) {
      const fromKey = sniffMimeFromKey(key);
      if (fromKey !== "application/octet-stream") mimeGuess = fromKey;
    }
    const needBytes = Boolean(opts.afterComplete) ||
      ((dual || Boolean(imagePlan)) &&
        (!mimeGuess || isImageMime(mimeGuess)));
    if (!needBytes) {
      if (body.thumbUrl || body.url) {
        body.data = {
          ...(body.data ?? {}),
          ...(body.url ? { url: body.url } : {}),
          ...(body.thumbUrl ? { thumbUrl: body.thumbUrl } : {}),
        };
        return jsonResponse(body, result.status);
      }
      return result;
    }

    let bytes: Uint8Array;
    try {
      bytes = await opts.storage.download(key);
    } catch {
      return result;
    }
    // Prefer magic bytes over client-supplied mime / extension.
    mimeGuess = sniffImageMime(bytes) || guessImageMimeFromExt(ext) ||
      mimeFromData;

    if (opts.afterComplete) {
      const hookResult = await opts.afterComplete({
        key,
        url: body.url,
        mimeType: mimeGuess,
        bytes,
        storage: opts.storage,
        request,
        response: result,
        body,
      });
      if (hookResult instanceof Response) return hookResult;
      if (hookResult && typeof hookResult === "object") {
        if (hookResult.url) body.url = hookResult.url;
        if (hookResult.thumbUrl) body.thumbUrl = hookResult.thumbUrl;
        if (hookResult.key) body.fileId = hookResult.key;
        if (hookResult.data) {
          body.data = { ...(body.data ?? {}), ...hookResult.data };
        }
      }
    }

    if (imagePlan && isImageMime(mimeGuess)) {
      try {
        const { createImageProcessor } = await import("@dreamer/image");
        const processor = await createImageProcessor();
        const applied = await applyUploadImageVariants({
          key,
          bytes,
          storage: opts.storage,
          plan: imagePlan,
          processor,
        });
        body.fileId = applied.fileId;
        body.url = applied.url;
        if (applied.thumbUrl) body.thumbUrl = applied.thumbUrl;
        body.data = {
          ...(body.data ?? {}),
          url: applied.url,
          ...(applied.thumbUrl ? { thumbUrl: applied.thumbUrl } : {}),
          ...(applied.thumbKey ? { thumbKey: applied.thumbKey } : {}),
          mimeType: applied.mimeType,
          images: applied.images,
        };
        return jsonResponse(body, result.status);
      } catch (e) {
        uiViewUploadLogger.error(
          pluginText(
            opts.getLocale?.() ?? detectUiViewPluginSystemLocale(),
            "[ui-view-upload] 图片压缩或裁切失败",
            "[ui-view-upload] 圖片壓縮或裁切失敗",
            "[ui-view-upload] image compression or crop failed",
          ),
          e,
        );
      }
    }

    if (dual && isImageMime(mimeGuess)) {
      try {
        const { createImageProcessor } = await import("@dreamer/image");
        const processor = await createImageProcessor();
        const { origKey, thumbKey } = dualObjectKeys(key);

        const origAvif = await processor.convert(bytes, {
          format: "avif",
          quality,
        });
        const resized = await processor.resize(bytes, {
          width: thumbSize,
          height: thumbSize,
          fit: "cover",
        });
        const thumbAvif = await processor.convert(resized, {
          format: "avif",
          quality,
        });

        await opts.storage.upload(origKey, origAvif, {
          contentType: "image/avif",
        });
        await opts.storage.upload(thumbKey, thumbAvif, {
          contentType: "image/avif",
        });

        if (origKey !== key) {
          try {
            await opts.storage.delete(key);
          } catch {
            /* ignore */
          }
        }

        const origUrl = await opts.storage.getPresignedUrl(origKey, {
          expiresIn: 3600,
          method: "GET",
        });
        const thumbUrl = await opts.storage.getPresignedUrl(thumbKey, {
          expiresIn: 3600,
          method: "GET",
        });

        body.fileId = origKey;
        body.url = origUrl;
        body.thumbUrl = thumbUrl;
        body.data = {
          ...(body.data ?? {}),
          url: origUrl,
          thumbUrl,
          mimeType: "image/avif",
          thumbKey,
        };
        return jsonResponse(body, result.status);
      } catch (e) {
        uiViewUploadLogger.error(
          pluginText(
            opts.getLocale?.() ?? detectUiViewPluginSystemLocale(),
            "[ui-view-upload] 双档图片处理失败",
            "[ui-view-upload] 雙檔圖片處理失敗",
            "[ui-view-upload] dual image failed",
          ),
          e,
        );
        // Fall through with original complete body (no dual)
      }
    }

    // Ensure thumbUrl surfaces in data when set by hook without dual
    if (body.thumbUrl || body.url) {
      body.data = {
        ...(body.data ?? {}),
        ...(body.url ? { url: body.url } : {}),
        ...(body.thumbUrl ? { thumbUrl: body.thumbUrl } : {}),
      };
      return jsonResponse(body, result.status);
    }
    return result;
  };
}

/**
 * 创建 ui-view 上传插件。
 *
 * - {@link UiViewUploadPlugin.uploadConfig} → 放进 `AppConfig.upload`
 * - `onStart` 包装 `uploadHandler`：afterComplete，然后 `compression`／`crops`；没配这两项才走 `image.dual`（杀毒已在 Handler virusScan）
 * - `onRequest` 可选提供 `${basePath}/file?key=` 下载
 *
 * @example
 * ```ts
 * const upload = uiViewUploadPlugin({
 *   localDir: "./runtime/uploads",
 *   image: {
 *     compression: [
 *       { format: "avif", quality: 80 },
 *       { format: "webp", quality: 75 },
 *     ],
 *     crops: [
 *       { width: 100, height: 100, fit: "cover" },
 *       { width: 500, height: 500, fit: "cover" },
 *     ],
 *   },
 *   virusScan: { enable: true },
 *   authenticate: ...,
 * });
 * // config.upload = upload.uploadConfig
 * // app.registerPlugin(upload)
 * ```
 */
export function uiViewUploadPlugin(
  options: UiViewUploadPluginOptions,
): UiViewUploadPlugin {
  const localDir = String(options.localDir ?? "").trim();
  /**
   * 插件语言：构造时尚无容器，先按系统语言；onStart / onRequest 时改为容器 config.language。
   * localDir 缺失在创建时立刻抛错（尚无容器，按系统语言选文案）。
   */
  let uploadLocale: UiViewPluginLocale = detectUiViewPluginSystemLocale();
  const getUploadLocale = (): UiViewPluginLocale => uploadLocale;
  if (!localDir) {
    throw new Error(
      pluginText(
        uploadLocale,
        "[ui-view-upload] 必须提供 localDir（不会隐式使用默认上传目录）",
        "[ui-view-upload] 必須提供 localDir（不會隱式使用預設上傳目錄）",
        "[ui-view-upload] localDir is required (no implicit default upload directory)",
      ),
    );
  }
  const basePath =
    (options.basePath ?? DEFAULT_UI_VIEW_UPLOAD_BASE_PATH).replace(/\/$/, "") ||
    DEFAULT_UI_VIEW_UPLOAD_BASE_PATH;
  const publicFileBasePath = options.publicFileBasePath ?? `${basePath}/file`;

  const storage = (options.storage ??
    createLocalCloudStorageAdapter({
      baseDir: localDir,
      publicFileBasePath,
    })) as UiViewUploadStorage;

  const uploadConfig: Record<string, unknown> = {
    basePath,
    localDir,
    publicFileBasePath,
    storage,
    requireAuth: options.requireAuth ?? true,
    authenticate: options.authenticate,
    authorizeUpload: options.authorizeUpload,
    maxFileSize: options.maxFileSize,
    maxPartSize: options.maxPartSize,
    allowedMimeTypes: options.allowedMimeTypes,
    pathPrefix: options.pathPrefix,
    verifyContentAfterComplete: options.verifyContentAfterComplete,
    sessionTtlMs: options.sessionTtlMs,
    onEvent: options.onEvent,
    virusScan: options.virusScan,
  };

  /** Strip undefined so dweb createMultipartUploadHandler gets clean opts */
  for (const k of Object.keys(uploadConfig)) {
    if (uploadConfig[k] === undefined) delete uploadConfig[k];
  }

  const serveFiles = options.serveFiles !== false;
  const pathPrefix = (options.pathPrefix ?? "").replace(/^\/+|\/+$/g, "");
  const pluginName = String(options.name ?? "ui-view-upload").trim() ||
    "ui-view-upload";
  const standalone = options.standalone === true;

  type UploadHandler = {
    handle: (
      request: Request,
      basePath?: string,
    ) => Promise<Response | null> | Response | null;
  };
  let standaloneHandler: UploadHandler | undefined;
  if (standalone) {
    standaloneHandler = createMultipartUploadHandler(
      {
        storage,
        requireAuth: options.requireAuth ?? true,
        authenticate: options.authenticate,
        authorizeUpload: options.authorizeUpload,
        maxFileSize: options.maxFileSize,
        maxPartSize: options.maxPartSize,
        allowedMimeTypes: options.allowedMimeTypes,
        pathPrefix: options.pathPrefix,
        onEvent: options.onEvent,
        verifyContentAfterComplete: options.verifyContentAfterComplete,
        sessionTtlMs: options.sessionTtlMs,
        virusScan: options.virusScan === false ? undefined : options.virusScan,
      } as Parameters<typeof createMultipartUploadHandler>[0],
    );
    wrapUploadCompletePipeline(standaloneHandler, {
      storage,
      basePath,
      image: options.image,
      afterComplete: options.afterComplete,
      getLocale: getUploadLocale,
    });
  }

  const pathOnMount = (path: string): boolean =>
    path === basePath || path.startsWith(`${basePath}/`);

  return {
    name: pluginName,
    version: "0.1.0",
    uploadConfig,
    storage,

    onStart(container: ServiceContainer): Promise<void> {
      uploadLocale = getUiViewPluginLocaleFromContainer(container);
      // Additional mounts serve their own handler; do not wrap AppConfig.upload.
      if (standalone) return Promise.resolve();
      setConfiguredUiViewUploadBasePath(basePath);
      if (!container.has("uploadHandler")) {
        uiViewUploadLogger.warn(
          pluginText(
            uploadLocale,
            "[ui-view-upload] 缺少 uploadHandler；跳过 complete 处理流程（请设置 AppConfig.upload = plugin.uploadConfig）",
            "[ui-view-upload] 缺少 uploadHandler；跳過 complete 處理流程（請設定 AppConfig.upload = plugin.uploadConfig）",
            "[ui-view-upload] uploadHandler missing; skip complete pipeline (set AppConfig.upload = plugin.uploadConfig)",
          ),
        );
        return Promise.resolve();
      }
      const handler = container.get("uploadHandler") as UploadHandler;
      wrapUploadCompletePipeline(handler, {
        storage,
        basePath,
        image: options.image,
        afterComplete: options.afterComplete,
        getLocale: getUploadLocale,
      });
      return Promise.resolve();
    },

    /**
     * GET `${basePath}/file?key=` — 鉴权后从 storage 读字节。
     * 顺序无关：complete（含 virusScan）→ dual 由 Handler／onStart 管；本钩子只做下载。
     */
    async onRequest(ctx, container) {
      const filePath = `${basePath}/file`;
      const isFileReq = (ctx.method === "GET" || ctx.method === "HEAD") &&
        ctx.path === filePath;
      if (serveFiles && isFileReq) {
        if (container) {
          uploadLocale = getUiViewPluginLocaleFromContainer(container);
        }
        const key = (ctx.url.searchParams.get("key") ?? "").trim();
        if (!isSafeUiViewUploadObjectKey(key)) {
          return new Response(
            pluginText(uploadLocale, "无效的 key", "無效的 key", "Bad key"),
            { status: 400 },
          );
        }
        // pathPrefix 只约束新写入的键；有 authorizeFile 时由它决定可读范围（含历史子目录）。
        if (
          !options.authorizeFile &&
          pathPrefix &&
          !key.startsWith(`${pathPrefix}/`)
        ) {
          return new Response(
            pluginText(uploadLocale, "无效的 key", "無效的 key", "Bad key"),
            { status: 400 },
          );
        }

        let auth: UiViewUploadAuthContext | undefined;
        if (options.authenticate) {
          const a = await options.authenticate(ctx.request);
          if (a instanceof Response) return a;
          if (a == null) {
            return new Response(
              JSON.stringify({
                error: pluginText(
                  uploadLocale,
                  "未授权",
                  "未授權",
                  "Unauthorized",
                ),
                code: "UNAUTHORIZED",
              }),
              { status: 401, headers: { "content-type": "application/json" } },
            );
          }
          auth = a;
        } else if (options.requireAuth !== false) {
          return new Response(
            JSON.stringify({
              error: pluginText(
                uploadLocale,
                "未授权",
                "未授權",
                "Unauthorized",
              ),
              code: "UNAUTHORIZED",
            }),
            { status: 401, headers: { "content-type": "application/json" } },
          );
        }

        if (options.authorizeFile) {
          const allowed = await options.authorizeFile(auth, key, ctx.request);
          if (allowed instanceof Response) return allowed;
          if (allowed === false) {
            return new Response(
              pluginText(uploadLocale, "禁止访问", "禁止存取", "Forbidden"),
              { status: 403 },
            );
          }
        }

        try {
          if (storage.exists) {
            const ok = await storage.exists(key);
            if (!ok) {
              return new Response(
                pluginText(uploadLocale, "未找到", "找不到", "Not found"),
                { status: 404 },
              );
            }
          }
          const mime = sniffMimeFromKey(key);
          const headers = {
            "content-type": mime,
            "cache-control": "private, max-age=3600",
            "x-content-type-options": "nosniff",
            "content-disposition": contentDispositionForKey(key, mime),
          };
          if (ctx.method === "HEAD") {
            if (!storage.exists) {
              try {
                await storage.download(key);
              } catch {
                return new Response(
                  pluginText(uploadLocale, "未找到", "找不到", "Not found"),
                  { status: 404 },
                );
              }
            }
            return new Response(null, { status: 200, headers });
          }
          const bytes = await storage.download(key);
          return new Response(new Uint8Array(bytes), { status: 200, headers });
        } catch (e) {
          uiViewUploadLogger.error(
            pluginText(
              uploadLocale,
              "[ui-view-upload] 文件下载失败",
              "[ui-view-upload] 檔案下載失敗",
              "[ui-view-upload] file serve",
            ),
            e,
          );
          return new Response(
            pluginText(uploadLocale, "服务器错误", "伺服器錯誤", "Error"),
            { status: 500 },
          );
        }
      }

      if (standalone && standaloneHandler && pathOnMount(ctx.path)) {
        const result = await standaloneHandler.handle(ctx.request, basePath);
        if (result) return result;
      }
    },

    /**
     * 向 HTML 注入主插件 basePath，让 Upload／富文本不必再写 action／uploadAction。
     * standalone 插件不覆盖默认路径。
     */
    async onResponse(ctx) {
      if (standalone) return;
      const res = ctx.response;
      if (!res) return;
      const ct = res.headers.get("content-type") ?? "";
      if (!ct.includes("text/html")) return;
      if (res.headers.get("content-encoding")) return;
      const status = res.status;
      if (status < 200 || status >= 300) return;
      const html = await res.text();
      const next = injectUiViewUploadBasePathHtml(html, basePath);
      const headers = new Headers(res.headers);
      headers.delete("content-length");
      ctx.response = new Response(next, {
        status,
        statusText: res.statusText,
        headers,
      });
    },
  };
}

/**
 * 仅生成与 {@link uiViewUploadPlugin} 同形的 `AppConfig.upload` 对象（不含 Plugin 生命周期）。
 * 双档／afterComplete 仍须再 `registerPlugin(uiViewUploadPlugin(...))` 或手动 {@link wrapUploadCompletePipeline}。
 */
export function createUiViewUploadAppConfig(
  options: UiViewUploadPluginOptions,
): Record<string, unknown> {
  return uiViewUploadPlugin(options).uploadConfig;
}
