/**
 * Image 图片（View）。
 * 懒加载、占位、预览（打开图片查看器）、object-fit、两级地址回退与失败占位。
 */

import { twMerge } from "tailwind-merge";
import type { JSXRenderable } from "@dreamer/view";
import { createEffect, onCleanup } from "@dreamer/view";
import { createSignal } from "@dreamer/view";
import { IMAGE_BUILTIN_FALLBACK_SRC } from "./image-fallback-src.ts";

export { IMAGE_BUILTIN_FALLBACK_SRC };

export interface ImageProps {
  /** 列表渲染时的 key（用于 map 等场景） */
  key?: string | number;
  /** 图片地址。优先加载，例如 avif。 */
  src: string;
  /**
   * 主图失败后再试一次的兼容地址，例如 webp。
   * 旧设备解不开主图、或主图本身 404，都会换这张。
   * 这张也失败，才显示 {@link fallbackSrc} 或内置占位。
   * 未传、空白、与 `src` 相同，或不安全的地址（`javascript:`、非栅格 `data:`）时不启用。
   */
  compatSrc?: string;
  /** 替代文案 */
  alt?: string;
  /** 宽度（px 或 string） */
  width?: number | string;
  /** 高度（px 或 string） */
  height?: number | string;
  /** 填充方式：contain | cover | fill | none */
  fit?: "contain" | "cover" | "fill" | "none";
  /** 占位图（加载中或懒加载未加载时） */
  placeholder?: unknown;
  /**
   * 保留兼容；**不再在组件内渲染**任何「加载失败」类文案层，失败时仅显示 {@link IMAGE_BUILTIN_FALLBACK_SRC} 或 `fallbackSrc`。
   */
  fallback?: string | unknown;
  /**
   * 加载失败时的占位图 URL（覆盖 {@link IMAGE_BUILTIN_FALLBACK_SRC}）。
   * 非空字符串才生效；未传或空白则使用内置缺省图。
   */
  fallbackSrc?: string;
  /** 是否懒加载（需 IntersectionObserver） */
  lazy?: boolean;
  /**
   * 点击后用图片查看器打开。
   * `true`：打开当前实际显示成功的地址（主图失败后是 compatSrc）。
   * 图片地址：页面仍显示 `src`（可以是缩略图），查看器打开这张大图。
   * `false`、省略、空白或不安全地址（`javascript:`、非栅格 `data:`）时不打开。
   */
  preview?: boolean | string;
  /** 是否禁用预览。为 true 时忽略 {@link preview}。 */
  previewDisabled?: boolean;
  /** 圆角，默认 false */
  rounded?: boolean | "sm" | "md" | "lg" | "full";
  /** 额外 class */
  class?: string;
}

const roundedClasses: Record<string, string> = {
  true: "rounded",
  sm: "rounded-sm",
  md: "rounded-md",
  lg: "rounded-lg",
  full: "rounded-full",
};

const objectFitClasses: Record<NonNullable<ImageProps["fit"]>, string> = {
  contain: "object-contain",
  cover: "object-cover",
  fill: "object-fill",
  none: "object-none",
};

/**
 * 用户 `fallbackSrc` 是否可直接写入 `img.src`。
 * 内置 SVG data URI 不走此检查，由 {@link IMAGE_BUILTIN_FALLBACK_SRC} 受信写入。
 */
function isSafeFallbackSrc(url: string): boolean {
  if (!url) return false;
  const lower = url.toLowerCase();
  if (lower.startsWith("javascript:") || lower.startsWith("vbscript:")) {
    return false;
  }
  if (lower.startsWith("data:")) {
    return /^data:image\/(png|jpeg|jpg|gif|webp|bmp|avif|x-icon|vnd\.microsoft\.icon)[;,]/
      .test(
        lower,
      );
  }
  return true;
}

type ImageViewerCtor = typeof import("./ImageViewer.tsx").ImageViewer;

let imageViewerCtor: ImageViewerCtor | undefined;
let imageViewerLoad: Promise<ImageViewerCtor> | undefined;

/**
 * 第一次点击预览再载入图片查看器。
 * 类型位置的 `import()` 不会打进首屏；这里的运行时导入只在点击后发生。
 */
function loadImageViewer(): Promise<ImageViewerCtor> {
  if (imageViewerCtor) return Promise.resolve(imageViewerCtor);
  imageViewerLoad ??= import("./ImageViewer.tsx").then((mod) => {
    imageViewerCtor = mod.ImageViewer;
    return mod.ImageViewer;
  });
  return imageViewerLoad;
}

/**
 * 这次点击要交给查看器的地址。
 * 布尔预览用当前显示成功的地址，失败占位不打开。
 * 字符串预览用调用方指定的大图，缩略图还在加载或已经失败也可以开。
 */
function previewOpenUrl(
  preview: boolean | string,
  displayed: string,
  status: "loading" | "loaded" | "error",
): string {
  if (typeof preview === "string") {
    const trimmed = preview.trim();
    return isSafeFallbackSrc(trimmed) ? trimmed : "";
  }
  if (preview !== true || status === "error") return "";
  const current = displayed.trim();
  if (
    !current || current === IMAGE_BUILTIN_FALLBACK_SRC ||
    !isSafeFallbackSrc(current)
  ) {
    return "";
  }
  return current;
}

/** 能打开查看器时才用放大光标。布尔预览要等图加载完；指定大图地址时缩略图未完成也可以。 */
function previewCursorOn(
  preview: boolean | string,
  previewDisabled: boolean,
  status: "loading" | "loaded" | "error",
): boolean {
  if (previewDisabled) return false;
  if (typeof preview === "string") return isSafeFallbackSrc(preview.trim());
  return preview === true && status === "loaded";
}

/**
 * 两张候选图是否同一资源。相对地址按占位源解析后再比，避免 `el.src` 绝对化后对不上。
 */
function sameImageResource(a: string, b: string): boolean {
  if (a === b) return true;
  try {
    return new URL(a, "https://ui-view.invalid").href ===
      new URL(b, "https://ui-view.invalid").href;
  } catch {
    return false;
  }
}

export function Image(props: ImageProps): JSXRenderable {
  const {
    key: keyProp,
    src,
    compatSrc,
    alt = "",
    width,
    height,
    fit = "cover",
    placeholder: _placeholder,
    fallbackSrc,
    lazy = false,
    preview = false,
    previewDisabled = false,
    rounded = false,
    class: className,
  } = props;

  const statusRef = createSignal<"loading" | "loaded" | "error">("loading");
  const imgElRef = createSignal<HTMLImageElement | null>(null);

  /**
   * 失败占位地址：用户显式传入非空 `fallbackSrc` 时优先，否则用内置 SVG。
   *
   * 内置 `data:image/svg+xml` 不能走 JSX `src`：@dreamer/view 的 `sanitizeUrl`
   * 会把它当作可执行 data MIME 丢掉（防 href／style XSS），结果 src 被摘掉，
   * 只剩浏览器裂图图标。写入 DOM 属性与 Carousel 相同，仅用于这份受信内置图；
   * 用户 `fallbackSrc` 仅接受相对地址、http(s)、blob 与栅格 data:image。
   */
  const userFallbackSrc =
    typeof fallbackSrc === "string" && fallbackSrc.trim() !== ""
      ? fallbackSrc.trim()
      : "";
  const errorPlaceholderSrc = isSafeFallbackSrc(userFallbackSrc)
    ? userFallbackSrc
    : IMAGE_BUILTIN_FALLBACK_SRC;
  const compatCandidate = (() => {
    if (typeof compatSrc !== "string") return "";
    const trimmed = compatSrc.trim();
    if (!trimmed || sameImageResource(trimmed, src)) return "";
    return isSafeFallbackSrc(trimmed) ? trimmed : "";
  })();
  /**
   * `primary`：正在试 `src`。`compat`：主图已失败，正在试兼容图。
   * `failed`：两张都失败（或没有兼容图），已换失败占位。
   */
  let stage: "primary" | "compat" | "failed" = "primary";
  /**
   * 同一次失败会同时走 JSX `onError` 和 ref 上的 `error` 监听。
   * 置位后这一轮只前进一级，微任务里放开，下一张图的失败才能再进来。
   */
  let handlingFailure = false;
  /** 预览用实际显示成功的那张，旧设备上不要再打开已经失败的 avif。 */
  let previewSrc = src;

  const applyErrorPlaceholder = (el: HTMLImageElement) => {
    if (el.getAttribute("src") !== errorPlaceholderSrc) {
      el.src = errorPlaceholderSrc;
    }
  };

  /** 进入失败态并换上占位图；已在 error 时再触发则忽略，避免 onError 抖动。 */
  const enterError = () => {
    if (statusRef.value === "error") return;
    stage = "failed";
    statusRef.value = "error";
    const el = imgElRef.value;
    if (el) applyErrorPlaceholder(el);
  };

  /**
   * 当前这张失败：还有兼容地址就换上，并保持 loading；没有，或兼容图也失败，才占位。
   * 换地址后若浏览器同步判定这张也是坏的（`complete` 且没有像素），同一轮进入占位。
   */
  const advanceFailure = (el: HTMLImageElement) => {
    if (statusRef.value === "error" || stage === "failed" || handlingFailure) {
      return;
    }
    const failed = el.currentSrc || el.src || "";
    handlingFailure = true;
    queueMicrotask(() => {
      handlingFailure = false;
    });
    if (stage === "primary" && compatCandidate) {
      stage = "compat";
      previewSrc = compatCandidate;
      if (!sameImageResource(el.src, compatCandidate)) {
        el.src = compatCandidate;
      }
      if (el.complete && el.naturalWidth <= 0) enterError();
      return;
    }
    if (
      stage === "compat" && failed &&
      !sameImageResource(failed, compatCandidate) &&
      !sameImageResource(failed, el.src)
    ) {
      return;
    }
    enterError();
  };

  /**
   * 主资源成功解码为 `loaded`。失败态下主图已换成占位图，其 `load` 不得把状态改回 loaded。
   */
  const onImgLoad = (ev: Event) => {
    if (statusRef.value === "error") return;
    const el = ev.currentTarget as HTMLImageElement;
    if (el.naturalWidth <= 0 && el.naturalHeight <= 0) return;
    previewSrc = el.currentSrc || el.src || previewSrc;
    statusRef.value = "loaded";
  };
  const onImgError = (ev: Event) => {
    const el = ev.currentTarget as HTMLImageElement | null;
    if (!el) return;
    advanceFailure(el);
  };

  /** 卸载时摘掉监听并清空 img.src，释放解码位图内存。进行中的预览加载不再打开。 */
  let alive = true;
  createEffect(() => {
    onCleanup(() => {
      alive = false;
      const el = imgElRef.value;
      if (!el) return;
      el.removeEventListener("load", onImgLoad);
      el.removeEventListener("error", onImgError);
      if (el.src) el.src = "";
    });
  });

  /**
   * 重定向后 onLoad 可能不触发，定时检查 `complete` + `naturalWidth` 作为补救。
   * 破损图也会 `complete === true`，须用 `naturalWidth > 0` 区分，否则会误判为 loaded；
   * 且不可仅用 `complete`，否则与 onError 竞态时行为混乱。
   * 已 complete 的破损图立即 enterError，不等 2 秒。
   */
  createEffect(() => {
    const el = imgElRef.value;
    if (!el || statusRef.value !== "loading") return;
    const settle = () => {
      if (statusRef.value !== "loading") return;
      if (el.complete && el.naturalWidth > 0) {
        previewSrc = el.currentSrc || el.src || previewSrc;
        statusRef.value = "loaded";
      } else if (el.complete && el.naturalWidth <= 0) advanceFailure(el);
    };
    settle();
    const t = setTimeout(settle, 2000);
    return () => clearTimeout(t);
  });

  const style: Record<string, string> = {};
  if (width != null) {
    style.width = typeof width === "number" ? `${width}px` : width;
  }
  if (height != null) {
    style.height = typeof height === "number" ? `${height}px` : height;
  }

  const roundedCls = typeof rounded === "boolean"
    ? rounded ? "rounded" : ""
    : roundedClasses[rounded] ?? "rounded";

  /**
   * 查看器第一次载入后留在树上，之后只改 `open`。
   * 关掉时不能卸掉组件：ImageViewer 在 `open === false` 时仍要保持副作用注册。
   */
  const viewerOpen = createSignal(false);
  const viewerImages = createSignal("");
  const viewerMounted = createSignal(false);
  const closePreview = () => {
    viewerOpen.value = false;
  };
  const openPreview = async (target: string) => {
    await loadImageViewer();
    if (!alive) return;
    viewerImages.value = target;
    viewerMounted.value = true;
    viewerOpen.value = true;
  };
  const handleClick = () => {
    if (previewDisabled || typeof globalThis.document === "undefined") return;
    const target = previewOpenUrl(preview, previewSrc, statusRef.value);
    if (!target) return;
    void openPreview(target);
  };
  /**
   * 查看器插在 img 后面。函数体放在 JSX 外面，避免文档站 esbuild 解析不了 JSX 里的块函数。
   * 这里读挂载和地址，不读 `viewerOpen`，关闭时不重挂查看器。
   */
  const renderPreview = () => {
    if (!viewerMounted.value) return null;
    const Viewer = imageViewerCtor;
    const opened = viewerImages.value;
    if (!Viewer || !opened) return null;
    return (
      <Viewer
        open={viewerOpen}
        images={opened}
        onClose={closePreview}
      />
    );
  };

  /**
   * 须返回稳定宿主，勿用 `return () =>` 包住整棵树。也**勿在 JSX 顶层直接读 `statusRef.value`**
   * （含 `{status && …}` 条件子节点），否则外层 `insert` 的 effect 会订阅 `statusRef`，
   * 每次 loading/error 切换都会 `cleanNode` 并整段重建 DOM（与兄弟节点数组尾锚一起闪）。
   *
   * 状态只应在**原生节点**的函数型 props 内读取：`setProperty` 会为 `class` 等单独挂 `createRenderEffect`，
   * 只改属性、不换节点。`placeholder` 用常驻覆盖层 + `hidden` 切换，子节点个数不变。
   *
   * `<img>` 须保持为第一个子节点，避免先插覆盖层再挂 img 时协调器误换 img 实例（见历史 issue）。
   * 图片查看器放在 img 和占位之后，用 `{() => renderPreview()}` 单独订阅，不要抬到这层 JSX 顶上读信号。
   *
   * JSX `src` 只绑主资源，失败时由 {@link applyErrorPlaceholder} 直接改 DOM
   * （同一 `<img>`），避免内置 SVG data URI 被 sanitizeUrl 摘掉。
   */
  return (
    <div
      key={keyProp}
      class={twMerge(
        "relative inline-block overflow-hidden bg-slate-100 dark:bg-slate-800",
        roundedCls,
        className,
      )}
      style={style}
    >
      <img
        ref={(el: unknown) => {
          const node = el as HTMLImageElement | null;
          const prev = imgElRef.value;
          if (prev && prev !== node) {
            prev.removeEventListener("load", onImgLoad);
            prev.removeEventListener("error", onImgError);
          }
          imgElRef.value = node;
          if (!node) return;
          node.addEventListener("load", onImgLoad);
          node.addEventListener("error", onImgError);
        }}
        src={src}
        loading={() => statusRef.value === "error" || !lazy ? "eager" : "lazy"}
        referrerPolicy="no-referrer"
        aria-hidden={() => statusRef.value === "loading" ? true : undefined}
        alt={alt}
        class={() =>
          twMerge(
            "w-full h-full transition-opacity duration-300",
            /**
             * 失败态用 `object-contain`：内置 SVG / `fallbackSrc` 保持宽高比居中，
             * 非正方形容器不裁切、不拉伸；主图仍由 `fit`（默认 cover）控制。
             */
            statusRef.value === "error"
              ? "object-contain opacity-100"
              : objectFitClasses[fit],
            statusRef.value === "loading" ? "opacity-0" : "opacity-100",
            previewCursorOn(preview, previewDisabled, statusRef.value) &&
              "cursor-zoom-in",
          )}
        onLoad={onImgLoad}
        onError={onImgError}
        onClick={handleClick}
      />
      {_placeholder
        ? (
          <div
            class={() =>
              twMerge(
                "absolute inset-0 z-1 flex items-center justify-center text-slate-400",
                statusRef.value === "loading" ? "" : "hidden",
              )}
          >
            {_placeholder}
          </div>
        )
        : null}
      {() => renderPreview()}
    </div>
  );
}
